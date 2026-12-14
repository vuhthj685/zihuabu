// Shared by the editable diagram and the static SVG renderer. The tip is at
// the origin; the connector arrives from the left.
export const capPaths = {
  triangle: "M0 0L-8 -5L-8 5Z",
  open: "M-8 -5L0 0L-8 5",
  diamond: "M0 0L-6 -4L-12 0L-6 4Z",
  dot: "M0 0A4 4 0 1 0 -8 0A4 4 0 1 0 0 0",
  bar: "M0 -6V6"
}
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

type Cubic = [Point, Point, Point, Point]
const halfway = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y)
const add = (p: Point, v: Point, factor = 1): Point => ({ x: p.x + factor * v.x, y: p.y + factor * v.y })

function autoCurve(from: Point, fromSide: Side, to: Point, toSide: Side): Cubic {
  const vertical = fromSide === "top" || fromSide === "bottom"
  if (fromSide === toSide) {
    // Both tangents must leave the same side. The distance along the side
    // sets the bow, even if the two boxes are level.
    const axis = vertical ? "y" : "x"
    const span = vertical ? Math.abs(to.x - from.x) : Math.abs(to.y - from.y)
    const sign = fromSide === "top" || fromSide === "left" ? -1 : 1
    const depth = Math.max(48, Math.min(220, span * 0.32))
    const outer = Math.max(sign * from[axis], sign * to[axis]) + depth
    return [from, offset(from, fromSide, outer - sign * from[axis]), offset(to, toSide, outer - sign * to[axis]), to]
  }
  function control(a: Point, side: Side, b: Point) {
    const d = side === "top" ? a.y - b.y : side === "bottom" ? b.y - a.y : side === "left" ? a.x - b.x : b.x - a.x
    return offset(a, side, d > 0 ? d / 2 : Math.max(12, 0.55 * 25 * Math.sqrt(-d)))
  }
  return [from, control(from, fromSide, to), control(to, toSide, from), to]
}

function bend([a, b, c, d]: Cubic, point: Point): Cubic[] {
  // Split the untouched curve at t=1/2. Translate both inner controls
  // together, so the pointer is on the curve and its two tangents agree.
  const start = halfway(a, b),
    end = halfway(c, d),
    mid = halfway(b, c)
  const left = halfway(start, mid),
    right = halfway(mid, end)
  // Open up the crest on deep bends instead of leaving a narrow V.
  const amount = Math.min(1, distance(halfway(left, right), point) / Math.max(1, distance(a, d) * 0.32))
  const v = {
    x: ((1 - amount) * (right.x - left.x)) / 2 + amount * (d.x - a.x) * 0.28,
    y: ((1 - amount) * (right.y - left.y)) / 2 + amount * (d.y - a.y) * 0.28,
  }
  const scale = Math.min(1, (Math.min(distance(a, point), distance(point, d)) * 0.86) / Math.max(1, Math.hypot(v.x, v.y)))
  const limit = (base: Point, handle: Point) =>
    add(
      base,
      { x: handle.x - base.x, y: handle.y - base.y },
      Math.min(1 - 0.35 * amount, (distance(base, point) * 0.94) / Math.max(1, distance(base, handle)))
    )
  return [
    [a, limit(a, start), add(point, v, -scale), point],
    [point, add(point, v, scale), limit(d, end), d],
  ]
}

// Files created before curve handles could have several intermediate points.
// Interpolate them in order, using one shared tangent at each join.
function through(points: Point[], fromSide: Side, toSide: Side): Cubic[] {
  const tangents = points.map((p, i) => {
    const a = points[i - 1],
      b = points[i + 1]
    if (!a || !b) {
      const end = offset(p, a ? toSide : fromSide, distance(p, a ?? b) * 0.45)
      return { x: (a ? -1 : 1) * (end.x - p.x), y: (a ? -1 : 1) * (end.y - p.y) }
    }
    const scale = (Math.min(distance(a, p), distance(p, b)) * 0.35) / Math.max(1, distance(a, b))
    return { x: (b.x - a.x) * scale, y: (b.y - a.y) * scale }
  })
  return points.slice(1).map((p, i) => [points[i], add(points[i], tangents[i]), add(p, tangents[i + 1], -1), p])
}

function at([a, b, c, d]: Cubic, t: number) {
  const u = 1 - t
  const value = (k: "x" | "y") => a[k] * u * u * u + 3 * b[k] * u * u * t + 3 * c[k] * u * t * t + d[k] * t * t * t
  return { x: value("x"), y: value("y") }
}

export function splineRoute(from: Point, fromSide: Side, to: Point, toSide: Side, points: Point[] = []) {
  const base = autoCurve(from, fromSide, to, toSide)
  const curves = points.length > 1 ? through([from, ...points, to], fromSide, toSide) : points.length ? bend(base, points[0]) : [base]
  const pair = (p: Point) => Math.round(p.x * 100) / 100 + " " + Math.round(p.y * 100) / 100
  const path = "M" + pair(from) + curves.map(([, a, b, c]) => "C" + pair(a) + " " + pair(b) + " " + pair(c)).join("")
  const i = Math.floor(curves.length / 2)
  const label = curves.length % 2 ? at(curves[i], 0.5) : curves[i][0]
  return {
    path,
    label,
    get reach() {
      return curves.flatMap((curve) => [0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1].map((t) => at(curve, t)))
    },
    get controls() {
      return curves.flat()
    },
  }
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
