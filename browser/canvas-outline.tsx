import { MoreHorizontal, PanelTop, Square, StickyNote, Type } from "lucide-react"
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

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { branchClass, type DragControls } from "./outline-controls"

export type CardRow = {
  node:WbNode
  drag:ReturnType<DragControls["target"]>
  start:(event:React.DragEvent)=>void
  end:()=>void
}
function savedOrder(board:string):string[]{
  try {
    const ids=JSON.parse(localStorage.getItem("outline-order:"+board)??"[]")
    if(Array.isArray(ids))return ids.filter(id=>typeof id==="string")
  }catch{}
  return []
}


function outlineNodes(nodes: WbNode[],order:string[]) {
  const cards = nodes.filter(node => !node.ink && !node.concealed && !node.id.startsWith("pin:") && !boundaryIdentity(node.id))
  const byId = new Map(cards.map(node => [node.id, node]))
  const parent = (node: WbNode) => node.parentId ?? (node.topic === "@" ? undefined : node.topic)
  const children = new Map<string | undefined, WbNode[]>()
  const ranks = new Map<string,number>()
  const rank=new Map(order.map((id,i)=>[id,i]))
  // Stable sort keeps insertion order for cards without an explicit rank.
  cards.sort((a,b)=>(rank.get(a.id)??order.length)-(rank.get(b.id)??order.length))
  for (const node of cards) {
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
    ranks.set(node.id,list.length)
    list.push(node)
    children.set(key, list)
  }
  return { cards, children, ranks }
}

export function CanvasOutline({ board, active, held, store, focus, visit, renderDocument, report,drag,toggle,folded }: {
  drag:DragControls
  toggle:(id:string)=>ReactNode
  folded:string[]
  report: (board:string,count:number)=>void
  board: string
  active: boolean
  held: BrowserDocument[]
  store: DocumentStore
  focus?: string
  visit: (board: string, node: string) => void
  renderDocument: (document: BrowserDocument, extra?: ReactNode, card?:CardRow) => ReactNode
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
  const [options,setOptions]=useState("")
  const [order,setOrder]=useState(()=>savedOrder(board))
  const { cards, children, ranks } = useMemo(()=>outlineNodes(nodes,order),[nodes,order])
  function reorder(id:string,target:string,after:boolean){
    const ids=cards.map(node=>node.id).filter(key=>key!==id)
    if(!ids.includes(target)||!cards.some(n=>n.id===id))return
    ids.splice(ids.indexOf(target)+Number(after),0,id)
    setOrder(ids)
    try{localStorage.setItem("outline-order:"+board,JSON.stringify(ids))}catch{toast.error(t("Unable to save outline order."))}
  }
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
    // The new child may be committed before the debounced outline snapshot.
    // During that short gap use the live binding to avoid a duplicate row.
    const ref = active && provider?.loaded ? nodesMap(provider.doc).get(node.id)?.get("docId") : node.docId
    const doc = typeof ref==="string" ? heldById.get(ref) : undefined
    return doc?.parent_object_id === node.id ? [[node.id, doc] as const] : []
  }))
  const attachedIds = new Set([...attached.values()].map(doc => doc.id))
  function row(node: WbNode, parent?:string): ReactNode {
    const nested = children.get(node.id)
    const branchId=board+":"+node.id
    const branch = nested?.length ? <ul className={branchClass} hidden={folded.includes(branchId)}>{nested.map(n=>row(n,node.id))}</ul> : null
    const doc = attached.get(node.id)
    const info:CardRow={
      node,
      start:e=>drag.start(e,{board,node:node.id,parent}),
      end:drag.end,
      drag:drag.target({board,node:node.id,parent,child:doc?.type==="whiteboard"?doc.id:undefined,
        reorder:(id,after)=>reorder(id,node.id,after)})
    }
    if (doc) return renderDocument(doc, branch,info)
    const Icon = node.kind === "text" ? Type : node.kind === "group" ? PanelTop : node.note ? StickyNote : Square
    const title = node.title.trim().split("\n")[0] || t("Untitled")
    const edit=()=>{visit(board,node.id);setEditing(node.id)}
    const up=children.get(parent)??[]
    const index=ranks.get(node.id)??0
    return <li key={node.id} data-kind={node.note?"note":"card"} data-file={!!(node.attachments?.length||node.mediaPath)||undefined} data-branch={branch?branchId:undefined}>
      <div className="outline-row" {...info.drag} onContextMenu={e=>{if(!editing){e.preventDefault();setOptions(node.id)}}}>
      {branch?toggle(branchId):<span className="outline-toggle"/>}
      {editing===node.id ? <input autoFocus className="w-full rounded border border-cobalt px-2 py-1 text-sm" aria-label={t("Edit name")} maxLength={200} defaultValue={node.title.split("\n")[0]}
        onFocus={e=>e.currentTarget.select()}
        onKeyDown={e=>{
          e.stopPropagation()
          if(e.nativeEvent.isComposing || e.keyCode===229)return
          if(e.key==="Escape"){e.currentTarget.dataset.cancel="1";setEditing("")}
          if(e.key==="Enter")e.currentTarget.blur()
        }}
        onBlur={e=>{if(!e.currentTarget.dataset.cancel)rename(node,e.currentTarget.value)}}/> :
      <button type="button" className="outline-name" draggable onDragStart={info.start} onDragEnd={info.end} title={node.title || title}
        onDoubleClick={()=>setEditing(node.id)}
        onKeyDown={e=>{if(e.key==="F2"){e.preventDefault();e.stopPropagation();visit(board,node.id);setEditing(node.id)}}} aria-current={focus === node.id ? "location" : undefined}
        onClick={() => visit(board, node.id)}>
        <Icon size={15} /><span className="truncate">{title}</span>
      </button>}
      {editing!==node.id && (options!==node.id ?
        <button type="button" className="outline-action outline-more" aria-haspopup="menu" aria-label={t("Options for {0}",title)}
          onClick={()=>setOptions(node.id)}><MoreHorizontal size={16}/></button> :
        <DropdownMenu open onOpenChange={open=>{if(!open)setOptions("")}}>
        <DropdownMenuTrigger className="outline-action outline-more" aria-label={t("Options for {0}",title)}><MoreHorizontal size={16}/></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={()=>visit(board,node.id)}>{t("Locate card")}</DropdownMenuItem>
          <DropdownMenuItem onClick={edit}>{t("Edit name")}</DropdownMenuItem>
          <DropdownMenuItem disabled={!index} onClick={()=>reorder(node.id,up[index-1].id,false)}>{t("Move up in outline")}</DropdownMenuItem>
          <DropdownMenuItem disabled={index===up.length-1} onClick={()=>reorder(node.id,up[index+1].id,true)}>{t("Move down in outline")}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>)}
      </div>
      {branch}
    </li>
  }
  if (!cards.length && !held.length) return null
  return <ul className={branchClass}>
    {children.get(undefined)?.map(n=>row(n))}
    {held.filter(item => !attachedIds.has(item.id)).map(item => renderDocument(item))}
  </ul>
}
