"use client"
import { useEffect, useRef, useState } from "react"
import {
  StickyNote,
  ArrowUpRight,
  Box,
  CalendarDays,
  CheckSquare,
  Circle,
  Columns2,
  Copy,
  Diamond,
  Eraser,
  FileText,
  Hand,
  LayoutTemplate,
  Link,
  Lasso,
  MousePointer2,
  Paperclip,
  Pencil,
  Plus,
  RectangleHorizontal,
  Settings2,
  SquareFunction,
  Table2,
  Tag,
  Type,
  Workflow,
  GitBranch,
  Network,
  Highlighter,
  ChevronsUpDown,
  Kanban,
  ChartGantt,
  Images,
  MousePointerClick,
  Palette,
  Shapes,
  BetweenHorizonalStart,
} from "lucide-react"
import { useTranslations } from "@/lib/i18n/client"

export const items = {
  plain: ["Box", Box],
  text: ["Text", Type],
  note: ["Sticky note", StickyNote],
  group: ["Group", Columns2],
  mind: ["Mind map", GitBranch],
  tag: ["Color tag", Tag],
  task: ["Task", CheckSquare],
  media: ["Image, video or file", Paperclip],
  table: ["Simple table", Table2],
  columns: ["Columns", Columns2],
  highlight: ["Highlight block", Highlighter],
  sync: ["Synced block", Link],
  button: ["Action button", MousePointerClick],
  formula: ["Equation", SquareFunction],
  template: ["Template", LayoutTemplate],
  page: ["Child document", FileText],
  board: ["Child canvas", Workflow],
  grid: ["Data table", Table2],
  kanban: ["Kanban", Kanban],
  gantt: ["Gantt chart", ChartGantt],
  gallery: ["Gallery", Images],
  calendar: ["Calendar", CalendarDays],
} as const
export type Item = keyof typeof items
const tools = {
  select: ["Select", MousePointer2],
  pan: ["Pan", Hand],
  connect: ["Connect", ArrowUpRight],
  eraser: ["Eraser", Eraser],
  lasso: ["Lasso", Lasso],
  pen: ["Pen", Pencil],
  text: items.text,
  diamond: ["Diamond", Diamond],
  ellipse: ["Ellipse", Circle],
  rectangle: ["Rectangle", RectangleHorizontal],
  more: ["Insert content", Plus],
  rename: ["Edit name", Pencil],
  color: ["Color", Palette],
  shape: ["Shape", Shapes],
  tag: items.tag,
  file: ["Attach a file", Paperclip],
  child: ["Child canvas", Workflow],
  copy: ["Duplicate", Copy],
  settings: ["Object settings", Settings2],
  sub: ["Add subtopic", GitBranch],
  peer: ["Add sibling", Network],
  parent: ["Add parent", BetweenHorizonalStart],
  fold: ["Toggle branch", ChevronsUpDown],
} as const
export type ToolKey = keyof typeof tools
export type Point = { x: number; y: number }
export type Popup = Point & { node?: string; held?: boolean }
const TAU = Math.PI * 2
export function ToolRing({
  at,
  topic,
  pick,
  close,
  full,
}: {
  at: Popup
  topic: boolean
  pick: (tool: ToolKey) => void
  close: () => void
  full: boolean
}) {
  const t = useTranslations()
  const keys: ToolKey[] = topic
    ? ["sub", "peer", "parent", "fold", "color", "tag", "child", "settings"]
    : at.node
      ? ["rename", "color", "shape", "tag", "file", "child", "copy", "settings"]
      : ["select", "pan", "connect", "eraser", "lasso", "pen", "text", "diamond", "ellipse", "rectangle", "more"]
  const [hover, set] = useState(-1)
  const n = keys.length,
    step = TAU / n
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current!
    const point = (e: PointerEvent) => {
      const b = el.getBoundingClientRect(),
        dx = e.clientX - b.left - b.width / 2,
        dy = e.clientY - b.top - b.height / 2
      return Math.hypot(dx, dy) < 42 ? -1 : Math.round((Math.atan2(dx, -dy) + TAU) / step) % n
    }
    const move = (e: PointerEvent) => set(point(e))
    const up = (e: PointerEvent) => {
      if (!at.held) return
      const i = point(e)
      if (i >= 0) pick(keys[i])
      else close()
    }
    const outside = (e: PointerEvent) => {
      if (!el.contains(e.target as Node)) close()
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerdown", outside, true)
    window.addEventListener("pointerup", up, true)
    window.addEventListener("pointercancel", close)
    return () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerdown", outside, true)
      window.removeEventListener("pointerup", up, true)
      window.removeEventListener("pointercancel", close)
    }
  })
  const xy = (a: number, r: number) => [120 + r * Math.sin(a), 120 - r * Math.cos(a)]
  return (
    <div
      ref={ref}
      className={
        "absolute z-50 size-[240px] rounded-full bg-sheet shadow-xl ring-1 ring-rule " +
        (full ? "animate-in fade-in zoom-in-90 duration-150" : "")
      }
      style={{ left: at.x - 120, top: at.y - 120 }}
      role="group"
      aria-label={t("Tool ring")}
      onContextMenu={(e) => e.preventDefault()}
    >
      <svg className="absolute inset-0" viewBox="0 0 240 240">
        {keys.map((k, i) => {
          const a = (i - 0.5) * step,
            b = a + step
          return (
            <path
              key={k}
              stroke="var(--rule)"
              fill={hover === i ? "var(--cobalt)" : "var(--sheet)"}
              className="cursor-pointer"
              onClick={() => pick(k)}
              d={`M${xy(a, 45)}L${xy(a, 120)}A120 120 0 0 1 ${xy(b, 120)}L${xy(b, 45)}A45 45 0 0 0 ${xy(a, 45)}Z`}
            />
          )
        })}
      </svg>
      {keys.map((k, i) => {
        const [label, Icon] = tools[k],
          [left, top] = xy(i * step, 82)
        return (
          <button
            type="button"
            key={k}
            className="absolute grid size-10 -translate-1/2 cursor-pointer place-items-center rounded-full"
            style={{ left, top, color: hover === i ? "white" : "var(--ink)" }}
            aria-label={t(label)}
            onFocus={() => set(i)}
            onClick={() => pick(k)}
          >
            <Icon size={19} />
          </button>
        )
      })}
      <button
        type="button"
        className="absolute top-1/2 left-1/2 size-[84px] -translate-1/2 rounded-full bg-paper p-1 text-xs font-medium"
        aria-label={t("Close")}
        onClick={close}
      >
        {hover < 0 ? t("Cancel") : t(tools[keys[hover]][0])}
      </button>
    </div>
  )
}
const recentKey = "canvas-inserts"
export function InsertMenu({ at, pick, close }: { at: Point; pick: (k: Item) => void; close: () => void }) {
  const t = useTranslations()
  const [query, search] = useState("")
  const list = Object.keys(items) as Item[]
  const [recent] = useState(() => {
    try {
      return (localStorage.getItem(recentKey) || "")
        .split(",")
        .map(k=>k==="image"?"media":k)
        .filter((v): v is Item => list.includes(v as Item))
        .slice(0, 3)
    } catch {
      return []
    }
  })
  const term = query.trim().toLowerCase()
  const shownRecent = term ? [] : Array.from(new Set(recent))
  const matched = list.filter((k) => !shownRecent.includes(k) && t(items[k][0]).toLowerCase().includes(term))
  const common:Item[]=["plain","text","note","media","board","mind"]
  const content:Item[]=["task","table","columns","highlight","formula","page"]
  const data:Item[]=["grid","kanban","gantt","gallery","calendar"]
  const groups:[string,Item[]][]=[
    ["Recently used",shownRecent],
    ["Common items",common.filter(k=>matched.includes(k))],
    ["Document blocks",content.filter(k=>matched.includes(k))],
    ["Database views",data.filter(k=>matched.includes(k))],
    ["More tools",matched.filter(k=>![...common,...content,...data].includes(k))]
  ]
  const first = groups.flatMap(([,keys])=>keys)[0]
  function choose(k: Item) {
    try {
      localStorage.setItem(recentKey, [k, ...recent.filter((v) => v !== k)].slice(0, 3).join(","))
    } catch {}
    pick(k)
  }
  return (
    <div
      className="absolute inset-0 z-50"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div
        role="dialog"
        aria-label={t("Insert content")}
        className="absolute flex max-h-[min(26rem,95%)] w-60 max-w-full flex-col rounded-xl border border-rule bg-sheet p-1.5 shadow-xl"
        style={{ left: at.x, top: at.y }}
        onKeyDown={(e) => {
          if (e.key === "Escape") close()
          if (e.key === "Enter" && !e.nativeEvent.isComposing && e.target instanceof HTMLInputElement && first)
            choose(first)
          e.stopPropagation()
        }}
      >
        <input
          autoFocus
          aria-label={t("Find content")}
          placeholder={t("Find content")}
          className="w-full border-b border-rule p-2 text-sm outline-none"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <div className="overflow-auto">
          {!first && <div className="p-4 text-sm">{t("No results")}</div>}
          {groups.map(([group, options],index)=>{
            if(!options.length)return null
            const rows=<>
                  {options.map((k) => {
                    const [label, Icon] = items[k]
                    return (
                      <button
                        key={k}
                        type="button"
                        className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm hover:bg-paper focus:bg-paper"
                        onClick={() => choose(k)}
                      >
                        <Icon className="text-cobalt" size={16} />
                        {t(label)}
                      </button>
                    )
                  })}
            </>
            if(term)return <div key={group}>{rows}</div>
            return index<2 ? <div key={group}>
              <div className="px-2 pt-2 pb-1 text-xs text-graphite">{t(group)}</div>{rows}
            </div> : <details key={group} className="border-t border-rule">
              <summary className="cursor-pointer rounded px-3 py-2 text-sm font-medium hover:bg-paper">{t(group)}</summary>
              {rows}
            </details>
          })}
        </div>
      </div>
    </div>
  )
}
