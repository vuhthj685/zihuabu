import {isLocked} from "@/lib/whiteboard/lock"
import {readLayers} from "@/lib/whiteboard/layers"
import {nodesMap} from "@/lib/whiteboard/schema"
import { Awareness } from "y-protocols/awareness"
import { TEXT_FRAGMENT } from "@/lib/sync/text-fragment"
import { applyUpdate, Doc, encodeStateAsUpdate, XmlText, XmlElement, type XmlFragment } from "yjs"

import { readWhiteboard } from "@/lib/export/whiteboard"
import type { DocumentStore } from "@/lib/documents/store"
import type { DocProvider } from "@/lib/sync/doc-provider"
import type { SaveStatus } from "@/lib/sync/supabase-provider"
import { toast } from "sonner"
import { translateBrowser } from "./browser-language"
import { imageDataForCanvas } from "./image-data"
import { uuidV5 } from "@/lib/whiteboard/description-document"

import { get, restoreDocument, renameOwned, saveState, transferBoardItems, updateProject, type BrowserDocument, type BrowserProject } from "./database"

const nothingSaved = "This browser could not save the changes."

// Every visible canvas contributes to the same project save indicator.
const tabId=crypto.randomUUID()
const saving = new Map<string,Set<BrowserDocumentProvider>>()
// Keep the latest full snapshot through a failed write, even if the user
// leaves this canvas. Older completions must never clear a newer draft.
type Draft = { projectId: string; bytes: Uint8Array; failed: boolean }
const drafts = new Map<string, Draft>()
// IndexedDB transactions that have not committed can be cancelled by reload.
// Keep only pending snapshots, scoped to this tab. Yjs merges safely when the
// transaction did finish, or a different tab saved edits in the meantime.
const recoveryKey = (projectId:string,id:string) => "zihuabu:pending:"+projectId+":"+id
function clearRecovery(projectId:string,id:string) {
  try { sessionStorage.removeItem(recoveryKey(projectId,id)) } catch { /* Storage may be disabled. */ }
}
function recover(projectId:string,id:string) {
  try {
    const bytes=sessionStorage.getItem(recoveryKey(projectId,id))
    if(bytes)return Uint8Array.from(atob(bytes),s=>s.charCodeAt(0))
  } catch { /* IndexedDB remains the primary store. */ }
}
const recovering = new Set<string>()
if(typeof window!=="undefined")window.addEventListener("pagehide",()=>{
  for(const [id,draft] of drafts){
    try{
      const bytes=draft.bytes
      if(bytes.byteLength>3_500_000)continue
      let binary=""
      for(let offset=0;offset<bytes.length;offset+=8192)binary+=String.fromCharCode(...bytes.subarray(offset,offset+8192))
      sessionStorage.setItem(recoveryKey(draft.projectId,id),btoa(binary))
      recovering.add(id)
    }catch{ /* The normal beforeunload warning also protects large or restricted drafts. */ }
  }
})

export const unsavedMessage = "Some changes are unsaved. Retry saving before exporting."

function projectStatus(projectId: string): SaveStatus {
  let status: SaveStatus = "saved"
  for (const draft of drafts.values()) {
    if (draft.projectId !== projectId) continue
    if (draft.failed) return "error"
    status = "saving"
  }
  return status
}

export function forgetDeletedDrafts(projectId: string) {
  for (const [id, draft] of drafts) if (draft.projectId === projectId) { drafts.delete(id);clearRecovery(projectId,id);recovering.delete(id) }
  toast.dismiss("save:" + projectId)
}

export async function savedProject(projectId: string) {
  // A read on the same stores waits for earlier write transactions.
  const latest = await get<BrowserProject>("projects", projectId)
  if (!latest || latest.trashed) throw Error("This project is no longer available.")
  if (projectStatus(projectId) !== "saved" || [...(saving.get(projectId) ?? [])].some(p => p.saveStatus === "error"))
    throw Error(unsavedMessage)
  return latest
}

function notifyProject(projectId: string) {
  for (const peer of saving.get(projectId) ?? []) peer.notify()
}

