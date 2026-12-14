"use client"
import { useState } from "react"
import { RotateCcw } from "lucide-react"
import { useTranslations } from "@/lib/i18n/client"
import { COLORS, COLOR_KEYS, validHex, type WbNode, type WbEdge } from "@/lib/whiteboard/schema"
import { paperInk } from "@/lib/whiteboard/colors"
import { papers } from "@/lib/whiteboard/sticky"

const pastels = ["#ffffff", "#ffe0df", "#ffe7ce", "#fff1ae", "#d6f3dd", "#c6f2ee", "#deecff", "#eedfff", "#ffdfef"]
const inks = COLOR_KEYS.map((k) => (k === "default" ? "#181c29" : COLORS[k].stroke))
const shades = ["#788399", "#b72538", "#b44b08", "#94620a", "#176842", "#087166", "#2358ad", "#6736a7", "#aa266c"]
function Picker({ value, apply, reset }: { value: string; apply: (hex: string) => void; reset: () => void }) {
  const t = useTranslations()
  const [draft, setDraft] = useState<string | null>(null)
  function commit() {
    if (draft === null) return
    const hex = draft.trim().replace(/^#?/, "#")
    if (validHex(hex)) apply(hex)
    setDraft(null)
  }
  return (
    <>
      <div className="grid grid-cols-9 gap-y-1 py-1">
        {[...pastels, ...inks, ...shades].map((hex) => (
          <button
            type="button"
            key={hex}
            className="!h-6 !min-w-0 !p-0"
            title={hex}
            aria-label={hex}
            aria-pressed={value.toLowerCase() === hex}
            onClick={() => apply(hex)}
          >
            <span
              className="block size-[17px] rounded-full border border-black/10"
              style={{
                background: hex,
                boxShadow: value.toLowerCase() === hex ? "0 0 0 1px var(--sheet),0 0 0 2.5px #3370ff" : undefined,
              }}
            />
          </button>
        ))}
      </div>
      <div className="flex items-center gap-1 border-t border-rule pt-1">
        <input
          className="!h-7 !w-7 cursor-pointer !p-0"
          aria-label={t("Custom color")}
          title={t("Custom color")}
          type="color"
          value={value}
          onChange={(e) => apply(e.target.value)}
        />
        <input
          aria-label={t("Color code")}
          className="!w-24 min-w-0 rounded border border-rule py-1 font-mono uppercase focus:!outline focus:!outline-cobalt"
          value={draft ?? value}
          maxLength={7}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault()
              e.currentTarget.blur()
            }
            if (e.key === "Escape") {
              e.stopPropagation()
              setDraft(null)
            }
          }}
        />
        <button type="button" className="ml-auto flex items-center gap-1 whitespace-nowrap text-xs" onClick={reset}>
          <RotateCcw size={13} />
          {t("Reset colors")}
        </button>
      </div>
    </>
  )
}
function Opacity({ value, apply, clear }: { value?: number; apply: (v: number) => void; clear?: boolean }) {
  const t = useTranslations()
  return (
    <label className="flex items-center gap-2 py-1 text-xs">
      {t("Opacity")}
      <input
        className="!w-20 flex-1 cursor-pointer !p-0 accent-cobalt"
        type="range"
        min={clear ? 0 : 15}
        max="100"
        value={Math.round((value ?? 1) * 100)}
        onChange={(e) => apply(e.target.valueAsNumber / 100)}
      />
      <span className="w-9 text-right">{Math.round((value ?? 1) * 100)}%</span>
    </label>
  )
}
export function NodePaint({ node, onChange }: { node: WbNode; onChange: (patch: Partial<WbNode>) => void }) {
  const t = useTranslations()
  const [tab, setTab] = useState(true)
  const shape = node.kind === "plain" && !node.ink
  const fill = shape && tab
  const i = COLOR_KEYS.indexOf(node.color)
  const paint = node.note ? papers[node.note.paper].color : pastels[i]
  const value = fill
    ? (node.fillHex ?? paint)
    : (node.strokeHex ?? (node.note ? (paperInk(node.fillHex, node.fillOpacity) ?? "#3c3831") : inks[i]))
  return (
    <div className="grid gap-1 text-xs">
      {shape ? (
        <div className="flex gap-1 rounded-md bg-paper p-0.5">
          {[true, false].map((flag) => (
            <button
              key={String(flag)}
              type="button"
              className="flex-1 rounded py-1 aria-pressed:bg-sheet aria-pressed:text-cobalt"
              aria-pressed={tab === flag}
              onClick={() => setTab(flag)}
            >
              {t(flag ? "Fill color" : node.note ? "Text color" : "Border color")}
            </button>
          ))}
        </div>
      ) : (
        <strong>{t(node.kind === "text" ? "Text color" : node.ink ? "Pen color" : "Border color")}</strong>
      )}
      <Picker
        key={String(fill)}
        value={value}
        apply={(hex) => onChange(fill ? { fillHex: hex, ...(node.fillOpacity === 0 ? { fillOpacity: 1 } : {}) } : { strokeHex: hex })}
        reset={() => onChange({ color: "default", fillHex: undefined, strokeHex: undefined, fillOpacity: undefined })}
      />
      {fill && (
        <>
          <Opacity clear value={node.fillOpacity} apply={(fillOpacity) => onChange({ fillOpacity })} />
          <button
            type="button"
            aria-pressed={node.fillOpacity === 0}
            onClick={() => onChange({ fillOpacity: node.fillOpacity === 0 ? undefined : 0 })}
          >
            {t("No fill")}
          </button>
        </>
      )}
    </div>
  )
}
export function EdgePaint({ edge, onChange }: { edge: WbEdge; onChange: (patch: Partial<WbEdge>) => void }) {
  const t = useTranslations()
  return (
    <div className="grid gap-1 text-xs">
      <strong>{t("Line color")}</strong>
      <Picker
        value={edge.strokeHex ?? (edge.color === "default" ? "#5a6380" : COLORS[edge.color].stroke)}
        apply={(strokeHex) => onChange({ strokeHex })}
        reset={() => onChange({ color: "default", strokeHex: undefined, lineOpacity: undefined })}
      />
      <Opacity value={edge.lineOpacity} apply={(lineOpacity) => onChange({ lineOpacity })} />
    </div>
  )
}
