import { encodeStateAsUpdate } from "yjs"

import { restoreDocumentState } from "@/lib/import/portable-project"
import { mediaPath, storedFileFormat } from "@/lib/whiteboard/media"
import { boundaryIdentity, portId } from "@/lib/whiteboard/nested"
import { nodesMap, edgesMap, toYMap } from "@/lib/whiteboard/schema"

import { addBranch, filesUnder, get, orgId, readFile, type BrowserDocument, type BrowserProject } from "./database"

export async function copyBranches(project: BrowserProject, boardId: string, objectIds: Map<string, string>, copy?:{row:BrowserDocument;title:string}) {
  const rows: BrowserDocument[] = []
  const roots = new Map<string, string>()
  const documentIds = new Map<string, string>()
  const byParent = new Map<string, BrowserDocument[]>()
  for (const row of project.documents) {
    if (row.deleted || !row.parent_document_id) continue
    const family = byParent.get(row.parent_document_id) ?? []
    family.push(row)
    byParent.set(row.parent_document_id, family)
  }
  function add(row: BrowserDocument, parentId: string|null, objectId: string | null) {
    if (documentIds.has(row.id)) return
    const id = crypto.randomUUID()
    documentIds.set(row.id, id)
    rows.push({ ...row, id, parent_document_id: parentId, parent_object_id: objectId, folder_id: null, position: Date.now() + rows.length })
    for (const child of byParent.get(row.id) ?? []) add(child, id, child.parent_object_id)
  }
  if(copy) {
    add({...copy.row,title:copy.title},null,null)
    roots.set(boardId,documentIds.get(boardId)!)
  }else for (const row of byParent.get(boardId) ?? []) {
    const objectId = row.parent_object_id && objectIds.get(row.parent_object_id)
    if (!objectId) continue
    add(row, boardId, objectId)
    roots.set(objectId, documentIds.get(row.id)!)
  }
  if (!rows.length) return { project, roots }

  const files = new Map<string, { bytes: ArrayBuffer; type: string }>()
  const paths = new Map<string, string>()
  for (const [oldId, id] of documentIds) {
    for (const path of await filesUnder(`${orgId}/${project.id}/${oldId}/`)) {
      const file = await readFile(path)
      const format = storedFileFormat(path)
      if (!file || !format) throw new Error("An attachment could not be copied.")
      const target = mediaPath({ orgId, projectId: project.id, documentId: id }, crypto.randomUUID(), path.split(".").pop()!)
      files.set(target, { bytes: await file.arrayBuffer(), type: format.type })
      paths.set(path, target)
    }
  }
  const copied = new Map(rows.map((row) => [row.id, row]))
  const states = new Map<string, Uint8Array>()
  for (const [oldId, id] of documentIds) {
    const state = await get<Uint8Array>("states", oldId)
    if (!state) continue
    const row = copied.get(id)!
    const doc = restoreDocumentState(state, row, { origin: location.origin, documentIds, filePaths: paths, projectHref: `#/workspace/${project.id}` })
    try {
      // Only the root branch's parent edges were copied to new object IDs.
      if (row.type === "whiteboard" && row.parent_document_id === boardId) doc.transact(() => {
        const ids = new Map<string, string>()
        const nodes = nodesMap(doc)
        for (const [id, value] of [...nodes]) {
          const port = boundaryIdentity(id)
          const edge = port && objectIds.get(port.edgeId)
          if (!port || !edge) continue
          const next = portId(edge, port.side)
          nodes.set(next, toYMap(value.toJSON()))
          nodes.delete(id)
          ids.set(id, next)
        }
        for (const edge of edgesMap(doc).values()) {
          for (const end of ["source", "target"] as const) {
            const id = ids.get(String(edge.get(end)))
            if (id) edge.set(end, id)
          }
        }
      })
      states.set(id, encodeStateAsUpdate(doc))
    } finally { doc.destroy() }
  }
  return { project: await addBranch(project.id, boardId, rows, states, files), roots }
}
