import { PanelTop, Square, StickyNote, Type } from "lucide-react"
import { useEffect, useMemo, useState, type ReactNode } from "react"

import { toast } from "sonner"
import { isLocked } from "@/lib/whiteboard/lock"
import { readLayers } from "@/lib/whiteboard/layers"
import { LOCAL_ORIGIN, nodesMap } from "@/lib/whiteboard/schema"
import { patchNodeAndTopics } from "@/lib/whiteboard/topics"
import { replaceNoteText } from "@/lib/whiteboard/note-doc"
import { readWhiteboard, type WhiteboardContents } from "@/lib/export/whiteboard"
import { useDocumentSync } from "@/lib/sync/use-document-sync"
import type { DocumentStore } from "@/lib/documents/store"
import { useTranslations } from "@/lib/i18n/client"
import { visibleInLayers } from "@/lib/whiteboard/layers"
import { boundaryIdentity } from "@/lib/whiteboard/nested"
import type { WbNode } from "@/lib/whiteboard/schema"
import type { BrowserDocument } from "./database"

const branchClass = "ml-2 border-l border-rule pl-1"

function outlineNodes(nodes: WbNode[]) {
  const cards = nodes.filter(node => !node.ink && !node.concealed && !node.id.startsWith("pin:") && !boundaryIdentity(node.id))
  const byId = new Map(cards.map(node => [node.id, node]))
  const parent = (node: WbNode) => node.parentId ?? (node.topic === "@" ? undefined : node.topic)
  const children = new Map<string | undefined, WbNode[]>()
  for (const node of cards.sort((a,b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id))) {
    const seen = new Set([node.id])
    let key = parent(node)
    // Imported data may have a dangling or cyclic parent. Leave those cards
    // reachable at the root of the outline.
    for (let next = key; next;) {
      const ancestor = byId.get(next)
      if (!ancestor || seen.has(next)) { key = undefined; break }
      seen.add(next)
      next = parent(ancestor)
    }
    const list = children.get(key) ?? []
    list.push(node)
    children.set(key, list)
  }
  return { cards, children }
}

export function CanvasOutline({ board, active, held, store, focus, visit, renderDocument, report }: {
  report: (board:string,count:number)=>void
  board: string
  active: boolean
  held: BrowserDocument[]
  store: DocumentStore
  focus?: string
  visit: (board: string, node: string) => void
  renderDocument: (document: BrowserDocument, extra?: ReactNode) => ReactNode
}) {
  const t = useTranslations()
  const provider = useDocumentSync(active ? board : null, false)
  const [nodes, setNodes] = useState<WbNode[]>([])
  useEffect(() => {
    let alive = true
    let revision = 0
    let timer: ReturnType<typeof setTimeout>
    const show = (result: WhiteboardContents | null) =>
      setNodes(result ? visibleInLayers(result.nodes, result.edges, result.layers ?? []).nodes : [])
    const refresh = () => {
      if (active) {
        if (provider?.loaded) show(readWhiteboard(provider.doc))
        return
      }
      const issued = ++revision
      void store.readWhiteboard?.(board).then(result => {
        if (alive && issued === revision) show(result)
      }).catch(() => {})
    }
    const schedule = () => {
      clearTimeout(timer)
      timer = setTimeout(refresh, 70)
    }
    if (active) {
      if (!provider) return
      refresh()
      const unsubscribe = provider.subscribe(schedule)
      provider.doc.on("update", schedule)
      return () => {
        unsubscribe()
        provider.doc.off("update", schedule)
        clearTimeout(timer)
      }
    }
    function onSaved(event: Event) {
      if ((event as CustomEvent<string>).detail === board) schedule()
    }
    refresh()
    window.addEventListener("text-preview", onSaved)
    window.addEventListener("zihuabu-document-edit", onSaved)
    return () => {
      alive = false
      clearTimeout(timer)
      window.removeEventListener("text-preview", onSaved)
      window.removeEventListener("zihuabu-document-edit", onSaved)
    }
  }, [active, board, provider, store])

  const [editing,setEditing]=useState("")
  const { cards, children } = useMemo(()=>outlineNodes(nodes),[nodes])
  const total=cards.length
  useEffect(()=>report(board,total),[report,board,total])
  function rename(node:WbNode, value:string){
    setEditing("")
    const first=value.trim()
    if(!first || first===node.title.split("\n")[0])return
    const doc=provider?.doc
    const current=doc && nodesMap(doc).get(node.id)
    if(!doc || !current || current.get("title")!==node.title || isLocked(doc) || node.note?.locked ||
      readLayers(doc).some(layer=>layer.locked && layer.id===node.layer)){
      toast.error(t("Unable to rename. Check the lock or reload the canvas."))
      return
    }
    const title=[first,...node.title.split("\n").slice(1)].join("\n")
    const patch=node.note ? replaceNoteText(node,[{start:0,from:node.title.split("\n")[0],to:first}]) : {title}
    if(patch)doc.transact(()=>patchNodeAndTopics(doc,node.id,patch),LOCAL_ORIGIN)
    else toast.error(t("Unable to rename. Check the lock or reload the canvas."))
  }
  const heldById = new Map(held.map(doc => [doc.id, doc]))
  const attached = new Map(cards.flatMap(node => {
    const doc = node.docId ? heldById.get(node.docId) : undefined
    return doc?.parent_object_id === node.id ? [[node.id, doc] as const] : []
  }))
  const attachedIds = new Set([...attached.values()].map(doc => doc.id))
  function row(node: WbNode): ReactNode {
    const nested = children.get(node.id)
    const branch = nested?.length ? <ul className={branchClass}>{nested.map(row)}</ul> : null
    const doc = attached.get(node.id)
    if (doc) return renderDocument(doc, branch)
    const Icon = node.kind === "text" ? Type : node.kind === "group" ? PanelTop : node.note ? StickyNote : Square
    const title = node.title.trim().split("\n")[0] || t("Untitled")
    return <li key={node.id}>
      {editing===node.id ? <input autoFocus className="w-full rounded border border-cobalt px-2 py-1 text-sm" aria-label={t("Edit name")} maxLength={200} defaultValue={node.title.split("\n")[0]}
        onFocus={e=>e.currentTarget.select()}
        onKeyDown={e=>{
          e.stopPropagation()
          if(e.nativeEvent.isComposing || e.keyCode===229)return
          if(e.key==="Escape"){e.currentTarget.dataset.cancel="1";setEditing("")}
          if(e.key==="Enter")e.currentTarget.blur()
        }}
        onBlur={e=>{if(!e.currentTarget.dataset.cancel)rename(node,e.currentTarget.value)}}/> :
      <button type="button" title={node.title || title}
        onDoubleClick={()=>setEditing(node.id)}
        onKeyDown={e=>{if(e.key==="F2"){e.preventDefault();e.stopPropagation();visit(board,node.id);setEditing(node.id)}}} aria-current={focus === node.id ? "location" : undefined}
        className="flex w-full min-w-0 items-center gap-1.5 rounded px-2 py-1.5 text-left text-sm hover:bg-paper aria-[current=location]:bg-cobalt/10 aria-[current=location]:text-cobalt"
        onClick={() => visit(board, node.id)}>
        <Icon className="size-3.5 shrink-0 text-graphite" /><span className="truncate">{title}</span>
      </button>}
      {branch}
    </li>
  }
  if (!cards.length && !held.length) return null
  return <ul className={branchClass}>
    {children.get(undefined)?.map(row)}
    {held.filter(item => !attachedIds.has(item.id)).map(item => renderDocument(item))}
  </ul>
}