async function persist(id: string, draft: Draft, channel?: BroadcastChannel | null) {
  const { projectId } = draft
  drafts.set(id, draft)
  notifyProject(projectId)
  try {
    await saveState(id, draft.bytes, projectId)
  } catch {
    if (drafts.get(id) !== draft) return
    draft.failed = true
    notifyProject(projectId)
    toast.error(translateBrowser("Save failed. Free up space and retry before closing this tab."), {
      id: "save:" + projectId, duration: Infinity,
      action: { label: translateBrowser("Retry saving"), onClick: () => {
        for (const [key, item] of drafts) {
          if (item.projectId === projectId && item.failed) void persist(key, { ...item, failed: false })
        }
      } },
    })
    return
  }
  if (drafts.get(id) === draft) {
    drafts.delete(id)
    if(recovering.delete(id))clearRecovery(projectId,id)
  }
  if (projectStatus(projectId) === "saved") toast.dismiss("save:" + projectId)
  notifyProject(projectId)
  window.dispatchEvent(new CustomEvent("text-preview",{detail:id}))
  try { channel?.postMessage("saved") } catch { /* The view was closed during the write. */ }
  window.dispatchEvent(new Event("zihuabu-stored"))
}

class BrowserDocumentProvider implements DocProvider {
  readonly doc = new Doc()
  readonly awareness = new Awareness(this.doc)
  readonly peers = []
  readonly viewers = 0
  get status() { return this.loaded ? "connected" as const : "connecting" as const }
  private group: Set<BrowserDocumentProvider>
  private loadFailed = false
  private projectId: string
  get saveStatus(): SaveStatus {
    for (const peer of this.group) if (peer.loadFailed) return "error"
    return projectStatus(this.projectId)
  }
  loaded = false

  private listeners = new Set<() => void>()
  private closed = false

