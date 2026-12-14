// Shared by the editable diagram and the static SVG renderer. The tip is at
// the origin; the connector arrives from the left.
export const capPaths = {
  triangle: "M0 0L-8 -5L-8 5Z",
  open: "M-8 -5L0 0L-8 5",
  diamond: "M0 0L-6 -4L-12 0L-6 4Z",
  dot: "M0 0A4 4 0 1 0 -8 0A4 4 0 1 0 0 0",
  bar: "M0 -6V6"
}
// Allow a curve leaving a manually chosen side to turn back without grazing
// the corner of the box. React Flow only uses curvature for backward bends.
export const BACKWARD_CURVATURE = 0.55

export function lineMaskBox(points:Point[]) {
  const xs = points.map(p=>p.x), ys=points.map(p=>p.y)
  const x=Math.min(...xs)-128, y=Math.min(...ys)-128
  return {x,y,width:Math.max(...xs)+128-x,height:Math.max(...ys)+128-y}
}

type Point = { x: number; y: number }
type Box = Point & { width: number; height: number }
type Side = "left" | "right" | "top" | "bottom"

function offset(point: Point, side: Side, distance: number) {
  const shift = side === "left" || side === "top" ? -distance : distance
  return side === "top" || side === "bottom" ? { ...point, y: point.y + shift } : { ...point, x: point.x + shift }
}

function blocked(a: Point, b: Point, boxes: Box[]) {
  return boxes.some((box) => {
    const right = box.x + box.width, bottom = box.y + box.height
    if (a.x === b.x) return a.x > box.x && a.x < right && Math.max(a.y, b.y) > box.y && Math.min(a.y, b.y) < bottom
    return a.y > box.y && a.y < bottom && Math.max(a.x, b.x) > box.x && Math.min(a.x, b.x) < right
  })
}

export function parallelOffsets<T>(
  edges: T[], ends: (edge: T) => { source: string; target: string; id: string }, eligible: (edge: T) => boolean
) {
  const groups = new Map<string, string[]>()
  for (const edge of edges.filter(eligible)) {
    const { source, target, id } = ends(edge)
    const key = JSON.stringify([source, target].sort())
    const group = groups.get(key) ?? []
    group.push(id)
    groups.set(key, group)
  }
  const offsets = new Map<string, number>()
  for (const group of groups.values()) if (group.length > 1) {
    group.sort().forEach((id, index) => offsets.set(id, (index - (group.length - 1) / 2) * 18))
  }
  return offsets
}

export function orthogonalPoints(from: Point, fromSide: Side, to: Point, toSide: Side, obstacles: Box[], lane = 0) {
  const a = offset(from, fromSide, 16)
  const b = offset(to, toSide, 16)
  const left = Math.min(a.x, b.x), right = Math.max(a.x, b.x)
  const top = Math.min(a.y, b.y), bottom = Math.max(a.y, b.y)
  const boxes = obstacles
    .filter((box) => box.x < right + 260 && box.x + box.width > left - 260 && box.y < bottom + 260 && box.y + box.height > top - 260)
    .slice(0, 80)
    .map((box) => ({ x: box.x - 12, y: box.y - 12, width: box.width + 24, height: box.height + 24 }))
  const xs = [(a.x + b.x) / 2, a.x, b.x, ...boxes.flatMap((box) => [box.x - 8, box.x + box.width + 8])]
  const ys = [(a.y + b.y) / 2, a.y, b.y, ...boxes.flatMap((box) => [box.y - 8, box.y + box.height + 8])]
  const horizontal = fromSide === "left" || fromSide === "right"
  const laneRoute = horizontal
    ? [a, { x: a.x, y: (a.y + b.y) / 2 + lane }, { x: b.x, y: (a.y + b.y) / 2 + lane }, b]
    : [a, { x: (a.x + b.x) / 2 + lane, y: a.y }, { x: (a.x + b.x) / 2 + lane, y: b.y }, b]
  const candidates = [
    ...(lane ? [laneRoute] : []),
    ...xs.map((x) => [a, { x, y: a.y }, { x, y: b.y }, b]),
    ...ys.map((y) => [a, { x: a.x, y }, { x: b.x, y }, b]),
  ]
  let best: Point[] | null = null
  let bestCost = Infinity
  for (const points of candidates) {
    let cost = 0
    if (points.some((point, i) => {
      if (!i) return false
      const last = points[i - 1]
      cost += Math.abs(point.x - last.x) + Math.abs(point.y - last.y) + 8
      return blocked(last, point, boxes)
    })) continue
    if (points === laneRoute) { best = points; break }
    if (cost < bestCost) { best = points; bestCost = cost }
  }
  return best ? [from, ...best, to].filter((p, i, all) => i === 0 || p.x !== all[i - 1].x || p.y !== all[i - 1].y) : null
}

export function polyline(points: Point[]) {
  const path = points.map(({ x, y }, i) => `${i === 0 ? "M" : "L"} ${x} ${y}`).join(" ")
  const lengths = points.slice(1).map((point, i) => Math.hypot(point.x - points[i].x, point.y - points[i].y))
  let target = lengths.reduce((a, b) => a + b, 0) / 2
  for (const [i, length] of lengths.entries()) {
    if (target <= length && length > 0) {
      const a = points[i], b = points[i + 1], t = target / length
      return { path, label: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, reach: points }
    }
    target -= length
  }
  return { path, label: points[0], reach: points }
}
