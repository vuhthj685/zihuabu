import { canvasNodeSize } from "./node-layout"
import type { Doc } from "yjs"
import { nodesMap, edgesMap, toYMap, patchYMap, readNode, type WbNode } from "./schema"

export const structures = { both: "Two sides", right: "Right tree", left: "Left tree", down: "Tree down", fish: "Fishbone" }
export type TopicCommand =
  | "sub"
  | "peer"
  | "parent"
  | "fold"
  | "hide"
  | "restore"
  | "expand"
  | "collapse"
  | "move"
  | "remove"
  | "promote"
  | "up"
  | "down"
  | "depth"
  | "layout"
  | "reflow"
export function topicFields(title: string, parent = "@", color = "blue") {
  return {
    kind: "plain",
    title,
    topic: parent,
    color,
    width: parent === "@" ? 176 : 154,
    height: parent === "@" ? 60 : 46,
    textStyle: parent === "@" ? "bold" : "normal",
  }
}

// Topic parentage is independent of containment and of hand-drawn relation lines.
// All changes, including automatic spacing, run inside the owning board's undo step.
export function editTopics(doc: Doc, id: string, action: TopicCommand, title = "", target = "") {
  const nodes = nodesMap(doc),
    edges = edgesMap(doc)
  const current = nodes.get(id)
  if (!current?.get("topic")) return
  const parent = (key: string) => String(nodes.get(key)?.get("topic") ?? "@")
  const ancestors = (key: string) => {
    const result = new Set<string>()
    while (nodes.has(key) && !result.has(key)) {
      result.add(key)
      key = parent(key)
    }
    return result
  }
  const home = (key: string) => Array.from(ancestors(key)).at(-1)!
  let root = home(id)
  const old = parent(id)
  const children = new Map<string, string[]>()
  for (const [key, n] of nodes)
    if (n.has("topic")) {
      const p = parent(key)
      if (!children.has(p)) children.set(p, [])
      children.get(p)!.push(key)
    }
  const ids = (key: string) => children.get(key) ?? []
  const branch = (key: string) => {
    const all = new Set([key])
    for (const part of all) for (const c of ids(part)) all.add(c)
    return all
  }
  const all = branch(root)
  const order = (key: string) => Number(nodes.get(key)?.get("order") ?? 0)
  for (const list of children.values()) list.sort((a, b) => order(a) - order(b))
  let result: string | undefined
  if (action === "move") {
    if (!nodes.get(target)?.get("topic") || branch(id).has(target) || current.get("parentId") !== nodes.get(target)?.get("parentId"))
      return
    const destination = home(target)
    if (destination !== root) {
      for (const c of branch(destination)) all.add(c)
    }
    current.set("topic", target)
    nodes.get(target)!.delete("folded")
  } else if (action === "sub" || action === "peer" || action === "parent") {
    result = crypto.randomUUID()
    all.add(result)
    const p = action === "sub" || (action === "peer" && id === root) ? id : old
    const palette = ["blue", "green", "purple", "orange", "teal", "pink"]
    const color = p === root ? palette[ids(p).length % palette.length] : String(current.get("color") || "blue")
    const peers = ids(p)
    const after = peers.indexOf(id)
    if (action === "parent") current.set("topic", result)
    if (action === "sub" || p === id) current.delete("folded")
    nodes.set(
      result,
      toYMap({
        ...topicFields(title, p, color),
        x: current.get("x"),
        y: current.get("y"),
        parentId: current.get("parentId"),
        layer: current.get("layer"),
        layout: current.get("layout"),
        order: action === "parent" ? order(id) : peers.length,
      })
    )
    if (action === "peer" && after >= 0) {
      peers.splice(after + 1, 0, result)
      peers.forEach((key, i) => nodes.get(key)!.set("order", i))
    }
    if (p === "@") root = result
  } else if (action === "remove" || action === "promote") {
    const deleted = action === "remove" ? branch(id) : new Set([id])
    if (action === "promote") for (const key of ids(id)) nodes.get(key)!.set("topic", old)
    for (const key of deleted) {
      nodes.delete(key)
      all.delete(key)
    }
    for (const [key, e] of edges) if (deleted.has(String(e.get("source"))) || deleted.has(String(e.get("target")))) edges.delete(key)
  } else if (action === "fold") current.set("folded", !current.get("folded"))
  else if (action === "hide" && id !== root) {
    current.set("skipped", true)
    current.delete("folded")
  } else if (action === "layout") nodes.get(root)!.set("layout", target)
  else if (action === "up" || action === "down") {
    const peers = ids(old),
      i = peers.indexOf(id),
      j = i + (action === "up" ? -1 : 1)
    if (j >= 0 && j < peers.length) {
      peers.splice(j, 0, peers.splice(i, 1)[0])
      peers.forEach((key, i) => nodes.get(key)!.set("order", i))
    }
  } else
    for (const key of all) {
      const n = nodes.get(key)!
      if (action === "restore") n.delete("skipped")
      if (action === "expand" || action === "collapse" || action === "depth")
        n.set("folded", action === "collapse" ? key === root : action === "depth" && ancestors(key).size >= Number(target))
    }
  children.clear()
  for (const key of all) {
    const p = parent(key)
    if (!children.has(p)) children.set(p, [])
    children.get(p)!.push(key)
  }
  for (const list of children.values()) list.sort((a, b) => order(a) - order(b))
  const wires = new Map<string, string>()
  for (const [key, edge] of edges)
    if (edge.get("branch") && all.has(String(edge.get("target")))) wires.set(String(edge.get("target")), key)
  const dimensions = new Map<string, ReturnType<typeof canvasNodeSize>>()
  const dim = (key: string, prop: "width" | "height") => {
    const node = nodes.get(key)
    if (!node) return prop === "width" ? 160 : 56
    const size = dimensions.get(key) ?? canvasNodeSize(readNode(key, node))
    dimensions.set(key, size)
    return size[prop] ?? (prop === "width" ? 160 : 56)
  }
  const seen = new Set<string>()
  for (const origin of ids("@")) {
    const base = nodes.get(origin)!
    const layout = String(base.get("layout") || "both")
    const vertical = layout === "down"
    const across = (key: string) => dim(key, vertical ? "height" : "width")
    const tall = (key: string) => dim(key, vertical ? "width" : "height")
    const visible = new Map<string, string[]>()
    const span = new Map<string, number>()
    const pending: [string, string, boolean][] = [[origin, "", false]]
    const sequence: string[] = []
    while (pending.length) {
      const [key, p, hidden] = pending.pop()!
      if (seen.has(key)) continue
      seen.add(key)
      const n = nodes.get(key)!
      const skip = !!n.get("skipped") && key !== origin
      patchYMap(n, { concealed: hidden || skip || undefined })
      if (!hidden && !skip) {
        sequence.push(key)
        visible.set(key, [])
        visible.get(p)?.push(key)
      }
      const link = wires.get(key)
      if (!p) {
        if (link) edges.delete(link)
      } else {
        const values = {
          source: p,
          target: key,
          branch: true,
          direction: "none",
          shape: vertical ? "step" : "spline",
          color: n.get("color") || "blue",
        }
        if (link) patchYMap(edges.get(link)!, values)
        else edges.set(crypto.randomUUID(), toYMap(values))
      }
      for (const c of [...ids(key)].reverse()) pending.push([c, skip ? p : key, hidden || !!n.get("folded")])
    }
    const total = (keys: string[]) => keys.reduce((s, k) => s + span.get(k)!, 0)
    for (const key of sequence.reverse()) span.set(key, Math.max(tall(key) + 34, total(visible.get(key)!)))
    const a = Number(base.get(vertical ? "y" : "x")) + across(origin) / 2
    const b = Number(base.get(vertical ? "x" : "y")) + tall(origin) / 2
    const groups = [[] as string[], [] as string[]]
    visible.get(origin)?.forEach((key, i) => groups[layout === "left" ? 1 : layout === "both" ? i % 2 : 0].push(key))
    for (const [side, list] of groups.entries()) {
      const sign = side ? -1 : 1
      const queue: [string[], number, number][] = [[list, a + (sign * across(origin)) / 2, b]]
      while (queue.length) {
        const [keys, edge, mid] = queue.pop()!
        let top = mid - total(keys) / 2
        for (const key of keys) {
          const s = span.get(key)!,
            center = top + s / 2
          const x =
            edge + sign * (vertical ? 58 : 76) + (side ? -across(key) : 0) + (layout === "fish" ? Math.abs(center - b) * 0.5 : 0)
          const y = center - tall(key) / 2
          patchYMap(nodes.get(key)!, { x: vertical ? y : x, y: vertical ? x : y })
          queue.push([visible.get(key)!, x + (side ? 0 : across(key)), center])
          top += s
        }
      }
    }
  }
  return result
}


// An edited topic may take more space. Lay out its branches in the same undo
// step as the text change, and keep hand-positioned topics when the size did
// not change.
export function patchNodeAndTopics(doc: Doc, id: string, patch: Partial<WbNode>) {
  const node = nodesMap(doc).get(id)
  if (!node) return
  const measure = node.has("topic") && ("title" in patch || "fontSize" in patch || "shape" in patch)
  const before = measure ? canvasNodeSize(readNode(id, node)) : null
  patchYMap(node, patch)
  if (!before) return
  const after = canvasNodeSize(readNode(id, node))
  if (before.width !== after.width || before.height !== after.height) editTopics(doc, id, "reflow")
}
