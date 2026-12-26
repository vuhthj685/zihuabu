"use client"

import { useLayoutEffect, useRef, type ReactNode } from "react"
import { useStore } from "@xyflow/react"
import type { FlowEdge } from "@/lib/whiteboard/use-whiteboard"

type Box = { x: number; y: number; width: number; height: number }
type Point = Pick<Box, "x" | "y">
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max))
const overlaps = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))

// Work in screen pixels. The objects, unlike the controls, scale with the viewport.
function place(bar: HTMLElement, id?: string, edge?: FlowEdge) {
  const flow = bar.closest<HTMLElement>(".react-flow")
  if (!flow) return
  const bounds = flow.getBoundingClientRect()
  const width = bounds.width,
    height = bounds.height
  const box = (el: Element): Box => {
    const b = el.getBoundingClientRect()
    return { x: b.left - bounds.left, y: b.top - bounds.top, width: b.width, height: b.height }
  }
  const nodes = [id, edge?.source, edge?.target].flatMap((key) => {
    if (!key) return []
    const el = flow.querySelector('.react-flow__node[data-id="' + CSS.escape(key) + '"]')
    return el ? [box(el)] : []
  })
  const path = edge
    ? flow.querySelector<SVGPathElement>('.react-flow__edge[data-id="' + CSS.escape(edge.id) + '"] .react-flow__edge-path')
    : null
  const rect = path ? box(path) : nodes[0]
  if (!rect) return
  const samples: Point[] = []
  const matrix = path?.getScreenCTM()
  if (path && matrix) {
    const length = path.getTotalLength()
    for (let i = 0; i <= 32; i++) {
      const p = path.getPointAtLength((length * i) / 32).matrixTransform(matrix)
      samples.push({ x: p.x - bounds.left, y: p.y - bounds.top })
    }
  }
  const visible = samples.filter((p) => p.x > 0 && p.y > 0 && p.x < width && p.y < height)
  const middle = visible[Math.floor(visible.length / 2)] ?? { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
  const avoid = nodes.map((b) => ({ ...b, x: b.x - 5, y: b.y - 5, width: b.width + 10, height: b.height + 10 }))
  for (const panel of flow.querySelectorAll(".react-flow__panel")) {
    if (panel.contains(bar) || panel.clientWidth === 0) continue
    avoid.push(box(panel))
  }
  const fit = (p: Box) => ({ ...p, x: clamp(p.x, 10, width - p.width - 10), y: clamp(p.y, 10, height - p.height - 10) })
  const collision = (b: Box) =>
    avoid.reduce((sum, r) => sum + overlaps(r, b), 0) +
    samples.filter((p) => p.x >= b.x - 5 && p.x <= b.x + b.width + 5 && p.y >= b.y - 5 && p.y <= b.y + b.height + 5).length * 1200
  function best(options: Box[], menu = false) {
    return options
      .map((raw, i) => {
        const b = fit(raw)
        const shift = Math.hypot(b.x - raw.x, b.y - raw.y)
        const travel = Math.hypot(b.x + b.width / 2 - middle.x, b.y + b.height / 2 - middle.y)
        const room = b.y < middle.y ? b.y : height - b.y - b.height
        const cramped = menu ? 0 : Math.max(0, 206 - room) * 0.8
        return { b, score: collision(b) * 8 + cramped + shift * 2 + i * 12 + (menu ? 0 : travel * 0.25) }
      })
      .sort((a, b) => a.score - b.score)[0].b
  }
  const w = bar.offsetWidth,
    h = bar.offsetHeight,
    gap = id ? 31 : 16
  const at = (x: number, y: number) => ({ x, y, width: w, height: h })
  const x = middle.x - w / 2
  const near = visible.filter((p) => p.x >= x - 10 && p.x <= x + w + 10)
  const upper = near.length ? Math.min(...near.map((p) => p.y)) : rect.y
  const lower = near.length ? Math.max(...near.map((p) => p.y)) : rect.y + rect.height
  const pos = best([
    at(x, upper - gap - h),
    at(x, lower + gap),
    ...(path ? [at(x, middle.y - h - 24), at(x, middle.y + 24)] : []),
    at(rect.x - w - gap, middle.y - h / 2),
    at(rect.x + rect.width + gap, middle.y - h / 2),
  ])
  bar.style.left = Math.round(pos.x) + "px"
  bar.style.top = Math.round(pos.y) + "px"
  bar.style.visibility = "visible"
  const popup = bar.querySelector<HTMLElement>("[data-selection-popup]")
  const trigger = bar.querySelector<HTMLElement>('[aria-expanded="true"][data-popup-trigger]')
  if (!popup || !trigger) return
  const t = box(trigger)
  avoid.push(pos)
  // Keep both end menus at the triggering end, even near the viewport edge.
  // A compact grid preserves all six previews when a tall list cannot fit.
  if (popup.dataset.selectionPopup === "tips") {
    popup.toggleAttribute("data-compact", (pos.y < middle.y ? pos.y : height - pos.y - h) < 224)
  }
  popup.style.maxWidth = Math.max(0, width - 22) + "px"
  const mw = popup.offsetWidth
  const sideSpace = Math.max(pos.x, width - pos.x - w) - 18
  const preferredRoom = (pos.y < middle.y ? pos.y : height - pos.y - h) - 18
  const limit =
    preferredRoom >= 111 && (sideSpace < mw || preferredRoom >= 165) ? preferredRoom : Math.max(pos.y, height - pos.y - h) - 18
  const noteMenu = popup.dataset.selectionPopup === "note"
  const beside = sideSpace >= mw && (noteMenu || popup.dataset.selectionPopup === "color" || popup.dataset.selectionPopup === "ink")
  popup.style.maxHeight = Math.min(noteMenu ? 610 : 320, Math.max(72, beside ? height - 22 : limit)) + "px"
  const mh = popup.offsetHeight
  const cx = t.x + t.width / 2 - mw / 2,
    cy = t.y + t.height / 2 - mh / 2
  const pop = (x: number, y: number) => ({ x, y, width: mw, height: mh })
  const above = pop(cx, pos.y - mh - 7),
    below = pop(cx, pos.y + h + 7)
  const options = pos.y < middle.y ? [above, below] : [below, above]
  const side = [pop(pos.x - 7 - mw, cy), pop(pos.x + w + 7, cy)]
  if (t.x > pos.x + w / 2) side.reverse()
  const facingSide = side[0]
  const aligned = [pop(facingSide.x, pos.y + h - mh), pop(facingSide.x, pos.y)]
  const vertical = options.flatMap((o) => [o, { ...o, x: t.x + t.width - mw }, { ...o, x: t.x }])
  const besideNode = beside && id ? [
    pop(Math.min(pos.x, rect.x) - mw - 10, cy),
    pop(Math.max(pos.x + w, rect.x + rect.width) + 10, cy),
  ] : []
  const candidates = [...vertical, facingSide, ...aligned, side[1], ...besideNode]
  const clear = candidates.filter((item) => !overlaps(fit(item), pos))
  const target = best(clear.length ? clear : candidates, true)
  popup.style.left = Math.round(target.x - pos.x) + "px"
  popup.style.top = Math.round(target.y - pos.y) + "px"
  popup.style.visibility = "visible"
}

export function SelectionBar({ id, edge, children, close }: { id?: string; edge?: FlowEdge; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const transform = useStore((s) => s.transform)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const reposition = () => place(el, id, edge)
    reposition()
    // Positioning can change how a toolbar wraps. Don't mutate the observed
    // sizes within the same ResizeObserver delivery (notably on WebKit).
    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(reposition)
    })
    // React Flow can mount this bar during its own node measurement.
    // Subscribe on the next frame so the shallower parent is observed
    // outside that delivery. Initial placement above stays synchronous.
    frame = requestAnimationFrame(() => {
      observer.observe(el)
      if (el.parentElement) observer.observe(el.parentElement)
      const menu = el.querySelector("[data-selection-popup]")
      if (menu) observer.observe(menu)
    })
    return () => { observer.disconnect(); cancelAnimationFrame(frame) }
  }, [id, edge, transform, children])
  useLayoutEffect(() => {
    const el = ref.current
    if (!el?.querySelector("[data-selection-popup]")) return
    function outside(event: PointerEvent) {
      if (!el?.contains(event.target as Node)) close()
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.isComposing) {
        event.preventDefault()
        event.stopPropagation()
        el?.querySelector<HTMLElement>('[data-popup-trigger][aria-expanded="true"]')?.focus({ preventScroll: true })
        close()
      }
    }
    document.addEventListener("pointerdown", outside, true)
    document.addEventListener("keydown", escape, true)
    return () => {
      document.removeEventListener("pointerdown", outside, true)
      document.removeEventListener("keydown", escape, true)
    }
  }, [close])
  return (
    <div
      role="toolbar"
      ref={ref}
      data-selection-tools=""
      className="nodrag nopan nowheel"
      onKeyDown={(e) => {
        if (e.target instanceof HTMLInputElement || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return
        const parent = (e.target as HTMLElement).closest("[data-selection-popup]") ?? e.currentTarget
        const buttons = Array.from(parent.querySelectorAll("button")).filter((b) => !b.disabled && b.offsetWidth)
        const index = buttons.indexOf(e.target as HTMLButtonElement)
        if (index < 0) return
        e.preventDefault()
        buttons[(index + buttons.length + (/Left|Up/.test(e.key) ? -1 : 1)) % buttons.length]?.focus()
      }}
    >
      {children}
    </div>
  )
}
