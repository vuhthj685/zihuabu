import { z } from "zod"

export const views = ["grid", "kanban", "gantt", "gallery", "calendar"] as const
export const viewLabels = {
  grid: "Data table",
  kanban: "Kanban",
  gantt: "Gantt chart",
  gallery: "Gallery",
  calendar: "Calendar",
} as const
const short = z.string().max(1000)
export const recordSchema = z.object({
  id: short,
  name: short,
  status: z.number().int().min(0).max(2),
  owner: short,
  start: z.iso.date(),
  end: z.iso.date(),
  after: short.optional(),
  cover: short.optional(),
  page: short.optional(),
  milestone: z.boolean().optional(),
  values: z.array(short).optional(),
})
export type Row = z.infer<typeof recordSchema>
export type View = (typeof views)[number]
export const contentSchema = z.object({
  kind: z.enum(["task", "highlight", "columns", "formula", "button", "sync", "table", "records"]),
  text: z.string().max(50000).optional(),
  done: z.boolean().optional(),
  date: short.optional(),
  priority: short.optional(),
  cells: z
    .array(z.array(z.string().max(5000)).max(32))
    .max(500)
    .optional(),
  ratio: z.number().optional(),
  merged: z.array(short).optional(),
  widths: z.array(z.number()).optional(),
  view: z.enum(views).optional(),
  rows: z.array(recordSchema).max(5000).optional(),
  fields: z.array(short).max(32).optional(),
})
export type Block = z.infer<typeof contentSchema>
export function readExtras(get: (key: string) => unknown) {
  const block = get("block"),
    tags = get("tags"),
    topic = get("topic")
  return {
    ...(block ? { block: contentSchema.safeParse(block).data } : {}),
    ...(Array.isArray(tags) ? { tags: tags.filter((s): s is string => typeof s === "string" && s.length <= 80).slice(0, 32) } : {}),
    ...(typeof topic === "string"
      ? {
          topic,
          summary: typeof get("summary") === "string" ? (get("summary") as string) : undefined,
          boundary: get("boundary") === true,
          folded: get("folded") === true,
          skipped: get("skipped") === true,
          concealed: get("concealed") === true,
          layout: typeof get("layout") === "string" ? (get("layout") as string) : undefined,
        }
      : {}),
  }
}
export function blockText(block: Block) {
  return [
    block.text,
    block.date,
    ...(block.cells ?? []).map((row) => row.join("   ")),
    ...(block.rows ?? []).map((row) => [row.name, row.owner, row.start, row.end, ...(row.values ?? [])].join("  ")),
  ]
    .filter(Boolean)
    .join("\n")
}
export function newRecord(name: string): Row {
  const now = new Date(),
    start = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
  return { id: crypto.randomUUID(), name, owner: "", start, end: start, status: 0 }
}

type Box = { x: number; y: number; width: number; height: number }

// Project obstacles onto the two axes through the insertion point. Skip whole
// intervals at once, including when many existing cards overlap each other.
export function freeSpot(center: { x: number; y: number }, width: number, height: number, boxes: Box[]) {
  const blocked = boxes.map((b) => ({
    left: b.x - width / 2 - 28 - center.x,
    right: b.x + b.width + width / 2 + 28 - center.x,
    top: b.y - height / 2 - 28 - center.y,
    bottom: b.y + b.height + height / 2 + 28 - center.y,
  }))
  const horizontal = blocked.filter((r) => r.top < 0 && r.bottom > 0).map((r) => [r.left, r.right])
  const vertical = blocked.filter((r) => r.left < 0 && r.right > 0).map((r) => [r.top, r.bottom])
  function distance(intervals: number[][], sign: number) {
    const ranges = intervals.map(([a, b]) => (sign > 0 ? [a, b] : [-b, -a])).sort((a, b) => a[0] - b[0])
    let d = 0
    for (const [start, end] of ranges) {
      if (start >= d) break
      d = Math.max(d, end)
    }
    return sign * d
  }
  const offsets = [
    [distance(horizontal, 1), 0],
    [0, distance(vertical, 1)],
    [distance(horizontal, -1), 0],
    [0, distance(vertical, -1)],
  ]
  const [dx, dy] = offsets.sort(([x, y], [u, v]) => Math.abs(x + y) - Math.abs(u + v))[0]
  return { x: center.x + dx, y: center.y + dy }
}
