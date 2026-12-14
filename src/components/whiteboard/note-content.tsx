"use client"
import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties } from "react"
import { createPortal } from "react-dom"
import { Fragment, Slice, DOMSerializer, type Node as PNode } from "prosemirror-model"
import { EditorView } from "@tiptap/pm/view"
import { EditorState, TextSelection, Plugin } from "@tiptap/pm/state"
import { history, undo, redo } from "@tiptap/pm/history"
import { baseKeymap, toggleMark, splitBlockKeepMarks } from "@tiptap/pm/commands"
import { keymap } from "@tiptap/pm/keymap"
import { useReactFlow } from "@xyflow/react"
import { toast } from "sonner"
import { useTranslations } from "@/lib/i18n/client"
import { type WbNode } from "@/lib/whiteboard/schema"
import { noteSchemaPM as schema, readNote, writeNote, noteMetrics, safeLink } from "@/lib/whiteboard/note-doc"
import { attachmentFormat, classifyMedia, ATTACHMENT_MAX_BYTES, mediaPath } from "@/lib/whiteboard/media"
import { uploadMedia } from "@/lib/whiteboard/media-upload"
import { signedMediaUrl } from "@/lib/whiteboard/media-urls"
import { paperInk } from "@/lib/whiteboard/colors"
import { useWhiteboardActions } from "./actions-context"
import { NoteBar } from "./note-bar"

function appendFile(el: HTMLElement, node: WbNode) {
  const file = node.attachments?.find((a) => a.name === el.dataset.file)
  if (!file || el.dataset.bound === file.path) return
  el.dataset.bound = file.path
  const link = document.createElement("a")
  link.className = "nodrag nopan"
  link.download = file.name
  link.textContent = "↗ " + file.name
  el.replaceChildren(link)
  void signedMediaUrl(file.path)
    .then((url) => {
      if (!url || el.dataset.bound !== file.path) return
      link.href = url
      if (/\.(png|jpe?g|gif|webp|avif)$/i.test(file.path)) {
        const img = new Image()
        img.alt = file.name
        img.src = url
        img.draggable = false
        link.replaceChildren(img)
      }
    })
    .catch(() => {})
}

