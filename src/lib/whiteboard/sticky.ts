import { z } from "zod"
import type { WbNode } from "./schema"
export const paperKeys = ["fold", "tape", "grid", "kraft", "list", "pin"] as const
export const papers = {
  fold: { name: "Folded corner", color: "#fff1a1" },
  tape: { name: "Lined paper", color: "#fffdf5" },
  grid: { name: "Squared paper", color: "#e6f3ff" },
  kraft: { name: "Torn kraft paper", color: "#efd2a6" },
  list: { name: "Checklist", color: "#e2f4e8" },
  pin: { name: "Pinned note", color: "#ffcecc" },
} as const
export const noteSchema = z.object({
  paper: z.enum(paperKeys),
  modern:z.boolean().optional(),auto:z.boolean().optional(),minHeight:z.number().min(40).max(4000).optional(),
  font:z.enum(["system","song","kai","mono","hei"]).optional(),
  padding:z.tuple([z.number(),z.number(),z.number(),z.number()]).refine(p=>p.every(v=>v>=0&&v<=80)).optional(),
  leading:z.number().min(1).max(3).optional(),gap:z.number().min(0).max(48).optional(),tracking:z.number().min(-1).max(10).optional(),
  decor:z.boolean().optional(),shadow:z.number().int().min(0).max(3).optional(),
  stroke:z.string().regex(/^#[a-f0-9]{6}$/i).optional(),weight:z.number().min(0).max(12).optional(),
  dashed:z.boolean().optional(),radius:z.number().min(0).max(80).optional(),
  scale:z.number().min(.25).max(6).optional(),locked:z.boolean().optional(),collapsed:z.boolean().optional(),
  expandedHeight:z.number().min(40).max(4000).optional(),order:z.number().min(-1500).max(1500).optional(),
  vertical: z.enum(["top", "middle", "bottom"]).optional(),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  underline: z.boolean().optional(),
  strike: z.boolean().optional(),
  handwriting: z.boolean().optional(),
})
export type Note = z.infer<typeof noteSchema>


// A single set of vector paths is used for the six thumbnails, the canvas and the exported diagram.
export function paperArt(paper: Note["paper"], w: number, h: number, fill = papers[paper].color as string, note?:Note) {
  w = Math.min(w, 4000)
  h = Math.min(h, 4000)
  const paths: { d: string; fill: string; opacity: number; stroke?: string }[] = []
  function path(d: string, color: string, opacity = 1, stroke?: string) {
    paths.push({ d, fill: color, opacity, stroke })
  }
  if(note?.decor===false) return [{d:"M0 0H"+w+"V"+h+"H0Z",fill,opacity:1,stroke:undefined}]
  const s = note?.modern ? Math.min(w/320, h/240, note.scale??1) : Math.min(w / 238, h / 192),
    f = 35 * s
  const base = `M0 0H${w}`
  if (paper === "fold") {
    path(base + `V${h - f}L${w - f} ${h}H0Z`, fill)
    path(base + `v${h * 0.136}L0 ${h * 0.19}Z`, "#a96d0d", 0.085)
    path(`M${w - f} ${h}v${-f}h${f}Z`, "#e3c465")
    path(`M${w - f} ${h}l${6 * s} ${-f + 6 * s}L${w} ${h - f}Z`, "#fff9cf")
  } else {
    const tear = Array.from({ length: 40 }, (_, i) => `L${(w * (39 - i)) / 40} ${h - s * ((i * 31 + 3 * i * i) % 7)}`).join("")
    path(base + `V${h}` + (paper === "kraft" ? tear : `H0`) + "Z", fill)
    if (paper === "list") path(base + `v${h / 16}H0Z`, "#489f71", 0.32)
    if (paper === "grid" || paper === "tape") {
      const step = Math.max(8, s * (paper === "grid" ? 16 : 32))
      let lines = ""
      for (let y = paper === "grid" ? step : step * 0.84; y < h; y += step) lines += `M0 ${y}H${w}`
      if (paper === "grid") {
        for (let x = step; x < w; x += step) lines += `M${x} 0V${h}`
        const r = 3.7 * s
        for (let i = 0; i < 10; i++)
          path(`M${(w * (i + 0.5)) / 10 - r} ${12 * s}a${r} ${r} 0 1 1 ${2 * r} 0a${r} ${r} 0 1 1 ${-2 * r} 0`, "#fbfdff", 0.95)
      }
      path(lines, "none", 0.23, "#7997ac")
    }
    if (paper === "tape" || paper === "kraft") {
      const tilt = paper === "tape" ? -5 : 5
      path(
        `M${w * 0.28} ${(-8 - tilt) * s}L${w * 0.72} ${(-8 + tilt) * s}l${-2 * s} ${12 * s}l${2 * s} ${14 * s}L${w * 0.28} ${(18 - tilt) * s}l${2 * s} ${-12 * s}Z`,
        paper === "tape" ? "#f6b498" : "#8ca792",
        0.82
      )
    }
    if (paper === "pin") {
      const factor=note?.modern?.72:1
      function circle(x: number, y: number, r: number, c: string) {
        x*=factor; y*=factor; r*=factor
        path(`M${w / 2 + (x - r) * s} ${y * s}a${r * s} ${r * s} 0 1 1 ${2 * r * s} 0a${r * s} ${r * s} 0 1 1 ${-2 * r * s} 0`, c)
      }
      circle(0.5, 20, 10.5, "#963036")
      circle(0, 16.5, 10.5, "#df5452")
      circle(-3, 13, 4, "#ff9f96")
    }
  }
  return paths
}

export function noteLayout(node: WbNode, w: number, h: number) {
  w = Math.min(w, 4000)
  h = Math.min(h, 4000)
  const note = node.note!
  const list = note.paper === "list"
  const top = h * (note.paper === "pin" ? 0.2 : note.paper === "grid" ? 0.17 : 0.14)
  const height = h - top - h * (note.paper === "fold" ? 0.15 : 0.1)
  const width = w * 0.8
  const lines = node.title.split("\n")
  // Measure whole Unicode code points and keep explicit paragraph breaks.
  function fit(size: number) {
    const rows: { text: string; index: number; done: boolean; first: boolean }[] = []
    for (const [index, line] of lines.entries()) {
      const check = list && line.startsWith("☑ ")
      const available = width / size - (list ? 1.5 : 0)
      let text = "",
        units = 0,
        first = true
      for (const char of check ? line.slice(2) : line) {
        const em = /[\x00-\x7F]/.test(char) ? (/[MW@]/.test(char) ? 1 : 0.66) : 1.04
        if (text && units + em > available) {
          rows.push({ text, index, done: check, first })
          first = false
          text = ""
          units = 0
        }
        text += char
        units += em
      }
      rows.push({ text, index, done: check, first })
    }
    return rows
  }
  let size = node.fontSize
  if (!size) {
    let low = 8,
      high = Math.max(low, Math.round(Math.min(w / 10, h / 8)))
    while (low < high) {
      const test = Math.ceil((low + high) / 2)
      if (fit(test).length * test * 1.45 <= height - 1) low = test
      else high = test - 1
    }
    size = low
  }
  const rows = fit(size),
    lineHeight = size * 1.45
  const align = node.textAlign ?? (list ? "left" : "center")
  const vertical = note.vertical ?? (list ? "top" : "middle")
  const inset = Math.max(0, height - rows.length * lineHeight) * (vertical === "top" ? 0 : vertical === "middle" ? 0.5 : 1)
  return {
    rows,
    size,
    top,
    height,
    width,
    left: w * 0.1,
    lineHeight,
    align,
    vertical,
    inset,
    list,
    family: note.handwriting === false || (list && note.handwriting === undefined) ? "sans-serif" : '"Kaiti SC",STKaiti,KaiTi,serif',
    decoration: [note.underline ? "underline" : "", note.strike ? "line-through" : ""].join(" ").trim() || "none",
  }
}
