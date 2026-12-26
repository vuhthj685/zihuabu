import { useEffect, useRef, useState, type DragEvent } from "react"
import { ChevronRight, ListFilter, ChevronsDownUp } from "lucide-react"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { useTranslations } from "@/lib/i18n/client"
import { freeSpot } from "@/lib/whiteboard/content"
import type { DocumentStore } from "@/lib/documents/store"
import type { BrowserProject } from "./database"
import { savedProject } from "./workspace"

export const branchClass = "outline-branch"
export type CardDrag = { board:string; node:string; parent?:string }
type Target = { board:string; node?:string; parent?:string; child?:string; reorder?:(id:string,after:boolean)=>void }
export type DragControls = ReturnType<typeof useOutlineDrag>

export function useOutlineDrag(project:BrowserProject, store:DocumentStore, onError:(reason:string)=>void, reveal:(id:string)=>void) {
  const t=useTranslations()
  const current=useRef<CardDrag|null>(null)
  function start(event:DragEvent, source:CardDrag) {
    current.current=source
    event.dataTransfer.setData("application/x-outline-card",source.node)
    event.dataTransfer.effectAllowed="move"
  }
  async function move(source:CardDrag, to:string){
    if(source.parent)throw Error("Move groups and topics on the canvas.")
    if(source.board===to || !store.readWhiteboard || !store.transfer) return
    const rows=(await savedProject(project.id)).documents.filter(d=>!d.deleted && d.type==="whiteboard")
    const destination=rows.find(d=>d.id===to)
    const origin=rows.find(d=>d.id===source.board)
    const into=destination?.parent_document_id===source.board
    const child=into?destination:origin
    const frame=child?.parent_object_id
    if(!destination || !origin || !child || !frame || (!into && origin.parent_document_id!==to) || source.node===frame)
      throw Error("Move one level at a time.")
    const [from,target]=await Promise.all([store.readWhiteboard(source.board),store.readWhiteboard(to)])
    const node=from?.nodes.find(n=>n.id===source.node)
    if(!node || !target || node.note?.locked || node.parentId || node.topic || from?.nodes.some(n=>n.parentId===node.id || n.topic===node.id))
      throw Error("Move groups and topics on the canvas.")
    if(into && from?.edges.some(edge=>(edge.source===node.id&&edge.target===frame)||(edge.target===node.id&&edge.source===frame)))
      throw Error("A card connected directly to the destination cannot be moved inside it.")
    const width=node.width??160, height=node.height??64
    const spot=freeSpot({x:width/2,y:height/2},width,height,target.nodes.map(n=>({...n,width:n.width??160,height:n.height??64})))
    if(!window.confirm(t("Move “{0}” into “{1}”? This changes its canvas and adjusts connected lines.",node.title.split("\n")[0],destination.title)))return
    await store.transfer({parent:into?source.board:to,child:child.id,frame,into,
      positions:new Map([[source.node,{x:spot.x-width/2,y:spot.y-height/2}]])})
    reveal(to)
  }
  function target(item:Target) {
    function intent(event:DragEvent<HTMLElement>){
      const from=current.current
      if(!from || from.node===item.node && from.board===item.board)return
      const box=event.currentTarget.getBoundingClientRect()
      const fraction=(event.clientY-box.top)/box.height
      if(item.child && fraction>.25 && fraction<.75 && item.child!==from.board)return "inside"
      if(from.board===item.board && from.parent===item.parent && item.reorder)return fraction<.5?"before":"after"
      if(!item.node && item.board!==from.board)return "inside"
    }
    return {
      onDragOver(event:DragEvent<HTMLElement>){
        const action=intent(event)
        if(!action)return
        event.stopPropagation()
        event.preventDefault()
        event.currentTarget.dataset.drop=action
      },
      onDragLeave(event:DragEvent<HTMLElement>){delete event.currentTarget.dataset.drop},
      onDrop(event:DragEvent<HTMLElement>){
        delete event.currentTarget.dataset.drop
        const from=current.current, action=intent(event)
        if(!from)return
        current.current=null
        event.preventDefault()
        event.stopPropagation()
        if(action==="inside")void move(from,item.child??item.board).catch(e=>onError(e.message))
        else if(action)item.reorder?.(from.node,action==="after")
      }
    }
  }
  return {start,target,end:()=>{current.current=null}}
}

const filters=["All items","Child canvases","Cards only","Sticky notes","Attachments"] as const
export function OutlineOptions({filter,choose,expand}:{filter:number;choose:(index:number)=>void;expand:(level:number)=>void}){
  const t=useTranslations()
  return <>
    <DropdownMenu>
      <DropdownMenuTrigger className="outline-action ml-auto" aria-label={t("Filter outline")} title={t("Filter outline")} data-filtering={filter>0 || undefined}><ListFilter size={16}/></DropdownMenuTrigger>
      <DropdownMenuContent align="start">{filters.map((label,i)=><DropdownMenuItem key={label} onClick={()=>choose(i)}>{t(label)}{i===filter&&" ✓"}</DropdownMenuItem>)}</DropdownMenuContent>
    </DropdownMenu>
    <DropdownMenu>
      <DropdownMenuTrigger className="outline-action" title={t("Outline levels")} aria-label={t("Outline levels")}><ChevronsDownUp size={16}/></DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {["Expand all","Show first level","Show two levels","Show three levels","Expand current branch"].map((label,i)=>
          <DropdownMenuItem key={label} onClick={()=>expand(i)}>{t(label)}</DropdownMenuItem>)}
      </DropdownMenuContent>
    </DropdownMenu>
  </>
}

export function RowToggle({id,open,toggle,label}:{id:string;open:boolean;toggle:(id:string)=>void;label:string}){
  return <button className="outline-toggle" aria-label={label} aria-expanded={open}
    onClick={()=>toggle(id)}><ChevronRight size={14}/></button>
}

export function useDirectoryWidth(){
  const [width,setWidth]=useState(()=>{
    try{const w=Number(localStorage.getItem("outline-width"));if(w>=200 && w<=480)return w}catch{}
    return 260
  })
  useEffect(()=>{try{localStorage.setItem("outline-width",String(width))}catch{}},[width])
  const t=useTranslations()
  const resize=(w:number)=>setWidth(Math.max(200,Math.min(Math.round(w),480)))
  const handle=<div role="separator" aria-orientation="vertical" tabIndex={0} aria-label={t("Resize directory")}
    aria-valuenow={width} aria-valuemin={200} aria-valuemax={480} className="outline-resize hidden sm:block"
    onDoubleClick={()=>resize(260)}
    onKeyDown={e=>{if(e.key==="ArrowLeft"||e.key==="ArrowRight"){e.preventDefault();e.stopPropagation();resize(width+(e.key==="ArrowLeft"?-16:16))}}}
    onPointerDown={e=>{e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId)}}
    onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))resize(e.clientX-e.currentTarget.parentElement!.getBoundingClientRect().left)}}/>
  return {width,handle}
}
