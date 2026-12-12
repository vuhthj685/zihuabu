import { applyUpdate, Doc, encodeStateAsUpdate, XmlElement, XmlFragment, XmlText } from "yjs"

import { layoutExport } from "@/lib/export/layout"
import type { ExportedMedia } from "@/lib/export/markdown"
import { MAX_PORTABLE_STATE, portableState, type PortableRows } from "@/lib/export/portable"
import { readWhiteboard } from "@/lib/export/whiteboard"
import { renderWhiteboardSvg } from "@/lib/whiteboard/render-svg"
import { buildProjectZip, type ExportSource } from "@/lib/export/zip"
import { openPortableProject, restoreDocumentState } from "@/lib/import/portable-project"
import type { Locale } from "@/lib/i18n/locale"
import { readItemIcon } from "@/lib/item-icon"
import { toBase64 } from "@/lib/sync/encoding"
import { TEXT_FRAGMENT } from "@/lib/sync/text-fragment"
import { mediaHref, mediaPath, parseMediaPath, storedFileFormat } from "@/lib/whiteboard/media"

import { addProject, get, orgId, readFile, type BrowserProject } from "./database"
import { savedProject, visibleDocuments } from "./workspace"

function textForExport(doc: Doc, title: string, origin: string) {
  const media = new Map<string, ExportedMedia>()
  const lines: string[] = []
  const visit = (container: XmlFragment) => {
    for (const child of container.toArray()) {
      if (child instanceof XmlText) lines.push(child.toDelta().map((part: { insert: unknown }) => typeof part.insert === "string" ? part.insert : "").join(""))
      if (!(child instanceof XmlElement)) continue
      const url = child.getAttribute("url")
      const path = typeof url === "string" && url.startsWith("/api/media/") ? parseMediaPath(url.slice(11)) : null
      if (path) {
        const name = String(child.getAttribute("name") || child.getAttribute("caption") || path.split("/").at(-1))
        const href = `${origin}${mediaHref(path)}`
        media.set(path, { name, url: href, path })
        const label = name.replace(/[\]\[\r\n]/g, " ")
        lines.push(`${child.nodeName === "image" ? "!" : ""}[${label}](${href})`)
      }
      visit(child)
    }
  }
  visit(doc.getXmlFragment(TEXT_FRAGMENT))
  return { markdown: [`# ${title}`, ...lines].join("\n\n"), media: [...media.values()], links: {} }
}

export async function projectZip(project: BrowserProject, locale: Locale) {
  project = await savedProject(project.id)
  // Local previews have an opaque origin. Keep file-system paths out of archives.
  const offline=location.protocol==="file:"
  const origin = offline ? "https://zihuabu.invalid" : location.origin
  const liveFolders = new Map(project.folders.map((folder) => [folder.id, folder]))
  const portable: PortableRows = {
    icon: project.icon,
    folders: project.folders.filter((folder) => {
      const seen = new Set<string>()
      for (let item: typeof folder | undefined = folder; item; item = liveFolders.get(item.parent_folder_id ?? "")) {
        if (item.deleted || seen.has(item.id)) return false
        seen.add(item.id)
      }
      return true
    }),
    documents: visibleDocuments(project),
  }
  const byId = new Map(portable.documents.map((row) => [row.id, row]))
  const source: ExportSource = {
    project: async () => ({ project: { id: project.id, name: project.name, repository: null }, portable, layout: layoutExport(portable.folders, portable.documents) }),
    async *documents(ids) {
      for (const id of ids) {
        const row = byId.get(id)!
        const doc = new Doc()
        try {
          const data = await get<Uint8Array>("states", id)
          if (data) applyUpdate(doc, data)
          const state = toBase64(encodeStateAsUpdate(doc))
          const { title } = row
          if (row.type === "text") yield { id, title, type: "text", state, ...textForExport(doc, title, origin) }
          else {
            const contents = readWhiteboard(doc)
            const media = contents.nodes.flatMap(node => [
              ...(node.mediaPath ? [{name:node.title || node.alt,path:node.mediaPath}]:[]),
              ...(node.attachments??[])
            ]).map(file=>({...file,url:origin+mediaHref(file.path)}))
            const svg = renderWhiteboardSvg({ ...contents, title, theme: "light", host: location.host,
              emptyMessage: locale === "zh-CN" ? "空白画布" : "Empty whiteboard" })
            yield { ...contents, id, title, type: "whiteboard", state, svg, media, links: {} }
          }
        } finally { doc.destroy() }
      }
    },
    sign: async (paths) => new Map(paths.map((path) => [path, path])),
    download: async (path) => (await readFile(path)) ?? null,
  }
  const zip = await buildProjectZip({ source, origin, browser: { locale, url: offline ? (locale==="zh-CN"?"子画布离线预览":"Subcanvas offline preview") : location.href.split("#")[0] } })
  if (!zip.restorable) throw new Error("The project ZIP could not be completed. Check whether all attachments are available.")
  return zip
}

export function downloadFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

export async function downloadProject(project: BrowserProject, locale: Locale) {
  const zip = await projectZip(project, locale)
  downloadFile(zip.blob, zip.fileName)
}

export async function restoreProject(file: Blob, name?: string) {
  const archive = await openPortableProject(file)
  const id = crypto.randomUUID()
  const folderIds = new Map(archive.folders.map((row) => [row.id, crypto.randomUUID()]))
  const documentIds = new Map(archive.documents.map((row) => [row.id, crypto.randomUUID()]))
  const files = new Map<string, { bytes: ArrayBuffer; type: string }>()
  const filePaths = new Map<string, string>()
  for (const item of archive.media) {
    const format = storedFileFormat(item.path)
    if (!format) throw new Error("This project backup is incomplete or damaged.")
    const path = mediaPath({ orgId, projectId: id, documentId: documentIds.get(item.documentId)! }, crypto.randomUUID(), item.path.split(".").pop()!)
    files.set(path, { bytes: (await archive.read(item.file, format.limit)).buffer, type: format.type })
    filePaths.set(item.path, path)
  }
  const project: BrowserProject = {
    id, name: name ?? archive.name, icon: readItemIcon(archive.icon),
    folders: archive.folders.map((row) => ({ ...row, id: folderIds.get(row.id)!, parent_folder_id: row.parent_folder_id ? folderIds.get(row.parent_folder_id)! : null, deleted: false })),
    documents: archive.documents.map((row) => ({
      ...row, id: documentIds.get(row.id)!, icon: readItemIcon(row.icon),
      folder_id: row.folder_id ? folderIds.get(row.folder_id)! : null,
      parent_document_id: row.parent_document_id ? documentIds.get(row.parent_document_id)! : null,
      deleted: false,
    })),
  }
  const states = new Map<string, Uint8Array>()
  const projectHref = `#/workspace/${id}`
  for (const row of archive.documents) {
    const state = await archive.read(portableState(row.id), MAX_PORTABLE_STATE)
    const doc = restoreDocumentState(state, row, { origin: archive.origin, documentIds, filePaths, projectHref })
    states.set(documentIds.get(row.id)!, encodeStateAsUpdate(doc))
    doc.destroy()
  }
  // Publish the restored metadata and all file/state records together.
  await addProject(project, states, files)
  return project
}
