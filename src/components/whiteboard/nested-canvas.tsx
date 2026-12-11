"use client"

import { Handle, Position, useUpdateNodeInternals, type NodeProps } from "@xyflow/react"
import { ArrowUpRight, ChevronUp } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"

import { useDocumentStore } from "@/lib/documents/store"
import type { WhiteboardContents } from "@/lib/export/whiteboard"
import { useTranslations } from "@/lib/i18n/client"
import { absoluteFrames, boundaryIdentity, boundaryPositions, externalPorts, internalEnds, type BoundaryPort } from "@/lib/whiteboard/nested"
import { visibleInLayers } from "@/lib/whiteboard/layers"
import { renderWhiteboardSvg } from "@/lib/whiteboard/render-svg"
import { DEFAULT_SIZE, type WbNode } from "@/lib/whiteboard/schema"
import type { FlowEdge, FlowNode } from "@/lib/whiteboard/use-whiteboard"

import { useWhiteboardActions } from "./actions-context"

type Anchor = { handle: string; edgeId: string; side: "in" | "out"; x: number; y: number }
export type NestedPreview = { image: string; width: number; height: number; anchors: Anchor[] }
type PreviewBoard = WhiteboardContents & { mediaUrls?: Map<string, string> }
const EMPTY = new Map<string, PreviewBoard>()

function preview(board: PreviewBoard, title: string, theme: "light" | "dark", emptyMessage: string): NestedPreview {
  const visible = visibleInLayers(board.nodes, board.edges, board.layers ?? [])
  const svg = renderWhiteboardSvg({ ...visible, mediaUrls: board.mediaUrls, title, theme, host: "", emptyMessage })
  const [viewX, viewY, viewWidth, viewHeight] = svg.match(/viewBox="([^"]+)"/)?.[1].split(" ").map(Number) ?? [0, 0, 360, 200]
  const scale = Math.min(1, 840 / viewWidth, 580 / viewHeight)
  const width = Math.max(300, Math.round(viewWidth * scale))
  const height = Math.max(150, Math.round(viewHeight * scale))
  const imageScale = Math.min(width / viewWidth, height / viewHeight)
  const frames = absoluteFrames(visible.nodes)
  const anchors = visible.nodes.flatMap(({ id }) => {
    const port = boundaryIdentity(id)
    if (!port) return []
    return internalEnds(visible.edges, id).flatMap((end) => {
      const inner = frames.get(end)
      if (!inner) return []
      const x = inner.x + (port.side === "out" ? inner.width : 0)
      return [{
        ...port, handle: `${id}:${end}`,
        x: (width - viewWidth * imageScale) / 2 + (x - viewX) * imageScale,
        y: 34 + (height - viewHeight * imageScale) / 2 + (inner.y + inner.height / 2 - viewY) * imageScale,
      }]
    })
  })
  return { image: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, width, height: height + 34, anchors }
}

export function BoundaryNode({ data }: NodeProps<FlowNode>) {
  const translate = useTranslations()
  const port = data.port!
  const label = translate(port.side === "in" ? "Input port" : "Output port")
  return (
    <div title={port.detached ? translate("The connection on the parent canvas was removed.") : label}
      className={`relative flex size-full items-center gap-1 rounded-md border bg-sheet px-2 text-xs shadow-xs ${port.detached ? "border-dashed border-muted-foreground text-muted-foreground" : "border-blueline text-cobalt"}`}>
      <span className="shrink-0 font-medium">{label}</span>
      <span className="truncate text-ink">{port.title}</span>
      <Handle id="left" type="source" position={Position.Left} className="!size-2.5 !bg-cobalt" />
      <Handle id="right" type="source" position={Position.Right} className="!size-2.5 !bg-cobalt" />
      <Handle id="top" type="source" position={Position.Top} className="!invisible" />
      <Handle id="bottom" type="source" position={Position.Bottom} className="!invisible" />
    </div>
  )
}

