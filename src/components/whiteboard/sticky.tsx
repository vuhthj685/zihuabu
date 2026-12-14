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
  PenLine,
  Minus,
  Plus,
} from "lucide-react"
import { paperInk } from "@/lib/whiteboard/colors"
import { useTranslations } from "@/lib/i18n/client"
import { noteLayout, paperArt, paperKeys, papers, type Note } from "@/lib/whiteboard/sticky"
import type { WbNode } from "@/lib/whiteboard/schema"
import { useWhiteboardActions } from "./actions-context"

function Paper({
  paper,
  width,
  height,
  fill,
  opacity,
}: {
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
      style={{ filter: "drop-shadow(0 2px 1px #3b36321c) drop-shadow(1px 5px 6px #3b363217)" }}
    >
      {paperArt(paper, width, height, fill).map((attrs, i) => (
        <path key={i} {...attrs} />
      ))}
    </svg>
  )
}
export function Sticky({
  node,
  id,
  width,
  height,
  editor,
}: {
  node: WbNode
  id: string
  width: number
  height: number
  editor: React.ReactNode
}) {
  const { patchNode } = useWhiteboardActions()
  const t = useTranslations()
  const note = node.note!
  const layout = noteLayout(node, width, height)
  const { align, vertical, top, left, size, height: room, lineHeight, list } = layout
  return (
    <div data-paper={note.paper} className="pointer-events-auto absolute inset-0">
      <Paper paper={note.paper} width={width} height={height} opacity={node.fillOpacity} fill={node.fillHex} />
      <div
        style={{
          position: "absolute",
          left,
          top,
          width: layout.width,
          height: room,
          display: "flex",
          flexDirection: "column",
          overflow: "auto",
          justifyContent: vertical === "top" ? "start" : vertical === "middle" ? "safe center" : "safe end",
          fontSize: size,
          lineHeight: lineHeight + "px",
          textAlign: align,
          fontFamily: layout.family,
          color: node.strokeHex ?? paperInk(node.fillHex,node.fillOpacity) ?? "#3c3831",
          fontWeight: note.bold ? 700 : 400,
          fontStyle: note.italic ? "italic" : "normal",
          textDecoration: layout.decoration,
          overflowWrap: "anywhere",
          whiteSpace: "pre-wrap",
        }}
        className={layout.rows.length*lineHeight>room?"nowheel":undefined}
      >
        {editor ??
          (!node.title ? (
            <span className="opacity-60">{t("Double-click to write")}</span>
          ) : !list ? (
            <span className="shrink-0" data-name="">
              {node.title}
            </span>
          ) : (
            node.title.split("\n").map((raw, i) => {
              const checked = raw.startsWith("☑ ")
              return (
                <div key={i} className="flex shrink-0 items-start gap-[.45em] shadow-[inset_0_-1px_0_#5172552e]">
                  <input
                    type="checkbox"
                    className="nodrag nopan size-[1em] shrink-0 cursor-pointer accent-emerald-700"
                    style={{ marginTop: ".22em" }}
                    aria-label={t("Task {0}", String(i + 1))}
                    checked={checked}
                    disabled={!patchNode}
                    onChange={() => {
                      const lines = node.title.split("\n")
                      lines[i] = checked ? raw.slice(2) : "☑ " + raw
                      patchNode?.(id, { title: lines.join("\n") })
                    }}
                  />
                  <span className={checked ? "flex-1 line-through opacity-60" : "flex-1"}>{checked ? raw.slice(2) : raw}</span>
                </div>
              )
            })
          ))}
      </div>
    </div>
  )
}
export function NoteTools({ node, onChange }: { node: WbNode; onChange: (patch: Partial<WbNode>) => void }) {
  const t = useTranslations(),
    note = node.note!
  const width = node.width ?? 238,
    height = node.height ?? 192
  const { align, vertical, size } = noteLayout(node, width, height)
  function edit(patch: Partial<Note>) {
    onChange({ note: { ...note, ...patch } })
  }
  function scale(by: number) {
    const factor = Math.min(4000 / width, 4000 / height, Math.max(100 / width, 80 / height, by))
    onChange({
      width: Math.round(width * factor),
      height: Math.round(height * factor),
      ...(node.fontSize ? { fontSize: Math.min(64, Math.max(8, Math.round(node.fontSize * factor))) } : {}),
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
              if (note.paper !== key) onChange({ note: { ...note, paper: key }, fillHex: undefined, fillOpacity: undefined })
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
            onChange={(e) => onChange({ fontSize: e.target.value === "auto" ? undefined : Number(e.target.value) })}
          >
            <option value="auto">
              {t("Auto")} ({size})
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
        <button
          className="aria-pressed:text-cobalt"
          type="button"
          aria-pressed={note.handwriting ?? note.paper !== "list"}
          onClick={() => edit({ handwriting: !(note.handwriting ?? note.paper !== "list") })}
        >
          <PenLine size={14} />
          {t("Handwriting")}
        </button>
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
    </div>
  )
}
