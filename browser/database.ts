import { applyUpdate,Doc,encodeStateAsUpdate,mergeUpdates } from "yjs"
import { transferObjects, type TransferRequest } from "@/lib/whiteboard/transfer"
import {replaceNoteText} from "@/lib/whiteboard/note-doc"
import {readLayers} from "@/lib/whiteboard/layers"
import {isLocked} from "@/lib/whiteboard/lock"
import { nodesMap,edgesMap,toYMap,readNode } from "@/lib/whiteboard/schema"
import { mediaPath,parseMediaPath } from "@/lib/whiteboard/media"

import type { ItemIcon } from "@/lib/item-icon"
import type { PortableRows } from "@/lib/export/portable"

export type BrowserDocument = Omit<PortableRows["documents"][number], "icon"> & { icon: ItemIcon | null; deleted: boolean; deletedAt?: number; recovery?: import("@/lib/whiteboard/use-whiteboard").RecoveryCard }
export type BrowserFolder = PortableRows["folders"][number] & { deleted: boolean }
export type BrowserProject = { id: string; name: string; icon: ItemIcon | null; created?: number; modified?: number; template?: boolean; favorite?: boolean; trashed?: boolean; folders: BrowserFolder[]; documents: BrowserDocument[] }

let opening: Promise<IDBDatabase> | undefined
const stores = ["projects", "states", "files"] as const
type Store = typeof stores[number]

function open() {
  if (!opening) {
    opening = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("zihuabu-browser", 1)
      request.onupgradeneeded = () => stores.forEach((name) => request.result.createObjectStore(name))
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    }).catch((error) => { opening = undefined; throw error })
  }
  return opening
}

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function committed(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error ?? new Error("Storage transaction stopped."))
  })
}

export async function get<T>(name: Store, key: string) {
  return result<T | undefined>((await open()).transaction(name).objectStore(name).get(key))
}

export async function listProjects(includeTrash=false) {
  const all=await result<BrowserProject[]>((await open()).transaction("projects").objectStore("projects").getAll())
  return includeTrash ? all : all.filter(item=>!item.trashed)
}

export function markProject(id:string,patch:Pick<BrowserProject,"favorite"|"trashed">) {
  return update<BrowserProject>("projects",id,old=>{
    if (!old) throw Error("Project not found")
    return {...old,...patch}
  })
}

export async function put(name: Store, key: string, value: unknown) {
  const transaction = (await open()).transaction(name, "readwrite")
  transaction.objectStore(name).put(value, key)
  await committed(transaction)
}

type StoredFile = { bytes: ArrayBuffer; type: string }

// Keep raw bytes in the transaction. In some WebKit sessions IndexedDB
// cannot clone a File tied to the system's temporary file picker.
export async function readFile(path: string) {
  const file = await get<StoredFile | Blob>("files", path)
  return file instanceof Blob ? file : file && new Blob([file.bytes], { type: file.type })
}

export async function saveFile(path: string, file: Blob) {
  await put("files", path, { bytes: await file.arrayBuffer(), type: file.type } satisfies StoredFile)
}

// Read and write under the same IndexedDB lock, so two tabs editing the
// same project cannot overwrite each other's changes to the index or Yjs.
async function update<T>(name: Store, key: string, change: (previous: T | undefined) => T) {
  const transaction = (await open()).transaction(name, "readwrite")
  const store = transaction.objectStore(name)
  const read = store.get(key)
  let next: T
  let failure: unknown
  read.onsuccess = () => {
    try { next = change(read.result); store.put(next, key) }
    catch (error) { failure = error; transaction.abort() }
  }
  await committed(transaction).catch((error) => { throw failure ?? error })
  return next!
}

export const updateProject = (id: string, change: (project: BrowserProject) => BrowserProject) =>
  update<BrowserProject>("projects", id, (project) => {
    if (!project) throw new Error("This project is no longer available.")
    return { ...change(project), modified: Date.now() }
  })

