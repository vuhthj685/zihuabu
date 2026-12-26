import { expect, it } from "vitest"
import * as Y from "yjs"
import { alignBoxes, snapper } from "./alignment"
import { readEdge, readNode, patchYMap } from "./schema"
import { noteLayout } from "./sticky"

const a = { x: 37, y: 12, width: 60, height: 40 }
const b = { x: 247, y: 105, width: 82, height: 80 }

it("snaps to off-grid centers at a screen-pixel tolerance and uses the grid away from magnets", () => {
  const snap = snapper(a, [b], 20)
  expect(snap({ x: 255, y: 128 }, 2)).toEqual({
    position: { x: 258, y: 125 },
    guides: [
      { x1: 288, x2: 288, y1: 105, y2: 185 },
      { x1: 247, x2: 329, y1: 145, y2: 145 },
    ],
  })
  expect(snap({ x: 254, y: 129 }, 2)).toEqual({ position: { x: 260, y: 120 }, guides: [] })
  // At 50% both anchors qualify. Pick the closest one on each axis.
  expect(snap({ x: 250, y: 134 }, 0.5).position).toEqual({ x: 247, y: 125 })
  expect(snap({ x: 254, y: 134 }, 0.5).position).toEqual({ x: 258, y: 125 })
})
it("shows both edge guides without a third line crossing equal-height titles", () => {
  const snap = snapper(a, [{ ...a, x: 200 }], 0)
  expect(snap({ x: 25, y: 13 }, 1).guides).toEqual([
    { x1: 25, x2: 260, y1: 12, y2: 12 },
    { x1: 25, x2: 260, y1: 52, y2: 52 },
  ])
})
it("aligns mixed sizes on one axis without disturbing the other", () => {
  expect(alignBoxes([a, b], "Align horizontal centers")).toEqual([
    { x: 153, y: 12 },
    { x: 142, y: 105 },
  ])
  expect(alignBoxes([a, b], "Align vertical centers")).toEqual([
    { x: 37, y: 78.5 },
    { x: 247, y: 58.5 },
  ])
  for (const [method, axis, value] of [
    ["Align left", "x", 37],
    ["Align top", "y", 12],
    ["Align right", "x", 329],
    ["Align bottom", "y", 185],
  ] as const) {
    const pos = alignBoxes([a, b], method)
    for (const [i, p] of pos.entries())
      expect(p[axis] + (method === "Align right" ? [a, b][i].width : method === "Align bottom" ? [a, b][i].height : 0)).toBe(value)
  }
})
it("ignores untrusted paints and invalid paper types, and deletes overrides on reset", () => {
  const map = new Y.Doc().getMap()
  patchYMap(map, { note: { paper: "other" }, fillHex: "url(#test)", strokeHex: '#aabbcc" onload="', fillOpacity: -1 })
  expect(readNode("a", map).note).toBeUndefined()
  expect(readNode("a", map).fillHex).toBeUndefined()
  expect(readNode("a", map).fillOpacity).toBe(0)
  expect(readEdge("b", map).strokeHex).toBeUndefined()
  patchYMap(map, { fillHex: "#123abc", strokeHex: "#aaccff" })
  expect(readNode("a", map).fillHex).toBe("#123abc")
  expect(readEdge("b", map).strokeHex).toBe("#aaccff")
  patchYMap(map, { fillHex: undefined, strokeHex: undefined })
  expect(readNode("a", map).fillHex).toBeUndefined()
  expect(readEdge("b", map).strokeHex).toBeUndefined()
})
it("scales Chinese text to fit and respects fixed font size", () => {
  const map = new Y.Doc().getMap()
  patchYMap(map, { note: { paper: "list" }, title: "打样\n☑ 确认色号" })
  const sticky = readNode("n", map)
  const small = noteLayout(sticky, 238, 192)
  expect(small.rows[1].done).toBe(true)
  expect(noteLayout(sticky, 476, 384).size).toBeGreaterThan(small.size)
  expect(noteLayout({ ...sticky, title: "报价与交期".repeat(12) }, 238, 192).size).toBeLessThan(small.size)
  expect(noteLayout({ ...sticky, fontSize: 18 }, 476, 384).size).toBe(18)
})

it("evens out gaps in visual order without swapping cards or changing the other coordinate", () => {
  const c = { x: 147, y: 45, width: 50, height: 45 }
  expect(alignBoxes([b,c,a], "Space horizontally")).toEqual([{x:247,y:105},{x:147,y:45},{x:37,y:12}])
  expect(alignBoxes([a,b,{...c,x:115}], "Space horizontally")[2]).toEqual({x:147,y:45})
  const crowded=alignBoxes([a,{...a,y:13},{...a,y:14}], "Space vertically")
  expect(crowded[1].y).toBeGreaterThanOrEqual(crowded[0].y+40)
})
