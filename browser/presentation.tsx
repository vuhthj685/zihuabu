import { composeScene, loadExpanded } from "@/lib/whiteboard/scene"
import { useCallback, useEffect, useRef, useState } from "react"
import { ChevronLeft, ChevronRight, Maximize2, X } from "lucide-react"
import { applyUpdate, Doc, XmlElement, XmlText, type XmlFragment } from "yjs"

import { Button } from "@/components/ui/button"
import type { DocumentStore } from "@/lib/documents/store"
import type { WhiteboardContents } from "@/lib/export/whiteboard"
import { useTranslations } from "@/lib/i18n/client"
import { TEXT_FRAGMENT } from "@/lib/sync/text-fragment"
import { boundaryIdentity } from "@/lib/whiteboard/nested"
import { visibleInLayers } from "@/lib/whiteboard/layers"
import { renderWhiteboardSvg } from "@/lib/whiteboard/render-svg"

import { get } from "./database"
import { imageDataForCanvas } from "./image-data"

type Step = { board: WhiteboardContents; mediaUrls: Map<string, string>; title: string; object: string; caption: string; notes: string; boardId: string }

function noteText(container: XmlFragment): string {
  return container.toArray().map((node) => node instanceof XmlText
    ? node.toDelta().map((item: { insert: unknown }) => typeof item.insert === "string" ? item.insert : "").join("")
    : node instanceof XmlElement ? noteText(node) : "").join("\n").trim()
}

export async function buildPresentation(store: DocumentStore, root: string) {
  const steps: Step[] = []
  const visited = new Set<string>()
  async function visit(boardId: string, ancestry: string[]) {
    if (visited.has(boardId)) return
    visited.add(boardId)
    const loaded = await store.readWhiteboard?.(boardId)
    if (!loaded) return
    const board = visibleInLayers(loaded.nodes, loaded.edges, loaded.layers ?? [])
    const scene = composeScene(boardId, loaded, await loadExpanded(boardId, loaded, async id=>await store.readWhiteboard?.(id) ?? null))
    const mediaUrls = await imageDataForCanvas(scene.nodes)
    const title = (await store.readMeta(boardId))?.title ?? ""
    const path = [...ancestry, title]
    const nodes = board.nodes.filter((node) => !node.ink && !boundaryIdentity(node.id) && (node.kind !== "group" || node.docId))
    const map = new Map(nodes.map((node) => [node.id, node]))
    const seen = new Set<string>()
    const ordered: typeof nodes = []
    const targets = new Set(board.edges.flatMap((edge) => edge.direction === "reverse" ? [edge.source] : edge.direction === "none" ? [] : [edge.target]))
    function follow(key: string) {
      if (seen.has(key)) return
      const node = map.get(key)
      if (!node) return
      seen.add(key)
      ordered.push(node)
      for (const edge of board.edges) {
        const start = edge.direction === "reverse" ? edge.target : edge.source
        const end = edge.direction === "reverse" ? edge.source : edge.target
        if (edge.direction !== "none" && start === key) follow(end)
      }
    }
    for (const node of nodes.filter(({ id }) => !targets.has(id))) follow(node.id)
    for (const node of nodes) follow(node.id)
    for (const node of ordered) {
      let notes = node.description
      if (node.docType === "text" && node.docId) {
        const note = new Doc()
        try {
          const state = await get<Uint8Array>("states", node.docId)
          if (state) applyUpdate(note, state)
          notes = [notes, noteText(note.getXmlFragment(TEXT_FRAGMENT))].filter(Boolean).join("\n\n")
        } finally { note.destroy() }
      }
      if (!node.skipInPresentation) steps.push({ title: path.join(" / "), board:scene, mediaUrls, object: node.id, caption: node.title, notes, boardId })
      if (node.docType === "whiteboard" && node.docId) await visit(node.docId, path)
    }
  }
  await visit(root, [])
  return steps
}

