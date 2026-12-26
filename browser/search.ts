import { applyUpdate, Doc, encodeStateAsUpdate, XmlElement, XmlText, type XmlFragment } from "yjs"

import { TEXT_FRAGMENT } from "@/lib/sync/text-fragment"
import { isLocked } from "@/lib/whiteboard/lock"
import { blockText } from "@/lib/whiteboard/content"
import { readLayers } from "@/lib/whiteboard/layers"
import {replaceNoteText} from "@/lib/whiteboard/note-doc"
import { canvasOptions, edgesMap, nodesMap, readNode } from "@/lib/whiteboard/schema"

import { get, listProjects, saveState, updateProject, type BrowserDocument } from "./database"
import { visibleDocuments } from "./workspace"

export type MatchOptions = { exactCase: boolean; whole: boolean }
type Field = "content" | "tags" | "title" | "description" | "label" | "layer" | "paragraph" | "document"
export type SearchHit = { project: string; document: string; path: string; field: Field; object: string; value: string; readOnly?: boolean }

function expression(needle: string, { exactCase, whole }: MatchOptions) {
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const token = "[\\p{L}\\p{N}_]"
  return new RegExp(whole ? `(?<!${token})${escaped}(?!${token})` : escaped, exactCase ? "gu" : "giu")
}

function textNodes(fragment: XmlFragment): XmlText[] {
  return fragment.toArray().flatMap((item) => item instanceof XmlText ? [item] : item instanceof XmlElement ? textNodes(item) : [])
}

function words(text: XmlText) {
  return text.toDelta().map(({ insert }: { insert: string | object }) => typeof insert === "string" ? insert : "\ufffc").join("")
}

function pathFor(row: BrowserDocument, byId: Map<string, BrowserDocument>) {
  const names = [row.title]
  const visited = new Set([row.id])
  for (let id = row.parent_document_id; id && !visited.has(id);) {
    visited.add(id)
    const parent = byId.get(id)
    if (!parent) break
    names.unshift(parent.title)
    id = parent.parent_document_id
  }
  return names.join(" / ")
}

async function open(id: string) {
  const state = await get<Uint8Array>("states", id)
  const doc = new Doc()
  if (state) applyUpdate(doc, state)
  return doc
}

export async function findInProjects(projectId: string | null, needle: string, options: MatchOptions, signal: AbortSignal) {
  if (!needle.trim()) return []
  const hits: SearchHit[] = []
  const matcher = expression(needle, options)
  const projects = projectId ? [await get<Awaited<ReturnType<typeof listProjects>>[number]>("projects", projectId)].filter((p) => p !== undefined) : await listProjects()
  for (const project of projects) {
    const rows = visibleDocuments(project)
    const byId = new Map(rows.map((row) => [row.id, row]))
    for (const row of rows) {
      signal.throwIfAborted()
      const path = `${project.name} / ${pathFor(row, byId)}`
      if (hits.length >= 1600) return hits
      const doc = await open(row.id)
      const locked = isLocked(doc)
      const fixedLayers = new Set(readLayers(doc).filter(layer=>layer.locked).map(layer=>layer.id))
      const add = (field: Field, object: string, value: unknown, fixed = false) => {
        if (hits.length < 1600 && typeof value === "string" && value.search(matcher) >= 0)
          hits.push({ project: project.id, document: row.id, field, object, value, path, readOnly: locked || fixed || field === "content" || field === "tags" })
      }
      add("document", "", row.title, !!row.parent_object_id)
      try {
        if (row.type === "whiteboard") {
          for (const [id, node] of nodesMap(doc)) {
            if (hits.length >= 1600) break
            const card = readNode(id,node)
            const fixed = !!card.note?.locked || fixedLayers.has(String(card.layer))
            add("title", id, card.title, fixed)
            const content = [card.block && blockText(card.block), ...(card.block?.fields ?? []), ...(card.attachments ?? []).map(a=>a.name), card.summary].filter(Boolean).join("\n")
            const at = content.search(matcher)
            if(at >= 0) add("content",id,content.slice(Math.max(0, at-32),at+needle.length+50))
            const tags=node.get("tags")
            if(Array.isArray(tags))add("tags",id,tags.join(" "))
            add("description", id, node.get("description"), fixed)
          }
          for (const [id, edge] of edgesMap(doc)) add("label", id, edge.get("label"),fixedLayers.has(String(edge.get("layer"))))
          for (const layer of readLayers(doc)) add("layer", layer.id, layer.title,layer.locked)
        } else textNodes(doc.getXmlFragment(TEXT_FRAGMENT)).forEach((node, i) => add("paragraph", String(i), words(node)))
      } finally { doc.destroy() }
      if (hits.length >= 1600) return hits
    }
  }
  return hits
}