function changeCheck(doc: PNode, index: number) {
  let target = -1,
    i = 0
  doc.descendants((n, pos) => {
    if (n.type.name === "paragraph" && n.attrs.kind === "check" && i++ === index) target = pos
  })
  if (target < 0) return
  const tr = EditorState.create({ doc }).tr
  const n = doc.nodeAt(target)!
  return tr.setNodeMarkup(target, undefined, { ...n.attrs, done: !n.attrs.done }).doc
}
type Props = { node: WbNode; id: string; width: number; height: number; editing: boolean }
export function NoteContent({ node, id, width, height, editing }: Props) {
  const t = useTranslations(),
    actions = useWhiteboardActions(),
    flow = useReactFlow()
  const host = useRef<HTMLDivElement>(null)
  const [bar, setBar] = useState<{ view: EditorView; revision: number } | null>(null)
  const note = node.note!,
    editable = !!actions.patchNode && !note.locked
  const latest = useRef({ node, actions, t, editable })
  useLayoutEffect(() => {
    latest.current = { node, actions, t, editable }
  })
  const metrics = noteMetrics(node, width, height)
  const { align, vertical, top, left, bottom, line, size, font, scale } = metrics
  const pending = useRef(false)
  const active = useRef<EditorView | null>(null)
  const files = useCallback(
    async (input: File[]) => {
      const { node, actions, t, editable } = latest.current
      const home = actions.noteHome?.(id),
        view = active.current
      if (!editable || !home || !view || !input.length || pending.current) return
      const attachments = [...(node.attachments ?? [])]
      if (attachments.length + input.length > 100) return toast.error(t("Up to 100 attachments per shape."))
      if (input.some((f) => f.size > ATTACHMENT_MAX_BYTES)) return toast.error(t("This attachment is larger than 10 MB."))
      pending.current = true
      try {
        const names = []
        for (const file of input) {
          const media = classifyMedia(file)
          const format =
            !("error" in media) && media.mediaType === "image"
              ? { type: file.type, extension: media.extension }
              : (attachmentFormat(file.name) ?? { type: "application/octet-stream", extension: "bin" })
          const path = mediaPath(home, crypto.randomUUID(), format.extension)
          await uploadMedia(new File([file], file.name, { type: format.type }), path, {
            onProgress: () => {},
            signal: new AbortController().signal,
          })
          let name = file.name.slice(0, 245) || t("Picture")
          while (attachments.some((a) => a.name === name)) name = crypto.randomUUID().slice(0, 6) + "-" + name.slice(-245)
          attachments.push({ name, path })
          names.push(name)
        }
        if (view.isDestroyed) {
          toast.error(t("Reopen the note to insert the file"))
          return
        }
        const tr = view.state.tr
        const parts = names.map((name) => schema.node("file", { name }))
        parts.push(schema.node("paragraph"))
        tr.replaceSelection(new Slice(Fragment.from(parts), 0, 0))
        view.dispatch(tr)
        actions.patchNode?.(id, { attachments, ...writeNote(view.state.doc) })
        view.focus()
      } catch {
        toast.error(t("This browser could not save your file."))
      } finally {
        pending.current = false
      }
    },
    [id]
  )
  useLayoutEffect(() => {
    if (!editing || !editable || !host.current || note.collapsed) return
    const el = host.current!
    const { node: initial, actions: initialActions } = latest.current
    const doc = readNote(initial)
    let ended = false
    function finish(cancel = false) {
      if (ended) return
      ended = true
      if (cancel)
        latest.current.actions.patchNode?.(id, {
          title: initial.title,
          richText: initial.richText,
          height: initial.height,
          attachments: initial.attachments,
        })
      latest.current.actions.finishNaming(id, "keep")
    }
    const state = EditorState.create({
      doc,
      plugins: [
        history(),
        new Plugin({
          filterTransaction(tr) {
            if (tr.docChanged && tr.doc.content.size > 60000 && tr.doc.content.size > tr.before.content.size) {
              toast.info(latest.current.t("This note is too long"))
              return false
            }
            return true
          },
        }),
        keymap({
          "Mod-z": undo,
          "Mod-y": redo,
          "Mod-Shift-z": redo,
          "Mod-b": toggleMark(schema.marks.bold),
          "Mod-i": toggleMark(schema.marks.italic),
          "Mod-u": toggleMark(schema.marks.underline),
          "Ctrl-Enter": () => {
            finish()
            return true
          },
          "Meta-Enter": () => {
            finish()
            return true
          },
          Escape: () => {
            finish(true)
            return true
          },
          "Shift-Enter": (s, d) => {
            d?.(s.tr.replaceSelectionWith(schema.node("hard_break")))
            return true
          },
          Enter: (s, d) => {
            const block = s.selection.$from.parent
            if (block.type !== schema.nodes.paragraph) return false
            if (!block.content.size && block.attrs.kind !== "body") {
              d?.(s.tr.setBlockType(s.selection.from, s.selection.to, schema.nodes.paragraph))
              return true
            }
            return splitBlockKeepMarks(s, (tr) => {
              const next = tr.selection.$from
              if (next.parent.type === schema.nodes.paragraph)
                tr.setNodeMarkup(next.before(), undefined, {
                  ...block.attrs,
                  kind: ["heading", "subtitle"].includes(block.attrs.kind) ? "body" : block.attrs.kind,
                  done: false,
                })
              d?.(tr)
            })
          },
          ...Object.fromEntries(
            [
              ["Tab", 1],
              ["Shift-Tab", -1],
            ].map(([key, delta]) => [
              key,
              (s: EditorState, d: (tr: EditorState["tr"]) => void) => {
                const pos = s.selection.$from
                if (pos.depth >= 3 && pos.node(-1).type.name === "cell") {
                  const cells: number[] = []
                  s.doc.descendants((n, k) => {
                    if (n.type.name === "cell") cells.push(k)
                  })
                  const cell = cells[cells.indexOf(pos.before(-1)) + Number(delta)]
                  if (cell !== undefined) d(s.tr.setSelection(TextSelection.create(s.doc, cell + 2)))
                  return true
                }
                if (!pos.parent.isTextblock) return false
                d(
                  s.tr.setNodeMarkup(pos.before(), undefined, {
                    ...pos.parent.attrs,
                    indent: Math.min(8, Math.max(0, pos.parent.attrs.indent + Number(delta))),
                  })
                )
                return true
              },
            ])
          ),
        }),
        keymap(baseKeymap),
      ],
    })
    el.replaceChildren()
    const view = new EditorView(el, {
      state,
      attributes: {
        class: "note-prose nodrag nopan nowheel",
        role: "textbox",
        "aria-label": latest.current.t("Note content"),
        "aria-multiline": "true",
        "data-placeholder": latest.current.t("Write a note"),
      },
      handlePaste: (_, e) => {
        if (e.clipboardData?.files.length) {
          void files([...e.clipboardData.files])
          return true
        }
        return false
      },
      handleDrop: (_, e) => {
        if (e.dataTransfer?.files.length) {
          void files([...e.dataTransfer.files])
          return true
        }
        return false
      },
      handleDOMEvents: { mousedown: (_, e) => (e.target as Element).matches('input[type="checkbox"]') },
      nodeViews: {
        file: (n) => {
          const dom = document.createElement("div")
          dom.dataset.file = String(n.attrs.name)
          dom.contentEditable = "false"
          dom.textContent = String(n.attrs.name)
          appendFile(dom, latest.current.node)
          return { dom, ignoreMutation: () => true }
        },
      },
      dispatchTransaction(this: EditorView, tr) {
        const next = this.state.apply(tr)
        this.updateState(next)
        if (next.doc !== tr.before && !ended) latest.current.actions.patchNode?.(id, writeNote(next.doc))
        setBar((old) => ({ view: this, revision: (old?.revision ?? 0) + 1 }))
      },
    })
    active.current = view
    const point = initialActions.notePoint
    const at = point ? view.posAtCoords(point) : null
    const start = at ? TextSelection.near(doc.resolve(at.pos)) : TextSelection.atEnd(doc)
    view.dispatch(state.tr.setSelection(start))
    view.focus()
    function outside(e: PointerEvent) {
      const target = e.target as Element
      if (!el.closest("[data-paper]")?.contains(target) && !target.closest("[data-note-bar]")) finish()
    }
    document.addEventListener("pointerdown", outside, true)
    return () => {
      document.removeEventListener("pointerdown", outside, true)
      active.current = null
      view.destroy()
    }
  }, [editing, editable, id, files, note.collapsed])
  useLayoutEffect(() => {
    const el = host.current
    if (!el) return
    const { node } = latest.current
    if (!editing || !editable) {
      const content = document.createElement("div")
      content.className = "note-prose"
      content.dataset.name = ""
      const doc = readNote(node)
      content.appendChild(DOMSerializer.fromSchema(schema).serializeFragment(doc.content))
      if (!node.title && doc.childCount === 1 && doc.firstChild?.attrs.kind === "body")
        content.dataset.placeholder = t("Double-click to write")
      el.replaceChildren(content)
    }
    el.querySelectorAll<HTMLElement>("[data-file]").forEach((file) => appendFile(file, node))
    el.querySelectorAll("input").forEach((box, i) => {
      box.setAttribute("aria-label", t("Task {0}", String(i + 1)))
      box.disabled = !editable
    })
  }, [editing, editable, node.title, node.richText, node.attachments, note.paper, note.collapsed, t])
  useLayoutEffect(() => {
    const el = host.current!
    if (note.collapsed || !el) return
    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const current = latest.current.node
        const room = el.parentElement
        if (room) room.classList.toggle("nowheel", editing || room.scrollHeight > room.clientHeight + 1)
        if (!current.note?.auto || !editable) return
        const next = Math.min(
          4000,
          Math.ceil(Math.max(current.note?.minHeight ?? 240, el.offsetHeight * (current.note?.scale ?? 1) + top + bottom + 1))
        )
        if (el.isConnected && !el.closest(".react-flow__node.resizing") && Math.abs(next - (current.height ?? 0)) > 1)
          latest.current.actions.patchNode?.(id, { height: next })
      })
    })
    observer.observe(el)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [id, note.auto, editable, editing, top, bottom, note.collapsed, note.minHeight, width, height, scale])
  if (note.collapsed)
    return (
      <strong className="absolute inset-x-4 top-3 truncate text-left text-sm" style={{ color: node.strokeHex ?? "#212736" }}>
        {node.title.split("\n")[0] || t("Sticky note")}
      </strong>
    )
  function handleClick(e: React.MouseEvent) {
    const target = e.target as HTMLElement
    const anchor = target.closest("a")
    if (anchor) {
      const href = safeLink(anchor.getAttribute("href"))
      if (href.startsWith("#node:")) {
        e.preventDefault()
        const other = flow.getInternalNode(href.slice(6))
        if (other) void flow.fitView({ nodes: [{ id: other.id }], maxZoom: 1.2, duration: 260 })
        else toast.info(t("Linked node not found"))
      } else if (editing && !e.metaKey && !e.ctrlKey) e.preventDefault()
    }
    if (!editable || !(target instanceof HTMLInputElement)) return
    const index = [...host.current!.querySelectorAll("input")].indexOf(target)
    const view = active.current
    const changed = changeCheck(view?.state.doc ?? readNote(node), index)
    if (!changed) return
    if (view) {
      const { from, to } = view.state.selection
      const tr = view.state.tr.replaceWith(0, view.state.doc.content.size, changed.content)
      if (view.state.selection instanceof TextSelection) tr.setSelection(TextSelection.create(tr.doc, from, to))
      view.dispatch(tr)
    } else actions.patchNode?.(id, writeNote(changed))
  }
  return (
    <div
      className={"note-room " + (editing ? "nodrag nopan nowheel editing" : "")}
      onClick={handleClick}
      onDragOver={(e) => {
        if (editing) e.stopPropagation()
      }}
      onDrop={(e) => {
        if (editing) e.stopPropagation()
      }}
      style={
        {
          left,
          top,
          width: metrics.width,
          bottom,
          justifyContent: vertical === "top" ? "start" : vertical === "middle" ? "safe center" : "safe end",
          fontSize: size / scale,
          lineHeight: line,
          fontFamily: font,
          textAlign: align,
          color: node.strokeHex ?? paperInk(node.fillHex, node.fillOpacity) ?? "#252b36",
          fontWeight: note.bold ? 700 : 400,
          fontStyle: note.italic ? "italic" : "normal",
          textDecoration: [note.underline ? "underline" : "", note.strike ? "line-through" : ""].join(" "),
          letterSpacing: note.tracking ?? 0,
          "--paragraph-gap": (note.gap ?? 0) + "px",
        } as CSSProperties
      }
    >
      <div ref={host} style={{ zoom: scale }} className="note-text" />
      {editing &&
        bar &&
        !bar.view.isDestroyed &&
        createPortal(<NoteBar {...bar} done={() => actions.finishNaming(id, "keep")} files={files} />, document.body)}
    </div>
  )
}