export function Presentation({ steps, onClose }: { steps: Step[]; onClose: () => void }) {
  const t = useTranslations()
  const [step, setStep] = useState(0)
  const [revealing, setRevealing] = useState(false)
  const [interval,setIntervalSeconds]=useState(0)
  const [pointer,setPointer]=useState(false)
  const dot=useRef<HTMLDivElement>(null)
  const [notes, setNotes] = useState(true)
  const change = useCallback((delta: number) => setStep((index) => Math.max(0, Math.min(steps.length - 1, index + delta))), [steps.length])
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); onClose() }
      else if (event.key === "ArrowRight" || event.key === " ") { event.preventDefault(); change(1) }
      else if (event.key === "ArrowLeft") { event.preventDefault(); change(-1) }
      else return
      event.stopImmediatePropagation()
    }
    window.addEventListener("keydown", handle, true)
    let seenFullscreen = !!document.fullscreenElement
    const fullscreen = () => { if (document.fullscreenElement) seenFullscreen = true; else if (seenFullscreen) onClose() }
    document.addEventListener("fullscreenchange", fullscreen)
    return () => { window.removeEventListener("keydown", handle, true); document.removeEventListener("fullscreenchange", fullscreen) }
  }, [change, onClose])
  useEffect(()=>{
    if (!interval) return
    const timer=setTimeout(()=>change(step===steps.length-1 ? -step : 1),interval*1000)
    return ()=>clearTimeout(timer)
  },[step,interval,change,steps.length])
  const current = steps[step]
  if (!current) return null
  const revealed = revealing ? new Set(steps.slice(0, step + 1).filter((item) => item.boardId === current.boardId).map((item) => item.object)) : undefined
  const svg = renderWhiteboardSvg({ ...current.board, theme: "light", title: current.caption, host: "", highlight: current.object, mediaUrls: current.mediaUrls, revealed })
  return (
    <div onPointerMove={e=>{ if (dot.current) dot.current.style.transform="translate("+e.clientX+"px,"+e.clientY+"px)" }} role="dialog" aria-modal="true" aria-label={t("Presentation")} className="fixed inset-0 z-[70] flex flex-col bg-paper p-3 text-ink sm:p-6">
      {pointer && <div ref={dot} className="pointer-events-none fixed -top-1.5 -left-1.5 z-10 size-3 rounded-full bg-red-500 shadow-[0_0_12px_red]"/>}
      <header className="flex items-center gap-2">
        <div className="min-w-0 flex-1"><p className="truncate text-sm text-graphite">{current.title}</p><h2 className="text-lg font-semibold">{current.caption}</h2></div>
        <Button size="icon-sm" variant="ghost" aria-label={t("Full screen")} onClick={() => void document.documentElement.requestFullscreen?.().catch(() => {})}><Maximize2 /></Button>
        <Button size="icon-sm" variant="ghost" aria-label={t("Close presentation")} onClick={onClose}><X /></Button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-2 sm:flex-row">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img key={step} className="motion-safe:animate-in motion-safe:fade-in duration-200 min-h-0 min-w-0 flex-1 object-contain" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} alt={current.caption} />
        {notes && current.notes && <aside className="max-h-40 overflow-auto rounded-lg border border-rule bg-sheet p-3 text-sm whitespace-pre-line sm:max-h-full sm:w-56">
          <h3 className="mb-1 font-semibold">{t("Speaker notes")}</h3>{current.notes}
        </aside>}
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button size="icon-sm" aria-label={t("Previous step")} variant="outline" onClick={() => change(-1)} disabled={step === 0}><ChevronLeft /></Button>
        <span className="min-w-12 text-center text-sm">{step + 1} / {steps.length}</span>
        <Button size="icon-sm" aria-label={t("Next step")} variant="outline" onClick={() => change(1)} disabled={step === steps.length - 1}><ChevronRight /></Button>
        <select aria-label={t("Autoplay")} className="rounded border bg-sheet p-1 text-sm" value={interval} onChange={e=>setIntervalSeconds(Number(e.target.value))}>
          <option value={0}>{t("Manual advance")}</option>
          {[3,5,10,20].map(value=><option key={value} value={value}>{t("Every {0} seconds",value)}</option>)}
        </select>
        <Button size="sm" aria-pressed={pointer} variant={pointer?"outline":"ghost"} onClick={()=>setPointer(!pointer)}>{t("Laser pointer")}</Button>
        <Button size="sm" variant={revealing ? "outline" : "ghost"} onClick={() => setRevealing(!revealing)}>{t("Reveal step by step")}</Button>
        <Button size="sm" variant={notes ? "outline" : "ghost"} onClick={() => setNotes(!notes)}>{t("Speaker notes")}</Button>
      </div>
    </div>
  )
}
