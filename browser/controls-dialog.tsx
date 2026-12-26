import { useState } from "react"
import { useTheme } from "next-themes"

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { useTranslations } from "@/lib/i18n/client"
import { setPreferences, useCanvasPreferences } from "@/lib/whiteboard/preferences"

export type Command = { key: string; label: string; run: () => void; shortcut?: string }

export function CommandDialog({ open, onOpen, commands }: { open: boolean; onOpen: (open: boolean) => void; commands: Command[] }) {
  const t = useTranslations()
  const preferences = useCanvasPreferences()
  const [query, setQuery] = useState("")
  const [focus, setFocus] = useState(0)
  const changeOpen = (next: boolean) => { if (!next) { setQuery(""); setFocus(0) }; onOpen(next) }
  const items = commands.filter((c) => t(c.label).toLocaleLowerCase().includes(query.toLocaleLowerCase()) || c.label.toLocaleLowerCase().includes(query.toLocaleLowerCase()))
  const run = (item?: Command) => { if (item) { changeOpen(false); item.run() } }
  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogContent className="sm:max-w-lg">
      <DialogTitle>{t("Command palette")}</DialogTitle>
      <Input type="search" value={query} onChange={(event) => { setQuery(event.target.value); setFocus(0) }} placeholder={t("Type a command")} autoFocus
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault()
            const next = Math.max(0, Math.min(items.length - 1, focus + (event.key === "ArrowDown" ? 1 : -1)))
            setFocus(next)
            event.currentTarget.closest("[role=dialog]")?.querySelectorAll("li")[next]?.scrollIntoView({ block: "nearest" })
          }
          if (event.key === "Enter") { event.preventDefault(); run(items[focus]) }
        }} />
      {!items.length && <p role="status" className="text-sm text-graphite">{t("No matching commands. Try a shorter keyword.")}</p>}
      <ul className="max-h-[50vh] overflow-auto">
        {items.map((item, index) => <li key={item.key}><button type="button" onMouseEnter={() => setFocus(index)} onClick={() => run(item)}
          className={`flex w-full justify-between gap-2 rounded px-2 py-1.5 text-left ${index === focus ? "bg-accent" : ""}`}>
          <span>{t(item.label)}</span><kbd className="text-graphite">{preferences.customKeys[item.key] ?? item.shortcut}</kbd>
        </button></li>)}
      </ul>
    </DialogContent>
  </Dialog>
}

