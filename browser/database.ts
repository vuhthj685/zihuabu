import { mergeUpdates } from "yjs"

import type { ItemIcon } from "@/lib/item-icon"
import type { PortableRows } from "@/lib/export/portable"

export type BrowserDocument = Omit<PortableRows["documents"][number], "icon"> & { icon: ItemIcon | null; deleted: boolean }
export type BrowserFolder = PortableRows["folders"][number] & { deleted: boolean }
export type BrowserProject = { id: string; name: string; icon: ItemIcon | null; created?: number; modified?: number; template?: boolean; folders: BrowserFolder[]; documents: BrowserDocument[] }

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

export async function listProjects() {
  return result<BrowserProject[]>((await open()).transaction("projects").objectStore("projects").getAll())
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
  transaction.objectStore("projects").delete(project.id)
  for (const document of project.documents) transaction.objectStore("states").delete(document.id)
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