  constructor(id: string, projectId: string) {
    this.projectId = projectId
    this.group = saving.get(projectId) ?? new Set()
    this.group.add(this)
    saving.set(projectId,this.group)
    const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(`zihuabu-document:${id}`)
    const refresh = () => void get<Uint8Array>("states", id).then((state) => {
      if (state && !this.closed) applyUpdate(this.doc, state, "browser-refresh")
    }).catch(() => { toast.error(translateBrowser(nothingSaved)) })
    if (channel) channel.onmessage = event => event.data !== tabId && toast.info(translateBrowser("Another tab changed this document."), {
      id: `different-tab:${id}`,
      action: { label: translateBrowser("Load changes"), onClick: refresh },
    })
    const onRefresh = (event: Event) => {
      if ((event as CustomEvent<string>).detail === id) refresh()
    }
    window.addEventListener("zihuabu-document-edit", onRefresh)
    this.doc.on("destroy", () => {
      window.removeEventListener("zihuabu-document-edit", onRefresh)
      this.group.delete(this)
      if (!this.group.size) saving.delete(projectId)
      for(const peer of this.group) peer.notify()
      channel?.close()
      toast.dismiss(`different-tab:${id}`)
      toast.dismiss("read:" + id)
    })
    const load = () => void get<Uint8Array>("states", id).then((state) => {
      if (this.closed) return
      this.loadFailed = false
      if (state) applyUpdate(this.doc, state)
      const draft = drafts.get(id)
      if (draft) applyUpdate(this.doc, draft.bytes)
      else {
        const snapshot=recover(projectId,id)
        if(snapshot){
          applyUpdate(this.doc,snapshot)
          recovering.add(id)
          void persist(id,{projectId,bytes:encodeStateAsUpdate(this.doc),failed:false},channel)
        }
      }
      this.doc.on("update", (_update, origin) => {
        if (origin !== "browser-refresh")
          void persist(id, { projectId, bytes: encodeStateAsUpdate(this.doc), failed: false }, channel)
      })
      this.loaded = true
      notifyProject(projectId)
    }).catch(() => {
      if (this.closed) return
      this.loadFailed = true
      notifyProject(projectId)
      toast.error(translateBrowser("Could not load your document. Retry before editing."), {
        id: "read:" + id, duration: Infinity,
        action: { label: translateBrowser("Retry loading"), onClick: load },
      })
    })
    load()
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  notify() { for (const listener of this.listeners) listener() }
  setUser() {}
  destroy() { this.closed = true; this.doc.destroy(); this.listeners.clear() }
}

if (typeof window !== "undefined") window.addEventListener("beforeunload",event=>{
  if (drafts.size) {
    event.preventDefault()
    event.returnValue = true
  }
})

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

// Only the heading of an owning card belongs in document metadata.
export function heading(title:string){
  return title.split(/\r?\n/,1)[0].trim().slice(0,200)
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
  async function canDetach(row:BrowserDocument){
    const board=row.parent_document_id, object=row.parent_object_id
    if(!board||!object)return true
    const doc=new Doc()
    try{
      const state=await get<Uint8Array>("states",board)
      if(state)applyUpdate(doc,state)
      const node=nodesMap(doc).get(object)
      return !isLocked(doc)&&!(node?.get("note") as {locked?:boolean}|undefined)?.locked &&
        !readLayers(doc).some(layer=>layer.locked && layer.id===node?.get("layer"))
    } finally {doc.destroy()}
  }
  async function patch(id: string, changes: Partial<BrowserDocument>) {
    const row=find(id)
    if(changes.deleted&&row&&!await canDetach(row))throw Error("The selected item is locked.")
    const patch=changes.deleted ? {...changes,deletedAt:Date.now()}:changes
    await change((value) => ({ ...value, documents: value.documents.map((item) => item.id === id ? { ...item, ...patch } : item) }))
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
    async previewText(id){
      if(!visibleDocuments(project).some(row=>row.id===id&&row.type==="text"))return ""
      const doc=new Doc()
      const lines:string[]=[]
      function visit(part:XmlFragment){
        for(const child of part.toArray()){
          if(child instanceof XmlText)lines.push(child.toString().replace(/<[^>]*>/g,""))
          if(child instanceof XmlElement)visit(child)
          if(lines.length>12)break
        }
      }
      try{
        const bytes=await get<Uint8Array>("states",id)
        if(bytes)applyUpdate(doc,bytes)
        visit(doc.getXmlFragment(TEXT_FRAGMENT))
        return lines.join("\n").slice(0,600)
      }finally{doc.destroy()}
    },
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
    async transfer(request) {
      if ([...(saving.get(project.id)??[])].some(p=>p.saveStatus==="error")) throw Error(nothingSaved)
      const result=await transferBoardItems(project.id,request)
      project=result.project
      notify()
      for (const id of [request.parent,result.childId]) {
        window.dispatchEvent(new CustomEvent("zihuabu-document-edit",{detail:id}))
        if (typeof BroadcastChannel!=="undefined") {
          const channel=new BroadcastChannel("zihuabu-document:"+id)
          channel.postMessage(tabId)
          channel.close()
        }
      }
      window.dispatchEvent(new Event("zihuabu-stored"))
    },
    async copyBranches(boardId, ids) {
      const copy = await (await import("./copy-branches")).copyBranches(project, boardId, ids)
      project = copy.project
      notify()
      return copy.roots
    },
    async renameChild(parentId, nodeId, _previous, title, childId) {
      const child = project.documents.find((row) => row.id === childId && row.kind === "standard" && !row.deleted &&
        row.parent_document_id === parentId && row.parent_object_id === nodeId)
      if (!child || child.title === (heading(title)||blankTitle)) return
      await change((value) => ({
        ...value,
        documents: value.documents.map((row) => row.id === child.id && !row.deleted && row.parent_object_id === nodeId && row.parent_document_id === parentId
          ? { ...row, title: heading(title) || blankTitle } : row),
      }))
    },
    async createDescription(context, objectId, title) {
      let id = await uuidV5(context.whiteboardId, objectId)
      const existing = find(id)
      if (existing?.parent_document_id === context.whiteboardId && existing.parent_object_id === objectId) return { id }
      if (existing) id = crypto.randomUUID()
      return create({ id, type: "text", kind: "description", title: title.trim().slice(0, 200) || blankTitle, parent_document_id: context.whiteboardId, parent_object_id: objectId })
    },
    createChildPage: (context, objectId, title) => create({ type: "text", title: heading(title) || blankTitle, parent_document_id: context.whiteboardId, parent_object_id: objectId }),
    async createChildWhiteboard(context, objectId, title) {
      const parentId = context.whiteboardId
      const row: BrowserDocument = {
        id: crypto.randomUUID(), type: "whiteboard", kind: "standard",
        title: heading(title) || blankTitle,
        folder_id: null, parent_document_id: parentId, parent_object_id: objectId,
        position: Date.now(), icon: null, deleted: false,
      }
      let id = row.id
      try {
        await change(value => {
          const visible = visibleDocuments(value)
          if (!visible.some(doc => doc.id === parentId)) throw Error(nothingSaved)
          const existing = visible.filter(doc => doc.kind === "standard" && doc.type === "whiteboard" &&
            doc.parent_document_id === parentId && doc.parent_object_id === objectId).sort((a,b) => b.position - a.position)[0]
          if (existing) {
            id = existing.id
            return value
          }
          return { ...value, documents: [...value.documents, row] }
        })
        return { id }
      } catch { return { error: nothingSaved } }
    },
    async trashChildWhiteboard(parentId, objectId, childId) {
      const row=find(childId)
      if(row&&!await canDetach(row)) return {error:"The selected item is locked."}
      let affected: BrowserDocument | undefined
      try {
        await change(value => {
          affected = value.documents.find(doc => doc.id === childId && !doc.deleted &&
            doc.type === "whiteboard" && doc.kind === "standard" &&
            doc.parent_document_id === parentId && doc.parent_object_id === objectId)
          if (!affected) throw Error(nothingSaved)
          return { ...value, documents: value.documents.map(doc => doc.id === childId ? { ...doc, deleted: true, deletedAt: Date.now() } : doc) }
        })
        return { ok: true, documents: affected ? [affected] : [] }
      } catch { return { error: nothingSaved } }
    },
    createInside: (home, type) => create({ type, title: blankTitle, parent_document_id: home.documentId }),
    async trashHeld(whiteboardId, objectIds, removed) {
      const affected: BrowserDocument[] = []
      try {
        await change((value) => ({ ...value, documents: value.documents.map((doc) => {
          if (doc.deleted || doc.parent_document_id !== whiteboardId || !objectIds.includes(doc.parent_object_id ?? "")) return doc
          affected.push(doc)
          const recovery = removed?.find(o=>o.id===doc.parent_object_id)?.recovery
          return { ...doc, deleted: true, deletedAt: Date.now(), recovery: recovery?.node.docId === doc.id ? recovery : undefined }
        }) }))
        return { ok: true, documents: affected.map(({ id, title, parent_object_id }) => ({ id, title, parent_object_id })) }
      } catch { return { error: nothingSaved } }
    },
    async restoreChild(id) {
      try { await restore(id); return {ok:true} } catch { return {error:nothingSaved} }
    },
    async restoreHeld(ids) {
      try {
        await change((value) => ({ ...value, documents: value.documents.map((doc) => ids.includes(doc.id) ? { ...doc, deleted: false, recovery:undefined,deletedAt:undefined } : doc) }))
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
        const next = heading(title) || blankTitle
        project = await renameOwned(project.id,id,next)
        notify()
        if (row?.parent_document_id) {
          const board=row.parent_document_id
          window.dispatchEvent(new CustomEvent("zihuabu-document-edit",{detail:board}))
          if(typeof BroadcastChannel!=="undefined"){
            const channel=new BroadcastChannel("zihuabu-document:"+board)
            channel.postMessage(tabId)
            channel.close()
          }
        }
        window.dispatchEvent(new Event("zihuabu-stored"))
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
  async function restore(id:string) {
    project = await restoreDocument(project.id,id)
    notify()
    const parent=find(id)?.parent_document_id
    if(parent){
      window.dispatchEvent(new CustomEvent("zihuabu-document-edit",{detail:parent}))
      if(typeof BroadcastChannel!=="undefined"){
        const channel=new BroadcastChannel("zihuabu-document:"+parent)
        channel.postMessage(tabId)
        channel.close()
      }
    }
  }
  return { restore, store, subscribe, get: () => project, create, patch, change, reload, setBlankTitle: (title: string) => { blankTitle = title } }
}
