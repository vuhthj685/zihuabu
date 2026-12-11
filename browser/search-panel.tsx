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
  const [replacement, setReplacement] = useState("")
  const [replace, setReplace] = useState(false)
  const [all, setAll] = useState(!projectId)
  const [exactCase, setExactCase] = useState(false)
  const [whole, setWhole] = useState(false)
  const [hits, setHits] = useState<SearchHit[]>([])
  const [request, setRequest] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [canUndo, setCanUndo] = useState(false)
  const undo = useRef<(() => Promise<void>) | null>(null)

  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void findInProjects(all ? null : projectId ?? null, query, { exactCase, whole }, controller.signal)
        .then((rows) => { if (!controller.signal.aborted) setHits(rows) }, () => {
          if (!controller.signal.aborted) setError(true)
        })
    }, 160)
    return () => { clearTimeout(timer); controller.abort() }
  }, [open, all, projectId, query, exactCase, whole, request])

  async function apply(items: SearchHit[], first: boolean) {
    if (busy || !items.length || !query.trim()) return
    setBusy(true)
    setError(false)
    try {
      undo.current = await replaceHits(items, query, { exactCase, whole }, replacement, first)
      setCanUndo(true)
      await reload?.()
      setRequest((n) => n + 1)
    } catch { setError(true) }
    finally { setBusy(false) }
  }
  async function undoLast() {
    if (!undo.current) return
    setError(false)
    try {
      await undo.current()
      undo.current = null
      setCanUndo(false)
      await reload?.()
      setRequest((n) => n + 1)
    } catch { setError(true) }
  }
  return <Dialog open={open} onOpenChange={onOpen}>
    <DialogContent className="sm:max-w-xl">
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
          <Button size="sm" disabled={busy || !hits.length} onClick={() => void apply(hits, false)}>{t("Replace all")}</Button>
          {canUndo && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void undoLast()}>{t("Undo replacement")}</Button>}
        </>}
      </div>}
      {error && <p role="alert" className="text-destructive">{t("The search or replacement could not finish.")}</p>}
      <ul className="max-h-[50vh] space-y-1 overflow-auto">
        {hits.map((hit, index) => <li key={`${hit.document}:${hit.object}:${hit.field}`} className="flex items-center gap-1 rounded-md border border-rule px-1">
          <button type="button" className="min-w-0 flex-1 rounded px-2 py-1.5 text-left hover:bg-accent"
            onClick={() => { go(hit); onOpen(false) }}>
            <span className="block truncate text-xs text-graphite">{hit.path}</span>
            <span className="block truncate font-medium">{hit.value}</span>
          </button>
          {replace && !all ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => void apply([hits[index]], true)}>{t("Replace")}</Button>
            : <ArrowUpRight className="mr-1 size-4 text-graphite" />}
        </li>)}
      </ul>
      {query.trim() && !hits.length && <p className="text-graphite">{t("No results")}</p>}
    </DialogContent>
  </Dialog>
}
