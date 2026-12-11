import type { WhiteboardContents } from "@/lib/export/whiteboard"

import { DEFAULT_SIZE, type WbEdge, type WbNode } from "./schema"

export type PortSide = "in" | "out"
export type BoundaryPort = { id: string; edgeId: string; side: PortSide; title: string; detached?: boolean }
export type BoardParent = { boardId: string; nodeId: string }

const PORT_PREFIX = "canvas-port:"
export const portId = (edgeId: string, side: PortSide) => `${PORT_PREFIX}${side}:${edgeId}`

export function boundaryIdentity(id: string) {
  const match = /^canvas-port:(in|out):(.+)$/.exec(id)
  return match ? { side: match[1] as PortSide, edgeId: match[2] } : null
}

// Both directions of a two-way arrow keep their own connection point.
export function externalPorts(board: WhiteboardContents, nodeId: string): BoundaryPort[] {
  const names = new Map(board.nodes.map(({ id, title }) => [id, title]))
  const ports: BoundaryPort[] = []
  for (const edge of board.edges) {
    if (edge.source !== nodeId && edge.target !== nodeId) continue
    const startsHere = edge.source === nodeId
    const title = names.get(startsHere ? edge.target : edge.source) || edge.label
    const forward: PortSide = startsHere ? "out" : "in"
    const reverse: PortSide = startsHere ? "in" : "out"
    for (const side of edge.direction === "both" ? [forward, reverse] : [edge.direction === "reverse" ? reverse : forward])
      ports.push({ id: portId(edge.id, side), edgeId: edge.id, side, title })
  }
  return ports
}

export function absoluteFrames(nodes: WbNode[]) {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  return new Map(nodes.map((node) => {
    let { x, y } = node
    const seen = new Set([node.id])
    for (let parent = node.parentId; parent && !seen.has(parent);) {
      const ancestor = byId.get(parent)
      if (!ancestor) break
      seen.add(parent)
      x += ancestor.x
      y += ancestor.y
      parent = ancestor.parentId
    }
    const size = DEFAULT_SIZE[node.kind]
    return [node.id, { x, y, width: node.width ?? size.width ?? 160, height: node.height ?? size.height ?? 52 }]
  }))
}

export function boundaryPositions(nodes: WbNode[], ports: BoundaryPort[]) {
  const frames = [...absoluteFrames(nodes.filter(({ id }) => !boundaryIdentity(id))).values()]
  const left = Math.min(0, ...frames.map(({ x }) => x))
  const right = Math.max(420, ...frames.map(({ x, width }) => x + width))
  const top = Math.min(0, ...frames.map(({ y }) => y))
  const rows = { in: 0, out: 0 }
  return ports.map((port) => ({
    ...port, x: port.side === "in" ? left - 180 : right + 56, y: top + rows[port.side]++ * 52,
  }))
}

export function portsInUse(board: WhiteboardContents) {
  const connected = new Set(board.edges.flatMap(({ source, target }) => [source, target]))
  return board.nodes.flatMap(({ id, title }) => {
    const port = boundaryIdentity(id)
    return port && connected.has(id) ? [{ id, ...port, title, detached: true }] : []
  })
}

export function internalEnds(edges: WbEdge[], port: string) {
  return [...new Set(edges.flatMap(({ source, target }) => source === port ? [target] : target === port ? [source] : []))]
    .filter((id) => !boundaryIdentity(id))
}