// Rename only the owning card. A reference to the same document may have its own caption.
export async function renameOwned(projectId:string, id:string, title:string) {
  const tx = (await open()).transaction(["projects","states"],"readwrite")
  const projects=tx.objectStore("projects"), states=tx.objectStore("states")
  const read=projects.get(projectId)
  let saved!:BrowserProject
  read.onsuccess=()=>{
    const project=read.result as BrowserProject | undefined
    const row=project?.documents.find(item=>item.id===id && !item.deleted)
    if(!project || !row){tx.abort();return}
    row.title=title
    project.modified=Date.now()
    saved=project
    projects.put(project,projectId)
    const board=row.parent_document_id, card=row.parent_object_id
    if(!board || !card)return
    const load=states.get(board)
    load.onsuccess=()=>{
      if(!load.result)return
      const doc=new Doc()
      try{
        applyUpdate(doc,load.result)
        const node=nodesMap(doc).get(card)
        if(node?.get("docId")===id){
          if(isLocked(doc)||readLayers(doc).some(layer=>layer.locked&&node.get("layer")===layer.id)){tx.abort();return}
          if(node.get("note")){
            const note=readNode(card,node)
            if(!note.note||note.note.locked){tx.abort();return}
            const first=note.title.split("\n")[0],start=first.startsWith("☑ ")?2:0
            const result=replaceNoteText(note,[{start,from:first.slice(start),to:title}])
            if(!result)return
            node.set("richText",result.richText)
            node.set("title",result.title)
          }else{
            // Re-read the body inside this transaction, never from a stale row.
            const previous = String(node.get("title") ?? "")
            const newline = previous.search(/[\r\n]/)
            node.set("title",title + (newline < 0 ? "" : previous.slice(newline)))
          }
          states.put(encodeStateAsUpdate(doc),board)
        }
      }catch{tx.abort()}finally{doc.destroy()}
    }
  }
  await committed(tx)
  return saved
}

export async function saveState(id: string, value: Uint8Array, projectId?: string) {
  if (!projectId) return update<Uint8Array>("states", id, (previous) => previous ? mergeUpdates([previous, value]) : value)
  const transaction = (await open()).transaction(["states", "projects"], "readwrite")
  const projects = transaction.objectStore("projects")
  const states = transaction.objectStore("states")
  const current = projects.get(projectId)
  current.onsuccess = () => {
    const project = current.result as BrowserProject | undefined
    if (!project?.documents.some((document) => document.id === id)) { transaction.abort(); return }
    const previous = states.get(id)
    previous.onsuccess = () => states.put(previous.result ? mergeUpdates([previous.result, value]) : value, id)
    projects.put({ ...project, modified: Date.now() }, projectId)
  }
  await committed(transaction)
}

export async function addProject(project: BrowserProject, states: Map<string, Uint8Array>, files: Map<string, StoredFile>) {
  const transaction = (await open()).transaction([...stores], "readwrite")
  project.created ??= Date.now()
  project.modified ??= project.created
  transaction.objectStore("projects").add(project, project.id)
  for (const [key, value] of states) transaction.objectStore("states").add(value, key)
  for (const [key, value] of files) transaction.objectStore("files").add(value, key)
  await committed(transaction)
}