type Patch = { hit: SearchHit; search: RegExp; first: boolean; replacement: string }
type Reversal = { hit: SearchHit; previous: string; next: string; edits?: { start: number; from: string; to: string }[] }

async function writeChanges(patches: Patch[], preceding?: Reversal[]) {
  const byDocument = new Map<string, Patch[]>()
  const changes: Reversal[] = []
  const titles = new Map<string, Map<string, Reversal>>()
  for (const patch of patches) {
    const list = byDocument.get(patch.hit.document) ?? []
    list.push(patch)
    byDocument.set(patch.hit.document, list)
  }
  for (const [id, batch] of byDocument) {
    const doc = await open(id)
    let dirty = false
    try {
      if (isLocked(doc)) continue
      const lockedLayers = new Set(readLayers(doc).filter(l=>l.locked).map(l=>l.id))
      doc.transact(() => {
        for (const { hit, search, first, replacement } of batch) {
          if (hit.readOnly || hit.field === "content" || hit.field === "tags" || (hit.field==="layer" && lockedLayers.has(hit.object))) continue
          const previous = preceding?.find((entry) => entry.hit === hit)
          if (preceding && !previous) continue
          const change = (input: unknown) => {
            if (typeof input !== "string" || input !== (previous?.next ?? hit.value)) return null
            const edits = previous?.edits?.map(({ start, from, to }) => ({ start, from: to, to: from }))
              ?? [...input.matchAll(search)].slice(0, first ? 1 : undefined).map((match) => ({ start: match.index, from: match[0], to: replacement }))
            let next = input
            for (const edit of edits.slice().reverse()) next = next.slice(0, edit.start) + edit.to + next.slice(edit.start + edit.from.length)
            if (next === input) return null
            let delta = 0
            const positions = edits.map((edit) => {
              const position = { ...edit, start: edit.start + delta }
              delta += edit.to.length - edit.from.length
              return position
            })
            changes.push({ hit, previous: input, next, edits: positions })
            return { next, edits }
          }
          if (hit.field === "paragraph") {
            const text = textNodes(doc.getXmlFragment(TEXT_FRAGMENT))[Number(hit.object)]
            const operation = text && change(words(text))
            if (!operation) continue
            const segments = text.toDelta() as { insert: string | object; attributes?: Record<string, unknown> }[]
            for (const edit of operation.edits.slice().reverse()) {
              let offset = 0
              const run = segments.find((segment) => {
                offset += typeof segment.insert === "string" ? segment.insert.length : 1
                return edit.start < offset
              })
              text.delete(edit.start, edit.from.length)
              if (edit.to) text.insert(edit.start, edit.to, run?.attributes)
            }
            dirty = true
          } else if (hit.field === "layer") {
            const layers = readLayers(doc)
            const layer = layers.find(({ id }) => id === hit.object)
            const operation = layer && change(layer.title)
            if (!operation) continue
            canvasOptions(doc).set("layers", layers.map((row) => row.id === hit.object ? { ...row, title: operation.next } : row))
            dirty = true
          } else if (hit.field === "document") {
            const operation = change(previous?.next ?? hit.value)
            if (operation) {
              const project = titles.get(hit.project) ?? new Map()
              project.set(hit.document, changes.at(-1)!)
              titles.set(hit.project, project)
            }
          } else {
            const object = hit.field === "label" ? edgesMap(doc).get(hit.object) : nodesMap(doc).get(hit.object)
            if(object && (lockedLayers.has(String(object.get("layer"))) || (object.get("note") as {locked?:boolean}|undefined)?.locked)) continue
            const operation = object && change(object.get(hit.field))
            if (!operation) continue
            if(hit.field==="title"&&object.get("note")){
              const note=readNode(hit.object,object)
              const result=note.note&&!note.note.locked&&replaceNoteText(note,operation.edits)
              if(!result||result.title!==operation.next){changes.pop();continue}
              object.set("richText",result.richText)
            }
            object.set(hit.field, operation.next)
            dirty = true
          }
        }
      })
      if (dirty) {
        await saveState(id, encodeStateAsUpdate(doc), batch[0].hit.project)
        window.dispatchEvent(new CustomEvent("zihuabu-document-edit", { detail: id }))
      }
    } finally { doc.destroy() }
  }
  for (const [project, renames] of titles) await updateProject(project, (value) => ({
    ...value, documents: value.documents.map((row) => {
      const change = renames.get(row.id)
      return change && row.title === change.previous ? { ...row, title: change.next.slice(0, 200) } : row
    }),
  }))
  return changes
}

export async function replaceHits(hits: SearchHit[], query: string, options: MatchOptions, replacement: string, first = false) {
  const patches = hits.map((hit) => ({ hit, search: expression(query, options), first, replacement }))
  const changes = await writeChanges(patches)
  return async () => { await writeChanges(patches, changes) }
}
