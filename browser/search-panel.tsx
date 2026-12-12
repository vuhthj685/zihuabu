import { useEffect, useRef, useState } from "react"
import { ArrowUpRight, Search } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { useTranslations } from "@/lib/i18n/client"

import { findInProjects, replaceHits, type SearchHit } from "./search"

export function SearchPanel({ open, onOpen, projectId, go, reload }: {
  open: boolean; onOpen: (open: boolean) => void; projectId?: string;
  go: (hit: SearchHit) => void; reload?: () => Promise<void>
}) {
  const t = useTranslations()
  const [query, setQuery] = useState("")
  useEffect(()=>{
    if(!projectId)return
    const tag=(e:Event)=>setQuery((e as CustomEvent<string>).detail)
    window.addEventListener("find-tag",tag)
    return ()=>window.removeEventListener("find-tag",tag)
  },[projectId])
  const [replacement, setReplacement] = useState("")
  const [replace, setReplace] = useState(false)
  const [all, setAll] = useState(!projectId)
  const [exactCase, setExactCase] = useState(false)
  const [whole, setWhole] = useState(false)
  const [hits, setHits] = useState<SearchHit[]>([])
  const [completed, setCompleted] = useState("")
  const [request, setRequest] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [canUndo, setCanUndo] = useState(false)
  const searchKey = JSON.stringify([query, all, exactCase, whole, request])
  const searching = !!query.trim() && completed !== searchKey
  const undo = useRef<(() => Promise<void>) | null>(null)

  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void findInProjects(all ? null : projectId ?? null, query, { exactCase, whole }, controller.signal)
        .then((rows) => {
          if (controller.signal.aborted) return
          setHits(rows)
          setCompleted(searchKey)
        }, () => {
          if (!controller.signal.aborted) { setError(true); setHits([]); setCompleted(searchKey) }
        })
    }, 160)
    return () => { clearTimeout(timer); controller.abort() }
  }, [open, all, projectId, query, exactCase, whole, request, searchKey])

  async function apply(items: SearchHit[], first: boolean) {
    if (busy || searching || !items.length || !query.trim()) return
    if (!first && !replacement && !window.confirm(t("Remove “{0}” from all {1} matching entries?", query, items.length))) return
    setBusy(true)
    setError(false)
    try {
      undo.current = await replaceHits(items.filter(hit=>hit.field!=="tags"), query, { exactCase, whole }, replacement, first)
      setCanUndo(true)
      await reload?.()
      setRequest((n) => n + 1)
    } catch { setError(true) }
    finally { setBusy(false) }
  }
  async function undoLast() {
    if (!undo.current || busy) return
    setBusy(true)
    setError(false)
    try {
      await undo.current()
      undo.current = null
      setCanUndo(false)
      await reload?.()
      setRequest((n) => n + 1)
    } catch { setError(true) }
    finally { setBusy(false) }
  }
  return <Dialog open={open} onOpenChange={(next) => { if (!busy) onOpen(next) }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
      <DialogTitle className="flex items-center gap-2"><Search size={19} />{t("Search canvases and documents")}</DialogTitle>
      <Input value={query} type="search" placeholder={t("Search nodes, connections and notes")} autoFocus maxLength={160}
        onChange={(event) => { setHits([]); setError(false); setQuery(event.target.value) }} />
      <div className="flex flex-wrap gap-3 text-xs">
        {projectId && <label><input type="checkbox" checked={all} onChange={(event) => { setAll(event.target.checked); setHits([]) }} /> {t("All local projects")}</label>}
        <label><input type="checkbox" checked={exactCase} onChange={(event) => setExactCase(event.target.checked)} /> {t("Match case")}</label>
        <label><input type="checkbox" checked={whole} onChange={(event) => setWhole(event.target.checked)} /> {t("Whole words")}</label>
      </div>
      {projectId && !all && <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => setReplace(!replace)}>{t("Replace")}</Button>
        {replace && <>
          <Input className="min-w-24 flex-1" value={replacement} placeholder={t("Replace with")} maxLength={180} onChange={(event) => setReplacement(event.target.value)} />
          <Button size="sm" disabled={busy || searching || !hits.length || hits.length === 1600} onClick={() => void apply(hits, false)}>{t("Replace all")}</Button>
          {canUndo && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void undoLast()}>{t("Undo replacement")}</Button>}
        </>}
      </div>}
      {error && <p role="alert" className="text-destructive">{t("The search or replacement could not finish.")}</p>}
      {searching && <p role="status" className="text-graphite">{t("Searching…")}</p>}
      {!searching && hits.length === 1600 && <p role="status">{t("Showing the first 1,600 matches. Refine your search before replacing.")}</p>}
      <ul className="max-h-[50vh] space-y-1 overflow-auto">
        {!searching && hits.map((hit, index) => <li key={`${hit.document}:${hit.object}:${hit.field}`} className="flex items-center gap-1 rounded-md border border-rule px-1">
          <button type="button" className="min-w-0 flex-1 rounded px-2 py-1.5 text-left hover:bg-accent"
            onClick={() => { go(hit); onOpen(false) }}>
            <span className="block truncate text-xs text-graphite">{hit.path}</span>
            <span className="block truncate font-medium">{hit.value}</span>
          </button>
          {replace && !all && hit.field!=="tags" ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => void apply([hits[index]], true)}>{t("Replace")}</Button>
            : <ArrowUpRight className="mr-1 size-4 text-graphite" />}
        </li>)}
      </ul>
      {query.trim() && !searching && !error && !hits.length && <p className="text-graphite">{t("No results")}</p>}
    </DialogContent>
  </Dialog>
}
