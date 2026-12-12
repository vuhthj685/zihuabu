"use client"
import { useEffect, type RefObject } from "react"
import { useReactFlow, useViewport } from "@xyflow/react"
import { useTranslations } from "@/lib/i18n/client"

// Normalize before React Flow's Mac pinch multiplier sees a physical wheel.
// Work in log space so reversing a notch reverses its scale change.
export function useCanvasZoom(area: RefObject<HTMLDivElement | null>, enabled: boolean, smooth: boolean) {
  const flow = useReactFlow()
  useEffect(() => {
    const el = area.current
    if (!el || !enabled) return
    let remaining = 0,
      frame = 0,
      x = 0,
      y = 0
    function stop() {
      cancelAnimationFrame(frame)
      frame = remaining = 0
    }
    function tick() {
      const v = flow.getViewport()
      const step = Math.max(-1, Math.min(1, smooth && Math.abs(remaining) > 0.012 ? remaining * 0.42 : remaining))
      const zoom = Math.min(3, Math.max(0.1, v.zoom * Math.pow(1.08, step)))
      const scale = zoom / v.zoom
      void flow.setViewport({ x: x - (x - v.x) * scale, y: y - (y - v.y) * scale, zoom })
      remaining -= step
      if (zoom === 3 || zoom === 0.1) remaining = 0
      frame = remaining ? requestAnimationFrame(tick) : 0
    }
    function wheel(e: WheelEvent) {
      if (!e.ctrlKey && !e.metaKey) {
        stop()
        return
      }
      e.preventDefault()
      e.stopPropagation()
      if (!e.deltaY || !el) return
      const bounds = el.getBoundingClientRect()
      x = e.clientX - bounds.left
      y = e.clientY - bounds.top
      const delta = Math.abs(e.deltaY)
      const steps = e.deltaMode === 1 ? delta / 3 : e.deltaMode === 2 ? 1 : Math.min(delta / 32, 0.2 + delta / 125)
      remaining = Math.max(-3, Math.min(3, remaining - Math.sign(e.deltaY) * Math.min(1, steps)))
      if (!frame) frame = requestAnimationFrame(tick)
    }
    el.addEventListener("wheel", wheel, { capture: true, passive: false })
    el.addEventListener("pointerdown", stop, true)
    return () => {
      stop()
      el.removeEventListener("wheel", wheel, true)
      el.removeEventListener("pointerdown", stop, true)
    }
  }, [area, enabled, flow, smooth])
}

export function ZoomReadout() {
  const t = useTranslations()
  const { zoom } = useViewport()
  const flow = useReactFlow()
  return (
    <button
      type="button"
      className="bg-sheet text-[10px] text-graphite tabular-nums py-1"
      title={t("Reset zoom")}
      aria-label={t("Reset zoom")}
      onDoubleClick={() => void flow.zoomTo(1)}
    >
      {Math.round(zoom * 100)}%
    </button>
  )
}
