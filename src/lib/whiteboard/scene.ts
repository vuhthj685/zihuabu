import type { WhiteboardContents } from "../export/whiteboard"
import { visibleInLayers, type Layer } from "./layers"
import { absoluteFrames, boundaryIdentity } from "./nested"
import { DEFAULT_SIZE, type WbNode, type WbEdge } from "./schema"

export type Point = { x: number; y: number }
export type Owner = { board: string; original: string; via: string[]; delta: Point; origin: Point }
export type Frame = { width: number; height: number; inset: Point; board: string; count: number }
type Tree = {
  layers: Layer[]
  nodes: WbNode[]
  edges: WbEdge[]
  frames: Map<string, Frame & { child: Tree }>
  offsets: Map<string, Point>
}

export function expandedIds(nodes: WbNode[]) {
  return nodes.flatMap((n) => (n.expanded && n.docId && n.docType === "whiteboard" ? [n.docId] : []))
}

export async function loadExpanded(id: string, board: WhiteboardContents, read: (key: string) => Promise<WhiteboardContents | null>) {
  const result = new Map<string, WhiteboardContents>()
  const seen = new Set([id])
  const queue = expandedIds(visibleInLayers(board.nodes, board.edges, board.layers ?? []).nodes)
  while (queue.length) {
    const key = queue.pop()!
    if (seen.has(key)) continue
    seen.add(key)
    const next = await read(key)
    if (next) {
      result.set(key, next)
      queue.push(...expandedIds(visibleInLayers(next.nodes, next.edges, next.layers ?? []).nodes))
    }
  }
  return result
}

