"use client"

import { useTranslations } from "@/lib/i18n/client"
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  getStraightPath,
  useReactFlow,
  useStore,
  type EdgeProps,
} from "@xyflow/react"

import { useId, useState } from "react"

import { capPaths, lineMaskBox, splineRoute, orthogonalPoints, polyline } from "@/lib/whiteboard/edge-path"
import type { FlowNode } from "@/lib/whiteboard/use-whiteboard"
import { iconLabel, iconNode } from "@/lib/whiteboard/icons"
import { COLORS } from "@/lib/whiteboard/schema"
import type { FlowEdge } from "@/lib/whiteboard/use-whiteboard"
import { cn } from "@/lib/utils"

import { useWhiteboardActions } from "./actions-context"
import { WhiteboardIcon } from "./icon"
import { CodeMark, DocumentMark } from "./nodes"

export function WhiteboardEdge({
  id, source, target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerStart,
  markerEnd,
  selected,
  data,
}: EdgeProps<FlowEdge>) {
  const translate = useTranslations()
  const { patchEdge } = useWhiteboardActions()
  const flow = useReactFlow<FlowNode, FlowEdge>()
  const [draft, setDraft] = useState<{ x: number; y: number }[] | null>(null)

  const wb = data?.wb
  const hasIcon = Boolean(wb && iconNode(wb.icon))
  // An icon or an emoji is a label too: the pill shows with no words in it.
  const labelled = Boolean(wb && (wb.label || hasIcon || wb.emoji))
  const geometry = { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition }
  const obstacles = useStore((state) => wb?.shape === "step" && !wb.points?.length ? state.nodes as FlowNode[] : null)
  const from = { x: sourceX, y: sourceY }, to = { x: targetX, y: targetY }
  const route = draft ?? wb?.points
  const walls = obstacles?.flatMap((node) => {
    if (node.id === source || node.id === target || node.data.wb.kind === "group" || node.data.nested || node.hidden || node.data.wb.ink) return []
    const internal = flow.getInternalNode(node.id)
    return internal ? [{ ...internal.internals.positionAbsolute,
      width: internal.measured.width ?? 160, height: internal.measured.height ?? 64 }] : []
  })
  const auto = wb?.shape === "step" && !wb.points?.length && walls
    ? orthogonalPoints(from, sourcePosition, to, targetPosition, walls, data?.lane) : null
  const curve = wb?.shape === "spline" ? splineRoute(from, sourcePosition, to, targetPosition, route) : null
  const line = curve ?? (route?.length ? polyline([from, ...route, to]) : auto ? polyline(auto) : null)
  const [path, labelX, labelY] = line ? [line.path, line.label.x, line.label.y]
    : wb?.shape === "step" ? getSmoothStepPath({ ...geometry, borderRadius: 0 }) : getStraightPath(geometry)

  function dragRoute(
    event: React.PointerEvent<HTMLButtonElement>,
    edit: (at: { x: number; y: number }) => { x: number; y: number }[],
  ) {
    event.stopPropagation()
    const control = event.currentTarget
    const capture = event.pointerId
    control.setPointerCapture(capture)
    const start = { x: event.clientX, y: event.clientY }
    const origin = flow.screenToFlowPosition(start, {snapToGrid:false})
    let points: { x: number; y: number }[] | null = null
    function move(pointer: PointerEvent) {
      if (pointer.pointerId !== capture) return
      if (!points && Math.hypot(pointer.clientX - start.x, pointer.clientY - start.y) < 3) return
      const at = flow.screenToFlowPosition({ x: pointer.clientX, y: pointer.clientY }, { snapToGrid: false })
      points = edit(curve ? { x: at.x-origin.x, y: at.y-origin.y } : at)
      setDraft(points)
    }
    function finish(pointer: PointerEvent) {
      if (pointer.pointerId !== capture) return
      if (curve && pointer.type === "pointerup" && points) move(pointer)
      control.removeEventListener("pointermove", move)
      control.removeEventListener("pointerup", finish)
      control.removeEventListener("pointercancel", finish)
      setDraft(null)
      if (points && pointer.type !== "pointercancel") patchEdge?.(id, { points })
    }
    control.addEventListener("pointermove", move)
    control.addEventListener("pointerup", finish)
    control.addEventListener("pointercancel", finish)
  }

  function movePoint(event: React.PointerEvent<HTMLButtonElement>, index: number, insert: boolean) {
    dragRoute(event, (at) => {
      const points = [...stored]
      points.splice(index, insert ? 0 : 1, at)
      return points
    })
  }

  const stored = wb?.points ?? []
  const bends = route?.length ? route : curve ? [curve.label] : []
  const chain = stored.length ? [from, ...stored, to] : selected && wb?.shape === "step" ? auto ?? [from, to] : [from, to]
  const segments = curve || !selected ? [] : chain.slice(1).map((point, index) => {
    const previous = chain[index]
    const axis: "x" | "y" | null = previous.x === point.x ? "x" : previous.y === point.y ? "y" : null
    const handle = chain.length > 2
      ? { x: (previous.x + point.x) / 2, y: (previous.y + point.y) / 2 } : { x: labelX, y: labelY }
    const shift: "x" | "y" | null = wb?.shape === "step" && axis && index > 0 && index < chain.length - 2 &&
      Math.hypot(point.x - previous.x, point.y - previous.y) >= 14 ? axis : null
    return { ...handle, index, shift }
  })

  const uid=useId().replace(/[^a-zA-Z0-9_-]/g,"")
  const color=wb?.strokeHex ?? (!wb || wb.color==="default"?"var(--graphite)":COLORS[wb.color].stroke)
  const thickness=wb?.lineWidth??1.5
  const doubled=wb?.stroke==="double"
  const gap=Math.max(2,thickness)
  const bounds=doubled?lineMaskBox(curve?.controls ?? [from,...(route?.length?route:auto??[]),to]):null
  const size=(wb?.arrowSize??14)*Math.max(1,thickness/3)
  const styleFor=(side:"start"|"end")=>wb?.[side==="start"?"startStyle":"endStyle"]??"triangle"
  // Keep the same marker, tip and tangent while selecting and reconnecting.
  // Plain legacy arrows can keep React Flow's shared marker even when selected.
  const custom=!!(wb?.startStyle||wb?.endStyle||wb?.lineWidth||wb?.strokeHex||doubled)
  const endpoint=(side:"start"|"end")=>{
    const shared=side==="start"?markerStart:markerEnd
    return custom&&shared?"url(#"+uid+side+")":shared
  }
  return (
    <>
      {custom&&<defs>
        {(["start","end"] as const).map(side=>{
          if(!(side==="start"?markerStart:markerEnd))return null
          const type=styleFor(side)
          return <marker key={side} id={uid+side} markerUnits="userSpaceOnUse" orient="auto-start-reverse"
            viewBox="-13 -7 14 14" refX="0" refY="0" markerWidth={size} markerHeight={size}>
            <path d={capPaths[type]} fill={type==="bar"||type==="open"?"none":color} stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
          </marker>
        })}
        {bounds&&<mask id={uid+"rails"} maskUnits="userSpaceOnUse" {...bounds}>
          <rect {...bounds} fill="white"/>
          <path d={path} stroke="black" strokeWidth={gap} fill="none" strokeLinejoin="round"/>
        </mask>}
      </defs>}
      <g opacity={wb?.lineOpacity??1} data-bending={curve&&draft?"":undefined}>
        <BaseEdge path={path} markerStart={doubled?undefined:endpoint("start")} markerEnd={doubled?undefined:endpoint("end")} interactionWidth={24}
          style={{
            stroke: color, strokeWidth: doubled?2*thickness+gap:thickness,
            mask: doubled?"url(#"+uid+"rails)":undefined,
            strokeDasharray: wb?.stroke==="dotted"?"1 "+(4+thickness):wb?.stroke==="dashed"?"8 5":undefined,
            strokeLinecap: wb?.stroke==="dotted"?"round":undefined,strokeLinejoin:"round"
          }}/>
        {doubled&&<path d={path} stroke="transparent" fill="none" pointerEvents="none"
          markerStart={endpoint("start")} markerEnd={endpoint("end")}/>}
      </g>
      {selected && patchEdge && <g className="edge-endpoints" pointerEvents="none">
        <circle className="edge-end" cx={sourceX} cy={sourceY}/>
        <circle className="edge-end" cx={targetX} cy={targetY}/>
      </g>}
      {selected && patchEdge && (
        <EdgeLabelRenderer>
          {curve && bends.map((point,index) => {
            const hint = translate("Drag to bend the curve. Double-click to reset.")
            return <button key={"curve-"+index} type="button" aria-label={translate("Adjust curvature")} title={hint}
              className="edge-joint nodrag nopan pointer-events-auto absolute size-2 touch-none cursor-grab rounded-full bg-cobalt ring-1 ring-sheet active:cursor-grabbing"
              style={{ left:point.x,top:point.y+(labelled && point===curve.label ? 14 : 0),transform:"translate(-50%,-50%)",zIndex:9 }}
              onPointerDown={event=>dragRoute(event,delta=>bends.map((p,i)=>i===index?{x:p.x+delta.x,y:p.y+delta.y}:p))}
              onDoubleClick={event=>{
                event.stopPropagation()
                if(stored.length)patchEdge(id,{points:stored.filter((_,i)=>i!==index)})
              }}/>
          })}
          {!curve && stored.map((point, index) => (
            <button key={index} type="button" aria-label={translate("Move turning point")}
              className="edge-joint nodrag nopan pointer-events-auto absolute size-2.5 rounded-sm bg-cobalt ring-1 ring-sheet"
              style={{ left: point.x, top: point.y, transform: "translate(-50%,-50%)", zIndex: 9 }}
              onPointerDown={(event) => movePoint(event, index, false)}
              onDoubleClick={() => patchEdge(id, { points: stored.filter((_, i) => i !== index) })} />
          ))}
          {!curve && stored.length < 64 && segments.map((point) => (
            <button key={point.index} type="button" aria-label={translate(point.shift ? "Move line segment" : "Drag to add a turning point")}
              className="edge-joint nodrag nopan pointer-events-auto absolute size-2 rounded-full border border-cobalt bg-sheet"
              style={{ left: point.x, top: point.y + (labelled && !stored.length ? 13 : 0), transform: "translate(-50%,-50%)", zIndex: 8 }}
              onPointerDown={(event) => {
                const { shift, index } = point
                if (shift) dragRoute(event, (at) => chain.slice(1, -1).map((joint, jointIndex) =>
                  jointIndex === index - 1 || jointIndex === index ? { ...joint, [shift]: at[shift] } : joint))
                else if (!stored.length && chain.length > 2) dragRoute(event, (at) => {
                  const points = chain.slice(1, -1)
                  points.splice(index, 0, at)
                  return points
                })
                else movePoint(event, index, true)
              }} />
          ))}
        </EdgeLabelRenderer>
      )}
      {wb && (labelled || wb.codeUrl || wb.docId) && (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan pointer-events-none absolute flex items-center gap-1"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
          >
            {labelled && (
              <span
                className={cn(
                  "flex min-h-5 max-w-64 items-center gap-1 rounded-[5px] border border-rule bg-sheet px-1.5 py-px font-mono text-[11px] leading-[15px] text-graphite",
                  selected && "border-cobalt text-ink"
                )}
              >
                {hasIcon && (
                  <span
                    role="img"
                    aria-label={translate("Icon: {0}", translate(iconLabel(wb.icon) ?? "Icon"))}
                    className="flex"
                    style={{ color: wb.color === "default" ? undefined : COLORS[wb.color].text }}
                  >
                    <WhiteboardIcon name={wb.icon} className="size-3" />
                  </span>
                )}
                {wb.emoji && <span className="font-sans leading-none">{wb.emoji}</span>}
                <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{wb.label}</span>
              </span>
            )}
            {wb.codeUrl && <CodeMark url={wb.codeUrl} className="static" />}
            {wb.docId && (
              <DocumentMark objectId={wb.id} docType={wb.docType} className="static" />
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  )
}

export const edgeTypes = { wb: WhiteboardEdge }
