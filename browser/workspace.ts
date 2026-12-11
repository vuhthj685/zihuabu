import { Awareness } from "y-protocols/awareness"
import { applyUpdate, Doc, encodeStateAsUpdate } from "yjs"

import { readWhiteboard } from "@/lib/export/whiteboard"
import { nodesMap, patchYMap } from "@/lib/whiteboard/schema"
import type { DocumentStore } from "@/lib/documents/store"
import type { DocProvider } from "@/lib/sync/doc-provider"
import type { SaveStatus } from "@/lib/sync/supabase-provider"
import { toast } from "sonner"
import { translateBrowser } from "./browser-language"
import { imageDataForCanvas } from "./image-data"
import { uuidV5 } from "@/lib/whiteboard/description-document"

import { get, saveState, updateProject, type BrowserDocument, type BrowserProject } from "./database"

const nothingSaved = "This browser could not save the changes."

class BrowserDocumentProvider implements DocProvider {
  readonly doc = new Doc()
  readonly awareness = new Awareness(this.doc)
  readonly peers = []
  readonly viewers = 0
  get status() { return this.loaded ? "connected" as const : "connecting" as const }
  saveStatus: SaveStatus = "saved"
  loaded = false

  private listeners = new Set<() => void>()
  private pending = 0
  private closed = false

  constructor(id: string, projectId: string) {
    const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(`zihuabu-document:${id}`)
    const refresh = () => void get<Uint8Array>("states", id).then((state) => {
      if (state && !this.closed) applyUpdate(this.doc, state, "browser-refresh")
    }).catch(() => { toast.error(translateBrowser(nothingSaved)) })
    if (channel) channel.onmessage = () => toast.info(translateBrowser("Another tab changed this document."), {
      id: `different-tab:${id}`,
      action: { label: translateBrowser("Load changes"), onClick: refresh },
    })
    const onRefresh = (event: Event) => {
      if ((event as CustomEvent<string>).detail === id) refresh()
    }
    window.addEventListener("zihuabu-document-edit", onRefresh)
    this.doc.on("destroy", () => {
      window.removeEventListener("zihuabu-document-edit", onRefresh)
      channel?.close()
      toast.dismiss(`different-tab:${id}`)
    })
    void get<Uint8Array>("states", id).then((state) => {
      if (this.closed) return
      if (state) applyUpdate(this.doc, state)
      this.doc.on("update", async (_update, origin) => {
        if (origin === "browser-refresh") return
        this.pending++
        this.saveStatus = "saving"
        this.notify()
        // A successful retry encodes previous edits too, including one that
        // could not be committed because the browser was low on space.
        try {
          await saveState(id, encodeStateAsUpdate(this.doc), projectId)
          if (!this.closed) channel?.postMessage("saved")
          window.dispatchEvent(new Event("zihuabu-stored"))
          if (--this.pending === 0) this.saveStatus = "saved"
        } catch {
          this.pending--
          this.saveStatus = "error"
        }
        this.notify()
      })
      this.loaded = true
      this.notify()
    }).catch(() => { this.saveStatus = "error"; this.notify() })
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  private notify() { for (const listener of this.listeners) listener() }
  setUser() {}
  destroy() { this.closed = true; this.doc.destroy(); this.listeners.clear() }
}

export function visibleDocuments(project: BrowserProject) {
  const docs = new Map(project.documents.map((item) => [item.id, item]))
  const folders = new Map(project.folders.map((item) => [item.id, item]))
  return project.documents.filter((doc) => {
    const visited = new Set<string>()
    for (let item: BrowserDocument | undefined = doc; item; item = docs.get(item.parent_document_id ?? "")) {
      if (item.deleted || visited.has(item.id)) return false
      visited.add(item.id)
      for (let folder = folders.get(item.folder_id ?? ""); folder; folder = folders.get(folder.parent_folder_id ?? "")) {
        if (folder.deleted || visited.has(folder.id)) return false
        visited.add(folder.id)
      }
    }
    return true
  })
}

export const codeOf = (id: string) => id.replaceAll("-", "").slice(0, 16)

export function workspace(initial: BrowserProject, untitled: string) {
  let project = initial
  let blankTitle = untitled
  const listeners = new Set<() => void>()
  const notify = () => { for (const listener of listeners) listener() }
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }
  async function change(update: (value: BrowserProject) => BrowserProject) {
    project = await updateProject(project.id, update)
    notify()
  }
  const find = (id: string) => project.documents.find((item) => item.id === id)
  async function patch(id: string, changes: Partial<BrowserDocument>) {
    await change((value) => ({ ...value, documents: value.documents.map((item) => item.id === id ? { ...item, ...changes } : item) }))
  }

  async function create(fields: Pick<BrowserDocument, "type" | "title"> & Partial<BrowserDocument>) {
    const document: BrowserDocument = {
      id: crypto.randomUUID(), kind: "standard", folder_id: null,
      parent_document_id: null, parent_object_id: null, position: Date.now(),
      icon: null, deleted: false, ...fields,
    }
    try {
      await change((value) => value.documents.some((item) => item.id === document.id)
        ? value : { ...value, documents: [...value.documents, document] })
      return { id: document.id }
    } catch { return { error: nothingSaved } }
  }