// Geometry is shared by the editor, presentation and file renderers. Never
// persist a view id, a parent's translation, or a sibling's temporary offset.
export function composeScene(root: string, input: WhiteboardContents, boards: Map<string, WhiteboardContents>) {
  let remaining = 50000
  function measure(board: WhiteboardContents, chain: Set<string>): Tree {
    const visible = visibleInLayers(board.nodes, board.edges, board.layers ?? [])
    const frames: Tree["frames"] = new Map()
    const offsets = new Map<string, Point>()
    if ((remaining -= visible.nodes.length + visible.edges.length) < 0 || chain.size > 256) throw Error("Canvas too large")
    const nodes = visible.nodes
      .filter((n) => chain.size === 1 || !boundaryIdentity(n.id))
      .map((n) => {
        const id = n.docId
        const data = n.expanded && n.docType === "whiteboard" && id && !chain.has(id) && boards.get(id)
        if (!id || !data) return n
        const child = measure(data, new Set(chain).add(id))
        const boxes = [...absoluteFrames(child.nodes).values()]
        const x = Math.min(0, ...boxes.map((b) => b.x))
        const y = Math.min(0, ...boxes.map((b) => b.y))
        const inset = { x: 32 - x, y: 64 - y }
        const width = Math.max(n.expandedWidth ?? 320, ...boxes.map((b) => b.x + b.width + inset.x + 32))
        const height = Math.max(n.expandedHeight ?? 168, ...boxes.map((b) => b.y + b.height + inset.y + 32))
        frames.set(n.id, { width, height, board: id, inset, child, count: boxes.length })
        return { ...n, width, height }
      })
    const originals = new Map(visible.nodes.map((n) => [n.id, n]))
    const sorted = nodes.filter((n) => frames.has(n.id)).sort((a, b) => a.x - b.x || a.y - b.y)
    for (const item of sorted) {
      const frame = nodes.find((n) => n.id === item.id)!
      const original = originals.get(frame.id)!
      const oldRight = original.x + (original.width ?? DEFAULT_SIZE[original.kind].width ?? 160)
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i]
        if (n.id === frame.id || n.parentId !== frame.parentId) continue
        const size = DEFAULT_SIZE[n.kind]
        const right = frame.x + frame.width! + 28,
          bottom = frame.y + frame.height! + 24
        if (
          n.x >= right ||
          n.y >= bottom ||
          n.x + (n.width ?? size.width ?? 160) <= frame.x ||
          n.y + (n.height ?? size.height ?? 52) <= frame.y
        )
          continue
        const start = originals.get(n.id)!
        const horizontal = start.x >= oldRight - 12 || start.y <= original.y
        const x = horizontal ? right : n.x,
          y = horizontal ? n.y : bottom
        nodes[i] = { ...n, x, y }
        offsets.set(n.id, { x: x - start.x, y: y - start.y })
      }
    }
    return { nodes, edges: visible.edges, frames, offsets, layers: board.layers ?? [] }
  }
  const nodes: WbNode[] = [],
    edges: WbEdge[] = [],
    layers: Layer[] = []
  const owners = new Map<string, Owner>(),
    frames = new Map<string, Frame>()
  const redirects = new Map<string, string[]>()
  function visit(tree: Tree, board: string, via: string[], parent: string | null, inset: Point, origin: Point) {
    const key = (id: string) => (parent ? parent + "/" + encodeURIComponent(id) : id)
    layers.push(...tree.layers.map((l) => ({ ...l, id: key(l.id) })))
    const abs = absoluteFrames(tree.nodes)
    for (const n of tree.nodes) {
      const id = key(n.id)
      const frame = tree.frames.get(n.id)
      const shift = tree.offsets.get(n.id) ?? { x: 0, y: 0 }
      const pad = n.parentId ? { x: 0, y: 0 } : inset
      const delta = { x: pad.x + shift.x, y: pad.y + shift.y }
      owners.set(id, { board, original: n.id, via, delta, origin })
      nodes.push({
        ...n,
        id,
        ...(n.layer ? { layer: key(n.layer) } : {}),
        x: n.x + pad.x,
        y: n.y + pad.y,
        parentId: n.parentId ? key(n.parentId) : parent,
        ...(frame ? { kind: "group" as const, rotation: 0 } : {}),
      })
      if (!frame) continue
      const { child, ...dimensions } = frame
      frames.set(id, dimensions)
      const at = abs.get(n.id)!
      visit(child, frame.board, [...via, board], id, frame.inset, {
        x: origin.x + at.x + frame.inset.x,
        y: origin.y + at.y + frame.inset.y,
      })
      for (const edge of child.edges) {
        for (const [port, other] of [
          [edge.source, edge.target],
          [edge.target, edge.source],
        ]) {
          const info = boundaryIdentity(port)
          if (!info || boundaryIdentity(other)) continue
          const target = id + "/" + encodeURIComponent(other)
          const wire = id + "/" + encodeURIComponent(edge.id)
          const side = (edge.target === port) !== (edge.direction === "reverse") ? "out" : "in"
          const destinations = redirects.get(target + "|" + wire + "|" + side) ?? [target]
          const address = id + "|" + key(info.edgeId) + "|" + info.side
          if (!redirects.has(address)) redirects.set(address, [])
          redirects.get(address)!.push(...destinations)
        }
      }
    }
    for (const e of tree.edges) {
      if (parent && (boundaryIdentity(e.source) || boundaryIdentity(e.target))) continue
      const id = key(e.id)
      owners.set(id, { board, original: e.id, via, delta: { x: 0, y: 0 }, origin })
      const source = key(e.source),
        target = key(e.target)
      const ends = (node: string, side: string) =>
        redirects.get(node + "|" + id + "|" + side) ||
        (e.direction === "both" && redirects.get(node + "|" + id + "|" + (side === "out" ? "in" : "out"))) || [node]
      let i = 0
      for (const a of ends(source, e.direction === "reverse" ? "in" : "out"))
        for (const b of ends(target, e.direction === "reverse" ? "out" : "in")) {
          const branch = i++ > 0
          if (edges.length >= 50000) throw Error("Canvas too large")
          edges.push({
            ...e,
            ...(e.layer ? { layer: key(e.layer) } : {}),
            id: branch ? id + ":projection:" + i : id,
            source: a,
            target: b,
            ...(branch ? { label: "", docId: null, icon: null, emoji: null } : {}),
            ...(e.points ? { points: e.points.map((p) => ({ x: p.x + origin.x, y: p.y + origin.y })) } : {}),
          })
        }
    }
  }
  const zero = { x: 0, y: 0 }
  visit(measure(input, new Set([root])), root, [], null, zero, zero)
  return { nodes, edges, owners, frames, layers }
}
