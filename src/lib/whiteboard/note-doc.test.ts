import { describe, it, expect } from "vitest"
import type { WbNode } from "./schema"
import {
  noteSchemaPM as schema,
  plainDoc,
  noteMetrics,
  readNote,
  writeNote,
  changePaper,
  initialNote,
  replaceNoteText,
  safeLink,
} from "./note-doc"
import { noteSvg } from "./note-svg"
import { escapeXml, charWidth } from "./render-svg"
const make = (title: string) => ({ title, note: initialNote }) as WbNode
describe("canvas notes", () => {
  it("grows without reducing the default type size or centering text", () => {
    const a = noteMetrics(make("订单号".repeat(300)), 320, 240)
    expect(a).toMatchObject({ size: 16, top: 16, left: 16, width: 288, align: "left", vertical: "top", line: 1.6 })
  })
  it("keeps the old plain text and checked tasks readable", () => {
    const old = { ...make("☑ 发货\n复核"), note: { paper: "list" as const }, richText: "bad" }
    expect(writeNote(readNote(old)).title).toBe(old.title)
    const pin = { ...old, ...changePaper(old, "pin") }
    expect(pin.title).toBe(old.title)
    const list = readNote({ ...pin, ...changePaper(pin, "list") })
    expect(list.firstChild?.attrs.done).toBe(true)
    expect(list.lastChild?.attrs.done).toBe(false)
  })
  it("preserves marks and a file when replacing a number in another paragraph", () => {
    const body = schema.node("doc", null, [
      schema.node("file", { name: "订单.png" }),
      schema.node("paragraph", { kind: "check", done: true }, schema.text("识别失败", [schema.mark("bold")])),
      plainDoc("订单号：735").firstChild!,
    ])
    const node = { ...make(""), ...writeNote(body) }
    const changed = replaceNoteText(node, [{ start: node.title.indexOf("735"), from: "735", to: "87654" }])!
    expect(changed.title).toBe("[订单.png]\n☑ 识别失败\n订单号：87654")
    const restored = readNote({ ...node, ...changed })
    expect(restored.child(1).firstChild?.marks[0].type.name).toBe("bold")
    expect(restored.firstChild?.type.name).toBe("file")
    expect(replaceNoteText(node, [{ start: 1, from: "订单", to: "测试" }])).toBeNull()
  })
  it("falls back when a legacy editor has updated the text", () => {
    const old = writeNote(plainDoc("旧"))
    expect(readNote({ ...make(""), ...old, title: "新" }).textContent).toBe("新")
  })
  it("rejects executable links and escapes text in static exports", () => {
    expect(safeLink("javascript:alert(1)")).toBe("")
    expect(safeLink("#node:other")).toBe("#node:other")
    expect(safeLink("https://example.org/")).toBe("https://example.org/")
    const doc = schema.node(
      "doc",
      null,
      schema.node("paragraph", null, schema.text("<script>", [schema.mark("color", { value: "#cc2020" }), schema.mark("bold")]))
    )
    const svg = noteSvg({ ...make(""), ...writeNote(doc) }, 320, 240, undefined, escapeXml, charWidth)
    expect(svg).toContain("#cc2020")
    expect(svg).toContain('font-weight="700"')
    expect(svg).not.toContain("<script>")
    expect(svg).toContain("&lt;script&gt;")
  })
})