  const store: DocumentStore = {
    openDocument: (id) => new BrowserDocumentProvider(id, project.id),
    async readMeta(id) {
      const item = find(id)
      return item ? { ...item, source: null, trashed: !visibleDocuments(project).some((doc) => doc.id === id) } : null
    },
    subscribe,
    listDocuments: () => visibleDocuments(project).filter((doc) => doc.kind === "standard"),
    async readWhiteboard(id, withImages) {
      if (!visibleDocuments(project).some((row) => row.id === id && row.type === "whiteboard")) return null
      const doc = new Doc()
      try {
        const state = await get<Uint8Array>("states", id)
        if (state) applyUpdate(doc, state)
        const contents = readWhiteboard(doc)
        return withImages ? { ...contents, mediaUrls: await imageDataForCanvas(contents.nodes) } : contents
      } finally { doc.destroy() }
    },
    parentsOf(id) {
      const item = find(id)
      return item?.parent_document_id && item.parent_object_id
        ? [{ boardId: item.parent_document_id, nodeId: item.parent_object_id }] : []
    },
    async copyBranches(boardId, ids) {
      const copy = await (await import("./copy-branches")).copyBranches(project, boardId, ids)
      project = copy.project
      notify()
      return copy.roots
    },
    async renameChild(parentId, nodeId, previous, title) {
      const child = project.documents.find((row) => row.type === "whiteboard" && !row.deleted &&
        row.parent_document_id === parentId && row.parent_object_id === nodeId)
      if (!child) return
      await change((value) => ({
        ...value,
        documents: value.documents.map((row) => row.id === child.id && row.title === previous
          ? { ...row, title: title.trim().slice(0, 200) || blankTitle } : row),
      }))
    },
    async createDescription(context, objectId, title) {
      let id = await uuidV5(context.whiteboardId, objectId)
      const existing = find(id)
      if (existing?.parent_document_id === context.whiteboardId && existing.parent_object_id === objectId) return { id }
      if (existing) id = crypto.randomUUID()
      return create({ id, type: "text", kind: "description", title: title.trim().slice(0, 200) || blankTitle, parent_document_id: context.whiteboardId, parent_object_id: objectId })
    },
    createChildWhiteboard: (context, objectId, title) => create({ type: "whiteboard", title: title.trim().slice(0, 200) || blankTitle, parent_document_id: context.whiteboardId, parent_object_id: objectId }),
    createInside: (home, type) => create({ type, title: blankTitle, parent_document_id: home.documentId }),
    async trashHeld(whiteboardId, objectIds) {
      const affected: BrowserDocument[] = []
      try {
        await change((value) => ({ ...value, documents: value.documents.map((doc) => {
          if (doc.deleted || doc.parent_document_id !== whiteboardId || !objectIds.includes(doc.parent_object_id ?? "")) return doc
          affected.push(doc)
          return { ...doc, deleted: true }
        }) }))
        return { ok: true, documents: affected.map(({ id, title, parent_object_id }) => ({ id, title, parent_object_id })) }
      } catch { return { error: nothingSaved } }
    },
    async restoreHeld(ids) {
      try {
        await change((value) => ({ ...value, documents: value.documents.map((doc) => ids.includes(doc.id) ? { ...doc, deleted: false } : doc) }))
        return { ok: true }
      } catch { return { error: nothingSaved } }
    },
    async releaseHeld(whiteboardId, objectId, id) {
      const doc = find(id)
      if (!doc || doc.parent_document_id !== whiteboardId || doc.parent_object_id !== objectId) return { ok: true, released: null }
      try {
        await patch(id, { kind: "standard", parent_object_id: null })
        return { ok: true, released: { id, title: doc.title, type: doc.type } }
      } catch { return { error: nothingSaved } }
    },
    async reconcileLinks() {},
    async rename(_, id, title) {
      try {
        const row = find(id)
        const next = title.trim().slice(0, 200) || blankTitle
        if (row?.type === "whiteboard" && row.parent_document_id && row.parent_object_id) {
          const state = await get<Uint8Array>("states", row.parent_document_id)
          const doc = new Doc()
          try {
            if (state) applyUpdate(doc, state)
            const node = nodesMap(doc).get(row.parent_object_id)
            if (node?.get("title") === row.title) {
              patchYMap(node, { title: next })
              await saveState(row.parent_document_id, encodeStateAsUpdate(doc))
            }
          } finally { doc.destroy() }
        }
        await patch(id, { title: next })
        return { ok: true }
      }
      catch { return { error: nothingSaved } }
    },
    async setIcon(_, id, icon) {
      try { await patch(id, { icon }); return { ok: true } }
      catch { return { error: nothingSaved } }
    },
    can: { media: true, linkCards: false, linkExisting: true, detach: true, mermaidDocuments: false },
  }
  const reload = async () => {
    const saved = await get<BrowserProject>("projects", project.id)
    if (saved) { project = saved; notify() }
  }
  return { store, subscribe, get: () => project, create, patch, change, reload, setBlankTitle: (title: string) => { blankTitle = title } }
}
