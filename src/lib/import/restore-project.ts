import { encodeStateAsUpdate } from "yjs"

import { MAX_PORTABLE_STATE, portableState } from "@/lib/export/portable"
import { readItemIcon } from "@/lib/item-icon"
import { createClient } from "@/lib/supabase/client"
import { toBytea } from "@/lib/sync/encoding"
import { IMPORT_HEADER } from "@/lib/sync/server-document"
import { MEDIA_BUCKETS, mediaPath, mediaTypeOf, storedFileFormat } from "@/lib/whiteboard/media"

import { openPortableProject, restoreDocumentState } from "./portable-project"

type Client = ReturnType<typeof createClient>
type Archive = Awaited<ReturnType<typeof openPortableProject>>

async function insertRows<T>(rows: T[], insert: (batch: T[]) => PromiseLike<{ error: unknown }>) {
  for (let at = 0; at < rows.length; at += 100) {
    const { error } = await insert(rows.slice(at, at + 100))
    if (error) throw error
  }
}

export async function restoreProject(archive: Archive, org: { id: string; slug: string }, onProgress: (done: number, total: number) => void) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error("You are signed out. Sign in and try again.")

  const makeIds = (rows: { id: string }[]) => new Map(rows.map(({ id }) => [id, crypto.randomUUID()]))
  const folderIds = makeIds(archive.folders)
  const documentIds = makeIds(archive.documents)
  const files = archive.media.map((item) => {
    const format = storedFileFormat(item.path)
    if (!format || archive.sizeOf(item.file) > format.limit) throw new Error("This project backup is incomplete or damaged.")
    return { ...item, ...format }
  })

  const { data: project, error } = await supabase.from("projects").insert({
    org_id: org.id, created_by: user.id, name: archive.name, icon: readItemIcon(archive.icon), visibility: "private",
  }).select("id, slug").single()
  if (error || !project) throw new Error("The new private project could not be created.")

  const projectHref = `/${org.slug}/${project.slug}`
  const home = { orgId: org.id, projectId: project.id }
  const filePaths = new Map(files.map(({ path, documentId }) => [path, mediaPath(
    { ...home, documentId: documentIds.get(documentId)! }, crypto.randomUUID(), path.split(".").pop()!,
  )]))
  const total = archive.documents.length + files.length
  const uploaded: { bucket: string; path: string }[] = []
  let done = 0
  onProgress(done, total)
  try {
    await insertRows(archive.folders.map((row) => ({
      id: folderIds.get(row.id)!, org_id: org.id, project_id: project.id,
      name: row.name, position: row.position,
      parent_folder_id: row.parent_folder_id ? folderIds.get(row.parent_folder_id)! : null,
    })), (rows) => supabase.from("folders").insert(rows))
    await insertRows(archive.documents.map((row) => ({
      ...row, id: documentIds.get(row.id)!, icon: readItemIcon(row.icon),
      org_id: org.id, project_id: project.id, created_by: user.id,
      folder_id: row.folder_id ? folderIds.get(row.folder_id)! : null,
      parent_document_id: row.parent_document_id ? documentIds.get(row.parent_document_id)! : null,
    })), (rows) => supabase.from("documents").insert(rows).setHeader(IMPORT_HEADER, "1"))

    for (const item of files) {
      const bytes = await archive.read(item.file, item.limit)
      const path = filePaths.get(item.path)!
      const bucket = MEDIA_BUCKETS[mediaTypeOf(path)]
      const { error: uploadError } = await supabase.storage.from(bucket).upload(path, bytes, { contentType: item.type })
      if (uploadError) throw uploadError
      uploaded.push({ bucket, path })
      onProgress(++done, total)
    }

    const links = { documentIds, filePaths, projectHref, origin: archive.origin }
    for (const row of archive.documents) {
      const state = await archive.read(portableState(row.id), MAX_PORTABLE_STATE)
      const doc = restoreDocumentState(state, row, links)
      const update = toBytea(encodeStateAsUpdate(doc))
      doc.destroy()
      if (update.length > 6) {
        const { error: writeError } = await supabase.from("document_updates")
          .insert({ document_id: documentIds.get(row.id)!, update }).setHeader(IMPORT_HEADER, "1")
        if (writeError) throw writeError
      }
      onProgress(++done, total)
    }
  } catch (failure) {
    if (!(await discard(supabase, project.id, uploaded))) throw new Error("Import stopped. The incomplete copy could not be removed.", { cause: failure })
    throw new Error("Import stopped. The incomplete copy was removed.", { cause: failure })
  }
  return projectHref
}

async function discard(supabase: Client, projectId: string, files: { bucket: string; path: string }[]) {
  // The button is available to workspace admins, who may remove the new
  // project. The source project and its files never enter this cleanup.
  const removed = await supabase.from("projects").delete().eq("id", projectId).select("id").maybeSingle()
  if (removed.error || !removed.data) return false
  for (const bucket of Object.values(MEDIA_BUCKETS)) {
    const paths = files.filter((file) => file.bucket === bucket).map((file) => file.path)
    await insertRows(paths, (batch) => supabase.storage.from(bucket).remove(batch)).catch((error) => console.error("Removing files from failed project import", error))
  }
  return true
}
