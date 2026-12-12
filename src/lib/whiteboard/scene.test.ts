import { describe, expect, it } from "vitest"
import { Doc } from "yjs"
import { zipSync, strToU8 } from "fflate"
import { readWhiteboard } from "../export/whiteboard"
import { composeScene, loadExpanded } from "./scene"
import { layouts, placeDiagram, traceLinks } from "./diagram-layout"
import { transferObjects } from "./transfer"
import { edgesMap, nodesMap, toYMap } from "./schema"
import { portId } from "./nested"
import { drillFlow, xmind, readXmindFile } from "../../../browser/import-diagram"

function board(...ids: string[]) {
  const doc = new Doc()
  for (const [i, id] of ids.entries()) nodesMap(doc).set(id, toYMap({ title: id, x: i * 240, y: 0, width: 160, height: 64 }))
  return doc
}
function link(doc: Doc, id: string, a: string, b: string) {
  edgesMap(doc).set(id, toYMap({ source: a, target: b, direction: "forward" }))
}
function expand(doc: Doc, id: string, child: string) {
  const n = nodesMap(doc).get(id)!
  n.set("expanded", true)
  n.set("docId", child)
  n.set("docType", "whiteboard")
}
describe("expanded geometry", () => {
  it("keeps the original coordinates and disambiguates repeated ids", () => {
    const root = board("a", "b", "x"),
      a = board("x"),
      b = board("x")
    expand(root, "a", "left")
    expand(root, "b", "right")
    const saved = readWhiteboard(root)
    const scene = composeScene(
      "root",
      saved,
      new Map([
        ["left", readWhiteboard(a)],
        ["right", readWhiteboard(b)],
      ])
    )
    expect(saved.nodes.map((n) => n.x)).toEqual([0, 240, 480])
    expect(scene.nodes.map((n) => n.id)).toEqual(["a", "a/x", "b", "b/x", "x"])
    expect(scene.nodes[4].x).toBeGreaterThanOrEqual(scene.nodes[2].x + scene.frames.get("b")!.width)
    expect(scene.owners.get("b/x")?.board).toBe("right")
  })
  it("stops cycles, skips hidden layers, preserves collapsed view", async () => {
    const root = board("a", "h"),
      a = board("b")
    expand(root, "a", "child")
    expand(root, "h", "hidden")
    expand(a, "b", "root")
    nodesMap(root).get("h")!.set("layer", "secret")
    const data = { ...readWhiteboard(root), layers: [{ id: "secret", title: "test", hidden: true }] }
    const calls: string[] = []
    const boards = await loadExpanded("root", data, async (id) => {
      calls.push(id)
      return readWhiteboard(a)
    })
    expect(calls).toEqual(["child"])
    expect(composeScene("root", data, boards).nodes.map((n) => n.id)).toEqual(["a", "a/b"])
  })
  it("follows boundary wiring through two open frames", () => {
    const root = board("a", "b"),
      p = portId("e", "in"),
      child = board(p, "c"),
      q = portId("w", "in"),
      inner = board(q, "d")
    expand(root, "b", "first")
    expand(child, "c", "second")
    link(root, "e", "a", "b")
    link(child, "w", p, "c")
    link(inner, "v", q, "d")
    const scene = composeScene(
      "root",
      readWhiteboard(root),
      new Map([
        ["first", readWhiteboard(child)],
        ["second", readWhiteboard(inner)],
      ])
    )
    expect(scene.edges.map((e) => [e.source, e.target])).toEqual([["a", "b/c/d"]])
  })
  it("connects a parent edge directly to each inner destination", () => {
    const parent = board("a", "box"),
      port = portId("e", "in"),
      child = board(port, "x", "y")
    expand(parent, "box", "sub")
    link(parent, "e", "a", "box")
    link(child, "e1", port, "x")
    link(child, "e2", port, "y")
    const scene = composeScene("r", readWhiteboard(parent), new Map([["sub", readWhiteboard(child)]]))
    expect(scene.edges.map((e) => e.target)).toEqual(["box/x", "box/y"])
    expect(scene.nodes.some((n) => n.title === port)).toBe(false)
  })
})
describe("transfer", () => {
  for (const direction of ["forward", "reverse", "both"])
    it("keeps internal and crossing edges on round trip: " + direction, () => {
      const parent = board("a", "b", "c", "d", "f"),
        child = board()
      link(parent, "e1", "a", "b")
      link(parent, "e2", "b", "c")
      link(parent, "e3", "c", "d")
      for (const e of edgesMap(parent).values()) e.set("direction", direction)
      const positions = new Map([
        ["b", { x: 0, y: 0 }],
        ["c", { x: 200, y: 50 }],
      ])
      const request = { parent: "r", child: "sub", frame: "f", into: true, positions }
      transferObjects(parent, child, request, (p) => p)
      expect(readWhiteboard(child).edges).toHaveLength(3)
      expect(readWhiteboard(parent).edges).toHaveLength(2)
      transferObjects(parent, child, { ...request, into: false }, (p) => p)
      expect(readWhiteboard(child).nodes).toHaveLength(0)
      expect(
        readWhiteboard(parent)
          .edges.map((e) => e.source + e.target)
          .sort()
      ).toEqual(["ab", "bc", "cd"])
    })
  it("refuses to move a canvas inside itself", () => {
    const parent = board("frame")
    expect(() =>
      transferObjects(
        parent,
        board(),
        { parent: "r", frame: "frame", into: true, positions: new Map([["frame", { x: 0, y: 0 }]]) },
        (p) => p
      )
    ).toThrow()
    expect(nodesMap(parent).size).toBe(1)
  })
})
describe("layout", () => {
  const nodes = Array.from({ length: 36 }, (_, i) => ({
    id: String(i),
    width: 100 + i * 6,
    height: 48 + i * 2,
    parentId: null,
    x: 0,
    y: 0,
  }))
  const links = nodes.map(({ id }, i) => ({ source: id, target: String((i + 1) % 12) }))
  for (const kind of layouts)
    it(kind + " leaves room for every shape", () => {
      const positions = placeDiagram(nodes, links, kind)
      for (const a of nodes)
        for (const b of nodes)
          if (a !== b) {
            const p = positions.get(a.id)!,
              q = positions.get(b.id)!
            if (!(p.x + a.width <= q.x || q.x + b.width <= p.x || p.y + a.height <= q.y || q.y + b.height <= p.y))
              throw Error(a.id + " overlaps " + b.id)
          }
    })
  it("ignores unreachable components in a cycle", () => {
    expect(traceLinks("0", links, "Downstream").size).toBe(12)
  })
})
describe("interchange", () => {
  it("reads sheet names, topic hierarchy and notes from compressed files", async () => {
    const data = [
      { title: "甲", rootTopic: { title: "报价", children: { attached: [{ title: "材料", notes: { plain: { content: "单价" } } }] } } },
      { title: "乙", rootTopic: { title: "生产" } },
    ]
    const text = await readXmindFile(new Blob([Uint8Array.from(zipSync({ "content.json": strToU8(JSON.stringify(data)) }))]))
    const scene = xmind(text)
    expect(scene.nodes.map((n) => n.title)).toEqual(["甲", "报价", "材料", "乙", "生产"])
    expect(scene.nodes[2].description).toBe("单价")
    expect(scene.edges).toHaveLength(1)
  })
  it("rejects a circular foreign document", () => {
    expect(() =>
      drillFlow(JSON.stringify({ rootDiagramId: "a", diagrams: { a: { nodes: [{ id: "n", childDiagramId: "a" }], edges: [] } } }))
    ).toThrow()
  })
  it("does not truncate a 5000-node export scene", () => {
    const node = readWhiteboard(board("x")).nodes[0]
    const nodes = Array.from({ length: 5000 }, (_, i) => ({ ...node, id: String(i), x: (i % 100) * 220, y: Math.floor(i / 100) * 90 }))
    const scene = composeScene("root", { nodes, edges: [] }, new Map())
    expect(scene.nodes.length).toBe(5000)
  })
})
