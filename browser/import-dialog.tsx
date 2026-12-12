import { useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { hasTranslation } from "@/lib/i18n/messages"
import { useTranslations } from "@/lib/i18n/client"

import type { BrowserProject } from "./database"

export function ImportDiagramDialog({ open, close, created }: {
  open: boolean; close: () => void; created: (project: BrowserProject, warnings: number) => void
}) {
  const t = useTranslations()
  const [kind, setKind] = useState<import("./import-diagram").DiagramKind>("mermaid")
  const [text, setText] = useState("")
  const [name, setName] = useState("")
  const [failure, setFailure] = useState("")
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)

  async function submit() {
    if (busy || !text.trim()) return
    setFailure("")
    setBusy(true)
    try {
      const { project, warnings } = await (await import("./import-diagram")).importDiagram(text, kind, name.trim().slice(0, 120) || t("Imported diagram"))
      setText("")
      setName("")
      created(project, warnings)
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "The diagram could not be imported.")
    } finally { setBusy(false) }
  }

  return <Dialog open={open} onOpenChange={(next) => { if (!next && !busy) close() }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
      <DialogTitle>{t("Import a diagram")}</DialogTitle>
      <label className="grid gap-1">{t("File format")}
        <select value={kind} onChange={(event) => setKind(event.target.value as typeof kind)} className="rounded-md border border-rule bg-sheet px-2 py-1.5">
          <option value="mermaid">{t("Mermaid")}</option><option value="excalidraw">{t("Excalidraw")}</option><option value="drawio">{t("draw.io")}</option>
          <option value="drillflow">{t("DrillFlow")}</option><option value="xmind">{t("XMind")}</option>
        </select>
      </label>
      {(kind==="xmind"||kind==="drillflow") && <p className="text-xs text-graphite">{t("Imports structure and labels. Some styles and embedded resources may be omitted.")}</p>}
      <Input value={name} onChange={(event) => setName(event.target.value)} maxLength={120} placeholder={t("Project name")} />
      <Textarea className="field-sizing-fixed max-h-[36dvh] resize-y" value={text} onChange={(event) => setText(event.target.value)} rows={7} placeholder={t("Paste diagram text or choose a file")} />
      <input ref={file} type="file" hidden accept=".mmd,.txt,.excalidraw,.drawio,.xml,.json,.xmind,.drillflow" onChange={(event) => {
        const choice = event.target.files?.[0]
        event.target.value = ""
        if (!choice) return
        if (choice.size > 24_000_000) { setFailure("This diagram file is too large to import."); return }
        const extension = choice.name.split(".").at(-1)?.toLowerCase()
        setText("")
        setFailure("")
        setBusy(true)
        setName(choice.name.replace(/\.[^.]+$/, ""))
        const read=extension==="xmind" ? import("./import-diagram").then(m=>m.readXmindFile(choice)):choice.text()
        void read.then(value=>{
          setKind(extension==="xmind"?"xmind":extension==="drillflow" || (extension==="json" && value.includes('"rootDiagramId"'))?"drillflow":
            extension==="xml"||extension==="drawio"?"drawio":extension==="json"||extension==="excalidraw"?"excalidraw":"mermaid")
          setText(value)
        }, error=>setFailure(error?.message||"The diagram could not be imported.")).finally(()=>setBusy(false))
      }} />
      {failure && <p role="alert" className="text-destructive">{t(hasTranslation(failure) ? failure : "The diagram could not be imported.")}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={() => file.current?.click()} disabled={busy}>{t("Choose file")}</Button>
        <Button onClick={() => void submit()} disabled={busy || !text.trim()}>{t(busy ? "Working…" : "Import as new project")}</Button>
      </div>
    </DialogContent>
  </Dialog>
}
