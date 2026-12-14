"use client"

import { useViewport, useReactFlow, type NodeProps } from "@xyflow/react"
import { Eraser, Lasso, Pencil, Lock, LockOpen, ArrowUp, ArrowDown, Eye, EyeOff, Layers3, Merge, Plus, Trash2 } from "lucide-react"
import { useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { useTranslations } from "@/lib/i18n/client"
import { baseLayer, type Layer } from "@/lib/whiteboard/layers"
import { SHAPE_LABELS, shapeGeometry, type NodeShape } from "@/lib/whiteboard/shapes"
import { COLORS, DEFAULT_SIZE, type NodeKind, type ColorKey } from "@/lib/whiteboard/schema"
import type { FlowEdge, FlowNode } from "@/lib/whiteboard/use-whiteboard"

type Point = { x: number; y: number }

export function InkNode({ data, selected }: NodeProps<FlowNode>) {
  const { ink, color, penWidth } = data.wb
  return <svg className={`overflow-visible ${selected ? "outline-1 outline-dashed outline-cobalt" : ""}`} width={data.wb.width ?? 20} height={data.wb.height ?? 20}
    data-ink-node="" aria-hidden>
    <polyline data-ink-hit="" points={ink?.join(" ")} fill="none" stroke="transparent" strokeWidth={14}
      strokeLinecap="round" vectorEffect="non-scaling-stroke" pointerEvents="none"/>
    <polyline points={ink?.join(" ")} fill="none" stroke={data.wb.strokeHex ?? (color === "default" ? "var(--ink)" : COLORS[color].stroke)}
      strokeWidth={penWidth ?? 3} strokeLinecap="round" strokeLinejoin="round" />
  </svg>
}

// The preview and the committed shape use the same geometry. The click
// threshold is in screen pixels so zoom never changes the gesture.
function placement(start: Point, end: Point, kind: NodeKind, zoom:number) {
  const dx=end.x-start.x,dy=end.y-start.y
  const click=Math.hypot(dx,dy)<5
  const defaults=DEFAULT_SIZE[kind]
  const width=click?(defaults.width??160):Math.max(kind==="plain"?48:100,Math.min(2400,Math.abs(dx)/zoom))
  const height=kind==="text"?40:click?(defaults.height??64):Math.max(40,Math.min(2400,Math.abs(dy)/zoom))
  const x=start.x-(click?width*zoom/2:dx<0?width*zoom:0)
  const y=start.y-(click?height*zoom/2:dy<0?height*zoom:0)
  return {x,y,width,height}
}

export function DrawingSurface({ mode, color, width, add, draw, erase, lasso,kind,shape,openRing }: {
  mode: "pen" | "eraser" | "lasso" | "shape"; color: ColorKey; width: number;
  kind:NodeKind|null;shape:NodeShape;openRing?:(at:Point)=>void
  add: (points: Point[], color: ColorKey, width: number) => void
  draw: (center:Point,width:number,height:number) => void
  erase: (ids: string[]) => void; lasso: (points: Point[]) => void
}) {
  const translate = useTranslations()
  const flow = useReactFlow<FlowNode, FlowEdge>()
  const {zoom}=useViewport()
  const pointer = useRef<number | null>(null)
  const points = useRef<Point[]>([])
  const erased = useRef(new Set<string>())
  const [preview, setPreview] = useState("")
  const [spot,move]=useState<Point|null>(null)
  const [origin,start]=useState<Point|null>(null)
  const stroke=color==="default"?"var(--ink)":COLORS[color].stroke
  const box=kind && spot?placement(origin??spot,spot,kind,zoom):null
  const label=translate(mode==="eraser"?"Eraser":mode==="lasso"?"Lasso":mode==="pen"?"Pen":kind==="text"?"Text":SHAPE_LABELS[shape])
  const Marker=mode==="pen"?Pencil:mode==="eraser"?Eraser:Lasso
  const key=kind==="text"?"text":kind?shape:mode
  function point(e:React.PointerEvent<SVGSVGElement>){
    const rect=e.currentTarget.getBoundingClientRect()
    return {x:e.clientX-rect.left,y:e.clientY-rect.top}
  }
  function sample(event: React.PointerEvent<SVGSVGElement>) {
    const at=point(event)
    move(at)
    if(pointer.current!==event.pointerId||mode==="shape")return
    if (mode === "eraser") {
      const prev=points.current.at(-1)??at
      const steps=Math.min(120,Math.max(1,Math.ceil(Math.hypot(at.x-prev.x,at.y-prev.y)/6)))
      points.current=[at]
      for(let i=1;i<=steps;i++){
        const hit=document.elementsFromPoint(event.clientX+(prev.x-at.x)*(1-i/steps),event.clientY+(prev.y-at.y)*(1-i/steps))
          .find(element=>element.matches("[data-ink-node] polyline"))
        const id=hit?.closest<HTMLElement>(".react-flow__node-wb-ink")?.dataset.id
        if(id && flow.getNode(id)?.selectable!==false)erased.current.add(id)
      }
      return
    }
    if (points.current.length>=6000)return
    const old=points.current.at(-1)
    if(old && Math.hypot(at.x-old.x,at.y-old.y)<1.5)return
    points.current.push(at)
    setPreview(oldPath=>oldPath+" "+at.x+","+at.y)
  }
  function cancel(){
    pointer.current=null;setPreview("");start(null);move(null)
    points.current=[];erased.current.clear()
  }
  return (
    <svg className="absolute inset-0 z-10 size-full touch-none cursor-crosshair"
      aria-label={label} data-drawing={key}
      onContextMenu={event=>{if(openRing){event.preventDefault();cancel();openRing({x:event.clientX,y:event.clientY})}}}
      onPointerEnter={e=>{if(e.pointerType!=="touch"&&pointer.current===null)move(point(e))}}
      onPointerLeave={()=>{if(pointer.current===null)move(null)}}
      onPointerDown={event=>{
        if(event.button!==0||pointer.current!==null||!event.isPrimary)return
        event.currentTarget.setPointerCapture(event.pointerId)
        pointer.current=event.pointerId
        start(point(event));sample(event)
      }}
      onPointerMove={event=>{if(pointer.current===null||pointer.current===event.pointerId)sample(event)}}
      onPointerCancel={cancel}
      onLostPointerCapture={e=>{if(pointer.current===e.pointerId)cancel()}}
      onPointerUp={event=>{
        if(pointer.current!==event.pointerId)return
        sample(event)
        const rect=event.currentTarget.getBoundingClientRect()
        const toCanvas=(p:Point)=>flow.screenToFlowPosition({x:p.x+rect.left,y:p.y+rect.top},{snapToGrid:false})
        if (mode==="eraser")erase([...erased.current])
        else if(mode==="pen"&&points.current.length===1){
          const p=toCanvas(points.current[0])
          add([p,{x:p.x+.01,y:p.y}],color,width)
        }
        else if(kind && origin){
          const {x,y,width:w,height:h}=placement(origin,point(event),kind,zoom)
          draw(toCanvas({x:x+w*zoom/2,y:y+h*zoom/2}),w,h)
        }else if(points.current.length>=(mode==="lasso"?3:2)){
          const path=points.current.map(toCanvas)
          if(mode==="lasso")lasso(path)
          else add(path,color,width)
        }
        cancel()
        if(event.pointerType!=="touch")move(point(event))
      }}>
      <g pointerEvents="none" aria-hidden>
        {box && <g transform={"translate("+box.x+" "+box.y+") scale("+zoom+")"} data-tool-preview={key}>
          <path d={shapeGeometry(shape,{x:0,y:0,width:box.width,height:box.height}).outline}
            fill="var(--cobalt)" fillOpacity=".09" stroke="var(--cobalt)" strokeDasharray="6 4" vectorEffect="non-scaling-stroke"/>
          {kind==="text"&&<text x="8" y="25" fill="var(--cobalt)">{label}</text>}
        </g>}
        {preview&&<polyline points={preview} fill={mode==="lasso"?"var(--cobalt)":"none"} fillOpacity=".08"
          stroke={mode==="lasso"?"var(--cobalt)":stroke} strokeWidth={mode==="lasso"?1.5:width*zoom}
          strokeDasharray={mode==="lasso"?"5 3":undefined} strokeLinecap="round" strokeLinejoin="round"/>}
        {spot&&!kind&&<g transform={"translate("+spot.x+" "+spot.y+")"} data-tool-preview={mode}>
          {mode==="pen"&&<circle r={Math.max(1,width*zoom/2)} fill={stroke} stroke="var(--sheet)" strokeWidth=".5"/>}
          {mode==="eraser"&&<circle r="7" stroke="var(--ink)" fill="var(--sheet)" fillOpacity=".55"/>}
          {!origin&&<g transform="translate(13 12)">
            <rect width="24" height="24" rx="6" fill="var(--sheet)" stroke="var(--rule)"/>
            <Marker x="4" y="4" size={16} color={mode==="pen"?stroke:"var(--ink)"}/>
          </g>}
        </g>}
      </g>
    </svg>
  )
}

export function insideLasso({ x, y }: Point, path: Point[]) {
  let inside = false
  for (let i = 0, j = path.length - 1; i < path.length; j = i++) {
    const a = path[i], b = path[j]
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

export function LayerPanel({ layers, active, onActive, onUpdate, onRemove, onMove, hasSelection }: {
  layers: Layer[]; active: string; onActive: (id: string) => void; onUpdate: (layers: Layer[]) => void
  onRemove: (id: string, destination: string | null) => void; onMove: (id: string) => void; hasSelection: boolean
}) {
  const translate = useTranslations()
  return <section aria-label={translate("Layers")} className="w-80 max-w-[90vw] rounded-lg border border-rule bg-sheet p-2 shadow-md">
    <div className="mb-1 flex items-center gap-1">
      <Layers3 size={16} />
      <h2 className="flex-1 text-sm font-semibold">{translate("Layers")}</h2>
      <Button size="icon-sm" variant="ghost" aria-label={translate("New layer")} onClick={() => {
        const title = window.prompt(translate("Layer name"))?.trim()
        if (!title) return
        const id = crypto.randomUUID()
        onUpdate([...layers, { id, title: title.slice(0, 120), hidden: false }])
        onActive(id)
      }}><Plus /></Button>
    </div>
    <ul className="max-h-60 space-y-0.5 overflow-auto">
      {[{ id: baseLayer, title: translate("Base layer"), hidden: false }, ...layers].reverse().map((row) => {
        const index = layers.findIndex(({ id }) => id === row.id)
        const below = layers[index - 1]?.id ?? baseLayer
        const update = (patch: Partial<Layer>) => onUpdate(layers.map((layer) => layer.id === row.id ? { ...layer, ...patch } : layer))
        function shift(delta:number) {
          const next=[...layers]
          next.splice(index,1)
          next.splice(index+delta,0,layers[index])
          onUpdate(next)
        }
        return <li key={row.id} className={`flex flex-wrap items-center gap-0.5 rounded ${active === row.id ? "bg-accent" : ""}`}>
          <button type="button" disabled={row.hidden || row.locked} aria-pressed={active === row.id}
            className={`min-w-0 flex-1 truncate px-1.5 text-start text-xs ${row.hidden ? "line-through" : ""}`}
            onClick={() => onActive(row.id)}
            onDoubleClick={() => {
              if (row.id === baseLayer) return
              const title = window.prompt(translate("Layer name"), row.title)?.trim()
              if (title) update({ title: title.slice(0, 120) })
            }}>{row.title}</button>
          {row.id !== baseLayer && <>
            <Button variant="ghost" size="icon-sm" disabled={index===layers.length-1} aria-label={translate("Raise layer")} onClick={()=>shift(1)}><ArrowUp/></Button>
            <Button variant="ghost" size="icon-sm" disabled={index===0} aria-label={translate("Lower layer")} onClick={()=>shift(-1)}><ArrowDown/></Button>
            <Button variant="ghost" size="icon-sm" aria-label={translate(row.locked?"Unlock layer":"Lock layer")} onClick={()=>update({locked:!row.locked})}>{row.locked?<Lock/>:<LockOpen/>}</Button>
            <Button variant="ghost" size="icon-sm" aria-label={translate(row.hidden ? "Show layer" : "Hide layer")}
              onClick={() => update({ hidden: !row.hidden })}>{row.hidden ? <EyeOff /> : <Eye />}</Button>
            <Button variant="ghost" size="icon-sm" disabled={row.locked || layers[index-1]?.locked} aria-label={translate("Merge down")} onClick={() => onRemove(row.id, below)}><Merge /></Button>
            <Button variant="ghost" size="icon-sm" disabled={row.locked} aria-label={translate("Delete layer")} onClick={() => {
              if (window.confirm(translate("Delete this layer and all objects on it?"))) onRemove(row.id, null)
            }}><Trash2 /></Button>
            <label className="flex w-full items-center gap-2 px-2 pb-1 text-xs">{translate("Opacity")}
              <input type="range" className="min-w-0 flex-1" min="10" max="100" step="5" value={Math.round((row.opacity??1)*100)} onChange={e=>update({opacity:Number(e.target.value)/100})}/>
              {Math.round((row.opacity??1)*100)}%
            </label>
          </>}
        </li>
      })}
    </ul>
    <Button size="sm" variant="ghost" disabled={!hasSelection} className="mt-1 w-full" onClick={() => onMove(active)}>
      {translate("Move selection to active layer")}
    </Button>
  </section>
}
