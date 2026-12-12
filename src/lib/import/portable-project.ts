import { applyUpdate, Doc, XmlElement, XmlFragment, XmlText } from "yjs"

import { MAX_PORTABLE_MANIFEST, MAX_PORTABLE_STATE, PORTABLE_MANIFEST, portableManifest, portableState } from "@/lib/export/portable"
import { TEXT_FRAGMENT } from "@/lib/sync/text-fragment"
import { edgesMap, nodesMap } from "@/lib/whiteboard/schema"
import { safePath } from "./paths"
import { listZip, readZipEntry, type ZipEntry } from "./zip"

const INVALID = "This project backup is incomplete or damaged."

// Folders and documents are inserted parents first. Refuse broken references,
// repeated IDs and cycles before creating a project.
function parentsFirst<T extends { id: string }>(rows: T[], parent: (row: T) => string | null) {
  const byId = new Map(rows.map((row) => [row.id, row]))
  const visiting = new Set<string>()
  const done = new Set<string>()
  const result: T[] = []
  if (byId.size !== rows.length) throw new Error(INVALID)
  function place(row: T) {
    if (done.has(row.id)) return
    if (visiting.has(row.id)) throw new Error(INVALID)
    visiting.add(row.id)
    const parentId = parent(row)
    if (parentId) {
      const parentRow = byId.get(parentId)
      if (!parentRow) throw new Error(INVALID)
      place(parentRow)
    }
    visiting.delete(row.id)
    done.add(row.id)
    result.push(row)
  }
  for (const row of rows) place(row)
  return result
}

export async function openPortableProject(zip: Blob) {
  const entries = new Map<string, ZipEntry>()
  for (const entry of await listZip(zip)) {
    if (entry.directory) continue
    const path = safePath(entry.name)
    if (!path || entries.has(path)) throw new Error(INVALID)
    entries.set(path, entry)
  }
  const entryAt = (path: string) => {
    const entry = entries.get(path)
    if (!entry || entry.encrypted || (entry.method !== 0 && entry.method !== 8)) throw new Error(INVALID)
    return entry
  }
  async function read(path: string, maxBytes: number) {
    const entry = entryAt(path)
    const bytes = await readZipEntry(zip, entry, maxBytes)
    if (!bytes || bytes.length !== entry.size) throw new Error(INVALID)
    return bytes as Uint8Array<ArrayBuffer>
  }
  if (!entries.has(PORTABLE_MANIFEST)) throw new Error("Choose a ZIP exported with project backup data.")
  const raw = await read(PORTABLE_MANIFEST, MAX_PORTABLE_MANIFEST)
  let manifestData: unknown
  try { manifestData = JSON.parse(new TextDecoder().decode(raw)) } catch { throw new Error(INVALID) }
  const result = portableManifest.safeParse(manifestData)
  if (!result.success) throw new Error(INVALID)
  const manifest = result.data
  const folders = parentsFirst(manifest.folders, (row) => row.parent_folder_id)
  const documents = parentsFirst(manifest.documents, (row) => row.parent_document_id)
  const folderIds = new Set(folders.map(({ id }) => id))
  const documentIds = new Set(documents.map(({ id }) => id))
  const files = new Set<string>()
  const paths = new Set<string>()
  for (const row of documents) {
    if ((row.folder_id && (!folderIds.has(row.folder_id) || row.parent_document_id)) || (row.parent_object_id && !row.parent_document_id))
      throw new Error(INVALID)
    const entry = entryAt(portableState(row.id))
    if (entry.size > MAX_PORTABLE_STATE) throw new Error(INVALID)
  }
  for (const item of manifest.media) {
    if (!documentIds.has(item.documentId) || paths.has(item.path) || files.has(item.file) || item.file.startsWith(".zihuabu/"))
      throw new Error(INVALID)
    entryAt(item.file)
    paths.add(item.path)
    files.add(item.file)
  }
  return { ...manifest, folders, documents, sizeOf: (path: string) => entryAt(path).size, read }
}

type RestoreLinks = { documentIds: ReadonlyMap<string, string>; filePaths: ReadonlyMap<string, string>; origin: string; projectHref: string }

export function restoreDocumentState(state: Uint8Array, row: { type: "text" | "whiteboard" }, links: RestoreLinks) {
  const doc = new Doc()
  try {
    applyUpdate(doc, state)
    const ownedPath = (address: string) => address.startsWith(`${links.origin}/`) ? address.slice(links.origin.length) : address
    const mappedUrl = (address: string) => {
      const path = ownedPath(address)
      if (path.startsWith("/api/media/")) {
        const copy = links.filePaths.get(path.slice("/api/media/".length))
        if (copy) return `/api/media/${copy}`
      }
      // The hosted workspace uses a path; the browser-only edition keeps
      // deep links in a hash so they survive reload on a static host.
      const hashPath = !/^[^#]*:\/\//.test(path) ? path.match(/#(\/workspace\/[^#]+)$/)?.[1] : null
      const id = /^\/[^/?#]+\/[^/?#]+\/d\/([a-f\d-]{36})(?:[?#].*)?$/i.exec(hashPath ?? path)?.[1]
      const copy = id && links.documentIds.get(id.toLowerCase())
      return copy ? `${links.projectHref}/d/${copy}` : address
    }

    function updateText(fragment: XmlFragment) {
      for (const child of fragment.toArray()) {
        if (child instanceof XmlElement) {
          const id = child.getAttribute("docId")
          const url = child.getAttribute("url")
          const copy = typeof id === "string" && links.documentIds.get(id)
          if (copy) child.setAttribute("docId", copy)
          if (typeof url === "string") child.setAttribute("url", mappedUrl(url))
          updateText(child)
        }
        if (child instanceof XmlText) {
          let offset = 0
          for (const part of child.toDelta()) {
            const length = typeof part.insert === "string" ? part.insert.length : 1
            const link = part.attributes?.link
            if (typeof link?.href === "string") {
              const href = mappedUrl(link.href)
              if (href !== link.href) child.format(offset, length, { link: { ...link, href } })
            }
            offset += length
          }
        }
      }
    }

    doc.transact(() => {
      if (row.type === "text") updateText(doc.getXmlFragment(TEXT_FRAGMENT))
      else {
        for (const map of [nodesMap(doc), edgesMap(doc)]) {
          for (const object of map.values()) {
            const id = object.get("docId")
            const file = object.get("mediaPath")
            const document = typeof id === "string" && links.documentIds.get(id)
            const path = typeof file === "string" && links.filePaths.get(file)
            if (document) object.set("docId", document)
            if (path) object.set("mediaPath", path)
            const block=object.get("block") as {kind?:string;rows?:{page?:string}[]}|undefined
            if(block?.kind==="records" && Array.isArray(block.rows))
              object.set("block",{...block,rows:block.rows.map(item=>item?.page?{...item,page:links.documentIds.get(item.page)??""}:item)})
            const files=object.get("attachments")
            if (Array.isArray(files)) object.set("attachments",files.flatMap(item=>{
              const mapped=links.filePaths.get(item?.path)
              return mapped && typeof item.name==="string" ? [{name:item.name,path:mapped}] : []
            }))
          }
        }
      }
    })
    return doc
  } catch (error) {
    doc.destroy()
    throw error
  }
}
