import type { ArrangeNode } from "./arrange"

export const layouts = [
  "Horizontal tree",
  "Vertical tree",
  "Mind map",
  "Radial",
  "Fishbone",
  "Swimlanes",
  "Grid",
  "Single row",
  "Single column",
] as const
export type Layout = (typeof layouts)[number]
type Link = { source: string; target: string; direction?: string }

// Work only on siblings. Keep each subtree as one box and break cycles at
// its first visited vertex, without changing the actual edges.
export function placeDiagram(nodes: ArrangeNode[], links: Link[], kind: Layout) {
  const result = new Map<string, { x: number; y: number }>()
  if (!nodes.length) return result
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const next = new Map(nodes.map((n) => [n.id, [] as string[]]))
  const children = new Set<string>()
  for (const link of links) {
    const [a, b] = link.direction === "reverse" ? [link.target, link.source] : [link.source, link.target]
    if (byId.has(a) && byId.has(b) && a !== b) {
      next.get(a)!.push(b)
      children.add(b)
    }
  }
  const roots = nodes.filter((n) => !children.has(n.id))
  const queue = roots.map((n) => ({ id: n.id, rank: 0 }))
  const seen = new Set(roots.map((n) => n.id))
  const ranks: string[][] = []
  let cursor = 0
  for (const n of [null, ...nodes]) {
    if (n && !seen.has(n.id)) {
      queue.push({ id: n.id, rank: 0 })
      seen.add(n.id)
    }
    while (cursor < queue.length) {
      const { id, rank } = queue[cursor++]
      const peers = (ranks[rank] ??= [])
      peers.push(id)
      for (const child of next.get(id)!)
        if (!seen.has(child)) {
          queue.push({ id: child, rank: rank + 1 })
          seen.add(child)
        }
    }
  }
  const width = Math.max(...nodes.map((n) => n.width)) + 84
  const height = Math.max(...nodes.map((n) => n.height)) + 50
  const x0 = Math.min(...nodes.map((n) => n.x)),
    y0 = Math.min(...nodes.map((n) => n.y))
  const columns = Math.ceil(Math.sqrt(nodes.length))
  let i = 0
  for (const [rank, ids] of ranks.entries())
    for (const [row, id] of ids.entries()) {
      const n = byId.get(id)!
      const center = row - (ids.length - 1) / 2
      let x = rank,
        y = center
      switch (kind) {
        case "Vertical tree":
          x = center
          y = rank
          break
        case "Mind map":
          if (rank) {
            x = rank * (row % 2 ? -1 : 1)
            y = Math.floor(row / 2) - (Math.ceil(ids.length / 2) - 1) / 2
          }
          break
        case "Radial": {
          const angle = (2 * Math.PI * i) / nodes.length
          const radius = nodes.length === 1 ? 0 : 0.76 / Math.sin(Math.PI / nodes.length)
          x = radius * Math.cos(angle)
          y = radius * Math.sin(angle)
          break
        }
        case "Fishbone":
          x = i ? Math.ceil(i / 2) : 0
          y = i ? (i % 2 ? 1 : -1) : 0
          break
        case "Swimlanes":
          x = row
          y = rank
          break
        case "Grid":
          x = i % columns
          y = Math.floor(i / columns)
          break
        case "Single row":
          x = i
          y = 0
          break
        case "Single column":
          x = 0
          y = i
          break
      }
      result.set(id, { x: x * width - n.width / 2, y: y * height - n.height / 2 })
      i++
    }
  const dx = x0 - Math.min(...Array.from(result.values(), (p) => p.x))
  const dy = y0 - Math.min(...Array.from(result.values(), (p) => p.y))
  for (const p of result.values()) {
    p.x = Math.round(p.x + dx)
    p.y = Math.round(p.y + dy)
  }
  return result
}

export function traceLinks(start: string, edges: Link[], mode: "Upstream" | "Downstream" | "Both ways") {
  const next = new Map<string, string[]>()
  const add = (a: string, b: string) => {
    if (!next.has(a)) next.set(a, [])
    next.get(a)!.push(b)
  }
  for (const e of edges) {
    const [a, b] = e.direction === "reverse" ? [e.target, e.source] : [e.source, e.target]
    if (mode !== "Upstream" || e.direction === "both") add(a, b)
    if (mode !== "Downstream" || e.direction === "both") add(b, a)
  }
  const result = new Set([start])
  for (const id of result) for (const child of next.get(id) ?? []) result.add(child)
  return result
}
