import type { Box, Point } from "./shapes"

export type Guide = { x1: number; y1: number; x2: number; y2: number }
export const alignments = [
  "Align left",
  "Align horizontal centers",
  "Align right",
  "Align top",
  "Align vertical centers",
  "Align bottom",
  "Space horizontally",
  "Space vertically",
] as const
export function alignBoxes(boxes: Box[], method: (typeof alignments)[number]) {
  if (method === "Space horizontally" || method === "Space vertically") {
    const [axis,size] = method === "Space horizontally" ? ["x","width"] as const : ["y","height"] as const
    const order = boxes.map((box,i)=>({box,i})).sort((a,b)=>a.box[axis]-b.box[axis])
    const positions = boxes.map(({x,y})=>({x,y}))
    if (boxes.length < 3) return positions
    let cursor = order[0].box[axis]
    const last = order[order.length-1].box
    const space = last[axis] + last[size] - cursor - boxes.reduce((total,box)=>total+box[size],0)
    const gap = space < 0 ? 20 : space/(boxes.length-1)
    for (const {i,box} of order) {
      positions[i][axis]=cursor
      cursor+=box[size]+gap
    }
    return positions
  }
  const index = alignments.indexOf(method)
  const [axis, side] = index < 3 ? (["x", "width"] as const) : (["y", "height"] as const)
  const start = Math.min(...boxes.map((b) => b[axis]))
  const end = Math.max(...boxes.map((b) => b[axis] + b[side]))
  return boxes.map((b) => ({ x: b.x, y: b.y, [axis]: start + ((end - start - b[side]) * (index % 3)) / 2 }))
}

// Index the three anchors on each axis once per gesture. All measurements are
// parent-local. Only the tolerance and line weight are screen-space values.
export function snapper(box: Box, others: Box[], grid: number) {
  function axis(horizontal: boolean) {
    const [a, b, size, cross] = horizontal ? (["x", "y", "width", "height"] as const) : (["y", "x", "height", "width"] as const)
    const offsets = [0, 0.5, 1].map((f) => f * box[size])
    const targets = others
      .flatMap((other) => offsets.map((offset, i) => ({ value: other[a] + (other[size] * i) / 2 - offset, other, i })))
      .sort((p, q) => p.value - q.value)
    return (point: Point, tolerance: number) => {
      let low = 0,
        high = targets.length
      while (low < high) {
        const mid = (low + high) >> 1
        if (targets[mid].value < point[a]) low = mid + 1
        else high = mid
      }
      const near =
        targets[low - 1] && (!targets[low] || point[a] - targets[low - 1].value < targets[low].value - point[a])
          ? targets[low - 1]
          : targets[low]
      if (!near || Math.abs(near.value - point[a]) > tolerance) {
        const value = grid && Math.abs(point[a] - box[a]) > tolerance ? Math.round(point[a] / grid) * grid : point[a]
        return { value, lines: () => [] }
      }
      const value = near.value
      const ranges = new Map<number, [number, number]>()
      let i = low
      while (i > 0 && targets[i - 1].value >= value - 0.001) i--
      for (; i < targets.length && targets[i].value <= value + 0.001; i++) {
        const { other, i: anchor } = targets[i]
        const [from, to] = ranges.get(anchor) ?? [Infinity, -Infinity]
        ranges.set(anchor, [Math.min(from, other[b]), Math.max(to, other[b] + other[cross])])
      }
      if (ranges.has(0) && ranges.has(2)) ranges.delete(1)
      return {
        value,
        lines: (at: number) =>
          Array.from(ranges, ([index, [first, last]]) => {
            const pos = value + offsets[index],
              from = Math.min(at, first),
              to = Math.max(at + box[cross], last)
            return horizontal ? { x1: pos, x2: pos, y1: from, y2: to } : { x1: from, x2: to, y1: pos, y2: pos }
          }),
      }
    }
  }
  const x = axis(true),
    y = axis(false)
  return (raw: Point, zoom: number) => {
    const sx = x(raw, 6 / zoom),
      sy = y(raw, 6 / zoom)
    return { position: { x: sx.value, y: sy.value }, guides: [...sx.lines(sy.value), ...sy.lines(sx.value)] }
  }
}
