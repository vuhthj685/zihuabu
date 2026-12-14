"use client"
import { useEffect, useState, useRef, type RefObject } from "react"
import { useReactFlow, useViewport } from "@xyflow/react"
import { useTranslations } from "@/lib/i18n/client"

export const MIN_ZOOM = 0.05
export const MAX_ZOOM = 5

// Normalize before React Flow's Mac pinch multiplier sees a physical wheel.
// Work in log space so reversing a notch reverses its scale change.
export function useCanvasZoom(area: RefObject<HTMLDivElement | null>, enabled: boolean, smooth: boolean, stepPercent: number) {
  const flow = useReactFlow()
  useEffect(() => {
    const el = area.current
    if (!el || !enabled) return
    const factor = 1 + stepPercent / 100
    let lastFrame = 0
    let remaining = 0,
      frame = 0,
      x = 0,
      y = 0
    function stop() {
      cancelAnimationFrame(frame)
      frame = remaining = 0
    }
    function tick(now: number) {
      const v = flow.getViewport()
      const elapsed = lastFrame ? Math.min(32, now - lastFrame) : 16
      lastFrame = now
      const portion = smooth && Math.abs(remaining) > 0.01 ? 1 - Math.exp(-elapsed / 26) : 1
      const cap = smooth ? Math.log(1.08) / Math.log(factor) : 1
      const step = Math.max(-cap, Math.min(cap, remaining * portion))
      const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.zoom * Math.pow(factor, step)))
      const scale = zoom / v.zoom
      void flow.setViewport({ x: x - (x - v.x) * scale, y: y - (y - v.y) * scale, zoom })
      remaining -= step
      if (zoom === MAX_ZOOM || zoom === MIN_ZOOM) remaining = 0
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
      // Browsers expose deltas, not hardware identity. Preserve fine pinch
      // deltas and treat a line/page or a large pixel pulse as one notch.
      const steps = e.deltaMode !== 0 ? 1 : Math.min(1, delta / 48)
      if (!frame) lastFrame = 0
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
  }, [area, enabled, flow, smooth, stepPercent])
}

export function ZoomReadout() {
  const t = useTranslations()
  const { zoom } = useViewport()
  const label = useRef<HTMLLabelElement>(null)
  useEffect(() => {
    const flowElement = label.current?.closest<HTMLElement>(".react-flow")
    flowElement?.style.setProperty("--port-scale", String(1 / zoom))
  }, [zoom])
  const flow = useReactFlow()
  const [draft, setDraft] = useState<string | null>(null)
  const discard = useRef(false)
  const percent = Math.round(zoom * 100)
  return (
    <label
      ref={label}
      className="nodrag nopan flex min-h-7 items-center justify-center bg-sheet text-[11px] text-graphite tabular-nums"
      title={t("Enter 5–500, or double-click to reset")}
      onDoubleClick={(e) => {
        e.stopPropagation()
        discard.current = true
        e.currentTarget.querySelector("input")?.blur()
        void flow.zoomTo(1)
      }}
    >
      <input
        type="text"
        inputMode="numeric"
        aria-label={t("Zoom percentage")}
        className="w-6 text-right focus:text-cobalt"
        maxLength={4}
        value={draft ?? percent}
        onFocus={(e) => {
          discard.current = false
          setDraft(String(percent))
          e.currentTarget.select()
        }}
        onClick={(e) => {
          if (e.detail === 1) e.currentTarget.select()
        }}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.nativeEvent.isComposing) return
          if (e.key === "Enter" || e.key === "Escape") {
            e.preventDefault()
            discard.current = e.key === "Escape"
            e.currentTarget.blur()
          }
        }}
        onBlur={(e) => {
          const value = Number(e.target.value.replace(/[%％]/g, "").trim())
          if (!discard.current && value > 0 && Number.isFinite(value) && value !== percent)
            void flow.zoomTo(Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, value / 100)))
          setDraft(null)
        }}
      />
      <span>%</span>
    </label>
  )
}
