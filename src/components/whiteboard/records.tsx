"use client"
import { CanvasText, multilineTextClass } from "./canvas-text"
import { useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { useProjectAddresses } from "@/components/project-addresses"
import { useWhiteboardActions } from "./actions-context"
import { useTranslations } from "@/lib/i18n/client"
import { useMediaUrl } from "@/lib/whiteboard/media-urls"
import type { WbNode } from "@/lib/whiteboard/schema"
import { newRecord, viewLabels, views, type Block, type Row } from "@/lib/whiteboard/content"

const day = 86400000
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)
function Cover({ path }: { path: string | null }) {
  const { url } = useMediaUrl(path)
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img src={url} alt="" className="h-20 w-full rounded object-cover" /> : <div className="h-16 rounded bg-paper" />
}
export function Records({ node, block, save }: { node: WbNode; block: Block; save: (patch: Partial<Block>) => void }) {
  const t = useTranslations(),
    router = useRouter(),
    addresses = useProjectAddresses(),
    actions = useWhiteboardActions()
  const [filter, setFilter] = useState(""),
    [sort, setSort] = useState(""),
    [edit, setEdit] = useState("")
  const [month, setMonth] = useState(() => newRecord("").start.slice(0, 7))
  const rows = block.rows ?? [],
    fields = block.fields ?? [],
    view = block.view ?? "grid"
  const status = ["To do", "In progress", "Completed"].map((k) => t(k))
  const visible = rows.filter((row) =>
    [row.name, row.owner, status[row.status], ...(row.values ?? [])].join(" ").toLowerCase().includes(filter.toLowerCase())
  )
  if (sort)
    visible.sort((a, b) =>
      sort === "date" ? a.start.localeCompare(b.start) : sort === "state" ? a.status - b.status : a.name.localeCompare(b.name)
    )
  const current = rows.find((row) => row.id === edit)
  const images = (node.attachments ?? []).filter((f) => /\.(png|jpe?g|webp|gif)$/i.test(f.path))
  const busy = useRef(false)
  const drag = useRef("")
  function patch(row: Row, fields: Partial<Row>) {
    save({ rows: rows.map((r) => (row.id === r.id ? { ...r, ...fields } : r)) })
  }
  function add(date?: string) {
    const row = newRecord(t("New record"))
    if (date) row.start = row.end = date
    save({ rows: [...rows, row] })
    setFilter("")
    setEdit(row.id)
  }
  const start = (row: Row) => Date.parse(row.start) || 0
  const end = (row: Row) => Date.parse(row.end) || start(row)
  const anchor = Math.min(...visible.map(start))
  const dayWidth = 22
  function shift(row: Row, days: number, resize = false) {
    const a = start(row) + (resize ? 0 : day * days)
    const b = Math.max(a, end(row) + day * days)
    if (a < Date.parse("0001-01-01") || b > Date.parse("9999-12-31")) return
    patch(row, { start: iso(a), end: iso(b) })
  }
  function basics(row: Row) {
    return (
      <>
        <CanvasText
          rows={1}
          maxLength={300}
          aria-label={t("Record name")}
          className="w-32 shrink-0 field-sizing-content"
          value={row.name}
          onValue={(name) => patch(row, { name })}
        />
        <select aria-label={t("Status")} value={row.status} onChange={(e) => patch(row, { status: Number(e.target.value) })}>
          {status.map((s, i) => (
            <option key={s} value={i}>
              {s}
            </option>
          ))}
        </select>
        <CanvasText
          rows={1}
          maxLength={160}
          className="w-20 shrink-0 field-sizing-content"
          aria-label={t("Assignee")}
          placeholder={t("Assignee")}
          value={row.owner}
          onValue={(owner) => patch(row, { owner })}
        />
        <input
          type="date"
          aria-label={t("Start date")}
          value={row.start}
          onChange={(e) => {
            const v = e.target.value
            if (v.length === 10) patch(row, { start: v, end: row.end < v ? v : row.end })
          }}
        />
        <input
          type="date"
          aria-label={t("End date")}
          min={row.start}
          value={row.end}
          onChange={(e) => {
            const v = e.target.value
            if (v.length === 10 && v >= row.start) patch(row, { end: v })
          }}
        />
        {fields.map((field, i) => (
          <CanvasText
            key={i}
            rows={1}
            maxLength={1000}
            aria-label={field}
            placeholder={field}
            className="w-28 shrink-0 field-sizing-content"
            value={row.values?.[i] ?? ""}
            onValue={(value) => patch(row, { values: fields.map((_, j) => i === j ? value : row.values?.[j] ?? "") })}
          />
        ))}
      </>
    )
  }
  async function openPage(row: Row, type: "text" | "whiteboard") {
    if (busy.current) return
    busy.current = true
    try {
      const page = row.page || (await actions.newPage?.(node.id, row.name, type))
      if (!page) return
      if (!row.page) patch(row, { page })
      router.push(addresses.href(page))
    } finally {
      busy.current = false
    }
  }
  function card(row: Row, cover = false) {
    return (
      <button
        key={row.id}
        type="button"
        className="w-full border border-rule bg-sheet text-left shadow-sm"
        draggable
        onDragStart={(e) => {
          drag.current = row.id
          e.dataTransfer.setData("text/plain", row.id)
        }}
        onDragEnd={() => (drag.current = "")}
        onClick={() => setEdit(row.id)}
      >
        {cover && <Cover path={images.find((f) => f.name === row.cover)?.path ?? null} />}
        <strong className={"line-clamp-3 " + multilineTextClass} title={row.name}>{row.name}</strong>
        {!!row.values?.length && <span className={"line-clamp-2 " + multilineTextClass} title={row.values.filter(Boolean).join("\n")}>
          {row.values.filter(Boolean).join("\n")}
        </span>}
        <span className="text-graphite">
          {row.owner} · {row.end}
        </span>
      </button>
    )
  }
  const first = Date.parse(month + "-01"),
    count = new Date(Date.UTC(new Date(first).getUTCFullYear(), new Date(first).getUTCMonth() + 1, 0)).getUTCDate()
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1">
        {views.map((k) => (
          <button
            key={k}
            aria-pressed={view === k}
            onClick={() => {
              save({ view: k })
              setEdit("")
            }}
          >
            {t(viewLabels[k])}
          </button>
        ))}
        <button disabled={rows.length >= 5000} onClick={() => add()}>
          ＋{t("Add record")}
        </button>
      </div>
      {current ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-paper p-2">
          <button onClick={() => setEdit("")}>← {t("Back to view")}</button>
          {basics(current)}
          <label>
            <input type="checkbox" checked={!!current.milestone} onChange={(e) => patch(current, { milestone: e.target.checked })} />{" "}
            {t("Milestone")}
          </label>
          <label>
            {t("Predecessor")}{" "}
            <select value={current.after ?? ""} onChange={(e) => patch(current, { after: e.target.value })}>
              <option value="">—</option>
              {rows
                .filter((row) => {
                  const seen = new Set([current.id])
                  let r: Row | undefined = row
                  while (r) {
                    if (seen.has(r.id)) return false
                    seen.add(r.id)
                    const prev: string | undefined = r.after
                    r = prev ? rows.find((v) => v.id === prev) : undefined
                  }
                  return true
                })
                .map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            {t("Cover")}{" "}
            <select value={current.cover ?? ""} onChange={(e) => patch(current, { cover: e.target.value })}>
              <option value="">—</option>
              {images.map((v) => (
                <option key={v.path}>{v.name}</option>
              ))}
            </select>
          </label>
          {!images.length && <span>{t("Add pictures in the card attachments to choose a cover.")}</span>}
          <button onClick={() => void openPage(current, "whiteboard")}>{t(current.page ? "Open" : "Child canvas")}</button>
          {!current.page && <button onClick={() => void openPage(current, "text")}>{t("Child document")}</button>}
          <button
            className="text-destructive"
            onClick={() => {
              if (confirm(t("Remove this record?"))) {
                save({ rows: rows.filter((v) => v.id !== current.id).map((v) => (v.after === current.id ? { ...v, after: "" } : v)) })
                setEdit("")
              }
            }}
          >
            {t("Delete")}
          </button>
          <button className="bg-cobalt text-white" onClick={() => setEdit("")}>
            {t("Done")}
          </button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-1">
            <input
              className="w-28"
              placeholder={t("Filter records")}
              aria-label={t("Filter records")}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            <select aria-label={t("Sort")} value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="">{t("Default order")}</option>
              <option value="date">{t("Start date")}</option>
              <option value="name">{t("Name")}</option>
              <option value="state">{t("Group by status")}</option>
            </select>
            <button
              disabled={fields.length >= 32}
              onClick={() => {
                const f = prompt(t("Field name"))?.trim().slice(0, 80)
                if (f && !fields.includes(f)) save({ fields: [...fields, f] })
              }}
            >
              ＋{t("Add field")}
            </button>
            <span className="ml-auto text-graphite">{t("{0} records", visible.length)}</span>
          </div>
          {!visible.length && (
            <p className="p-2 text-center text-graphite">{t(rows.length ? "No results" : "Add your first record to get started.")}</p>
          )}
          {view === "grid" && (
            <div className="overflow-auto">
              <div className="w-max">
                <div className="flex gap-1 bg-paper p-1">
                  {["Details", "Record name", "Status", "Assignee", "Start date", "End date", ...fields].map((k, i) => (
                    <span key={i} style={{ width: [40, 128, 80, 80, 125, 125][i] ?? 112 }}>
                      {i < 6 ? t(k) : k}
                    </span>
                  ))}
                </div>
                {visible.map((r, i) => (
                  <div key={r.id} className="flex gap-1 border-b border-rule py-1">
                    <button className="w-10" aria-label={t("Edit record {0}", i + 1)} onClick={() => setEdit(r.id)}>
                      ↗
                    </button>
                    {basics(r)}
                  </div>
                ))}
              </div>
            </div>
          )}
          {view === "kanban" && (
            <div className="grid grid-cols-3 gap-2">
              {status.map((s, i) => (
                <section
                  key={s}
                  className="min-h-32 min-w-0 space-y-2 rounded-lg bg-paper p-2"
                  onDragOver={(e) => {
                    if (drag.current) {
                      e.preventDefault()
                      e.stopPropagation()
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    const r = rows.find((v) => v.id === drag.current)
                    if (r) patch(r, { status: i })
                    drag.current = ""
                  }}
                >
                  <strong>{s}</strong>
                  {visible.filter((r) => r.status === i).map((r) => card(r))}
                </section>
              ))}
            </div>
          )}
          {view === "gallery" && <div className="grid grid-cols-3 gap-2">{visible.map((r) => card(r, true))}</div>}
          {view === "gantt" && visible.length > 0 && (
            <div className="overflow-auto">
              <div style={{ width: Math.max(530, 200 + ((Math.max(...visible.map(end)) - anchor) / day) * dayWidth) }}>
                {visible.map((r) => {
                  const prior = rows.find((v) => v.id === r.after)
                  return (
                    <div key={r.id} className="flex h-12 items-center border-b border-rule">
                      <button onClick={() => setEdit(r.id)} className="sticky left-0 z-10 w-28 shrink-0 truncate bg-sheet text-left" title={r.name}>
                        <span className="block truncate">{r.name}</span>
                        {prior && <small className={end(prior) > start(r) ? "block text-destructive" : "block"}>← {prior.name}</small>}
                      </button>
                      <div style={{ marginLeft: ((start(r) - anchor) / day) * dayWidth }}>
                        <div className="whitespace-nowrap text-graphite">
                          {r.start} — {r.end}
                        </div>
                        <div
                          className="flex h-5 touch-none items-center justify-end rounded bg-cobalt text-white"
                          style={{ width: r.milestone ? dayWidth : dayWidth * (1 + (end(r) - start(r)) / day), cursor: "grab" }}
                          onPointerDown={(e) => {
                            const bar = e.currentTarget,
                              x = e.clientX,
                              scale = bar.getBoundingClientRect().width / bar.offsetWidth,
                              resize = e.target !== bar
                            bar.setPointerCapture(e.pointerId)
                            const steps = (event: PointerEvent) => Math.round((event.clientX - x) / scale / dayWidth)
                            bar.onpointermove = (event) => {
                              bar.style.translate = steps(event) * dayWidth + "px"
                            }
                            bar.onlostpointercapture = () => {
                              bar.style.translate = ""
                              bar.onpointermove = null
                              bar.onpointerup = null
                            }
                            bar.onpointerup = (event) => shift(r, steps(event), resize)
                          }}
                        >
                          {r.milestone ? "◆" : <span className="cursor-ew-resize px-1">↔</span>}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
          {view === "calendar" && (
            <>
              <input
                type="month"
                aria-label={t("Month")}
                value={month}
                onChange={(e) => {
                  if (e.target.value.length === 7) setMonth(e.target.value)
                }}
              />
              <div className="grid grid-cols-7">
                {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((v) => (
                  <strong className="text-center" key={v}>
                    {t(v)}
                  </strong>
                ))}
                {Array.from({ length: count }, (_, i) => {
                  const date = iso(first + i * day)
                  return (
                    <div
                      key={i}
                      className="min-h-12 border border-rule p-0.5"
                      style={i ? {} : { gridColumnStart: ((new Date(first).getUTCDay() + 6) % 7) + 1 }}
                      onDragOver={(e) => {
                        if (drag.current) {
                          e.preventDefault()
                          e.stopPropagation()
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        const row = rows.find((r) => r.id === drag.current)
                        if (row) shift(row, (Date.parse(date) - start(row)) / day)
                        drag.current = ""
                      }}
                    >
                      <button onClick={() => add(date)}>{i + 1}</button>
                      {visible
                        .filter((r) => r.start <= date && r.end >= date)
                        .map((r) => (
                          <button
                            key={r.id}
                            className="block w-full truncate bg-paper text-cobalt"
                            draggable
                            onDragStart={(e) => {
                              drag.current = r.id
                              e.dataTransfer.setData("text/plain", r.id)
                            }}
                            onDragEnd={() => (drag.current = "")}
                            onClick={() => setEdit(r.id)}
                          >
                            <span className="block truncate">{r.name}</span>
                          </button>
                        ))}
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}
