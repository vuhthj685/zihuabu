import { describe, expect, it } from "vitest"
import { Doc } from "yjs"

import { readWhiteboard } from "@/lib/export/whiteboard"

import { boundaryPositions, externalPorts, internalEnds, portId, portsInUse } from "./nested"
import { edgesMap, nodesMap, toYMap } from "./schema"

describe("nested canvas connections", () => {
  it("keeps the outside connection ID when a two-way arrow enters and leaves the same canvas", () => {
    const doc = new Doc()
    try {
      nodesMap(doc).set("outer", toYMap({ title: "Review" }))
      nodesMap(doc).set("nested", toYMap({ title: "Assembly" }))
      edgesMap(doc).set("e", toYMap({ source: "outer", target: "nested", direction: "both" }))
      const board = readWhiteboard(doc)
      expect(externalPorts(board, "nested")).toEqual([
        { id: portId("e", "in"), edgeId: "e", side: "in", title: "Review" },
        { id: portId("e", "out"), edgeId: "e", side: "out", title: "Review" },
      ])
    } finally { doc.destroy() }
  })

  it("retains orphaned in-use ports and every internal endpoint after reloading the child", () => {
    const doc = new Doc()
    try {
      const port = portId("e", "in")
      nodesMap(doc).set(port, toYMap({ title: "Review", x: -200, y: -40 }))
      nodesMap(doc).set("first", toYMap({ x: 20, y: 0 }))
      nodesMap(doc).set("second", toYMap({ x: 20, y: 240 }))
      edgesMap(doc).set("a", toYMap({ source: port, target: "first" }))
      edgesMap(doc).set("b", toYMap({ source: port, target: "second" }))
      const board = readWhiteboard(doc)
      const ports = portsInUse(board)
      expect(ports).toEqual([{ id: port, side: "in", edgeId: "e", title: "Review", detached: true }])
      expect(internalEnds(board.edges, port)).toEqual(["first", "second"])
      expect(boundaryPositions(board.nodes, ports)).toEqual([{ ...ports[0], x: -180, y: 0 }])
    } finally { doc.destroy() }
  })
})
