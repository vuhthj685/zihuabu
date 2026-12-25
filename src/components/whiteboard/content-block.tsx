"use client"
import { useEffect, useState } from "react"
import { CanvasText } from "./canvas-text"
import type { Box } from "@/lib/whiteboard/shapes"
import katex from "katex"
import { useWhiteboardActions } from "./actions-context"
import { Records } from "./records"
import { useDocumentStore } from "@/lib/documents/store"
import { useTranslations } from "@/lib/i18n/client"
import type { WbNode } from "@/lib/whiteboard/schema"
import type { Block } from "@/lib/whiteboard/content"

function SimpleTable({ block, save }: { block: Block; save: (change: Partial<Block>) => void }) {
  const t = useTranslations()
  const cells = block.cells ?? [],
    count = cells[0]?.length ?? 0
  const [pos, set] = useState([0, 0])
  const [r, c] = pos,
    key = r + ":" + c,
    merged = block.merged ?? []
  const widths = block.widths ?? Array(count).fill(105)
  const changeCell = (row: number, col: number, value: string) =>
    save({ cells: cells.map((old, i) => i === row ? old.map((cell, j) => j === col ? value : cell) : old) })
  return (
    <>
      <div className="flex flex-wrap items-center gap-1">
        <button disabled={cells.length >= 500} onClick={() => save({ cells: [...cells, Array(count).fill("")] })}>
          ＋{t("Row")}
        </button>
        <button disabled={count >= 32} onClick={() => save({ cells: cells.map((row) => [...row, ""]), widths: [...widths, 105] })}>
          ＋{t("Column")}
        </button>
        <button
          disabled={cells.length <= 1}
          onClick={() => {
            if (confirm(t("Remove this row?"))) {
              save({ cells: cells.filter((_, i) => i !== r), merged: [] })
              set([0, 0])
            }
          }}
        >
          −{t("Row")}
        </button>
        <button
          disabled={count <= 1}
          onClick={() => {
            if (confirm(t("Remove this column?"))) {
              save({ cells: cells.map((row) => row.filter((_, i) => i !== c)), widths: widths.filter((_, i) => i !== c), merged: [] })
              set([0, 0])
            }
          }}
        >
          −{t("Column")}
        </button>
        <button
          disabled={c + 1 >= count || merged.includes(r + ":" + (c + 1))}
          onClick={() => save({ merged: merged.includes(key) ? merged.filter((v) => v !== key) : [...merged, key] })}
        >
          {t(merged.includes(key) ? "Split" : "Merge right")}
        </button>
        <input
          className="w-16"
          aria-label={t("Column width")}
          type="range"
          min="70"
          max="400"
          value={widths[c] ?? 105}
          onChange={(e) => save({ widths: widths.map((v, i) => (i === c ? Number(e.target.value) : v)) })}
        />
      </div>
      <table className="mt-1 w-max table-fixed border-collapse">
        <colgroup>
          {widths.map((v, i) => (
            <col key={i} style={{ width: v }} />
          ))}
        </colgroup>
        <tbody>
          {cells.map((row, i) => (
            <tr key={i}>
              {row.map((v, j) =>
                merged.includes(i + ":" + (j - 1)) ? null : (
                  <td className="border border-rule" key={j} colSpan={merged.includes(i + ":" + j) ? 2 : 1}>
                    <CanvasText
                      rows={1}
                      aria-keyshortcuts="Alt+Enter Shift+Enter"
                      onKeyDown={(event) => {
                        if (event.key !== "Enter" || event.shiftKey || event.ctrlKey || event.metaKey) return
                        event.preventDefault()
                        if (event.altKey) {
                          const cell = event.currentTarget
                          const start = cell.selectionStart
                          const value = cell.value.slice(0, start) + "\n" + cell.value.slice(cell.selectionEnd)
                          if (value.length > cell.maxLength) return
                          changeCell(i, j, value)
                          requestAnimationFrame(() => cell.setSelectionRange(start + 1, start + 1))
                          return
                        }
                        const next = event.currentTarget.closest("table")?.rows[i + 1]?.cells[j]?.querySelector("textarea")
                        if (next) next.focus()
                        else event.currentTarget.blur()
                      }}
                      aria-label={t("Cell {0}, {1}", i + 1, j + 1)}
                      title={v || t("Enter to move down, Shift or Alt + Enter for a new line")}
                      className="block w-full field-sizing-content [overflow-wrap:anywhere]"
                      maxLength={5000}
                      value={v}
                      onFocus={() => set([i, j])}
                      onValue={(value) => changeCell(i, j, value)}
                    />
                  </td>
                )
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}
function SyncedText({ id }: { id: string }) {
  const store = useDocumentStore(),
    t = useTranslations()
  const [value, show] = useState("")
  useEffect(() => {
    let live = true
    const read = () =>
      void store
        .previewText?.(id)
        .then((text) => {
          if (live) show(text)
        })
        .catch(() => {
          if (live) show(t("File unavailable"))
        })
    read()
    const refresh = (e: Event) => {
      if ((e as CustomEvent).detail === id) read()
    }
    window.addEventListener("text-preview", refresh)
    return () => {
      live = false
      window.removeEventListener("text-preview", refresh)
    }
  }, [id, store, t])
  return <span className="line-clamp-3 text-left whitespace-pre-line">{value || t("Edit shared content")}</span>
}

export function ContentBlock({ node, area, heading }: { node: WbNode; area: Box; heading: React.ReactNode }) {
  const t = useTranslations(),
    store = useDocumentStore()
  const { patchNode, openObject } = useWhiteboardActions()
  const b = node.block!,
    text = b.text ?? ""
  const save = (fields: Partial<Block>) => patchNode?.(node.id, { block: { ...b, ...fields } })
  const list = store.listDocuments?.() ?? []
  const ratio = b.ratio ?? 50
  const equation = text.trim()
  const formula = equation.includes("\n") && !equation.includes(String.raw`\begin`)
    ? String.raw`\begin{aligned}` + equation.split("\n").filter(line => line.trim()).join(String.raw`\\`) + String.raw`\end{aligned}`
    : equation
  return (
    <div className="pointer-events-auto absolute flex min-w-0 flex-col overflow-hidden rounded-lg text-left text-xs"
      style={{ left: area.x, top: area.y, width: area.width, height: area.height }}>
      <div className="flex min-h-7 shrink-0 cursor-move items-center px-1 py-1.5 font-semibold">{heading}</div>
      <fieldset
        disabled={!patchNode}
        className="block-body nodrag nopan nowheel min-h-0 flex-1 cursor-auto overflow-auto border-t border-rule px-2 py-1 font-normal"
        onDoubleClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key !== "Escape") e.stopPropagation()
        }}
      >
        {b.kind === "records" && <Records node={node} block={b} save={save} />}
        {b.kind === "task" && (
          <>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={!!b.done} onChange={(e) => save({ done: e.target.checked })} />
              <span className={b.done ? "line-through" : ""}>{t(b.done ? "Completed" : "To do")}</span>
              <input
                type="date"
                className="min-w-0 flex-1"
                aria-label={t("Due date")}
                value={b.date ?? ""}
                onChange={(e) => save({ date: e.target.value })}
              />
              <select value={b.priority ?? "Normal"} aria-label={t("Priority")} onChange={(e) => save({ priority: e.target.value })}>
                {["Normal", "High", "Urgent"].map((k) => (
                  <option key={k} value={k}>
                    {t(k)}
                  </option>
                ))}
              </select>
            </label>
            <CanvasText
              aria-label={t("Task details")}
              placeholder={t("Task details")}
              rows={2}
            className="mt-1 min-h-12 w-full field-sizing-content"
              maxLength={50000}
              value={text}
              onValue={(value) => save({ text: value })}
            />
          </>
        )}
        {b.kind === "highlight" && (
          <CanvasText
            aria-label={t("Highlight block")}
            rows={2}
            className="min-h-full w-full field-sizing-content"
            placeholder={t("Write here")}
            maxLength={50000}
            value={text}
            onValue={(value) => save({ text: value })}
          />
        )}
        {b.kind === "columns" && (
          <>
            <input
              type="range"
              min="15"
              max="85"
              aria-label={t("Column width")}
              className="w-full"
              value={ratio}
              onChange={(e) => save({ ratio: Number(e.target.value) })}
            />
            <div className="flex min-h-14 items-stretch">
              {[0, 1].map((i) => (
                <CanvasText
                  key={i}
                  rows={2}
                  className="min-w-0 field-sizing-content"
                  aria-label={t("Column") + " " + (i + 1)}
                  style={{ width: (i ? 100 - ratio : ratio) + "%" }}
                  maxLength={5000}
                  placeholder={t("Write here")}
                  value={b.cells?.[0]?.[i] ?? ""}
                  onValue={(value) => save({ cells: [[0, 1].map((j) => (i === j ? value : (b.cells?.[0]?.[j] ?? "")))] })}
                />
              ))}
            </div>
          </>
        )}
        {b.kind === "formula" && (
          <>
            <CanvasText
              rows={2}
              className="w-full field-sizing-content"
              aria-label={t("Equation")}
              value={text}
              maxLength={1000}
              placeholder="x^2 + y^2"
              onValue={(value) => save({ text: value })}
            />
            <div
              className="py-2 text-center text-base"
              dangerouslySetInnerHTML={{
                __html: katex.renderToString(formula, {
                  throwOnError: false,
                  trust: false,
                  maxExpand: 200,
                  maxSize: 10,
                  output: "mathml",
                }),
              }}
            />
          </>
        )}
        {b.kind === "table" && <SimpleTable block={b} save={save} />}
        {(b.kind === "button" || b.kind === "sync") && (
          <div className="flex flex-wrap items-center gap-1">
            {b.kind === "button" && (
              <CanvasText rows={1} aria-label={t("Button label")} placeholder={t("Button label")}
                className="w-full field-sizing-content" maxLength={200} value={text} onValue={(value) => save({ text: value })} />
            )}
            <select
              className="min-w-0 max-w-full flex-1"
              aria-label={t("Target page")}
              value={node.docId ?? ""}
              onChange={(e) => {
                const doc = list.find((v) => v.id === e.target.value)
                patchNode?.(node.id, { docId: doc?.id ?? null, docType: doc?.type ?? null, openMode: "modal" })
              }}
            >
              <option value="">{t(b.kind === "sync" ? "Select a page" : "Toggle status")}</option>
              {list
                .filter((v) => b.kind !== "sync" || v.type === "text")
                .map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.title}
                  </option>
                ))}
            </select>
            <button
              className={b.kind === "sync" ? "w-full" : "max-w-full whitespace-pre-wrap [overflow-wrap:anywhere] bg-cobalt text-white"}
              disabled={b.kind === "sync" && !node.docId}
              onClick={() => (node.docId ? openObject(node.id) : save({ done: !b.done }))}
            >
              {b.kind === "sync" && node.docId ? (
                <SyncedText key={node.docId} id={node.docId} />
              ) : b.kind === "sync" ? (
                t("Select a page")
              ) : b.kind === "button" && text ? (
                text
              ) : node.docId ? (
                t("Open")
              ) : (
                t(b.done ? "Completed" : "Mark complete")
              )}
            </button>
          </div>
        )}
      </fieldset>
    </div>
  )
}
