"use client"

import { useReactFlow, type NodeProps } from "@xyflow/react"
import { Lock, LockOpen, ArrowUp, ArrowDown, Eye, EyeOff, Layers3, Merge, Plus, Trash2 } from "lucide-react"
import { useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { useTranslations } from "@/lib/i18n/client"
import { baseLayer, type Layer } from "@/lib/whiteboard/layers"
import { COLORS, type ColorKey } from "@/lib/whiteboard/schema"
import type { FlowEdge, FlowNode } from "@/lib/whiteboard/use-whiteboard"

type Point = { x: number; y: number }

export function InkNode({ data, selected }: NodeProps<FlowNode>) {
  const { ink, color, penWidth } = data.wb
  return <svg className={`overflow-visible ${selected ? "outline-1 outline-dashed outline-cobalt" : ""}`} width={data.wb.width ?? 20} height={data.wb.height ?? 20}
    data-ink-node="" aria-hidden>
    <polyline points={ink?.join(" ")} fill="none" stroke={color === "default" ? "var(--ink)" : COLORS[color].stroke}
      strokeWidth={penWidth ?? 3} strokeLinecap="round" strokeLinejoin="round" />
  </svg>
}

export function DrawingSurface({ mode, color, width, add, draw, erase, lasso }: {
  mode: "pen" | "eraser" | "lasso" | "shape"; color: ColorKey; width: number;
  add: (points: Point[], color: ColorKey, width: number) => void
  draw: (from: Point, to: Point) => void
  erase: (ids: string[]) => void; lasso: (points: Point[]) => void
}) {
  const translate = useTranslations()
  const flow = useReactFlow<FlowNode, FlowEdge>()
  const pointer = useRef<number | null>(null)
  const points = useRef<Point[]>([])
  const erased = useRef(new Set<string>())
  const [preview, setPreview] = useState("")
  function sample(event: React.PointerEvent<SVGSVGElement>) {
    const point = { x: event.clientX, y: event.clientY }
    if (mode === "eraser") {
      const ink = document.elementsFromPoint(point.x, point.y)
        .map((element) => element.closest<HTMLElement>(".react-flow__node-wb-ink")).find(Boolean)
      if (ink?.dataset.id) erased.current.add(ink.dataset.id)
      return
    }
    if (points.current.length >= 6000) return
    const old = points.current.at(-1)
    if (old && Math.hypot(point.x - old.x, point.y - old.y) < 1.5) return
    points.current.push(point)
    const rect = event.currentTarget.getBoundingClientRect()
    const a = points.current[0]
    const outline = mode === "shape" ? [a, { x: point.x, y: a.y }, point, { x: a.x, y: point.y }, a] : points.current
    setPreview(outline.map(({ x, y }) => `${x - rect.x},${y - rect.y}`).join(" "))
  }
  return (
    <svg className={`absolute inset-0 z-10 size-full touch-none ${mode === "eraser" ? "cursor-cell" : "cursor-crosshair"}`}
      aria-label={translate(mode === "eraser" ? "Eraser" : mode === "lasso" ? "Lasso" : mode === "shape" ? "Drag to size" : "Pen")}
      onPointerDown={(event) => {
        if (event.button !== 0 || pointer.current !== null) return
        pointer.current = event.pointerId
        event.currentTarget.setPointerCapture(event.pointerId)
        points.current = []
        erased.current.clear()
        sample(event)
      }}
      onPointerMove={(event) => { if (pointer.current === event.pointerId) sample(event) }}
      onPointerCancel={() => { pointer.current = null; setPreview("") }}
      onPointerUp={(event) => {
        if (pointer.current !== event.pointerId) return
        sample(event)
        pointer.current = null
        setPreview("")
        if (mode === "eraser") erase([...erased.current])
        else if (mode==="shape" || points.current.length >= (mode === "lasso" ? 3 : 2)) {
          const path = points.current.map((point) => flow.screenToFlowPosition(point, { snapToGrid: false }))
          if (mode === "shape") draw(path[0], path.at(-1)!)
          else if (mode === "lasso") lasso(path)
          else add(path, color, width)
        }
      }}
    >
      <polyline points={preview} fill="none" stroke={color === "default" ? "var(--ink)" : COLORS[color].stroke}
        strokeWidth={mode === "lasso" ? 1.5 : width * flow.getZoom()}
        strokeDasharray={mode === "lasso" ? "5 3" : undefined} strokeLinecap="round" strokeLinejoin="round" />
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
