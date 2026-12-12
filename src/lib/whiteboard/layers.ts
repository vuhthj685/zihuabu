import { canvasOptions, type WbNode, type WbEdge } from "./schema"
import type { Doc } from "yjs"

export type Layer = { id: string; title: string; hidden: boolean; locked?:boolean; opacity?:number }
export const baseLayer = "base"

export function readLayers(doc: Doc) {
  const value = canvasOptions(doc).get("layers")
  if (!Array.isArray(value)) return []
  const ids = new Set([baseLayer])
  return value.flatMap((row): Layer[] => {
    if (!row || typeof row.id !== "string" || typeof row.title !== "string" || ids.has(row.id)) return []
    ids.add(row.id)
    return [{ id: row.id, title: row.title.slice(0, 120), hidden: row.hidden === true,...(row.locked===true?{locked:true}:{}),...(Number.isFinite(row.opacity)?{opacity:Math.max(.1,Math.min(1,row.opacity))}:{}) }]
  })
}

export function visibleInLayers(nodes: WbNode[], edges: WbEdge[], layers: Layer[]) {
  const hidden = new Set(layers.filter((row) => row.hidden).map((row) => row.id))
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const visible = nodes.filter((node) => {
    const seen = new Set<string>()
    for (let at: WbNode | undefined = node; at; at = at.parentId ? byId.get(at.parentId) : undefined) {
      if (seen.has(at.id) || hidden.has(at.layer ?? baseLayer)) return false
      seen.add(at.id)
    }
    return true
  })
  const ids = new Set(visible.map(({ id }) => id))
  return { nodes: visible, edges: edges.filter((edge) => !hidden.has(edge.layer ?? baseLayer) && ids.has(edge.source) && ids.has(edge.target)) }
}