export function ExpandedCanvasNode({ id, data }: NodeProps<FlowNode>) {
  const translate = useTranslations()
  const { openObject, toggleExpansion } = useWhiteboardActions()
  const shot = data.nested!
  const refreshHandles = useUpdateNodeInternals()
  useEffect(() => refreshHandles(id), [id, refreshHandles, shot])
  const button = "nodrag nopan rounded p-1 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
  return (
    <div className="flex size-full flex-col overflow-hidden rounded-lg border-2 border-blueline bg-sheet text-ink shadow-sm">
      <div className="flex h-8 shrink-0 items-center gap-1 border-b border-rule px-2">
        <span className="flex-1 truncate text-xs font-semibold">{data.wb.title || translate("Whiteboard")}</span>
        <button type="button" className={button} aria-label={translate("Open the whiteboard inside")} onClick={() => openObject(id)}><ArrowUpRight size={15} /></button>
        <button type="button" className={button} aria-label={translate("Collapse child canvas")} onClick={() => toggleExpansion?.(id)}><ChevronUp size={15} /></button>
      </div>
      {/* An image keeps the parent canvas interactive while the child remains a single document. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img alt={translate("Expanded child canvas")} src={shot.image} className="min-h-0 w-full flex-1 object-contain" draggable={false} />
      {[Position.Left, Position.Right, Position.Top, Position.Bottom].map((side) =>
        <Handle key={side} id={side} type="source" position={side} className="!size-2 !bg-cobalt" />
      )}
      {shot.anchors.map(({ handle, side, x, y }) =>
        <Handle key={handle} id={handle} type="source" position={side === "in" ? Position.Left : Position.Right} isConnectable={false}
          style={{ left: x, top: y, right: "auto", bottom: "auto", transform: "translate(-50%,-50%)" }}
          className="!size-1.5 !border-0 !bg-cobalt" />
      )}
    </div>
  )
}

export function useNestedCanvas(boardId: string, nodes: FlowNode[], theme: "light" | "dark", showUnusedPorts = true) {
  const store = useDocumentStore()
  const translate = useTranslations()
  const [contents, setContents] = useState(EMPTY)
  const [inherited, setInherited] = useState<BoundaryPort[]>([])
  const parents = store.parentsOf?.(boardId) ?? []
  const parentKey = JSON.stringify(parents)
  const expandedKey = nodes.flatMap(({ data: { wb } }) => wb.expanded && wb.docType === "whiteboard" && wb.docId ? [wb.docId] : []).sort().join(",")
  const lastTitles = useRef(new Map<string, { title: string; child: string | null }>())
  useEffect(() => {
    const next = new Map(nodes.map(({ id, data: { wb } }) => [id, { title: wb.title, child: wb.docId }]))
    for (const [id, { title, child }] of next) {
      const previous = lastTitles.current.get(id)
      if (child && previous?.child === child && previous.title !== title)
        void store.renameChild?.(boardId, id, previous.title, title).catch(() => {})
    }
    lastTitles.current = next
  }, [boardId, nodes, store])

  useEffect(() => {
    const read = store.readWhiteboard
    if (!read) return
    let active = true
    async function load() {
      const children = await Promise.all(expandedKey.split(",").filter(Boolean).map(async (id) => [id, await read!(id, true)] as const))
      const ports = await Promise.all((JSON.parse(parentKey) as { boardId: string; nodeId: string }[]).map(async ({ boardId, nodeId }) => {
        const board = await read!(boardId)
        return board ? externalPorts(board, nodeId) : []
      }))
      if (!active) return
      setContents(new Map(children.flatMap(([id, board]) => board ? [[id, board]] : [])))
      setInherited(ports.flat())
    }
    void load().catch(() => {})
    return () => { active = false }
  }, [expandedKey, parentKey, store])

  return useMemo(() => {
    const expanded = new Map(nodes.flatMap((node): [string, NestedPreview][] => {
      const { wb } = node.data
      const child = wb.expanded && wb.docId && contents.get(wb.docId)
      return child ? [[node.id, preview(child, wb.title, theme, translate("Empty whiteboard"))]] : []
    }))
    const original = nodes.filter(({ id }) => !boundaryIdentity(id))
    const anchored = new Map(inherited.filter((port) => showUnusedPorts || nodes.some(({ id }) => id === port.id)).map((port) => [port.id, port]))
    for (const node of nodes) {
      const port = boundaryIdentity(node.id)
      if (port && !anchored.has(node.id)) anchored.set(node.id, { ...port, id: node.id, detached: true, title: node.data.wb.title })
    }
    const seeds = new Map<string, { id: string; x: number; y: number; title: string }>()
    const offsets = new Map<string, number>()
    const layout = original.map((node) => {
      const own = expanded.get(node.id)
      const shift = original.reduce((sum, candidate) => {
        const shot = expanded.get(candidate.id)
        if (!shot || candidate.parentId !== node.parentId || candidate.id === node.id) return sum
        const size = candidate.data.wb.width ?? DEFAULT_SIZE[candidate.data.wb.kind].width ?? 160
        const intersect = node.position.y < candidate.position.y + shot.height &&
          node.position.y + (node.height ?? 52) > candidate.position.y
        return intersect && node.position.x >= candidate.position.x + size - 12
          ? sum + Math.max(0, shot.width - size) + 16 : sum
      }, 0)
      if (shift) offsets.set(node.id, shift)
      return {
        ...node, position: { ...node.position, x: node.position.x + shift },
        ...(own ? { type: "wb-expanded", width: own.width, height: own.height, draggable: false, data: { ...node.data, nested: own } } : {}),
      }
    })
    const saved = new Map(nodes.map((node) => [node.id, node]))
    const portNodes: FlowNode[] = boundaryPositions(original.map(({ data }) => data.wb), [...anchored.values()]).map((port) => {
      const existing = saved.get(port.id)
      const seed = { id: port.id, x: port.x, y: port.y, title: port.title, kind: "plain" as const, width: 124, height: 26 }
      seeds.set(port.id, seed)
      const wb: WbNode = {
        ...seed, parentId: null, description: "", color: "blue", docId: null, docType: null,
        openMode: "panel", path: null, codeUrl: null, shape: "rectangle", icon: null, emoji: null,
        mediaPath: null, mediaType: null, mediaWidth: null, mediaHeight: null, alt: "", linkUrl: null, linkSite: "",
      }
      return {
        ...existing, id: port.id, type: "wb-boundary", position: { x: port.x, y: port.y }, width: 124, height: 26,
        draggable: false, selectable: false, deletable: false, data: { wb, port },
        measured: { width: 124, height: 26 },
        handles: [
          { id: "left", type: "source", position: Position.Left, x: -5, y: 8, width: 10, height: 10 },
          { id: "right", type: "source", position: Position.Right, x: 119, y: 8, width: 10, height: 10 },
        ],
        ariaLabel: `${translate(port.side === "in" ? "Input port" : "Output port")} ${port.title}`,
      }
    })

    function projectEdges(edges: FlowEdge[]) {
      return edges.flatMap((edge) => {
        const reverse = edge.data?.wb.direction === "reverse"
        const handles = (id: string, side: "in" | "out", fallback: string | null | undefined) => {
          const inner = expanded.get(id)?.anchors.filter((anchor) => anchor.edgeId === edge.id &&
            (edge.data?.wb.direction === "both" || anchor.side === side)).map(({ handle }) => handle)
          return inner?.length ? inner : [fallback]
        }
        const source = handles(edge.source, reverse ? "in" : "out", edge.sourceHandle)
        const target = handles(edge.target, reverse ? "out" : "in", edge.targetHandle)
        if (source.length === 1 && target.length === 1 && source[0] === edge.sourceHandle && target[0] === edge.targetHandle) return [edge]
        let i = 0
        return source.flatMap((sourceHandle) => target.map((targetHandle) => {
          const first = i++ === 0
          return {
            ...edge, sourceHandle, targetHandle,
            ...(first ? {} : { id: `${edge.id}:projection:${i}`, selectable: false, focusable: false, deletable: false, selected: false, data: edge.data && { wb: { ...edge.data.wb, label: "", icon: null, emoji: null, docId: null } } }),
          }
        }))
      })
    }
    return { nodes: [...layout, ...portNodes], projectEdges, offsets, seeds }
  }, [nodes, theme, contents, inherited, showUnusedPorts, translate])
}

export function connectionBelongsOnCanvas(source: string, target: string) {
  return source !== target && boundaryIdentity(source)?.side !== "out" && boundaryIdentity(target)?.side !== "in" &&
    !(boundaryIdentity(source) && boundaryIdentity(target))
}