export function SettingsDialog({ open, onOpen, commands }: { open: boolean; onOpen: (open: boolean) => void; commands: Command[] }) {
  const t = useTranslations()
  const values = useCanvasPreferences()
  const { theme, setTheme } = useTheme()
  const [collision, setCollision] = useState(false)
  const select = "rounded border border-rule bg-sheet p-1"
  const row = "flex items-center justify-between gap-2"
  return <Dialog open={open} onOpenChange={onOpen}>
    <DialogContent className="max-h-[85vh] overflow-auto sm:max-w-lg">
      <DialogTitle>{t("Editor settings")}</DialogTitle>
      <label className={row}>{t("Theme")} <select className={select} value={theme ?? "system"} onChange={(event) => setTheme(event.target.value)}>
        <option value="system">{t("System")}</option><option value="light">{t("Light")}</option><option value="dark">{t("Dark")}</option>
      </select></label>
      <label className={row}>{t("Motion")}<select className={select} value={values.motion} onChange={e=>setPreferences({motion:e.target.value as typeof values.motion})}>
        <option value="full">{t("Smooth")}</option><option value="reduced">{t("Reduced")}</option><option value="none">{t("Off")}</option></select></label>
      <label className={row}>{t("Keyboard scheme")}<select className={select} value={values.keymap} onChange={e=>setPreferences({keymap:e.target.value as typeof values.keymap})}>
        <option value="classic">{t("Classic")}</option><option value="flow">{t("Flow drawing")}</option></select></label>
      <label className={row}>{t("Canvas grid")} <select value={values.grid} className={select} onChange={(event) => setPreferences({ grid: event.target.value as typeof values.grid })}>
        <option value="dots">{t("Dots")}</option><option value="lines">{t("Grid")}</option><option value="cross">{t("Crosses")}</option><option value="none">{t("None")}</option>
      </select></label>
      <label className={row}>{t("Canvas background")} <select value={values.background} className={select} onChange={(event) => setPreferences({ background: event.target.value as typeof values.background })}>
        <option value="paper">{t("Default")}</option><option value="neutral">{t("Neutral")}</option><option value="warm">{t("Warm")}</option>
      </select></label>
      <label className={row}>{t("Remember shape colors and arrow styles")} <input type="checkbox" checked={!!values.rememberPaint} onChange={e=>setPreferences({rememberPaint:e.target.checked,nodePaint:undefined,edgePaint:undefined})}/></label>
      <label className={row}>{t("Snap to objects")} <input type="checkbox" checked={values.guides} onChange={(event) => setPreferences({ guides: event.target.checked })} /></label>
      <label className={row}>{t("Snap to grid")} <input type="checkbox" checked={values.snap} onChange={(event) => setPreferences({ snap: event.target.checked })} /></label>
      <label className={row}>{t("Show inputs and outputs")} <input type="checkbox" checked={values.showPorts} onChange={(event) => setPreferences({ showPorts: event.target.checked })} /></label>
      <label className={row}>{t("Drawing tools")} <select value={values.toolStyle} className={select} onChange={(event) => setPreferences({ toolStyle: event.target.value as typeof values.toolStyle })}>
        <option value="toolbar">{t("Toolbar")}</option><option value="ring">{t("Tool ring")}</option>
      </select></label>
      <label className={row}>{t("Wheel sensitivity")}
        <select value={values.zoomStep} className={select} onChange={e => setPreferences({zoomStep: Number(e.target.value) as typeof values.zoomStep})}>
          <option value="8">{t("Fine (8%)")}</option>
          <option value="15">{t("Comfortable (15%)")}</option>
          <option value="20">{t("Fast (20%)")}</option>
        </select>
      </label>
      <label className={row}>{t("Shape placement")} <select value={values.shapeSize} className={select} onChange={(event) => setPreferences({ shapeSize: event.target.value as typeof values.shapeSize })}>
        <option value="standard">{t("Place at standard size")}</option><option value="draw">{t("Drag to size")}</option>
      </select></label>
      <label className={row}>{t("Default line style")} <select value={values.line} className={select} onChange={(event) => setPreferences({ line: event.target.value as typeof values.line })}>
        <option value="spline">{t("Curved")}</option><option value="straight">{t("Straight")}</option><option value="step">{t("Angled")}</option>
      </select></label>
      <label className={row}>{t("Default font size")} <input className={select} type="number" min={8} max={64} value={values.fontSize}
        onChange={(event) => { if (event.target.valueAsNumber >= 8 && event.target.valueAsNumber <= 64) setPreferences({ fontSize: event.target.valueAsNumber }) }} /></label>
      <label className={row}>{t("Default node title")} <Input className="max-w-44" value={values.defaultName} maxLength={100} onChange={(event) => setPreferences({ defaultName: event.target.value })} /></label>
      <label className={row}>{t("Autosave opened project file")} <select value={values.autosave} className={select} onChange={(event) => setPreferences({ autosave: event.target.value as typeof values.autosave })}>
        <option value="manual">{t("Manually")}</option><option value="immediate">{t("After each change")}</option><option value="10">{t("{0} seconds", 10)}</option><option value="30">{t("{0} seconds", 30)}</option><option value="60">{t("{0} seconds", 60)}</option>
      </select></label>
      <p className="text-xs text-graphite">{t("Browser drafts are saved separately. File autosave starts after choosing a local file.")}</p>
      <h3 className="font-semibold">{t("Keyboard shortcuts")}</h3>
      {collision && <p role="alert" className="text-destructive">{t("That shortcut is already in use.")}</p>}
      {commands.map((command) => <label key={command.key} className={row}>{t(command.label)}
        <button type="button" className="rounded border border-rule px-2 py-1"
          title={t("Press a key to set the shortcut. Delete clears it.")}
          onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return
            if (["Escape", "Tab", "Control", "Meta", "Alt", "Shift"].includes(event.key)) return
            event.preventDefault()
            event.stopPropagation()
            setCollision(false)
            if (event.key === "Backspace" || event.key === "Delete") {
              const keys = { ...values.customKeys }; delete keys[command.key]
              setPreferences({ customKeys: keys })
              return
            }
            if (!event.ctrlKey && !event.metaKey && !event.altKey) { setCollision(true); return }
            const combo = [event.ctrlKey || event.metaKey ? "Mod" : "", event.altKey ? "Alt" : "", event.shiftKey ? "Shift" : "", event.key.toUpperCase()].filter(Boolean).join("+")
            if (Object.entries(values.customKeys).some(([key, value]) => key !== command.key && value === combo) ||
              ["Mod+A", "Mod+C", "Mod+V", "Mod+X", "Mod+Z", "Mod+Shift+Z", "Mod+F", "Mod+S", "Mod+Shift+S", "Mod+K"].includes(combo)) { setCollision(true); return }
            setPreferences({ customKeys: { ...values.customKeys, [command.key]: combo } })
          }}>{values.customKeys[command.key] ?? command.shortcut ?? t("Set shortcut")}</button></label>)}
    </DialogContent>
  </Dialog>
}
