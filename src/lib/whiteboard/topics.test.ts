import { describe, expect, it } from "vitest"
import { Doc } from "yjs"
import { editTopics, topicFields } from "./topics"
import { nodesMap, edgesMap, toYMap } from "./schema"
import { freeSpot } from "./content"

function tree() {
  const doc = new Doc()
  const nodes = nodesMap(doc),
    edges = edgesMap(doc)
  nodes.set("a", toYMap({ ...topicFields("询价"), x: 50, y: 90 }))
  const b = editTopics(doc, "a", "sub", "报价")!
  const c = editTopics(doc, b, "sub", "打样")!
  const parent = (id: string) => [...edges.values()].find((e) => e.get("target") === id && e.get("branch"))?.get("source")
  return { doc, nodes, edges, b, c, parent }
}
describe("topic editing", () => {
  it("keeps children visible when hiding an intermediate topic and restores their original connection", () => {
    const { doc, nodes, b, c, parent } = tree()
    editTopics(doc, b, "fold")
    expect(nodes.get(c)?.get("concealed")).toBe(true)
    editTopics(doc, b, "hide")
    expect(nodes.get(c)?.get("concealed")).toBeFalsy()
    expect(parent(c)).toBe("a")
    editTopics(doc, "a", "restore")
    expect(parent(c)).toBe(b)
  })
  it("rejects loops and moves a branch to a different map with no duplicate wires", () => {
    const { doc, nodes, edges, b, c, parent } = tree()
    editTopics(doc, b, "move", "", c)
    expect(parent(b)).toBe("a")
    nodes.set("second", toYMap({ ...topicFields("新订单"), x: 600, y: 30 }))
    editTopics(doc, b, "move", "", "second")
    expect(parent(b)).toBe("second")
    expect(parent(c)).toBe(b)
    expect(edges.size).toBe(2)
  })
  it("reparents surviving topics and removes links only to deleted items", () => {
    const { doc, nodes, edges, b, c, parent } = tree()
    edges.set("extra", toYMap({ source: "a", target: c }))
    editTopics(doc, b, "promote")
    expect(parent(c)).toBe("a")
    expect(edges.has("extra")).toBe(true)
    editTopics(doc, c, "remove")
    expect(nodes.size).toBe(1)
    expect(edges.size).toBe(0)
  })
  it("places siblings in the requested order without moving the root", () => {
    const { doc, nodes, b } = tree()
    const next = editTopics(doc, b, "peer", "印刷")!
    editTopics(doc, "a", "layout", "", "right")
    editTopics(doc, next, "up")
    const y = (id: string) => Number(nodes.get(id)?.get("y"))
    expect(y(next)).toBeLessThan(y(b))
    expect(y("a")).toBe(90)
  })
  it("finds space for a content block without obscuring a stacked group of cards", () => {
    const center = { x: 5, y: 0 }
    expect(freeSpot(center, 200, 100, [])).toEqual(center)
    const boxes = [-200, -100, 0, 100].map((y) => ({ x: -100, y, width: 200, height: 100 }))
    expect(freeSpot(center, 200, 100, boxes)).toEqual({ x: 228, y: 0 })
  })
})
