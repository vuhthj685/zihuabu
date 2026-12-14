import { type Node as Part } from "prosemirror-model"
import { paperInk } from "./colors"
import { noteMetrics, readNote, fonts, plainDoc } from "./note-doc"
import type { WbNode } from "./schema"
import { paperArt } from "./sticky"

export function noteSvg(
  node: WbNode,
  width: number,
  height: number,
  urls: Map<string, string> | undefined,
  escape: (v: string) => string,
  charWidth: (c: string, mono: boolean) => number
) {
  const note = node.note!,
    collapsed = note.collapsed
  const art = paperArt(note.paper, width, height, node.fillHex, collapsed ? { ...note, decor: false } : note)
    .map(
      ({ d, fill, opacity, stroke }) =>
        '<path d="' +
        d +
        '" fill="' +
        escape(fill) +
        '" opacity="' +
        opacity +
        '"' +
        (stroke ? ' stroke="' + escape(stroke) + '"' : "") +
        "/>"
    )
    .join("")
  const edge = note.weight
    ? '<rect width="' +
      width +
      '" height="' +
      height +
      '" fill="none" rx="' +
      (note.radius ?? 0) +
      '" stroke-width="' +
      note.weight +
      '" stroke="' +
      (note.stroke ?? "#575964") +
      '"' +
      (note.dashed ? ' stroke-dasharray="6 4"' : "") +
      "/>"
    : ""
  const m = noteMetrics(node, width, height)
  const ink = escape(node.strokeHex ?? paperInk(node.fillHex, node.fillOpacity) ?? "#252b36")
  const doc = collapsed ? plainDoc(node.title.split("\n")[0]) : readNote(node)
  const scale = collapsed ? 1 : m.scale,
    room = collapsed ? width - 32 : m.width
  const px = collapsed ? 14 : m.size,
    top = collapsed ? 12 : m.top
  let y = 0,
    content = "",
    number = 0
  const color = (v: unknown) => (typeof v === "string" && /^#[a-f\d]{6}$/i.test(v) ? v : "")
  function paragraph(p: Part, x: number, w: number) {
    const { kind, align, indent, done, leading, gap, tracking } = p.attrs
    const head = kind === "heading" || kind === "subtitle"
    const base = px * (kind === "heading" ? 1.4 : kind === "subtitle" ? 1.14 : 1)
    const line = Math.max(1, Math.min(3, Number(leading) || m.line))
    const letter = Math.max(-1, Math.min(10, Number(tracking ?? note.tracking) || 0)) * scale
    const offset = Math.min(w * 0.7, Math.max(0, Number(indent) || 0) * base * 1.25)
    const max = w - offset
    let spans = "",
      used = 0,
      tall = base
    function flush() {
      const alignAt = align || m.align
      const start = x + offset + Math.max(0, max - used) * (alignAt === "right" ? 1 : alignAt === "center" ? 0.5 : 0)
      content += '<g transform="translate(' + start + " " + (y + tall * (line / 2 + 0.34)) + ')">' + spans + "</g>"
      y += tall * line
      spans = ""
      used = 0
      tall = base
    }
    function run(text: string, n?: Part) {
      const mark = (key: string) => n?.marks.find((v) => v.type.name === key)
      const up = mark("sup"),
        down = mark("sub")
      const size = mark("size") ? Math.min(96, Math.max(8, parseFloat(mark("size")?.attrs.value) || 16)) * scale : base
      const font = mark("font")?.attrs.value
      const family = Object.values(fonts).includes(font) ? font : m.font
      const fg = color(mark("color")?.attrs.value) || (mark("link") ? "#115db3" : ink),
        bg = color(mark("highlight")?.attrs.value)
      const decoration = [
        note.underline || mark("underline") || mark("link") ? "underline" : "",
        done || note.strike || mark("strike") ? "line-through" : "",
      ]
        .join(" ")
        .trim()
      const attrs =
        ' font-family="' +
        escape(family) +
        '" font-weight="' +
        (head || collapsed || note.bold || mark("bold") ? 700 : 400) +
        '" font-style="' +
        (note.italic || mark("italic") ? "italic" : "normal") +
        '" text-decoration="' +
        (decoration || "none") +
        '" fill="' +
        fg +
        '" font-size="' +
        (up || down ? size * 0.75 : size) +
        '" letter-spacing="' +
        letter +
        '"'
      let str = "",
        start = used
      const commit = () => {
        if (!str) return
        if (bg)
          spans +=
            '<rect x="' +
            start +
            '" y="' +
            -size * 0.9 +
            '" width="' +
            (used - start) +
            '" height="' +
            size * 1.18 +
            '" fill="' +
            bg +
            '"/>'
        spans +=
          '<text xml:space="preserve" x="' +
          start +
          '" y="' +
          (up ? -size * 0.42 : down ? size * 0.25 : 0) +
          '"' +
          attrs +
          ">" +
          escape(str) +
          "</text>"
        tall = Math.max(tall, size)
        str = ""
      }
      for (const ch of text) {
        const advance = charWidth(ch, family === fonts.mono) * size + letter
        if (used && used + advance > max) {
          commit()
          flush()
          start = 0
        }
        str += ch
        used += advance
      }
      commit()
    }
    if (kind === "check") run(done ? "☑ " : "☐ ")
    if (kind === "number") run(++number + ". ")
    if (kind === "bullet") run("• ")
    if (kind === "quote") run("│ ")
    p.forEach((n) => {
      if (n.isText) run(n.text!, n)
      else flush()
    })
    flush()
    y += Math.min(48, Math.max(0, Number(gap ?? note.gap) || 0)) * scale
  }
  doc.forEach((n) => {
    if (n.isTextblock) {
      paragraph(n, 0, room)
      return
    }
    if (n.type.name === "rule") {
      y += px
      content += '<path d="M0 ' + y + "h" + room + '" opacity=".35" stroke="' + ink + '"/>'
      y += px
      return
    }
    if (n.type.name === "file") {
      const name = String(n.attrs.name)
      const path = node.attachments?.find((a) => a.name === name)?.path
      const url = path && urls?.get(path)
      if (url && /^data:image\/(png|jpeg|webp|gif|avif);base64,[a-zA-Z0-9+/=]+$/.test(url)) {
        const h = Math.min(180 * scale, room * 0.7)
        content += '<image y="' + y + '" width="' + room + '" height="' + h + '" href="' + url + '"/>'
        y += h + 4
      } else paragraph(plainDoc("[" + name + "]").firstChild!, 0, room)
      return
    }
    if (n.type.name === "table")
      n.forEach((row) => {
        const start = y,
          w = room / row.childCount
        let end = y
        row.forEach((cell, _, i) => {
          y = start + 3
          cell.forEach((p) => paragraph(p, i * w + 4, Math.max(w - 8, 1)))
          end = Math.max(end, y + 3)
        })
        y = end
        row.forEach((_, i, j) => {
          content +=
            '<rect x="' +
            j * w +
            '" y="' +
            start +
            '" width="' +
            w +
            '" height="' +
            (y - start) +
            '" stroke="' +
            ink +
            '" stroke-opacity=".4" fill="none"/>'
        })
      })
  })
  const available = Math.max(1, height - top - (collapsed ? 8 : m.bottom))
  const fit = Math.min(1, available / Math.max(1, y))
  const inset = (available - y * fit) * (m.vertical === "middle" ? 0.5 : m.vertical === "bottom" ? 1 : 0)
  return (
    '<g opacity="' +
    (node.fillOpacity ?? 1) +
    '">' +
    art +
    "</g>" +
    edge +
    '<g transform="translate(' +
    (collapsed ? 16 : m.left) +
    " " +
    (top + inset) +
    ") scale(" +
    fit +
    ')">' +
    content +
    "</g>"
  )
}
