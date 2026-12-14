"use client"
import { ArrowLeftRight, Check, ChevronDown, Ellipsis, TextCursorInput, Settings2, Trash2 } from "lucide-react"
import { useTranslations } from "@/lib/i18n/client"
import { type WbEdge, type EndStyle, COLORS, COLOR_KEYS, ENDS } from "@/lib/whiteboard/schema"
import { MAX_LABEL } from "@/lib/whiteboard/limits"
import { capPaths } from "@/lib/whiteboard/edge-path"

export type Palette = "tag" | "color" | "shape" | "more" | "start" | "end" | "ink" | "path" | "label" | "options" | null
type Tip = EndStyle | "none"
const names = { none: "None", triangle: "Solid arrow", open: "Open arrow", dot: "Solid dot", diamond: "Diamond", bar: "End bar" }
const directions = [
  ["forward", "Forward arrow"],
  ["both", "Both ends"],
  ["reverse", "Reverse arrow"],
  ["none", "No arrows"],
] as const
const paths = { straight: "Straight", spline: "Curved", step: "Angled" }
const strokes = { solid: "Solid", dashed: "Dashed line", dotted: "Dotted line", double: "Double line" }

function TipIcon({ tip, flip = false }: { tip: Tip; flip?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 28 18"
      width="26"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.65"
    >
      <g transform={flip ? "translate(28 0) scale(-1 1)" : undefined}>
        <path d="M3 9H25" />
        {tip !== "none" && (
          <path
            d={capPaths[tip]}
            transform="translate(25 9) scale(.92)"
            fill={tip === "bar" || tip === "open" ? "none" : "currentColor"}
          />
        )}
      </g>
    </svg>
  )
}
function PathIcon({ shape = "straight", stroke = "solid" }: { shape?: WbEdge["shape"]; stroke?: WbEdge["stroke"] }) {
  const d = { straight: "M3 15L25 3", spline: "M3 15C3 1 25 17 25 3", step: "M3 15H14V3H25" }
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 28 18"
      width="24"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path
        d={stroke === "double" ? "M3 7H25M3 11H25" : stroke === "solid" ? d[shape] : "M3 9H25"}
        strokeDasharray={stroke === "dotted" ? "0.5 4" : stroke === "dashed" ? "5 4" : undefined}
      />
    </svg>
  )
}
export function ConnectorTools({
  edge,
  onChange,
  menu,
  open,
  settings,
  remove,
}: {
  edge: WbEdge
  onChange: (patch: Partial<Omit<WbEdge, "id">>) => void
  menu: Palette
  open: (m: Palette) => void
  settings: () => void
  remove: () => void
}) {
  const t = useTranslations()
  const start: Tip = edge.direction === "both" || edge.direction === "reverse" ? (edge.startStyle ?? "triangle") : "none"
  const end: Tip = edge.direction === "both" || edge.direction === "forward" ? (edge.endStyle ?? "triangle") : "none"
  function choose(a: Tip, b: Tip) {
    onChange({
      direction: a === "none" ? (b === "none" ? "none" : "forward") : b === "none" ? "reverse" : "both",
      ...(a !== "none" ? { startStyle: a } : {}),
      ...(b !== "none" ? { endStyle: b } : {}),
    })
    open(null)
  }
  const swatch = edge.color === "default" ? "var(--graphite)" : COLORS[edge.color].stroke
  function trigger(key: Palette, label: string, icon: React.ReactNode, chevron = true) {
    return (
      <button
        type="button"
        data-popup-trigger=""
        aria-label={t(label)}
        title={t(label)}
        aria-expanded={menu === key}
        onClick={() => open(menu === key ? null : key)}
      >
        {icon}
        {chevron && <ChevronDown size={12} />}
      </button>
    )
  }
  const flip = menu === "start"
  const popup = menu === "start" || menu === "end" ? "tips" : menu
  return (
    <>
      {trigger("start", "Start style", <TipIcon tip={start} flip />)}
      <button type="button" aria-label={t("Swap ends")} title={t("Swap ends")} onClick={() => choose(end, start)}>
        <ArrowLeftRight size={16} />
      </button>
      {trigger("end", "End style", <TipIcon tip={end} />)}
      <i />
      {trigger("ink", "Line color", <span className="line-color" style={{ borderColor: swatch, opacity: edge.lineOpacity ?? 1 }} />)}
      {trigger("path", "Connector style", <PathIcon shape={edge.shape} />)}
      <i />
      {trigger("label", "Label", <TextCursorInput size={17} />, false)}
      {trigger("options", "More actions", <Ellipsis size={18} />, false)}
      {popup && (
        <div data-selection-popup={popup} data-whiteboard-menu="" className="nowheel" role="group">
          {popup === "tips" &&
            (["none", ...ENDS] as const).map((tip) => (
              <button
                type="button"
                key={tip}
                title={t(names[tip])}
                aria-label={t(names[tip])}
                aria-pressed={(flip ? start : end) === tip}
                onClick={() => (flip ? choose(tip, end) : choose(start, tip))}
              >
                <TipIcon tip={tip} flip={flip} />
                {t(names[tip])}
                {(flip ? start : end) === tip && <Check size={14} />}
              </button>
            ))}
          {popup === "ink" && (
            <>
              <strong>{t("Line color")}</strong>
              <div className="swatches">
                {COLOR_KEYS.map((k) => (
                  <button
                    type="button"
                    key={k}
                    title={t(COLORS[k].label)}
                    aria-label={t(COLORS[k].label)}
                    aria-pressed={edge.color === k}
                    onClick={() => onChange({ color: k })}
                  >
                    <span style={{ background: k === "default" ? "var(--graphite)" : COLORS[k].stroke }} />
                  </button>
                ))}
              </div>
              <strong>{t("Opacity")}</strong>
              <div className="line-grid">
                {[1, 0.8, 0.6, 0.4, 0.2].map((v) => (
                  <button
                    type="button"
                    key={v}
                    aria-pressed={(edge.lineOpacity ?? 1) === v}
                    onClick={() => onChange({ lineOpacity: v })}
                  >
                    {v * 100}%
                  </button>
                ))}
              </div>
            </>
          )}
          {popup === "path" && (
            <>
              <strong>{t("Connector path")}</strong>
              <div className="line-grid">
                {(["straight", "step", "spline"] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    title={t(paths[k])}
                    aria-label={t(paths[k])}
                    aria-pressed={edge.shape === k}
                    onClick={() => {
                      if (edge.shape !== k) onChange({ shape: k, points: [] })
                    }}
                  >
                    <PathIcon shape={k} />
                  </button>
                ))}
              </div>
              {edge.shape === "spline" && !!edge.points?.length && (
                <button
                  type="button"
                  onClick={() => {
                    onChange({ points: [] })
                    open(null)
                  }}
                >
                  {t("Restore automatic curve")}
                </button>
              )}
              <strong>{t("Stroke")}</strong>
              <div className="line-grid">
                {(["solid", "dashed", "dotted", "double"] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    title={t(strokes[k])}
                    aria-label={t(strokes[k])}
                    aria-pressed={edge.stroke === k}
                    onClick={() => onChange({ stroke: k })}
                  >
                    {k === "solid" ? <TipIcon tip="none" /> : <PathIcon stroke={k} />}
                  </button>
                ))}
              </div>
              <strong>{t("Line width")}</strong>
              <div className="line-grid">
                {[1, 1.5, 2, 3, 4, 6].map((v) => (
                  <button
                    key={v}
                    type="button"
                    title={String(v)}
                    aria-label={t("Line width") + " " + v}
                    aria-pressed={(edge.lineWidth ?? 1.5) === v}
                    onClick={() => onChange({ lineWidth: v })}
                  >
                    <span style={{ height: v, background: "currentColor", width: 18, borderRadius: 4 }} />
                  </button>
                ))}
              </div>
              <strong>{t("Arrow size")}</strong>
              <div className="line-grid">
                {(
                  [
                    [10, "Small"],
                    [14, "Medium"],
                    [20, "Large"],
                  ] as const
                ).map(([v, key]) => (
                  <button key={v} type="button" aria-pressed={(edge.arrowSize ?? 14) === v} onClick={() => onChange({ arrowSize: v })}>
                    {t(key)}
                  </button>
                ))}
              </div>
            </>
          )}
          {popup === "label" && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                onChange({ label: String(new FormData(e.currentTarget).get("label") ?? "").trim() })
                open(null)
              }}
            >
              <input
                autoFocus
                name="label"
                maxLength={MAX_LABEL}
                defaultValue={edge.label}
                placeholder={t("Label")}
                aria-label={t("Label")}
                onFocus={(e) => e.target.select()}
              />
              <button type="submit" aria-label={t("Done")}>
                <Check size={16} />
              </button>
            </form>
          )}
          {popup === "options" && (
            <>
              {directions.map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={edge.direction === value}
                  onClick={() => {
                    onChange({ direction: value })
                    open(null)
                  }}
                >
                  {t(label)}
                  {edge.direction === value && <Check size={14} />}
                </button>
              ))}
              <hr />
              {(edge.sourceHandle || edge.targetHandle) && (
                <button
                  type="button"
                  onClick={() => {
                    onChange({ fixedSides: !edge.fixedSides })
                    open(null)
                  }}
                >
                  {t(edge.fixedSides ? "Use automatic endpoints" : "Restore original endpoints")}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  open(null)
                  settings()
                }}
              >
                <Settings2 size={15} />
                {t("Object settings")}
              </button>
              <button
                type="button"
                onClick={() => {
                  open(null)
                  remove()
                }}
              >
                <Trash2 size={15} />
                {t("Delete")}
              </button>
            </>
          )}
        </div>
      )}
    </>
  )
}
