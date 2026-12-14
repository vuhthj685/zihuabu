"use client"
import {
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignVerticalJustifyStart,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Minus,
  Plus,
} from "lucide-react"
import { useRef } from "react"
import { NodeResizeControl, ResizeControlVariant, useReactFlow } from "@xyflow/react"
import { toast } from "sonner"
import { noteMetrics, changePaper, initialNote } from "@/lib/whiteboard/note-doc"
import { NoteContent } from "./note-content"
import { fontNames } from "./note-bar"
import { useTranslations } from "@/lib/i18n/client"
import { paperArt, paperKeys, papers, type Note } from "@/lib/whiteboard/sticky"
import type { WbNode } from "@/lib/whiteboard/schema"
import { useWhiteboardActions } from "./actions-context"

function Paper({
  paper,
  width,
  height,
  fill,
  opacity,
  note,
}: {
  note?: Note
  paper: Note["paper"]
  width: number
  height: number
  fill?: string
  opacity?: number
}) {
  return (
    <svg
      aria-hidden
      width={width}
      height={height}
      opacity={opacity}
      className="pointer-events-none overflow-visible"
      style={{ borderRadius: note?.radius, overflow: note?.radius ? "hidden" : "visible" }}
    >
      {paperArt(paper, width, height, fill, note).map((attrs, i) => (
        <path key={i} {...attrs} />
      ))}
    </svg>
  )
}
const shadows = [
  "none",
  "drop-shadow(0 2px 2px #3026161a)",
  "drop-shadow(0 1px 1px #30261618) drop-shadow(0 4px 6px #30261617)",
  "drop-shadow(1px 7px 10px #30261638)",
]
export function Sticky(props: { node: WbNode; id: string; width: number; height: number; editing: boolean }) {
  const { node, width, height } = props,
    note = node.note!
  return (
    <div
      data-paper={note.paper}
      data-passive={node.note?.locked || props.editing || undefined}
      className="pointer-events-auto absolute inset-0"
      style={{ transform: node.rotation ? "rotate(" + node.rotation + "deg)" : undefined }}
    >
      <div className="absolute inset-0" style={{ filter: shadows[note.shadow ?? 2] }}>
        <Paper
          paper={note.paper}
          width={width}
          height={height}
          opacity={node.fillOpacity}
          fill={node.fillHex}
          note={note.collapsed ? { ...note, decor: false } : note}
        />
        {!!note.weight && (
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              borderRadius: note.radius,
              border: note.weight + "px " + (note.dashed ? "dashed " : "solid ") + (note.stroke ?? "#575964"),
            }}
          />
        )}
      </div>
      <NoteContent {...props} />
    </div>
  )
}
export function NoteResizer({ node, id }: { node: WbNode; id: string }) {
  const { patchNode } = useWhiteboardActions()
  const start = useRef(1),
    note = node.note!
  return (
    <>
      {(["left", "right", "top", "bottom", "top-left", "bottom-left", "top-right", "bottom-right"] as const).map((position) => {
        const corner = position.includes("-")
        return (
          <NodeResizeControl
            key={position}
            minWidth={120}
            minHeight={80}
            maxWidth={4000}
            maxHeight={4000}
            position={position}
            variant={corner ? ResizeControlVariant.Handle : ResizeControlVariant.Line}
            keepAspectRatio={corner}
            className={corner ? "!size-2.5 !rounded-[3px] !border-cobalt !bg-sheet" : "!border-cobalt/60"}
            onResizeStart={(_, p) => {
              start.current = p.width
            }}
            onResizeEnd={(_, p) => {
              if (position === "left" || position === "right") return
              patchNode?.(id, {
                note: {
                  ...note,
                  auto: false,
                  minHeight: p.height,
                  ...(corner && note.modern
                    ? { scale: Math.max(0.25, Math.min(6, ((note.scale ?? 1) * p.width) / start.current)) }
                    : {}),
                },
              })
            }}
          />
        )
      })}
    </>
  )
}
export function NoteTools({ node, onChange }: { node: WbNode; onChange: (patch: Partial<WbNode>) => void }) {
  const t = useTranslations(),
    note = node.note!
  const width = node.width ?? 238,
    height = node.height ?? 192
  const { align, vertical, size } = noteMetrics(node, width, height)
  function edit(patch: Partial<Note>) {
    onChange({ note: { ...note, ...patch } })
  }
  function scale(by: number) {
    const factor = Math.min(4000 / width, 4000 / height, Math.max(100 / width, 80 / height, by))
    onChange({
      width: Math.round(width * factor),
      height: Math.round(height * factor),
      ...(note.modern
        ? { note: { ...note, minHeight: Math.round(height * factor), scale: Math.min(6, Math.max(0.25, (note.scale ?? 1) * factor)) } }
        : node.fontSize
          ? { fontSize: Math.min(64, Math.max(8, Math.round(node.fontSize * factor))) }
          : {}),
    })
  }
  return (
    <div className="grid gap-2 text-xs" data-note-tools="">
      <div className="grid grid-cols-3 gap-1">
        {paperKeys.map((key) => (
          <button
            className="!h-auto flex-col !px-0 !py-1.5 text-[11px] aria-pressed:bg-paper"
            key={key}
            type="button"
            aria-pressed={note.paper === key}
            onClick={() => {
              if (note.paper !== key) onChange(changePaper(node, key))
            }}
          >
            <Paper width={39} height={30} paper={key} />
            {t(papers[key].name)}
          </button>
        ))}
      </div>
      <div className="flex items-center justify-between gap-1 border-t border-rule pt-1">
        <span>{t("Note size")}</span>
        <button type="button" aria-label={t("Shrink note")} title={t("Shrink note")} onClick={() => scale(0.8)}>
          <Minus size={15} />
        </button>
        <span>
          {Math.round(width)} × {Math.round(height)}
        </span>
        <button type="button" aria-label={t("Enlarge note")} title={t("Enlarge note")} onClick={() => scale(1.25)}>
          <Plus size={15} />
        </button>
      </div>
      <div className="flex items-center justify-between gap-1">
        <label>
          {t("Font size")}{" "}
          <select
            aria-label={t("Font size")}
            className="rounded border border-rule bg-sheet p-1"
            value={node.fontSize ?? "auto"}
            onChange={(e) =>
              onChange({
                fontSize: e.target.value === "auto" ? undefined : Number(e.target.value),
                note: { ...note, modern: e.target.value !== "auto", auto: e.target.value !== "auto" && note.auto, scale: 1 },
              })
            }
          >
            <option value="auto">
              {t("Auto")} ({Math.round(size)})
            </option>
            {Array.from(
              new Set([8, 10, 12, 14, 16, 18, 20, 22, 24, 28, 32, 36, 40, 48, 56, 64, ...(node.fontSize ? [node.fontSize] : [])])
            )
              .sort((a, b) => a - b)
              .map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
          </select>
        </label>
        <select
          aria-label={t("Font")}
          className="max-w-24 rounded border border-rule bg-sheet p-1"
          value={note.font ?? (!note.modern && (note.handwriting ?? note.paper !== "list") ? "kai" : "system")}
          onChange={(e) => edit({ font: e.target.value as Note["font"] })}
        >
          {Object.entries(fontNames).map(([k, v]) => (
            <option key={k} value={k}>
              {t(v)}
            </option>
          ))}
        </select>
      </div>
      <div className="flex justify-evenly">
        {(
          [
            ["bold", "Bold", Bold],
            ["italic", "Italic", Italic],
            ["underline", "Underline", Underline],
            ["strike", "Strikethrough", Strikethrough],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            type="button"
            aria-pressed={!!note[key]}
            title={t(label)}
            aria-label={t(label)}
            key={key}
            onClick={() => edit({ [key]: !note[key] })}
          >
            <Icon size={16} />
          </button>
        ))}
      </div>
      <div className="flex items-center justify-between">
        {(
          [
            ["left", "Align left", AlignLeft],
            ["center", "Center", AlignCenter],
            ["right", "Align right", AlignRight],
          ] as const
        ).map(([value, label, Icon]) => (
          <button
            type="button"
            key={value}
            title={t(label)}
            aria-label={t(label)}
            aria-pressed={align === value}
            onClick={() => onChange({ textAlign: value })}
          >
            <Icon size={16} />
          </button>
        ))}
        <span className="h-4 border-l border-rule" />
        {(
          [
            ["top", "Align top", AlignVerticalJustifyStart],
            ["middle", "Align vertical centers", AlignVerticalJustifyCenter],
            ["bottom", "Align bottom", AlignVerticalJustifyEnd],
          ] as const
        ).map(([value, label, Icon]) => (
          <button
            type="button"
            key={value}
            title={t(label)}
            aria-label={t(label)}
            aria-pressed={vertical === value}
            onClick={() => edit({ vertical: value })}
          >
            <Icon size={16} />
          </button>
        ))}
      </div>
      <Properties node={node} onChange={onChange} />
    </div>
  )
}
function Properties({ node, onChange }: { node: WbNode; onChange: (patch: Partial<WbNode>) => void }) {
  const t = useTranslations(),
    flow = useReactFlow()
  const note = node.note!,
    pad = note.padding ?? [16, 16, 16, 16]
  const edit = (patch: Partial<Note>) => onChange({ note: { ...note, ...patch } })
  function field(label: string, value: number, min: number, max: number, apply: (v: number) => void, step = 1) {
    return (
      <label key={label}>
        {t(label)}
        <input
          type="number"
          key={value}
          min={min}
          max={max}
          defaultValue={+value.toFixed(2)}
          step={step}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur()
          }}
          onBlur={(e) => {
            const n = e.currentTarget.valueAsNumber
            if (Number.isFinite(n) && n !== value) apply(Math.max(min, Math.min(n, max)))
            else e.currentTarget.value = String(value)
          }}
        />
      </label>
    )
  }
  function preset(reset: boolean) {
    try {
      const { width, height, fontSize, textAlign, fillHex, strokeHex, fillOpacity } = node
      if (reset) localStorage.removeItem("canvas-note-preset")
      else
        localStorage.setItem(
          "canvas-note-preset",
          JSON.stringify({
            note: { ...note, order: 0, locked: false, collapsed: false, expandedHeight: undefined },
            width,
            height,
            fontSize,
            textAlign,
            fillHex,
            strokeHex,
            fillOpacity,
          })
        )
      toast.success(t(reset ? "Default restored" : "Saved as default"))
    } catch {
      toast.error(t("This browser could not save your file."))
    }
  }
  function layer(action: number) {
    const order = flow.getNodes().map((n) => (n.data.wb as WbNode)?.note?.order ?? 0)
    edit({
      order: Math.max(
        -1500,
        Math.min(1500, action === 2 ? Math.max(...order) + 1 : action === -2 ? Math.min(...order) - 1 : (note.order ?? 0) + action)
      ),
    })
  }
  return (
    <div className="note-properties">
      <label>
        <input
          type="checkbox"
          checked={!!note.auto}
          onChange={(e) => edit({ modern: true, auto: e.target.checked, minHeight: Math.min(node.height ?? 240, 240) })}
        />
        {t("Grow with content")}
      </label>
      <details>
        <summary>{t("Size and spacing")}</summary>
        <div>
          {field("Width", node.width ?? 320, 120, 4000, (width) => onChange({ width }))}
          {field("Height", node.height ?? 240, 80, 4000, (height) =>
            onChange({ height, note: { ...note, minHeight: height, auto: false } })
          )}
          {field("Rotation", node.rotation ?? 0, -359, 359, (rotation) => onChange({ rotation }))}
          {field("Line height", note.leading ?? 1.6, 1, 3, (leading) => edit({ leading }), 0.1)}
          {field("Paragraph spacing", note.gap ?? 0, 0, 48, (gap) => edit({ gap }))}
          {field("Letter spacing", note.tracking ?? 0, -1, 10, (tracking) => edit({ tracking }), 0.5)}
          {["Top padding", "Right padding", "Bottom padding", "Left padding"].map((label, i) =>
            field(label, pad[i], 0, 80, (v) => {
              const padding: [number, number, number, number] = [...pad]
              padding[i] = v
              edit({ padding, modern: true })
            })
          )}
        </div>
      </details>
      <details>
        <summary>{t("Paper and border")}</summary>
        <div>
          <label>
            <input type="checkbox" checked={note.decor !== false} onChange={(e) => edit({ decor: e.target.checked })} />
            {t("Decoration")}
          </label>
          <label>
            {t("Shadow")}
            <select value={note.shadow ?? 2} onChange={(e) => edit({ shadow: Number(e.target.value) })}>
              {["None", "Light shadow", "Soft shadow", "Deep shadow"].map((k, i) => (
                <option key={k} value={i}>
                  {t(k)}
                </option>
              ))}
            </select>
          </label>
          {field("Border width", note.weight ?? 0, 0, 12, (weight) => edit({ weight }))}
          {field("Corner radius", note.radius ?? 0, 0, 80, (radius) => edit({ radius }))}
          <label>
            {t("Border color")}
            <input
              type="color"
              value={note.stroke ?? "#575964"}
              onChange={(e) => edit({ stroke: e.target.value, weight: note.weight || 1 })}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={!!note.dashed}
              onChange={(e) => edit({ dashed: e.target.checked, weight: note.weight || 1 })}
            />
            {t("Dashed border")}
          </label>
        </div>
      </details>
      <details>
        <summary>{t("Order and defaults")}</summary>
        <div>
          {["Bring forward", "Send backward", "Bring to front", "Send to back"].map((v, i) => (
            <button type="button" key={v} onClick={() => layer([1, -1, 2, -2][i])}>
              {t(v)}
            </button>
          ))}
          <button type="button" onClick={() => preset(false)}>
            {t("Set as default")}
          </button>
          <button type="button" onClick={() => preset(true)}>
            {t("Reset default")}
          </button>
          <button
            className="col-span-2"
            type="button"
            onClick={() =>
              onChange({
                ...changePaper(node, "fold"),
                note: { ...initialNote },
                width: 320,
                height: 240,
                rotation: 0,
                fontSize: 16,
                textAlign: "left",
                strokeHex: undefined,
              })
            }
          >
            {t("Reset note style")}
          </button>
        </div>
      </details>
    </div>
  )
}
