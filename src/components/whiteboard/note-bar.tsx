"use client"
import { useLayoutEffect, useRef, useState } from "react"
import { type EditorView } from "@tiptap/pm/view"
import { TextSelection } from "@tiptap/pm/state"
import { undo, redo } from "@tiptap/pm/history"
import { toggleMark } from "@tiptap/pm/commands"
import type { WbNode } from "@/lib/whiteboard/schema"
import { type Attrs, type Mark } from "prosemirror-model"
import { useReactFlow } from "@xyflow/react"
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Undo2,
  Redo2,
  Paintbrush,
  RemoveFormatting,
  Link2,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  List,
  ListOrdered,
  ListChecks,
  IndentIncrease,
  IndentDecrease,
  Highlighter,
  Baseline,
  Search,
  Plus,
  Check,
  ChevronDown,
  ImagePlus,
  Paperclip,
  Calendar,
  Clock,
  Minus,
  Table,
  Subscript,
  Superscript,
  type LucideIcon,
} from "lucide-react"
import { useTranslations } from "@/lib/i18n/client"
import { noteSchemaPM as schema, fonts, kinds, safeLink } from "@/lib/whiteboard/note-doc"
import { toast } from "sonner"

type Panel = "format" | "link" | "insert" | "search" | "color" | "highlight" | null
const labels = {
  body: "Body text",
  heading: "Heading",
  subtitle: "Subheading",
  bullet: "Bulleted list",
  number: "Numbered list",
  check: "Checklist",
  quote: "Quote",
}
export const fontNames = { system: "System font", song: "Song type", kai: "Handwriting", hei: "Hei type", mono: "Monospace" }
const colors = [
  "#202632",
  "#ffffff",
  "#788299",
  "#d53738",
  "#ef7c23",
  "#238858",
  "#1470da",
  "#8249bb",
  "#ffadbc",
  "#ffdeaa",
  "#fff099",
  "#b5efcf",
  "#9dddf2",
  "#bcceff",
  "#dec5ff",
  "#e3e6ec",
]
export function NoteBar({
  view,
  revision,
  done,
  files,
}: {
  view: EditorView
  revision: number
  done: () => void
  files: (items: File[]) => void
}) {
  const t = useTranslations(),
    flow = useReactFlow()
  const [panel, set] = useState<Panel>(null),
    [url, setUrl] = useState(""),
    [find, query] = useState(""),
    [replace, sub] = useState("")
  const [brush, copy] = useState<{ marks: readonly Mark[]; from: number; to: number } | null>(null)
  const bar = useRef<HTMLDivElement>(null),
    file = useRef<HTMLInputElement>(null),
    bubble = useRef<HTMLDivElement>(null)
  const { selection: sel, doc } = view.state
  const marks = view.state.storedMarks ?? (!sel.empty && sel.$from.nodeAfter?.isText ? sel.$from.nodeAfter.marks : sel.$from.marks())
  const attrs = sel.$from.parent.attrs
  const mark = (name: string) => marks.find((m) => m.type.name === name)
  const active = (key: string) => (sel.empty ? !!mark(key) : doc.rangeHasMark(sel.from, sel.to, schema.marks[key]))
  const popup = (key: Panel) => set(panel === key ? null : key)
  const run = (fn: () => void) => {
    fn()
    view.focus()
  }
  function toggle(key: string) {
    run(() => toggleMark(schema.marks[key])(view.state, view.dispatch))
  }
  function style(key: string, value: string) {
    const {
        tr,
        selection: { from, to, empty },
      } = view.state,
      type = schema.marks[key]
    if (empty) {
      if (value) tr.addStoredMark(type.create({ value }))
      else tr.removeStoredMark(type)
    } else {
      tr.removeMark(from, to, type)
      if (value) tr.addMark(from, to, type.create({ value }))
    }
    view.dispatch(tr)
    view.focus()
  }
  function para(change: Attrs) {
    const {
      tr,
      selection: { from, to },
    } = view.state
    tr.doc.nodesBetween(from, to, (n, pos) => {
      if (n.isTextblock) tr.setNodeMarkup(pos, undefined, { ...n.attrs, ...change })
    })
    view.dispatch(tr)
    view.focus()
  }
  function kind(value: string) {
    para({ kind: value, done: false })
  }
  function clear() {
    const {
      tr,
      selection: { from, to },
    } = view.state
    if (from === to) {
      tr.setBlockType(from, to, schema.nodes.paragraph)
      tr.setStoredMarks([])
    } else tr.removeMark(from, to)
    view.dispatch(tr)
    view.focus()
  }
  function setLink(raw: string) {
    const href = safeLink(raw)
    if (raw && !href) return toast.error(t("Enter a valid link"))
    const { tr, selection } = view.state
    let { from, to } = selection
    // A caret inside a link edits the full link, including spans with other formatting.
    const link = mark("link")
    if (selection.empty && link) {
      const parent = selection.$from
      let start = parent.index(),
        end = start
      while (start > 0 && link.isInSet(parent.parent.child(start - 1).marks)) start--
      while (end < parent.parent.childCount && link.isInSet(parent.parent.child(end).marks)) end++
      from = parent.posAtIndex(start)
      to = parent.posAtIndex(end)
    }
    tr.removeMark(from, to, schema.marks.link)
    if (href) {
      const label = href.startsWith("#node:")
        ? (flow.getNode(href.slice(6))?.data.wb as { title: string })?.title?.split("\n")[0] || t("Box")
        : href
      if (from === to) tr.insertText(label, from)
      tr.addMark(from, from === to ? from + label.length : to, schema.marks.link.create({ href }))
    }
    view.dispatch(tr)
    set(null)
    view.focus()
  }
  function matches(all: boolean, replacing: boolean) {
    if (!find) return
    const { tr, selection } = view.state
    const hits: { from: number; to: number }[] = []
    tr.doc.descendants((n, p) => {
      if (!n.isTextblock) return
      const s = n.textBetween(0, n.content.size, "", "\n")
      for (let i = s.indexOf(find); i >= 0; i = s.indexOf(find, i + find.length))
        hits.push({ from: p + 1 + i, to: p + 1 + i + find.length })
      return false
    })
    if (!hits.length) return toast.info(t("No results"))
    const next = hits.find((h) => h.from >= (replacing ? selection.from : selection.to)) ?? hits[0]
    if (!replacing) tr.setSelection(TextSelection.create(doc, next.from, next.to))
    else for (const h of all ? hits.reverse() : [next]) tr.insertText(replace, h.from, h.to)
    view.dispatch(tr.scrollIntoView())
    view.focus()
  }
  function insert(type: string) {
    const { tr } = view.state
    if (type === "table") {
      const { table, row, cell, paragraph } = schema.nodes
      const columns = Array.from({ length: 2 }, () => cell.create(null, paragraph.create()))
      tr.replaceSelectionWith(table.create(null, [row.create(null, columns), row.create(null, columns)]))
    } else if (type === "rule") tr.replaceSelectionWith(schema.node("rule"))
    else
      tr.insertText(
        type === "date" ? new Date().toLocaleDateString() : new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      )
    if ((type === "rule" || type === "table") && !tr.doc.lastChild?.isTextblock) {
      tr.insert(tr.doc.content.size, schema.node("paragraph"))
      if (type === "rule") tr.setSelection(TextSelection.atEnd(tr.doc))
    }
    view.dispatch(tr.scrollIntoView())
    set(null)
    view.focus()
  }
  function button(label: string, Icon: LucideIcon, action: () => void, pressed?: boolean, caption = false) {
    return (
      <button type="button" aria-label={t(label)} title={t(label)} aria-pressed={pressed} onClick={action}>
        <Icon size={16} />
        {caption ? t(label) : null}
      </button>
    )
  }
  function color(key: "color" | "highlight", Icon: LucideIcon) {
    const label = t(key === "color" ? "Text color" : "Highlight color")
    return (
      <button type="button" title={label} aria-label={label} aria-expanded={panel === key} onClick={() => popup(key)}>
        <Icon
          size={17}
          style={{ borderBottom: "3px solid " + (mark(key)?.attrs.value ?? (key === "color" ? "#d53738" : "#ffe071")) }}
        />
      </button>
    )
  }
  const basics = (
    <>
      {button("Bold", Bold, () => toggle("bold"), active("bold"))}
      {button("Italic", Italic, () => toggle("italic"), active("italic"))}
      {button("Underline", Underline, () => toggle("underline"), active("underline"))}
      {button("Strikethrough", Strikethrough, () => toggle("strike"), active("strike"))}
      {color("color", Baseline)}
      {color("highlight", Highlighter)}
    </>
  )
  useLayoutEffect(() => {
    const el = bar.current!
    const anchor = view.dom.closest(".react-flow__node")
    if (!anchor) return
    let frame = 0
    const place = () => {
      const b = anchor.getBoundingClientRect(),
        canvas = anchor.closest(".react-flow")!.getBoundingClientRect()
      const w = el.offsetWidth,
        h = el.offsetHeight
      const clamp = (x: number, max: number, min = 8) => Math.max(min, Math.min(x, max))
      const x = clamp(b.left + (b.width - w) / 2, innerWidth - w - 10, canvas.left + w + 16 < innerWidth ? canvas.left + 8 : 8)
      let y = b.top - 14 - h
      if (y < canvas.top + 6) y = b.bottom + 14 + h < innerHeight ? b.bottom + 14 : canvas.top + 5
      el.style.left = x + "px"
      el.style.top = clamp(y, innerHeight - h - 8) + "px"
      const dropdown = el.querySelector<HTMLElement>(".note-dropdown")
      if (dropdown) {
        dropdown.style.left =
          clamp(
            (el.querySelector("[aria-expanded=true]")?.getBoundingClientRect().left ?? x) - x - dropdown.offsetWidth / 2 + 14,
            w - dropdown.offsetWidth,
            0
          ) + "px"
        dropdown.style.bottom = y > dropdown.offsetHeight + 12 ? "calc(100% + 6px)" : "auto"
        dropdown.style.top = y > dropdown.offsetHeight + 12 ? "auto" : "calc(100% + 6px)"
      }
      const pop = bubble.current
      if (pop) {
        const a = view.coordsAtPos(view.state.selection.from),
          z = view.coordsAtPos(view.state.selection.to)
        const side =
          b.right + pop.offsetWidth + 10 < innerWidth
            ? b.right + 7
            : b.left > canvas.left + pop.offsetWidth + 14
              ? b.left - pop.offsetWidth - 7
              : 0
        pop.style.left = (side || clamp((a.left + z.right - pop.offsetWidth) / 2, innerWidth - pop.offsetWidth - 8)) + "px"
        let top = a.top - pop.offsetHeight - 7
        if (top < 10 || (top < y + h + 2 && a.top > y)) top = z.bottom + 6
        pop.style.top = clamp(side ? a.top : top, innerHeight - pop.offsetHeight - 8) + "px"
      }
    }
    const queue = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(place)
    }
    place()
    const ob = new ResizeObserver(queue)
    ob.observe(anchor)
    ob.observe(el)
    window.addEventListener("resize", queue)
    window.addEventListener("scroll", queue, true)
    const changes = new MutationObserver(queue)
    const vp = anchor.closest(".react-flow__viewport")
    if (vp) changes.observe(vp, { attributes: true, attributeFilter: ["style"] })
    return () => {
      ob.disconnect()
      changes.disconnect()
      cancelAnimationFrame(frame)
      window.removeEventListener("resize", queue)
      window.removeEventListener("scroll", queue, true)
    }
  }, [revision, panel, view])
  useLayoutEffect(() => {
    if (!brush) return
    const apply = () => {
      const {
        tr,
        selection: { from, to, empty },
      } = view.state
      if (empty || (from === brush.from && to === brush.to)) return
      tr.removeMark(from, to)
      for (const m of brush.marks) tr.addMark(from, to, m)
      view.dispatch(tr)
      copy(null)
    }
    document.addEventListener("mouseup", apply)
    return () => document.removeEventListener("mouseup", apply)
  }, [brush, view])
  const block = attrs.kind ?? "body"
  const font = Object.entries(fonts).find(([, v]) => v === mark("font")?.attrs.value)?.[0] ?? ""
  return (
    <div
      data-note-bar=""
      data-whiteboard-menu=""
      ref={bar}
      className="note-toolbar nodrag nopan nowheel"
      role="toolbar"
      aria-label={t("Edit note")}
      onMouseDown={(e) => {
        if ((e.target as Element).closest("button")) e.preventDefault()
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === "Escape") {
          set(null)
          view.focus()
        }
      }}
    >
      <div className="note-row">
        <select aria-label={t("Paragraph style")} value={block} onChange={(e) => kind(e.target.value)}>
          {kinds.map((k) => (
            <option key={k} value={k}>
              {t(labels[k])}
            </option>
          ))}
        </select>
        <select aria-label={t("Font")} value={font} onChange={(e) => style("font", fonts[e.target.value as keyof typeof fonts] ?? "")}>
          <option value="">{t("Font")}</option>
          {Object.entries(fontNames).map(([key, label]) => (
            <option key={key} value={key}>
              {t(label)}
            </option>
          ))}
        </select>
        <input
          key={revision}
          type="number"
          min={8}
          max={96}
          aria-label={t("Font size")}
          defaultValue={parseFloat(mark("size")?.attrs.value) || parseFloat(getComputedStyle(view.dom).fontSize) || 16}
          onBlur={(e) => {
            if (e.target.value !== e.target.defaultValue && e.target.valueAsNumber >= 8 && e.target.valueAsNumber <= 96)
              style("size", e.target.value + "px")
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur()
          }}
        />
        <i />
        {basics}
        <i />
        <button
          type="button"
          aria-label={t("Paragraph settings")}
          title={t("Paragraph settings")}
          aria-expanded={panel === "format"}
          onClick={() => popup("format")}
        >
          <AlignLeft size={16} />
          <ChevronDown size={11} />
        </button>
        {button("Checklist", ListChecks, () => kind(block === "check" ? "body" : "check"), block === "check")}
        {button("Format painter", Paintbrush, () => copy(brush ? null : { marks, from: sel.from, to: sel.to }), !!brush)}
        {button("Clear formatting", RemoveFormatting, clear)}
        <i />
        {button(
          "Insert link",
          Link2,
          () => {
            setUrl(mark("link")?.attrs.href ?? "")
            popup("link")
          },
          panel === "link"
        )}
        <button type="button" aria-expanded={panel === "insert"} onClick={() => popup("insert")}>
          <Plus size={15} />
          {t("Insert")}
        </button>
        {button("Find and replace", Search, () => popup("search"), panel === "search")}
        {button("Undo", Undo2, () => run(() => undo(view.state, view.dispatch)))}
        {button("Redo", Redo2, () => run(() => redo(view.state, view.dispatch)))}
        <button type="button" className="done" onClick={done}>
          <Check size={14} />
          {t("Done")}
        </button>
      </div>
      <input
        ref={file}
        hidden
        type="file"
        multiple
        aria-label={t("Insert files")}
        onChange={(e) => {
          void files(Array.from(e.currentTarget.files ?? []))
          e.target.value = ""
          set(null)
        }}
      />
      {panel && (
        <div className="note-dropdown">
          {panel === "format" && (
            <>
              <div>
                {button("Align left", AlignLeft, () => para({ align: "left" }))}
                {button("Center", AlignCenter, () => para({ align: "center" }))}
                {button("Align right", AlignRight, () => para({ align: "right" }))}
                {button("Justify", AlignJustify, () => para({ align: "justify" }))}
                {button("Decrease indent", IndentDecrease, () => para({ indent: Math.max(0, attrs.indent - 1) }))}
                {button("Increase indent", IndentIncrease, () => para({ indent: Math.min(8, attrs.indent + 1) }))}
              </div>
              <div>
                {button("Bulleted list", List, () => kind("bullet"))}
                {button("Numbered list", ListOrdered, () => kind("number"))}
                {button("Superscript", Superscript, () => toggle("sup"), active("sup"))}
                {button("Subscript", Subscript, () => toggle("sub"), active("sub"))}
              </div>
              {(
                [
                  ["leading", "Line height", [1, 1.25, 1.5, 1.6, 1.75, 2, 2.5, 3]],
                  ["gap", "Paragraph spacing", [0, 4, 8, 12, 16, 24]],
                  ["tracking", "Letter spacing", [-1, 0, 1, 2, 3, 4, 6]],
                ] as const
              ).map(([key, label, values]) => (
                <label key={key}>
                  {t(label)}
                  <select
                    value={attrs[key] ?? ""}
                    onChange={(e) => para({ [key]: e.target.value === "" ? (key === "leading" ? 0 : null) : Number(e.target.value) })}
                  >
                    <option value="">{t("Default")}</option>
                    {values.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </>
          )}
          {panel === "insert" && (
            <div className="note-insert">
              {button(
                "Picture",
                ImagePlus,
                () => {
                  file.current!.accept = "image/*"
                  file.current!.click()
                },
                undefined,
                true
              )}
              {button(
                "Attach a file",
                Paperclip,
                () => {
                  file.current!.accept = ""
                  file.current!.click()
                },
                undefined,
                true
              )}
              {button("Simple table", Table, () => insert("table"), undefined, true)}
              {button("Divider", Minus, () => insert("rule"), undefined, true)}
              {button("Date", Calendar, () => insert("date"), undefined, true)}
              {button("Time", Clock, () => insert("time"), undefined, true)}
            </div>
          )}
          {panel === "link" && (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  setLink(url)
                }}
              >
                <input
                  autoFocus
                  type="url"
                  placeholder="https://"
                  aria-label={t("Web address")}
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                />
                <button type="submit">{t("Done")}</button>
              </form>
              <select aria-label={t("Link to node")} value="" onChange={(e) => setLink("#node:" + e.target.value)}>
                <option disabled value="">
                  {t("Link to node")}
                </option>
                {flow
                  .getNodes()
                  .filter((n) => !n.hidden && n.data.wb)
                  .map((n) => (
                    <option key={n.id} value={n.id}>
                      {(n.data.wb as WbNode).title?.slice(0, 36) || t("Untitled")}
                    </option>
                  ))}
              </select>
              <button type="button" onClick={() => setLink("")}>
                {t("Remove link")}
              </button>
            </>
          )}
          {panel === "search" && (
            <>
              <input autoFocus placeholder={t("Find")} aria-label={t("Find")} value={find} onChange={(e) => query(e.target.value)} />
              <input
                placeholder={t("Replace with")}
                aria-label={t("Replace with")}
                value={replace}
                onChange={(e) => sub(e.target.value)}
              />
              <div>
                <button type="button" onClick={() => matches(false, false)}>
                  {t("Find next")}
                </button>
                <button type="button" onClick={() => matches(false, true)}>
                  {t("Replace")}
                </button>
                <button type="button" onClick={() => matches(true, true)}>
                  {t("Replace all")}
                </button>
              </div>
            </>
          )}
          {(panel === "color" || panel === "highlight") && (
            <>
              <div className="note-colors">
                {colors.map((hex) => (
                  <button
                    type="button"
                    aria-label={hex}
                    title={hex}
                    key={hex}
                    onClick={() => {
                      style(panel, hex)
                      set(null)
                    }}
                  >
                    <span style={{ background: hex }} />
                  </button>
                ))}
              </div>
              <div>
                <input
                  type="color"
                  aria-label={t("Custom color")}
                  value={mark(panel)?.attrs.value ?? "#2874ef"}
                  onChange={(e) => style(panel, e.target.value)}
                />
                <button type="button" onClick={() => style(panel, "")}>
                  {t("Reset colors")}
                </button>
              </div>
            </>
          )}
        </div>
      )}
      {!sel.empty && !panel && (
        <div ref={bubble} className="note-bubble" role="group" aria-label={t("Format selection")}>
          {basics}
        </div>
      )}
    </div>
  )
}
