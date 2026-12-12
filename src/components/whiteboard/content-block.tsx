"use client"
import { useEffect, useState } from "react"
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
                    <input
                      aria-label={t("Cell {0}, {1}", i + 1, j + 1)}
                      title={v}
                      className="w-full"
                      maxLength={5000}
                      value={v}
                      onFocus={() => set([i, j])}
                      onChange={(e) =>
                        save({ cells: cells.map((old, a) => (i === a ? old.map((s, b) => (j === b ? e.target.value : s)) : old)) })
                      }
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

export function ContentBlock({ node, heading }: { node: WbNode; heading: React.ReactNode }) {
  const t = useTranslations(),
    store = useDocumentStore()
  const { patchNode, openObject } = useWhiteboardActions()
  const b = node.block!,
    text = b.text ?? ""
  const save = (fields: Partial<Block>) => patchNode?.(node.id, { block: { ...b, ...fields } })
  const list = store.listDocuments?.() ?? []
  const ratio = b.ratio ?? 50
  return (
    <div className="pointer-events-auto absolute inset-1 flex flex-col overflow-hidden rounded-lg text-left text-xs">
      <div className="flex h-8 shrink-0 cursor-move items-center px-2 font-semibold">{heading}</div>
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
            <textarea
              aria-label={t("Task details")}
              placeholder={t("Task details")}
              className="mt-1 h-12 w-full"
              maxLength={50000}
              value={text}
              onChange={(e) => save({ text: e.target.value })}
            />
          </>
        )}
        {b.kind === "highlight" && (
          <textarea
            aria-label={t("Highlight block")}
            className="size-full"
            placeholder={t("Write here")}
            maxLength={50000}
            value={text}
            onChange={(e) => save({ text: e.target.value })}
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
            <div className="flex h-[75%]">
              {[0, 1].map((i) => (
                <textarea
                  key={i}
                  className="min-w-0"
                  aria-label={t("Column") + " " + (i + 1)}
                  style={{ width: (i ? 100 - ratio : ratio) + "%" }}
                  maxLength={5000}
                  placeholder={t("Write here")}
                  value={b.cells?.[0]?.[i] ?? ""}
                  onChange={(e) => save({ cells: [[0, 1].map((j) => (i === j ? e.target.value : (b.cells?.[0]?.[j] ?? "")))] })}
                />
              ))}
            </div>
          </>
        )}
        {b.kind === "formula" && (
          <>
            <input
              className="w-full"
              aria-label={t("Equation")}
              value={text}
              maxLength={1000}
              placeholder="x^2 + y^2"
              onChange={(e) => save({ text: e.target.value })}
            />
            <div
              className="py-2 text-center text-base"
              dangerouslySetInnerHTML={{
                __html: katex.renderToString(text.slice(0, 1000), {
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
              className={b.kind === "sync" ? "w-full" : "bg-cobalt text-white"}
              onClick={() => (node.docId ? openObject(node.id) : save({ done: !b.done }))}
            >
              {b.kind === "sync" && node.docId ? (
                <SyncedText key={node.docId} id={node.docId} />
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
