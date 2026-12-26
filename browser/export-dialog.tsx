import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { useTranslations } from "@/lib/i18n/client"
import type { Locale } from "@/lib/i18n/locale"

import type { BrowserProject } from "./database"
import { unsavedMessage } from "./workspace"
import { downloadFile } from "./project-files"
import { exportFormat, type ExportOptions } from "./exports"

export function ExportDialog({ initialFormat, open, onOpen, project, document, locale }: {
  initialFormat:"png"|"pdf"|"svg"; open: boolean; onOpen: (open: boolean) => void; project: BrowserProject; document: string; locale: Locale
}) {
  const t = useTranslations()
  const [options, setOptions] = useState<ExportOptions>({ format: initialFormat, all: false, theme: "light", editable: false, transparent: false, grid: false, copy: false })
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState("")
  const { format, all, editable, theme, transparent, grid } = options
  const image = format === "svg" || format === "png"
  const text = format === "markdown" || format === "mermaid" || format === "json"
  const opt = <K extends keyof ExportOptions>(key: K, value: ExportOptions[K]) => setOptions((previous) => ({ ...previous, [key]: value }))

  async function run(copy = false) {
    if (busy) return
    setBusy(true)
    setStatus("")
    try {
      const output = await exportFormat(project, document, locale, { ...options, copy })
      if (copy) {
        if ("text" in output && output.text) await navigator.clipboard.writeText(output.text)
        else await navigator.clipboard.write([new ClipboardItem({ "image/png": output.blob })])
        setStatus("Copied to clipboard.")
      } else {
        downloadFile(output.blob, output.name)
        if (editable) opt("editable",false)
        setStatus("Download started.")
      }
    } catch (error) { setStatus(error instanceof Error && error.message === unsavedMessage ? unsavedMessage : "The file could not be exported.") }
    finally { setBusy(false) }
  }
  return <Dialog open={open} onOpenChange={(next) => { if (!busy) { setStatus(""); if (!next) setOptions(previous=>({...previous,format:initialFormat,all:false,editable:false})); onOpen(next) } }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
      <DialogTitle>{t("Export formats")}</DialogTitle>
      <label className="grid gap-1">{t("File format")}
        <select disabled={busy} value={format} onChange={(event) => { const next = event.target.value as ExportOptions["format"]; setOptions({ ...options, format: next, all: next === "pdf" || next === "json", editable: false }) }}
          className="rounded border border-rule bg-sheet p-2">
          <option value="svg">SVG</option><option value="png">PNG</option><option value="pdf">PDF</option>
          <option value="markdown">{t("Markdown outline")}</option><option value="mermaid">Mermaid</option><option value="json">{t("Editable JSON backup")}</option>
        </select>
      </label>
      <fieldset className="grid gap-2 text-sm" disabled={busy}>
        {format !== "json" && <label><input type="checkbox" checked={all} onChange={(event) => opt("all", event.target.checked)} /> {t("Export all canvases")}</label>}
        {image && <label><input type="checkbox" checked={editable} onChange={(event) => opt("editable", event.target.checked)} /> {t("Include an editable copy of the project")}</label>}
        {editable && image && <p className="text-xs text-graphite">{t("The image will also contain the complete project and its files.")}</p>}
        {(image || format === "pdf") && <>
          <label className="flex items-center justify-between gap-2">{t("Theme")}
            <select value={theme} onChange={(event) => opt("theme", event.target.value as ExportOptions["theme"])} className="rounded bg-sheet p-1">
              <option value="light">{t("Light")}</option><option value="dark">{t("Dark")}</option>
            </select>
          </label>
          {image && <label><input type="checkbox" checked={transparent} onChange={(event) => opt("transparent", event.target.checked)} /> {t("Transparent background")}</label>}
          <label><input type="checkbox" checked={grid} onChange={(event) => opt("grid", event.target.checked)} /> {t("Include canvas grid")}</label>
        </>}
      </fieldset>
      {status && <p role="status">{t(status)}</p>}
      <div className="flex justify-end gap-2">
        {(text || format === "png" && !all) && <Button variant="outline" disabled={busy} onClick={() => void run(true)}>{t("Copy to clipboard")}</Button>}
        <Button disabled={busy} onClick={() => void run()}>{t(busy ? "Exporting…" : "Download")}</Button>
      </div>
    </DialogContent>
  </Dialog>
}
