import { useSyncExternalStore } from "react"

export type CanvasPreferences = {
  zoomStep: 8 | 15 | 20
  motion: "full" | "reduced" | "none"
  keymap: "classic" | "flow"
  grid: "dots" | "lines" | "cross" | "none"
  snap: boolean
  guides: boolean
  background: "paper" | "neutral" | "warm"
  shapeSize: "standard" | "draw"
  toolStyle: "toolbar" | "ring"
  line: "straight" | "spline" | "step"
  fontSize: number
  defaultName: string
  showPorts: boolean
  autosave: "immediate" | "10" | "30" | "60" | "manual"
  rememberPaint?:boolean
  nodePaint?:Pick<import("./schema").WbNode,"color"|"fillHex"|"strokeHex"|"fillOpacity">
  edgePaint?:Pick<import("./schema").WbEdge,"color"|"stroke"|"direction"|"startStyle"|"endStyle"|"lineWidth"|"arrowSize"|"strokeHex"|"lineOpacity">
  customKeys: Record<string, string>
}
const key = "zihuabu-editor-preferences"
const base: CanvasPreferences = { zoomStep: 15, motion: "full", keymap:"classic", grid: "dots", snap: true, guides: true, background: "paper", shapeSize: "standard", toolStyle: "ring",
  line: "spline", fontSize: 13, defaultName: "", showPorts: true, autosave: "manual", customKeys: {} }
let saved: CanvasPreferences | null = null
const listeners = new Set<() => void>()
export function readPreferences() {
  if (!saved) {
    try { saved = { ...base, ...JSON.parse(window.localStorage.getItem(key) ?? "{}") } }
    catch { saved = base }
  }
  return saved!
}
export function setPreferences(patch: Partial<CanvasPreferences>) {
  saved = { ...readPreferences(), ...patch }
  try { localStorage.setItem(key, JSON.stringify(saved)) } catch { /* The current tab still uses the choices. */ }
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export function useCanvasPreferences() { return useSyncExternalStore(subscribe, readPreferences, () => base) }