export async function filesUnder(prefix: string) {
  const transaction = (await open()).transaction("files")
  const store = transaction.objectStore("files")
  const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`)
  const keys = await result(store.getAllKeys(range))
  return keys.map(String)
}

export async function addBranch(projectId: string, parentId: string, rows: BrowserDocument[], states: Map<string, Uint8Array>, assets: Map<string, StoredFile>) {
  const transaction = (await open()).transaction([...stores], "readwrite")
  const projects = transaction.objectStore("projects")
  const reading = projects.get(projectId)
  let updated: BrowserProject | undefined
  reading.onsuccess = () => {
    const project = reading.result as BrowserProject | undefined
    if (!project || !project.documents.some((row) => row.id === parentId && !row.deleted)) {
      transaction.abort()
      return
    }
    updated = { ...project, modified: Date.now(), documents: [...project.documents, ...rows] }
    projects.put(updated, projectId)
    for (const [key, value] of states) transaction.objectStore("states").add(value, key)
    for (const [key, value] of assets) transaction.objectStore("files").add(value, key)
  }
  await committed(transaction)
  return updated!
}

export async function deleteProject(project: BrowserProject) {
  const transaction = (await open()).transaction([...stores], "readwrite")
  const projects = transaction.objectStore("projects")
  const read = projects.get(project.id)
  read.onsuccess = () => {
    // A stale trash list must never delete a project restored in a second tab.
    const current = read.result as BrowserProject | undefined
    if (!current?.trashed) { transaction.abort(); return }
    projects.delete(current.id)
    for (const document of current.documents) transaction.objectStore("states").delete(document.id)
  }
  const files = transaction.objectStore("files")
  const prefix = `${orgId}/${project.id}/`
  const cursor = files.openKeyCursor(IDBKeyRange.bound(prefix, `${prefix}\uffff`))
  cursor.onsuccess = () => {
    if (!cursor.result) return
    files.delete(cursor.result.primaryKey)
    cursor.result.continue()
  }
  await committed(transaction)
}

// Storage paths retain the valid UUID shape of the project ZIP format.
export const orgId = "ed8d8c71-5941-4eec-9dfc-5ac715d51a00"

export async function transferBoardItems(projectId: string, request: TransferRequest) {
  const childId = request.child ?? crypto.randomUUID()
  const parentId = request.parent
  if (childId === parentId) throw Error("Invalid target")
  const tx = (await open()).transaction([...stores], "readwrite")
  const states = tx.objectStore("states"),
    projects = tx.objectStore("projects"),
    files = tx.objectStore("files")
  const projectRow = projects.get(projectId),
    upper = states.get(parentId),
    lower = states.get(childId)
  let next: BrowserProject
  lower.onsuccess = () => {
    const parent = new Doc(),
      child = new Doc()
    try {
      const project = projectRow.result as BrowserProject
      if (!project || project.trashed || !project.documents.some((d) => d.id === parentId && !d.deleted)) throw Error()
      if (upper.result) applyUpdate(parent, upper.result)
      if (lower.result) applyUpdate(child, lower.result)
      const rows = project.documents.slice()
      if (request.create && request.into && !request.child) {
        const { title, x, y } = request.create
        if (nodesMap(parent).has(request.frame)) throw Error()
        nodesMap(parent).set(
          request.frame,
          toYMap({
            title,
            kind: "plain",
            width: 180,
            height: 64,
            x,
            y,
            docId: childId,
            docType: "whiteboard",
            expanded: true,
            openMode: "navigate",
          })
        )
        rows.push({
          id: childId,
          title,
          kind: "standard",
          type: "whiteboard",
          folder_id: null,
          parent_document_id: parentId,
          parent_object_id: request.frame,
          position: Date.now(),
          icon: null,
          deleted: false,
        })
      }
      const row = rows.find((item) => item.id === childId && !item.deleted)
      if (
        !row ||
        row.parent_document_id !== parentId ||
        row.parent_object_id !== request.frame ||
        nodesMap(parent).get(request.frame)?.get("docId") !== childId
      )
        throw Error()
      const from = request.into ? parentId : childId,
        to = request.into ? childId : parentId
      const copied = new Map<string, string>()
      const moved = transferObjects(parent, child, request, (path) => {
        if (!parseMediaPath(path) || !path.startsWith(orgId + "/" + projectId + "/")) throw Error()
        if (copied.has(path)) return copied.get(path)!
        const dest = mediaPath({ orgId, projectId, documentId: to }, crypto.randomUUID(), path.split(".").pop()!)
        const original = files.get(path)
        original.onsuccess = () => {
          if (!original.result) tx.abort()
          else files.add(original.result, dest)
        }
        copied.set(path, dest)
        return dest
      })
      next = {
        ...project,
        modified: Date.now(),
        documents: rows.map((d) =>
          d.parent_document_id === from && d.parent_object_id && moved.has(d.parent_object_id) ? { ...d, parent_document_id: to } : d
        ),
      }
      states.put(encodeStateAsUpdate(parent), parentId)
      states.put(encodeStateAsUpdate(child), childId)
      projects.put(next, projectId)
    } catch {
      tx.abort()
    } finally {
      parent.destroy()
      child.destroy()
    }
  }
  await committed(tx)
  return { project: next!, childId }
}

// Restore the index and the card together. Never overwrite a later link
// or recreate an edge whose other endpoint has since been removed.
export async function restoreDocument(projectId:string,id:string) {
  const tx=(await open()).transaction(["projects","states"],"readwrite")
  const projects=tx.objectStore("projects"),states=tx.objectStore("states")
  const request=projects.get(projectId)
  let saved!:BrowserProject
  request.onsuccess=()=>{
    const project=request.result as BrowserProject|undefined
    const row=project?.documents.find(item=>item.id===id)
    if(!project||!row||project.trashed){tx.abort();return}
    saved=project
    if(!row.deleted)return
    const board=row.parent_document_id, card=row.parent_object_id
    const finish=()=>{
      row.deleted=false
      delete row.recovery
      delete row.deletedAt
      project.modified=Date.now()
      projects.put(project,projectId)
    }
    if(!board||!card){finish();return}
    const load=states.get(board)
    load.onsuccess=()=>{
      const doc=new Doc()
      try{
        if(load.result)applyUpdate(doc,load.result)
        const nodes=nodesMap(doc),edges=edgesMap(doc)
        const current=nodes.get(card)
        if(current && current.get("docId")!==id) row.parent_object_id=null
        else if(!current && row.recovery && row.recovery.node.docId===id){
          const {node,edges:links}=row.recovery
          if(isLocked(doc)||readLayers(doc).some(layer=>layer.locked&&node.layer===layer.id)){tx.abort();return}
          if(node.parentId && !nodes.has(String(node.parentId))) delete node.parentId
          nodes.set(card,toYMap(node))
          for(const [key,edge] of links){
            if(!edges.has(key)&&nodes.has(String(edge.source))&&nodes.has(String(edge.target)))
              edges.set(key,toYMap(edge))
          }
          states.put(encodeStateAsUpdate(doc),board)
        }else if(!current && row.kind==="standard" && !edges.has(card))row.parent_object_id=null
        finish()
      }catch{tx.abort()}finally{doc.destroy()}
    }
  }
  await committed(tx)
  return saved
}
