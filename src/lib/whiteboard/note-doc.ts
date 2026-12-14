import { Schema, type Node as PNode, type MarkSpec, type DOMOutputSpec } from "prosemirror-model"
import type { WbNode } from "./schema"
import { EditorState } from "@tiptap/pm/state"
import { noteSchema as validatedNote, type Note, noteLayout } from "./sticky"

export const fonts = {
  system: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif',
  song: '"Songti SC",SimSun,serif',
  kai: '"Kaiti SC",STKaiti,KaiTi,serif',
  mono: "Menlo,Consolas,monospace",
  hei: 'SimHei,"Heiti SC",sans-serif',
}
export const kinds = ["body", "heading", "subtitle", "bullet", "number", "check", "quote"] as const
const oneOf = (v: unknown, list: readonly string[], fallback = "") => (typeof v === "string" && list.includes(v) ? v : fallback)
export function safeLink(v: unknown) {
  if (typeof v !== "string" || v.length > 2048) return ""
  if (/^#node:[\w%/-]+$/.test(v)) return v
  try {
    const url = new URL(v)
    return ["http:", "https:", "mailto:", "tel:"].includes(url.protocol) ? url.href : ""
  } catch {
    return ""
  }
}
const simple = (tag: string, alias?: string): MarkSpec => ({
  parseDOM: [{ tag }, ...(alias ? [{ tag: alias }] : [])],
  toDOM: () => [tag, 0],
})
function cleanColor(s: string) {
  if (/^#[a-f\d]{6}$/i.test(s)) return s
  const rgb = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(s)
  return rgb
    ? "#" +
        rgb
          .slice(1)
          .map((k) => Math.min(255, Number(k)).toString(16).padStart(2, "0"))
          .join("")
    : ""
}
function styled(prop: string, clean: (s: string) => string): MarkSpec {
  return {
    attrs: { value: {} },
    parseDOM: [{ style: prop, getAttrs: (s) => (clean(s) ? { value: clean(s) } : false) }],
    toDOM: (m) => ["span", { style: prop + ":" + clean(String(m.attrs.value)) }, 0],
  }
}
export const noteSchemaPM = new Schema({
  nodes: {
    doc: { content: "block+" },
    text: { group: "inline" },
    paragraph: {
      content: "inline*",
      group: "block",
      attrs: {
        kind: { default: "body" },
        align: { default: "" },
        indent: { default: 0 },
        done: { default: false },
        leading: { default: 0 },
        gap: { default: null },
        tracking: { default: null },
      },
      parseDOM: [
        { tag: "h1", attrs: { kind: "heading" } },
        { tag: "h2", attrs: { kind: "subtitle" } },
        { tag: "h3", attrs: { kind: "subtitle" } },
        { tag: "blockquote", attrs: { kind: "quote" } },
        { tag: "li", getAttrs: (el) => ({ kind: el.parentElement?.tagName === "OL" ? "number" : "bullet" }) },
        { tag: "p", getAttrs: (el) => ({ align: el.style.textAlign, kind: oneOf(el.dataset.kind, kinds, "body") }) },
        { tag: "div" },
      ],
      toDOM: (n) => {
        const a = n.attrs,
          kind = oneOf(a.kind, kinds, "body")
        const style = [
          "text-align:" + (oneOf(a.align, ["left", "right", "center", "justify"]) || "inherit"),
          "margin-left:" + Math.min(8, Math.max(0, Number(a.indent) || 0)) * 1.25 + "em",
          a.leading ? "line-height:" + Math.max(1, Math.min(3, Number(a.leading))) : "",
          a.gap !== null ? "margin-bottom:" + Math.min(48, Math.max(0, Number(a.gap))) + "px" : "",
          a.tracking !== null ? "letter-spacing:" + Math.min(10, Math.max(-1, Number(a.tracking))) + "px" : "",
        ].join(";")
        const attrs = { "data-kind": kind, "data-done": a.done ? "yes" : "no", style }
        if (kind === "check")
          return [
            "p",
            attrs,
            ["input", { contenteditable: "false", type: "checkbox", class: "nodrag nopan", ...(a.done ? { checked: "checked" } : {}) }],
            ["span", 0],
          ] as DOMOutputSpec
        return ["p", attrs, ["span", 0]] as DOMOutputSpec
      },
    },
    hard_break: { inline: true, group: "inline", selectable: false, parseDOM: [{ tag: "br" }], toDOM: () => ["br"] },
    rule: { group: "block", parseDOM: [{ tag: "hr" }], toDOM: () => ["hr"] },
    file: {
      group: "block",
      atom: true,
      attrs: { name: { default: "" } },
      toDOM: (n) => [
        "div",
        { "data-file": String(n.attrs.name).slice(0, 255), contenteditable: "false" },
        String(n.attrs.name).slice(0, 255),
      ],
    },
    table: { group: "block", content: "row+", isolating: true, parseDOM: [{ tag: "table" }], toDOM: () => ["table", ["tbody", 0]] },
    row: { content: "cell+", parseDOM: [{ tag: "tr" }], toDOM: () => ["tr", 0] },
    cell: { content: "paragraph+", isolating: true, parseDOM: [{ tag: "th" }, { tag: "td" }], toDOM: () => ["td", 0] },
  },
  marks: {
    bold: {
      ...simple("strong", "b"),
      parseDOM: [{ tag: "strong" }, { tag: "b" }, { style: "font-weight", getAttrs: (v) => (/bold|[6-9]00/.test(v) ? null : false) }],
    },
    italic: { ...simple("em", "i"), parseDOM: [{ tag: "i" }, { tag: "em" }, { style: "font-style=italic" }] },
    underline: {
      ...simple("u"),
      parseDOM: [{ tag: "u" }, { style: "text-decoration", getAttrs: (s) => (s.includes("underline") ? null : false) }],
    },
    strike: simple("s", "del"),
    sup: { ...simple("sup"), excludes: "sub" },
    sub: { ...simple("sub"), excludes: "sup" },
    color: styled("color", cleanColor),
    highlight: styled("background-color", cleanColor),
    size: styled("font-size", (s) => (/^\d+(\.\d+)?px$/.test(s) ? Math.max(8, Math.min(96, parseFloat(s))) + "px" : "")),
    font: styled("font-family", (s) => Object.values(fonts).find((f) => f.replaceAll(" ", "") === s.replaceAll(" ", "")) ?? ""),
    link: {
      attrs: { href: {} },
      inclusive: false,
      parseDOM: [
        { tag: "a[href]", getAttrs: (el) => (safeLink(el.getAttribute("href")) ? { href: safeLink(el.getAttribute("href")) } : false) },
      ],
      toDOM: (m) => ["a", { href: safeLink(m.attrs.href) || undefined, target: "_blank", rel: "noopener noreferrer" }, 0],
    },
  },
})
export function plainDoc(title: string, list = false) {
  const s = noteSchemaPM
  return s.node(
    "doc",
    null,
    title.split("\n").map((raw) => {
      const done = list && raw.startsWith("☑ "),
        text = done ? raw.slice(2) : raw
      return s.node("paragraph", { kind: list ? "check" : "body", done }, text ? s.text(text) : undefined)
    })
  )
}
export function noteText(doc: PNode) {
  const lines: string[] = []
  doc.descendants((n) => {
    if (n.type.name === "file") lines.push("[" + n.attrs.name + "]")
    if (n.isTextblock) {
      lines.push((n.attrs.kind === "check" && n.attrs.done ? "☑ " : "") + n.textBetween(0, n.content.size, "", "\n"))
      return false
    }
  })
  return lines.join("\n")
}
export function readNote(node: WbNode) {
  if (node.richText && node.richText.length < 8000000)
    try {
      const doc = noteSchemaPM.nodeFromJSON(JSON.parse(node.richText))
      doc.check()
      if (doc.type === noteSchemaPM.topNodeType && noteText(doc) === node.title) return doc
    } catch {
      /* A legacy/plain editor can still provide the complete text. */
    }
  return plainDoc(node.title, node.note?.paper === "list")
}
export function writeNote(doc: PNode) {
  return { title: noteText(doc), richText: JSON.stringify(doc.toJSON()) }
}
// Map offsets in the searchable title back to text blocks. Generated check marks and filenames are not editable text.
export function replaceNoteText(node: WbNode, edits: { start: number; from: string; to: string }[]) {
  const doc = readNote(node),
    tr = EditorState.create({ doc }).tr
  const positions: { start: number; end: number; pos: number }[] = []
  let offset = 0
  doc.descendants((part, pos) => {
    if (part.type.name === "file") offset += String(part.attrs.name).length + 3
    if (!part.isTextblock) return
    if (part.attrs.kind === "check" && part.attrs.done) offset += 2
    positions.push({ start: offset, end: offset + part.content.size, pos: pos + 1 })
    offset += part.content.size + 1
    return false
  })
  for (const edit of [...edits].reverse()) {
    const block = positions.find((p) => p.start <= edit.start && p.end >= edit.start + edit.from.length)
    if (!block) return null
    const from = block.pos + edit.start - block.start
    tr.insertText(edit.to, from, from + edit.from.length)
  }
  return writeNote(tr.doc)
}
export function changePaper(node: WbNode, paper: Note["paper"]) {
  const before = node.note!.paper
  const patch: Partial<WbNode> = { note: { ...node.note!, paper }, fillHex: undefined, fillOpacity: undefined }
  if (before !== "list" && paper !== "list") return patch
  const children: PNode[] = []
  readNote(node).forEach((n) => {
    if (
      n.type.name === "paragraph" &&
      ((paper === "list" && n.attrs.kind === "body") || (paper !== "list" && n.attrs.kind === "check"))
    ) {
      const done = paper === "list" && n.textContent.startsWith("☑ ")
      const content = done
        ? n.content.cut(2)
        : paper !== "list" && n.attrs.done
          ? plainDoc("☑ ").firstChild!.content.append(n.content)
          : n.content
      children.push(n.type.create({ ...n.attrs, kind: paper === "list" ? "check" : "body", done }, content))
    } else children.push(n)
  })
  return { ...patch, ...writeNote(noteSchemaPM.node("doc", null, children)) }
}
export function noteMetrics(node: WbNode, width: number, height: number) {
  const note = node.note!,
    old = !note.modern
  const legacy = old ? noteLayout(node, width, height) : null
  const pad = note.padding ?? [16, 16, 16, 16]
  const scale = note.scale ?? 1
  const extra = note.decor === false ? 0 : note.paper === "pin" ? 14 : note.paper === "grid" ? 9 : 0
  const top = legacy?.top ?? Math.min((pad[0] + extra) * scale, Math.max(0, height - 36) * 0.5)
  const left = legacy?.left ?? Math.min(pad[3] * scale, Math.max(0, width - 32) * 0.5)
  return {
    top,
    left,
    width: legacy?.width ?? Math.max(32, width - left - pad[1] * scale),
    bottom: legacy ? height - legacy.height - top : Math.min(pad[2] * scale, Math.max(0, height - 36) * 0.5),
    align: legacy?.align ?? node.textAlign ?? "left",
    vertical: legacy?.vertical ?? note.vertical ?? "top",
    font: note.font ? fonts[note.font] : (legacy?.family ?? fonts.system),
    size: legacy?.size ?? (node.fontSize ?? 16) * scale,
    line: note.leading ?? (old ? 1.45 : 1.6),
    scale,
  }
}
export const initialNote = { paper: "fold", modern: true, vertical: "top", auto: true, minHeight: 240, font: "system" } as const
export function newNote(): Partial<WbNode> {
  const base = { note: { ...initialNote }, width: 320, height: 240, title: "", fontSize: 16, textAlign: "left" as const }
  try {
    const data = JSON.parse(localStorage.getItem("canvas-note-preset") ?? "null")
    if (!data) return base
    const note = validatedNote.safeParse(data.note)
    if (!note.success) return base
    const hex = (v: unknown) => (typeof v === "string" && /^#[\da-f]{6}$/i.test(v) ? v : undefined)
    const num = (v: number, min: number, max: number) => Math.min(max, Math.max(min, Number(v) || min))
    return {
      ...base,
      note: note.data,
      width: num(data.width, 120, 4000),
      height: num(data.height, 80, 4000),
      fontSize: num(data.fontSize, 8, 64),
      textAlign: data.textAlign === "right" || data.textAlign === "center" ? data.textAlign : "left",
      fillOpacity: num(data.fillOpacity ?? 1, 0, 1),
      strokeHex: hex(data.strokeHex),
      fillHex: hex(data.fillHex),
    }
  } catch {
    return base
  }
}
