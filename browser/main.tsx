import { ChevronDown, GitBranch, Table2, SquareDashed, PanelLeft, ChevronRight, Maximize, ArrowLeft, FileArchive, FileText, Folder, LayoutGrid, List, MoreHorizontal, FolderPlus, Globe, Plus, Search, Menu, Presentation as PresentIcon, Trash2, Workflow } from "lucide-react"
import { ThemeProvider } from "next-themes"
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import { createRoot } from "react-dom/client"

import { DocumentBreadcrumb } from "@/components/document-breadcrumb"
import { DocumentTitle } from "@/components/editor/document-title"
import { TextDocument } from "@/components/editor/text-document"
import { Wordmark } from "@/components/logo"
import { ProjectAddresses, useProjectAddresses } from "@/components/project-addresses"
import { Button, buttonVariants } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { WhiteboardDocument } from "@/components/whiteboard/whiteboard-document"
import { DocumentStoreProvider } from "@/lib/documents/store"
import { LanguageProvider, useLocale, useTranslations } from "@/lib/i18n/client"
import { renderWhiteboardSvg } from "@/lib/whiteboard/render-svg"
import { readPreferences } from "@/lib/whiteboard/preferences"
import { hasTranslation } from "@/lib/i18n/messages"
import { codeFromSegment, parseVia } from "@/lib/navigation"
import { userColor } from "@/lib/user-color"
import "../src/app/globals.css"
import "./page.css"

import { addProject, deleteProject, markProject, listProjects, orgId, type BrowserDocument, type BrowserFolder, type BrowserProject } from "./database"
import { toast } from "sonner"
import { notifyTrash } from "@/lib/trash-notification"
import { chosenLocale, localeKey } from "./browser-language"
import { downloadProject, projectZip, restoreProject } from "./project-files"
import { backupFile, saveProjectFile } from "./exports"
import { OutlineOptions, branchClass, RowToggle, useDirectoryWidth, useOutlineDrag } from "./outline-controls"
import { CanvasOutline, type CardRow } from "./canvas-outline"
import { ExportDialog } from "./export-dialog"
import { CommandDialog, SettingsDialog, type Command } from "./controls-dialog"
import { ImportDiagramDialog } from "./import-dialog"
import { buildPresentation, Presentation } from "./presentation"
import { SearchPanel } from "./search-panel"
import { newSample, type SampleKind } from "./sample"
import Link, { useRoute, useRouter } from "./routing"
import { heading, codeOf, forgetDeletedDrafts, unsavedMessage, visibleDocuments, workspace } from "./workspace"

const user = { id: "visitor", name: "", color: userColor("visitor") }
function Application() {
  const [locale, setLocale] = useState(chosenLocale)
  useEffect(() => {
    document.documentElement.lang = locale
    document.title = locale === "en" ? "Subcanvas" : "子画布"
    try { localStorage.setItem(localeKey, locale) } catch { /* The current tab still retains it. */ }
  }, [locale])
  return <LanguageProvider locale={locale}><ThemeProvider attribute="class" enableSystem><TooltipProvider>
    <Screen switchLanguage={() => setLocale(locale === "en" ? "zh-CN" : "en")} />
    <Toaster position="bottom-center" closeButton duration={3000} />
  </TooltipProvider></ThemeProvider></LanguageProvider>
}

function Screen({ switchLanguage }: { switchLanguage: () => void }) {
  const t = useTranslations()
  const locale = useLocale()
  const route = useRoute()
  const router = useRouter()
  const [projects, setProjects] = useState<BrowserProject[]>()
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState("")
  const [search, setSearch] = useState(false)
  const [diagramImport, setDiagramImport] = useState(false)
  const [templates, setTemplates] = useState(false)
  const [guide, setGuide] = useState(false)
  const [filter,setFilter]=useState<"All projects"|"Favorites"|"Trash">("All projects")
  const [query,setQuery]=useState("")
  async function mark(item:BrowserProject,patch:Pick<BrowserProject,"favorite"|"trashed">){
    try {
      const saved=await markProject(item.id,patch)
      setProjects(rows=>rows?.map(row=>row.id===saved.id?saved:row))
      setError("")
      if (patch.trashed) notifyTrash(t("Moved “{0}” to trash.", item.name), t("Undo"), () => void mark(item, { trashed: false }))
      if (patch.trashed === false) {
        toast.dismiss("trash")
        toast.success(t("Restored “{0}”.", item.name))
      }
    } catch { setError("This browser could not save the changes.") }
  }
  const [sort, setSort] = useState("modified")
  const [view, setView] = useState<"grid" | "list">(() => {
    try { return localStorage.getItem("zihuabu-project-layout") === "list" ? "list" : "grid" }
    catch { return "grid" }
  })
  const dates = useMemo(() => new Intl.DateTimeFormat(locale, {
    year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }), [locale])
  const chooser = useRef<HTMLInputElement>(null)
  useEffect(() => {
    let active = true
    void listProjects(true).then((rows) => active && setProjects(rows), () => active && setError("Browser storage is unavailable."))
    return () => { active = false }
  }, [route])
  const [, section, projectId] = route.split("?")[0].split("/")
  const project = section === "workspace" ? projects?.find((item) => !item.trashed && item.id === projectId) : undefined
  const missingProject = section === "workspace" && projects && !project
  const ordered = useMemo(() => projects?.filter(item=>Boolean(item.trashed)===(filter==="Trash") &&
    (filter!=="Favorites" || item.favorite) && item.name.toLowerCase().includes(query.trim().toLowerCase())).toSorted((a, b) => sort === "name" ? a.name.localeCompare(b.name, locale) :
    sort === "created" ? (b.created ?? 0) - (a.created ?? 0) : (b.modified ?? 0) - (a.modified ?? 0)), [projects, sort, locale, filter, query])

  async function start(task: () => Promise<BrowserProject>, fallback = "This browser could not save the changes.") {
    if (busy) return
    setError("")
    setBusy(true)
    try {
      const project = await task()
      setProjects((rows) => [...(rows ?? []), project])
      setName("")
      setFilter("All projects")
      setQuery("")
      router.push(`/workspace/${project.id}`)
    } catch (failure) {
      setError(failure instanceof Error && hasTranslation(failure.message) ? failure.message : fallback)
    } finally { setBusy(false) }
  }

  async function newProject() {
    const base = t("Untitled project")
    const names = new Set(projects?.map(item => item.name))
    let title = name.trim() || base
    if (!name.trim()) {
      for (let i = 2; names.has(title); i++) title = t("{0} ({1})", base, i)
    }
    await start(async () => {
      const project: BrowserProject = {
        id: crypto.randomUUID(), name: title, icon: null, folders: [],
        documents: [{ id: crypto.randomUUID(), title: t("Whiteboard"), type: "whiteboard", kind: "standard", position: 0, icon: null,
          folder_id: null, parent_document_id: null, parent_object_id: null, deleted: false }],
      }
      await addProject(project, new Map(), new Map())
      return project
    })
  }

  return <div className="flex h-svh min-h-0 flex-col bg-sheet">
    <header className="flex shrink-0 flex-wrap items-center gap-3 border-b border-rule px-4 py-2">
      <Link href="/" aria-label={t("Projects")}><Wordmark /></Link>
      <div className="ml-auto flex items-center gap-1.5">
        {!project && <Button variant="ghost" size="sm" onClick={() => setSearch(true)}><Search />{t("Search")}</Button>}
        <Button variant="ghost" size="sm" onClick={switchLanguage}><Globe />{locale === "zh-CN" ? "英文" : "简体中文"}</Button>
        <details className="relative">
          <summary className="cursor-pointer rounded px-2 py-1 text-sm hover:bg-paper">{t("About")}</summary>
          <div className="absolute right-0 z-50 w-max rounded-lg border border-rule bg-sheet p-1 shadow-md">
        <a className={buttonVariants({ variant: "ghost", size: "sm" })} href="./source/zihuabu.zip" onClick={e=>{
          const source=document.getElementById("preview-source")?.textContent
          if(!source) return
          e.preventDefault()
          const link=document.createElement("a")
          link.href="data:application/zip;base64,"+source
          link.download="zihuabu.zip"
          link.click()
        }}>{t("Source code")}</a></div></details>
      </div>
    </header>
    {error && <div role="alert" className="flex flex-wrap items-center gap-2 border-b border-rule bg-paper px-4 py-2 text-sm text-destructive">
      {t(error)}
      {error === "Browser storage is unavailable." ? <Button size="sm" onClick={() => location.reload()}>{t("Reload page")}</Button>
        : <Button size="sm" variant="outline" onClick={() => setError("")}>{t("Close")}</Button>}
    </div>}
    {project ? <ProjectScreen key={project.id} initial={project} route={route} /> : <main id="main" className="mx-auto w-full max-w-4xl flex-1 overflow-auto px-5 py-8 sm:py-12">
      <h1 className="font-heading text-3xl font-semibold">{t("Projects")}</h1>
      <p className="mt-1 text-sm text-graphite">{t("Projects and attachments are saved in this browser. Move them to another device with a project ZIP.")}</p>
      {missingProject && <p role="status" className="mt-2 rounded bg-paper px-3 py-2 text-sm">{t("This browser has no copy of that project. You can restore its project ZIP here.")}</p>}
      <div className="my-5 flex flex-wrap gap-2">
        <form className="flex w-full items-center gap-2 sm:w-80" onSubmit={(event) => { event.preventDefault(); void newProject() }}>
          <Input className="min-w-0" value={name} maxLength={120} onChange={(event) => setName(event.currentTarget.value)} aria-label={t("Project name")} placeholder={t("Project name (optional)")} />
          <Button type="submit" disabled={busy || !projects}><Plus />{t("New project")}</Button>
        </form>
        <input ref={chooser} type="file" accept=".zip,.json,.png,.svg,application/zip" hidden onChange={(event) => {
          const input = event.currentTarget
          const file = input.files?.[0]
          if (file) void start(async () => restoreProject(await backupFile(file)), "The project could not be restored.").finally(() => { input.value = "" })
        }} />
        <Button variant="outline" disabled={busy || !projects} onClick={() => chooser.current?.click()}><FileArchive />{t("Restore project ZIP")}</Button>
        <Button variant="outline" disabled={busy || !projects} onClick={() => setDiagramImport(true)}>{t("Import a diagram")}</Button>
        <Button variant="outline" disabled={busy || !projects} onClick={() => setTemplates(true)}>{t("Templates")}</Button>
        <Button variant="ghost" onClick={() => setGuide(true)}>{t("Quick start")}</Button>
        {!!projects?.length && <Button variant="outline" disabled={busy} onClick={() => void start(() => newSample(locale))}><Workflow />{t("Open an editable example")}</Button>}
      </div>
      {projects?.length === 0 && <section className="grid gap-6 rounded-2xl border border-rule bg-paper p-6 sm:grid-cols-2 sm:items-center sm:p-9">
        <div>
          <h2 className="font-heading text-xl font-semibold">{t("Try a flowchart with a canvas inside")}</h2>
          <p className="mt-2 mb-5 text-sm leading-6 text-graphite">{t("Expand Prepare quote to see the steps inside. The example is yours to edit.")}</p>
          <Button variant="outline" disabled={busy} onClick={() => void start(() => newSample(locale))}><Workflow />{t("Open an editable example")}</Button>
        </div>
        <button type="button" tabIndex={-1} aria-label={t("Open order workflow")} disabled={busy}
          className="grid grid-cols-[1fr_auto_1.3fr_auto_1fr] items-center gap-1 text-xs transition-transform motion-safe:hover:scale-[1.02]"
          onClick={() => void start(() => newSample(locale))}>
          <span className="rounded-lg border border-rule bg-sheet px-1 py-3">{t("Receive inquiry")}</span>
          <span aria-hidden>→</span>
          <span className="space-y-1.5 rounded-xl border border-cobalt/40 bg-cobalt/5 p-2 text-cobalt">
            <strong className="block py-1">{t("Prepare quote")}</strong>
            {["Confirm requirements", "Calculate cost", "Send quote"].map(step =>
              <span key={step} className="block rounded-md border border-cobalt/20 bg-sheet px-1 py-1.5 text-ink">{t(step)}</span>)}
          </span>
          <span aria-hidden>→</span>
          <span className="rounded-lg border border-rule bg-sheet px-1 py-3">{t("Confirm payment")}</span>
        </button>
      </section>}
      {(busy || (!projects && !error)) && <p role="status" className="text-sm text-graphite">{t("Working…")}</p>}
      {!!projects?.length && <div className="mb-3 flex flex-wrap items-center justify-end gap-2">
        <select className="rounded border bg-sheet p-1 text-sm" value={filter} aria-label={t("Project filter")} onChange={e=>setFilter(e.target.value as typeof filter)}>
          {(["All projects","Favorites","Trash"] as const).map(k=><option key={k} value={k}>{t(k)}</option>)}
        </select>
        <input type="search" className="min-w-32 flex-1 rounded border border-rule px-2 py-1 text-sm" value={query} onChange={e=>setQuery(e.target.value)} placeholder={t("Search projects")} aria-label={t("Search projects")}/>
        <label className="text-sm">{t("Sort projects")} <select className="rounded border border-rule bg-sheet p-1" value={sort} onChange={(event) => setSort(event.target.value)}>
          <option value="modified">{t("Recently edited")}</option><option value="created">{t("Recently created")}</option><option value="name">{t("By project name")}</option>
        </select></label>
        {(["grid", "list"] as const).map((mode) => {
          const Icon = mode === "grid" ? LayoutGrid : List
          return <Button key={mode} size="icon-sm" variant={mode === view ? "outline" : "ghost"} aria-label={t(mode === "grid" ? "Tile view" : "List view")}
            aria-pressed={mode === view} onClick={() => { setView(mode); try { localStorage.setItem("zihuabu-project-layout", mode) } catch { /* optional */ } }}><Icon /></Button>
        })}
      </div>}
      {!!projects?.length && !ordered?.length && <div role="status" className="space-y-3 py-10 text-center text-sm text-graphite">
        <p>{t(query.trim() ? "No projects match this filter." : filter === "Trash" ? "Project trash is empty." :
          filter === "Favorites" ? "Star a project to find it here." : "All your projects are in the trash.")}</p>
        <Button variant="outline" onClick={() => { setQuery(""); setFilter(!query.trim() && filter === "All projects" ? "Trash" : "All projects") }}>
          {t(!query.trim() && filter === "All projects" ? "Open trash" : "Show all projects")}
        </Button>
      </div>}
      {ordered && <ul className={`grid gap-3 ${view === "grid" ? "sm:grid-cols-2" : ""}`}>
        {ordered.map((item) => <li className="flex min-w-0 flex-wrap items-center gap-2 rounded-xl border border-rule bg-sheet px-3 py-2 transition-shadow hover:shadow-sm" key={item.id}>
          {view==="grid" && !item.trashed && <Link tabIndex={-1} aria-hidden="true" className="w-full" href={`/workspace/${item.id}`}><ProjectPreview project={item}/></Link>}
          {item.trashed ? <><span className="min-w-0 flex-1 truncate">{item.name}</span><Button size="sm" variant="outline" onClick={()=>void mark(item,{trashed:false})}>{t("Restore")}</Button></> : <><Link href={`/workspace/${item.id}`} className="flex min-w-0 flex-1 items-center gap-2 rounded px-2 py-2 hover:bg-paper"><Workflow className="size-4 shrink-0" /><span className="min-w-0">
            <span className="block truncate font-medium" title={item.name}>{item.name}</span>
            {!!item.modified && <time className="block truncate text-xs text-graphite" dateTime={new Date(item.modified).toISOString()}>
              {t("Edited {0}", dates.format(item.modified))}
            </time>}
          </span></Link>
          <Button size="icon-sm" variant="ghost" aria-label={t(item.favorite?"Remove from favorites":"Add to favorites")} onClick={()=>void mark(item,{favorite:!item.favorite})}>{item.favorite?"★":"☆"}</Button></>}
          <Button size="icon-sm" variant="ghost" aria-label={t(item.trashed?"Delete permanently":"Move to trash")} onClick={() => {
            if (!item.trashed) { void mark(item,{trashed:true}); return }
            if (!window.confirm(t("Delete “{0}” and its files from this browser?", item.name))) return
            void deleteProject(item).then(() => {
              forgetDeletedDrafts(item.id)
              toast.dismiss("trash")
              setProjects((rows) => rows?.filter((row) => row.id !== item.id))
            }, () => {
              setError("Could not delete the project. Check whether it was restored in another tab.")
              void listProjects(true).then(setProjects, () => setError("Browser storage is unavailable."))
            })
          }}><Trash2 /></Button>
        </li>)}
      </ul>}
      <QuickStart open={guide} onOpen={setGuide} />
      <Dialog open={templates} onOpenChange={setTemplates}><DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogTitle>{t("Choose a template")}</DialogTitle>
        {([["order", "Order workflow"], ["breakdown", "Project breakdown"], ["swot", "SWOT analysis"]] as const).map(([kind, label]) =>
          <Button key={kind} variant="outline" onClick={() => { setTemplates(false); void start(() => newSample(locale, kind satisfies SampleKind)) }}>{t(label)}</Button>)}
        {projects?.filter((item) => !item.trashed && item.template).map((item) => <Button key={item.id} variant="outline" onClick={() => {
          setTemplates(false)
          void start(async () => restoreProject((await projectZip(item, locale)).blob, t("Copy of {0}", item.name)))
        }}>{item.name}</Button>)}
      </DialogContent></Dialog>
      <ImportDiagramDialog open={diagramImport} close={() => setDiagramImport(false)} created={(item, warnings) => {
        setDiagramImport(false)
        if (warnings) toast.info(t("Imported with {0} items that could not be fully converted.", warnings))
        void start(async () => item)
      }} />
      <SearchPanel open={search} onOpen={setSearch} go={(hit) => {
        const parameters = new URLSearchParams(hit.object ? { focus: hit.object } : {})
        router.push(`/workspace/${hit.project}/d/${hit.document}${parameters.size ? `?${parameters}` : ""}`)
      }} />
    </main>}
  </div>
}

function ProjectPreview({ project }: { project: BrowserProject }) {
  const area = useRef<HTMLDivElement>(null)
  const [src, setSrc] = useState("")
  useEffect(() => {
    const root = area.current
    const first = visibleDocuments(project).find((d) => d.type === "whiteboard" && !d.parent_document_id)
    if (!root || !first) return
    let active = true
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return
        observer.disconnect()
        void workspace(project, "")
          .store.readWhiteboard?.(first.id)
          .then((board) => {
            if (!active || !board?.nodes.length || board.nodes.length > 800) return
            const svg = renderWhiteboardSvg({ ...board, theme: "light", host: "", title: first.title })
            setSrc("data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg))
          })
          .catch(() => {})
      },
      { rootMargin: "100px" }
    )
    observer.observe(root)
    return () => {
      active = false
      observer.disconnect()
    }
  }, [project])
  return (
    <div ref={area} className="flex h-32 w-full items-center justify-center rounded-md bg-paper p-2">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src ? <img src={src} alt="" className="size-full object-contain" /> : <Workflow className="size-8 text-graphite" />}
    </div>
  )
}

function QuickStart({ open, onOpen }: { open: boolean; onOpen: (open: boolean) => void }) {
  const t = useTranslations()
  return <Dialog open={open} onOpenChange={onOpen}><DialogContent className="max-h-[85dvh] overflow-y-auto">
    <DialogTitle>{t("Quick start")}</DialogTitle>
    <ol className="list-decimal space-y-3 pl-6 text-sm">
      <li>{t("Create a project, then choose Add first node and type a name. Press Tab to connect the next node.")}</li>
      <li>{t("Double-click a card to edit its name. Use its corner button to open a child canvas.")}</li>
      <li>{t("Hold Alt while dragging an independent card to duplicate it. Press F4 to repeat an insertion.")}</li>
      <li>{t("Double-click empty space or press / to insert content. Right-click for the tool ring.")}</li>
      <li>{t("Mind maps: Tab adds a child, Enter adds a sibling. Use More to hide a topic or change the layout.")}</li>
      <li>{t("Select a node and drag from a connector to link it to the next node.")}</li>
      <li>{t("Open the node menu to create a child canvas. Use the small arrow on the node to expand it in place.")}</li>
      <li>{t("Drag the title bar to move an expanded canvas. Drag an item inside to move only that item.")}</li>
      <li>{t("Select shapes, then use Layout to pack them into a child canvas. Select a shape inside and choose Move up one level to take it out.")}</li>
      <li>{t("Hold Shift while dragging one shape across an expanded frame to change its level. Use a project backup before reorganizing large diagrams.")}</li>
      <li>{t("Select a shape and choose Attach files in its settings. Each file may be up to 10 MB.")}</li>
      <li>{t("Hold Alt over a shape to trace its connections. Use Layout to follow incoming or outgoing arrows.")}</li>
      <li>{t("Hold Ctrl or Command and an arrow key to preview a new shape. Release the arrow to draw it, or press Escape to cancel.")}</li>
      <li>{t("Drop images and files onto the canvas. Export a project ZIP to reopen your work on another device.")}</li>
    </ol>
  </DialogContent></Dialog>
}

function ProjectScreen({ initial, route }: { initial: BrowserProject; route: string }) {
  const t = useTranslations()
  const [session] = useState(() => workspace(initial, t("Untitled")))
  useEffect(() => session.setBlankTitle(t("Untitled")), [session, t])
  const project = useSyncExternalStore(session.subscribe, session.get)
  const docs = useMemo(() => visibleDocuments(project).map(row=>
    row.parent_object_id && row.kind==="standard" && /[\r\n]/.test(row.title)
      ? {...row,title:heading(row.title)||t("Untitled")} : row), [project,t])
  const path = useMemo(() => ({ slug: "workspace", project: project.id, orgId, projectId: project.id }), [project.id])
  const entries = useMemo(() => docs.map(({ id, title }): [string, string, string] => [id, codeOf(id), title]), [docs])
  return <DocumentStoreProvider value={session.store}><ProjectAddresses project={path} documents={entries}>
    <OpenDocument project={project} route={route} docs={docs} session={session} />
  </ProjectAddresses></DocumentStoreProvider>
}

function readIds(key:string):string[]{
    try{const values=JSON.parse(localStorage.getItem(key)??"[]");return Array.isArray(values)?values.filter(x=>typeof x==="string"):[]}catch{return []}
  }

function OpenDocument({ project, route, docs, session }: { project: BrowserProject; route: string; docs: BrowserDocument[]; session: ReturnType<typeof workspace> }) {
  const addresses = useProjectAddresses()
  const t = useTranslations()
  const locale = useLocale()
  const router = useRouter()
  const [status, setStatus] = useState("")
  useEffect(() => {
    const saved = () => setStatus(current => current === unsavedMessage ? "" : current)
    window.addEventListener("zihuabu-stored", saved)
    return () => window.removeEventListener("zihuabu-stored", saved)
  }, [])
  const [exporting, setExporting] = useState(false)
  const [search, setSearch] = useState(false)
  useEffect(()=>{
    const show=()=>setSearch(true)
    window.addEventListener("find-tag",show)
    return ()=>window.removeEventListener("find-tag",show)
  },[])
  const [exportFormat,setExportFormat]=useState<"png"|"pdf"|"svg">("svg")
  function showExport(format:"png"|"pdf"|"svg"){
    setExportFormat(format)
    setExportOptions(true)
  }
  const [exportOptions, setExportOptions] = useState(false)
  const [settings, setSettings] = useState(false)
  const [commandsOpen, setCommandsOpen] = useState(false)
  const [guide, setGuide] = useState(false)
  const [presentation, setPresentation] = useState<Awaited<ReturnType<typeof buildPresentation>> | null>(null)
  const [focusMode,setFocusMode]=useState(false)
  const [options,setOptions]=useState("")
  useEffect(()=>{
    const restore=()=>{if(!document.fullscreenElement)setFocusMode(false)}
    document.addEventListener("fullscreenchange",restore)
    return ()=>document.removeEventListener("fullscreenchange",restore)
  },[])
  const [editing,setEditing]=useState("")
  const [pins,setPins]=useState<string[]>(()=>readIds("pins:"+project.id))
  const [recent,setRecent]=useState<string[]>(()=>readIds("recent:"+project.id))
  const [lastBackup,setLastBackup]=useState(()=>readIds("backup:"+project.id)[0])
  function remember(key:string,ids:string[]){
    try{localStorage.setItem(key+":"+project.id,JSON.stringify(ids))}catch{}
    return ids
  }
  const [counts,setCounts]=useState<Record<string,number>>({})
  const report=useCallback((board:string,count:number)=>setCounts(old=>old[board]===count?old:{...old,[board]:count}),[])
  const [selected,setSelected]=useState<{board:string;id:string|null}|null>(null)
  useEffect(()=>{
    const listener=(e:Event)=>setSelected((e as CustomEvent).detail)
    window.addEventListener("zihuabu-selection",listener)
    return ()=>window.removeEventListener("zihuabu-selection",listener)
  },[])
  const [folded,setFolded]=useState<string[]>(()=>{
    try { const ids=JSON.parse(localStorage.getItem("collapsed:"+project.id)??"[]");return Array.isArray(ids)?ids:[] }catch{return []}
  })
  useEffect(()=>{try{localStorage.setItem("collapsed:"+project.id,JSON.stringify(folded))}catch{}},[folded,project.id])
  const [hideNav,setHideNav]=useState(false)
  const clickTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
  useEffect(()=>()=>clearTimeout(clickTimer.current),[])
  const [nav, setNav] = useState(false)
  const directory=useRef<HTMLElement>(null)
  const [filter,setFilter]=useState(0)
  const {width,handle}=useDirectoryWidth()
  useEffect(()=>{
    if(!nav)return
    const close=(e:KeyboardEvent)=>{
      if(e.key==="Escape" && !document.querySelector('[role="menu"]:not([data-ending-style]), [role="dialog"]:not([data-ending-style]), aside input:focus')){
        setNav(false)
        e.stopPropagation()
      }
    }
    const wide=matchMedia("(min-width: 640px)")
    const resized=()=>{if(wide.matches)setNav(false)}
    wide.addEventListener("change",resized)
    window.addEventListener("keydown",close,true)
    return ()=>{window.removeEventListener("keydown",close,true);wide.removeEventListener("change",resized)}
  },[nav])
  const [folder, setFolder] = useState<string | null>(null)
  const [trash, setTrash] = useState(false)
  const [move, setMove] = useState<{ id: string; kind: "folder" | "document"; title: string; home: string | null } | null>(null)
  const [moveTo, setMoveTo] = useState("")
  const [pathname, query] = route.split("?")
  const [, , , segment, permalink] = pathname.split("/")
  const id = segment === "d" ? permalink : segment && addresses.idForCode(codeFromSegment(segment) ?? "")
  const doc = docs.find((doc) => doc.id === id) ?? docs.find((doc) => doc.kind === "standard")
  const activeId=doc?.id
  useEffect(()=>{
    if(!activeId)return
    const frame=requestAnimationFrame(()=>setRecent(old=>remember("recent",[activeId,...old.filter(id=>id!==activeId)].slice(0,8))))
    return ()=>cancelAnimationFrame(frame)
  },[activeId,project.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const params = new URLSearchParams(query)
  const via = [...new Set(parseVia(params.get("via")))]
  const trail = via.flatMap(code => docs.find(item => item.id !== doc?.id && codeOf(item.id) === code) ?? [])
  if (!trail.length) {
    for (let parent = doc?.parent_document_id; parent;) {
      const row = docs.find((item) => item.id === parent)
      if (!row || trail.includes(row)) break
      trail.unshift(row)
      parent = row.parent_document_id
    }
  }
  const currentFolder = folder && project.folders.find((item) => item.id === folder && !item.deleted)
  const context = { orgId, projectId: project.id, slug: "workspace", via: trail.map((item) => item.id) }

  async function newDocument(type: BrowserDocument["type"],kind?:"mind"|"grid"|"plain") {
    setStatus("")
    const base = t(kind==="plain"?"Flowchart":kind==="mind"?"Mind map":kind==="grid"?"Data table":type === "text" ? "Page" : "Whiteboard")
    let title=base
    const titles=new Set(docs.map(item=>item.title))
    for(let i=2;titles.has(title);i++)title=base+" "+i
    const result = await session.create({ type, title, folder_id: currentFolder ? currentFolder.id : null })
    if (result.error) setStatus(result.error)
    else if (result.id) { if(kind) sessionStorage.setItem("start:"+result.id,kind); router.push(addresses.href(result.id)); setNav(false) }
  }

  async function newFolder() {
    const name = window.prompt(t("Folder name"))?.trim().slice(0, 120)
    if (!name) return
    const entry: BrowserFolder = { id: crypto.randomUUID(), name, parent_folder_id: currentFolder ? currentFolder.id : null, position: Math.max(0, ...project.folders.map(({ position }) => position)) + 1, deleted: false }
    await session.change((value) => ({ ...value, folders: [...value.folders, entry] }))
    setFolder(entry.id)
  }

  const foldersById = new Map(project.folders.map((item) => [item.id, item]))
  function folderPath(id: string, exclude: string | null = null) {
    const chain: string[] = []
    const seen = new Set<string>()
    for (let current: string | null = id; current;) {
      const entry = foldersById.get(current)
      if (!entry || entry.deleted || current === exclude || seen.has(current)) return null
      seen.add(current)
      chain.unshift(entry.name)
      current = entry.parent_folder_id
    }
    return chain.join(" / ")
  }

  function editFolder(id: string, patch: Partial<BrowserFolder>) {
    return session.change((value) => ({ ...value, folders: value.folders.map((row) => row.id === id ? { ...row, ...patch } : row) }))
  }

  function moveDialog(item: NonNullable<typeof move>) {
    setMoveTo(item.home ?? "")
    setMove(item)
  }

  function perform(action: Promise<unknown>) {
    void action.catch(e => setStatus(e instanceof Error && hasTranslation(e.message)?e.message:"This browser could not save the changes."))
  }

  async function restoreRow(id:string){
    await session.restore(id)
    window.dispatchEvent(new CustomEvent("zihuabu-restored",{detail:id}))
    toast.dismiss("held-trash")
    toast.dismiss("trash")
  }
  async function trashDocument(row: BrowserDocument) {
    const seen = new Set<string>()
    let current = doc
    while (current && current.id !== row.id && !seen.has(current.id)) {
      seen.add(current.id)
      const parent = current.parent_document_id
      current = docs.find(item => item.id === parent)
    }
    await session.patch(row.id, { deleted: true })
    if (current?.id === row.id && row.parent_document_id && docs.some(item => item.id === row.parent_document_id)) {
      router.push(addresses.href(row.parent_document_id))
    }
    const step={childId:row.id,run:async(redo:boolean)=>{
      if(redo)await session.patch(row.id,{deleted:true})
      else await session.restore(row.id)
      toast.dismiss("trash")
      return true
    }}
    if(doc?.id===row.parent_document_id)window.dispatchEvent(new CustomEvent("zihuabu-history",{detail:{board:doc.id,step}}))
    notifyTrash(t("Moved “{0}” to trash.", row.title), t("Undo"), () => perform(restoreRow(row.id)))
  }

  async function exportZip() {
    if (exporting) return
    setExporting(true)
    setStatus("")
    try { await downloadProject(project, locale); setLastBackup(remember("backup",[new Date().toLocaleString(locale)])[0]); setStatus("Project download started. Import the ZIP on the other device to keep editing.") }
    catch (failure) { setStatus(failure instanceof Error && hasTranslation(failure.message) ? failure.message : "The project could not be exported.") }
    finally { setExporting(false) }
  }

  function present() {
    if (doc?.type !== "whiteboard") return
    void document.documentElement.requestFullscreen?.().catch(() => {})
    void buildPresentation(session.store, doc.id).then((steps) => {
      if (steps.length) setPresentation(steps)
      else { toast.info(t("No steps to present.")); if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}) }
    }, () => { toast.error(t("The presentation could not be opened.")); if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}) })
  }

  function saveToDisk(asNew = false, choose = true) {
    if (!doc) return
    void saveProjectFile(project, doc.id, locale, asNew, choose).then((saved) => {
      if (saved) setStatus(saved === "download" ? "Download started." : "File saved.")
    }).catch((error: unknown) => {
      if (!(error instanceof DOMException && error.name === "AbortError")) setStatus(error instanceof Error && error.message === unsavedMessage ? unsavedMessage : "The file could not be saved.")
    })
  }

  const commands: Command[] = [
    { key: "search", label: "Search", run: () => setSearch(true), shortcut: "Ctrl/⌘+F" },
    { key: "new-canvas", label: "New whiteboard", run: () => void newDocument("whiteboard") },
    { key: "new-note", label: "New page", run: () => void newDocument("text") },
    { key: "folder", label: "New folder", run: () => perform(newFolder()) },
    ...(doc && !doc.parent_document_id ? [{ key: "move-document", label: "Move document to a folder",
      run: () => moveDialog({ kind: "document", id: doc.id, title: doc.title, home: doc.folder_id }) }] : []),
    { key: "zip", label: "Export project", run: () => void exportZip() },
    { key: "formats", label: "Export formats", run: () => showExport("svg") },
    { key: "save", label: "Save project file", run: () => saveToDisk(), shortcut: "Ctrl/⌘+S" },
    { key: "save-as", label: "Save project file as", run: () => saveToDisk(true), shortcut: "Ctrl/⌘+Shift+S" },
    { key: "present", label: "Presentation", run: present },
    { key: "settings", label: "Editor settings", run: () => setSettings(true) },
    { key: "guide", label: "Quick start", run: () => setGuide(true) },
    { key: "template", label: project.template ? "Remove template designation" : "Use project as a template",
      run: () => perform(session.change((value) => ({ ...value, template: !value.template }))) },
    ...(trail.length ? [{ key: "parent", label: "Go to parent canvas", run: () => {
      const parent = trail.at(-1)
      if (parent) router.push(addresses.href(parent.id, trail.slice(0,-1).map(({ id }) => id)))
    } }] : []),
    { key: "projects", label: "Projects", run: () => router.push("/") },
  ]

  const onCommand = useEffectEvent((event: KeyboardEvent) => {
    if (event.isComposing || event.keyCode === 229 || event.defaultPrevented || presentation || (!event.ctrlKey && !event.metaKey && !event.altKey)) return
    const key = event.key.toLowerCase()
    if ((event.ctrlKey || event.metaKey) && key === "enter" && doc?.type === "whiteboard" &&
        !(event.target as Element)?.closest?.("textarea,input,[contenteditable=true],[role=dialog]")) { event.preventDefault(); present(); return }
    if ((event.ctrlKey || event.metaKey) && key === "k") { event.preventDefault(); setCommandsOpen((value) => !value); return }
    if ((event.ctrlKey || event.metaKey) && key === "f") { event.preventDefault(); setSearch(true); return }
    if ((event.ctrlKey || event.metaKey) && key === "s") { event.preventDefault(); saveToDisk(event.shiftKey); return }
    const combo = [event.ctrlKey || event.metaKey ? "Mod" : "", event.altKey ? "Alt" : "", event.shiftKey ? "Shift" : "", event.key.toUpperCase()].filter(Boolean).join("+")
    const keys = readPreferences().customKeys
    const command = commands.find((item) => keys[item.key] === combo)
    if (command) { event.preventDefault(); command.run() }
  })
  const onAutosave = useEffectEvent(() => saveToDisk(false, false))
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onCommand(event)
    window.addEventListener("keydown", listener)
    let timer: ReturnType<typeof setTimeout> | null = null
    const schedule = () => {
      const interval = readPreferences().autosave
      if (interval === "manual" || timer) return
      timer = setTimeout(() => { timer = null; onAutosave() }, interval === "immediate" ? 100 : Number(interval) * 1000)
    }
    window.addEventListener("zihuabu-stored", schedule)
    return () => { window.removeEventListener("keydown", listener); window.removeEventListener("zihuabu-stored", schedule); if (timer) clearTimeout(timer) }
  }, [])

  async function copyRow(row:BrowserDocument){
    const {copyBranches}=await import("./copy-branches")
    const result=await copyBranches(project,row.id,new Map(),{row,title:t("Copy of {0}",row.title).slice(0,200)})
    await session.reload()
    const key=result.roots.get(row.id)
    if(key)router.push("/workspace/"+project.id+"/d/"+key)
  }
  function ancestors(id?:string){
    const result=new Set<string>()
    while(id && !result.has(id)){
      result.add(id)
      const row=docs.find(d=>d.id===id)
      id=row?.parent_document_id??row?.folder_id??project.folders.find(f=>f.id===id)?.parent_folder_id??undefined
    }
    return result
  }
  const manualFold=useRef(0)
  const activeTrail=JSON.stringify([...ancestors(doc?.id)])
  const drag=useOutlineDrag(project,session.store,reason=>setStatus(hasTranslation(reason)?reason:"Cannot move these objects between canvases."),id=>{
    const path=ancestors(id)
    setFolded(old=>old.filter(key=>!path.has(key)))
  })
  useEffect(()=>{
    const path=ancestors(selected?.id?selected.board:activeId)
    const container=directory.current
    if(!container)return
    const selector=selected?.id?'[aria-current="location"],[data-focused=true]':'a[aria-current="page"]'
    const revision=manualFold.current
    let frame=0
    const reveal=()=>{
      if(revision!==manualFold.current)return true
      const target=container.querySelector<HTMLElement>(selector)
      if(!target)return false
      // Opening a parent must not open the selected card's own child canvas.
      const self=selected?.id?target.closest("li"):null
      for(let el=target.parentElement;el && el!==container;el=el.parentElement){
        if(el!==self && el.dataset.branch)path.add(el.dataset.branch)
      }
      setFolded(old=>old.some(id=>path.has(id))?old.filter(id=>!path.has(id)):old)
      frame=requestAnimationFrame(()=>{
        if(revision===manualFold.current)target.scrollIntoView({block:"nearest",inline:"nearest"})
      })
      return true
    }
    // An inactive canvas can finish reading later. Stop at the first match
    // so that a user's next collapse action cannot be undone by a late timer.
    const observer=new MutationObserver(()=>{if(reveal())observer.disconnect()})
    if(!reveal())observer.observe(container,{subtree:true,childList:true,attributes:true,attributeFilter:["data-focused","aria-current"]})
    const timer=setTimeout(()=>observer.disconnect(),2000)
    return ()=>{observer.disconnect();cancelAnimationFrame(frame);clearTimeout(timer)}
  },[activeTrail,activeId,selected?.board,selected?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  function expandLevel(level:number){
    manualFold.current++
    const rows=Array.from(directory.current?.querySelectorAll<HTMLElement>("li[data-branch]")??[])
    if(level===0){setFolded([]);return}
    if(level===4){
      const current=directory.current?.querySelector('[aria-current="location"],[data-focused=true]')?.closest("li[data-branch]") ??
        directory.current?.querySelector('a[aria-current="page"]')?.closest("li[data-branch]")
      if(!current)return
      const show=new Set(rows.filter(row=>row.contains(current)||current.contains(row)).map(row=>row.dataset.branch))
      setFolded(old=>old.filter(id=>!show.has(id)))
      return
    }
    setFolded(rows.filter(row=>{
      let depth=1
      for(let el=row.parentElement;el && el!==directory.current;el=el.parentElement)if(el.tagName==="LI")depth++
      return depth>=level
    }).map(row=>row.dataset.branch!))
  }
  function editTitle(id:string,name:string,isFolder=false) {
    let cancelled=false
    return <input autoFocus aria-label={t("Edit name")} defaultValue={name} maxLength={isFolder?120:200}
      className="w-full min-w-0 rounded border border-cobalt bg-sheet px-2 py-1 text-sm"
      onFocus={event=>event.currentTarget.select()}
      onKeyDown={event=>{
        event.stopPropagation()
        if(event.nativeEvent.isComposing)return
        if(event.key==="Escape") {cancelled=true;setEditing("")}
        if(event.key==="Enter")event.currentTarget.blur()
      }}
      onBlur={event=>{
        setEditing("")
        const next=event.target.value.trim()
        if(cancelled||!next||next===name)return
        if(isFolder)perform(editFolder(id,{name:next}))
        else perform(session.store.rename({...addresses.project,orgId,projectId:project.id},id,next).then(result=>{
          if("error" in result) setStatus(result.error)
        }))
      }}/>
  }
  function toggleBranch(key:string) {
    manualFold.current++
    setFolded(old=>old.includes(key)?old.filter(x=>x!==key):[...old,key])
  }
  function toggleRow(id:string) {
    const open=!folded.includes(id)
    return <RowToggle id={id} open={open} toggle={toggleBranch} label={t(open?"Collapse directory":"Expand directory")}/>
  }
  function dropRow(e:React.DragEvent, folder:string|null,before?:BrowserDocument) {
    e.preventDefault()
    e.stopPropagation()
    const id=e.dataTransfer.getData("application/x-zihuabu")
    const source=docs.find(row=>row.id===id)
    if(!source || source.id===before?.id || (source.parent_object_id && source.parent_document_id!==(before?.parent_document_id??null)))return
    const rect=e.currentTarget.getBoundingClientRect()
    const nest=before&&!source.parent_object_id&&e.clientX>rect.left+rect.width*.65
    const parent=nest && before?before.id:before?.parent_document_id??null
    if(nest){folder=null;before=undefined}
    for(let key:string|null=parent;key;){
      if(key===id)return
      key=docs.find(row=>row.id===key)?.parent_document_id??null
    }
    if((parent!==source.parent_document_id||folder!==source.folder_id) &&
      !window.confirm(t("Move “{0}” into “{1}”?",source.title,docs.find(row=>row.id===parent)?.title??project.folders.find(f=>f.id===folder)?.name??project.name)))return
    perform(session.change(value=>{
      const order=value.documents.filter(row=>row.id!==id && row.folder_id===folder && row.parent_document_id===parent).sort((a,b)=>a.position-b.position).map(row=>row.id)
      order.splice(before?order.indexOf(before.id):order.length,0,id)
      return {...value,documents:value.documents.map(row=>order.includes(row.id)?{...row,position:order.indexOf(row.id),parent_document_id:parent,folder_id:folder}:row)}
    }))
  }
  function shortcuts(ids:string[],title:string){
    const rows=ids.flatMap(id=>docs.find(d=>d.id===id && d.kind==="standard")??[])
    if(!rows.length)return null
    return <details className="mb-1 text-sm">
      <summary className="cursor-pointer rounded px-2 py-1 text-graphite hover:bg-paper">{t(title)}</summary>
      {rows.map(row=><button key={row.id} type="button" className="block w-full truncate rounded py-1 pl-6 text-left hover:bg-paper" onClick={()=>{router.push(addresses.href(row.id));setNav(false)}}>{row.title}</button>)}
    </details>
  }
  function tree(folderId: string | null, parentId: string | null) {
    const folders = parentId ? [] : project.folders.filter((entry) => !entry.deleted && entry.parent_folder_id === folderId)
    const documents = docs.filter((item) => item.kind === "standard" && item.folder_id === folderId && item.parent_document_id === parentId).sort((a,b)=>a.position-b.position)
    if (!folders.length && !documents.length) return null
    return <ul className={folderId||parentId?branchClass:"outline-root"}>
      {folders.map((entry) => <li key={entry.id} data-branch={entry.id} onDragOver={e=>e.preventDefault()} onDrop={e=>dropRow(e,entry.id)}>
        <div className="flex items-center">{(project.folders.some(f=>!f.deleted && f.parent_folder_id===entry.id)||docs.some(d=>d.folder_id===entry.id))?toggleRow(entry.id):<span className="outline-toggle"/>}
          {editing===entry.id?editTitle(entry.id,entry.name,true):
          <button type="button" onDoubleClick={()=>setEditing(entry.id)} onClick={() => setFolder(folder === entry.id ? null : entry.id)} className={`flex min-w-0 flex-1 items-center gap-1.5 rounded px-2 py-1.5 text-left text-sm ${folder === entry.id ? "bg-paper font-medium" : "hover:bg-paper"}`}><Folder className="size-4 shrink-0" /><span className="truncate">{entry.name}</span></button>}
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={t("Options for {0}", entry.name)}><MoreHorizontal /></Button>} />
            <DropdownMenuContent className="w-44">
              <DropdownMenuItem onClick={() => {
                const name = window.prompt(t("Folder name"), entry.name)?.trim().slice(0, 120)
                if (name) perform(editFolder(entry.id, { name }))
              }}>{t("Rename folder")}</DropdownMenuItem>
              <DropdownMenuItem onClick={() => moveDialog({ id: entry.id, kind: "folder", title: entry.name, home: entry.parent_folder_id })}>{t("Move folder")}</DropdownMenuItem>
              <DropdownMenuItem onClick={() => {
                if (window.confirm(t("Move folder “{0}” and its contents to the trash?", entry.name))) {
                  perform(editFolder(entry.id, { deleted: true }))
                  if (folder && folderPath(folder, entry.id) === null) setFolder(null)
                }
              }}>{t("Move to trash")}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div hidden={folded.includes(entry.id)}>{tree(entry.id,null)}</div>
      </li>)}
      {documents.map(item => documentRow(item))}
    </ul>
  }

  function visitCard(board: string, node: string) {
    clearTimeout(clickTimer.current)
    setNav(false)
    if (doc?.id === board) {
      if(params.has("focus")){
        const next=new URLSearchParams(query)
        next.delete("focus")
        router.replace(pathname+(next.size?"?"+next:""))
      }
      window.dispatchEvent(new CustomEvent("zihuabu-outline-focus", { detail: node }))
      return
    }
    const base = addresses.href(board)
    router.push(base + (base.includes("?") ? "&" : "?") + new URLSearchParams({ focus: node }))
  }

  function documentRow(item: BrowserDocument, extra?: ReactNode, card?:CardRow) {
    const hasChildren=!!(extra||counts[item.id]||docs.some(row=>row.parent_document_id===item.id&&row.kind==="standard"))
    const target=card?.drag??drag.target({board:item.id})
    const locate=()=>card && item.parent_document_id?visitCard(item.parent_document_id,card.node.id):open()
    const open=()=>{clearTimeout(clickTimer.current);setNav(false);setFolder(item.folder_id);router.push(addresses.href(item.id))}
    const active=selected?.id && selected.board===item.parent_document_id && selected.id===item.parent_object_id
    const Icon=item.type==="whiteboard"?Workflow:FileText
    return <li key={item.id} data-branch={hasChildren?item.id:undefined} data-kind={card?(item.type==="whiteboard"?"child":"page"):"document"}
        data-note={!!card?.node.note||undefined} data-file={!!(card?.node.attachments?.length||card?.node.mediaPath)||undefined}>
        <div className="outline-row" onContextMenu={event=>{if(!editing){event.preventDefault();setOptions(item.id)}}}
          onDragOver={e=>{if(e.dataTransfer.types.includes("application/x-outline-card"))target.onDragOver(e);else e.preventDefault()}}
          onDragLeave={target.onDragLeave}
          onDrop={e=>{if(e.dataTransfer.types.includes("application/x-outline-card"))target.onDrop(e);else dropRow(e,item.folder_id,item)}}>
        {hasChildren?toggleRow(item.id):<span className="outline-toggle"/>}
        {editing===item.id?editTitle(item.id,item.title):<>
          {card && <button className="outline-enter" aria-label={t("Open {0}",item.title)} title={t("Open {0}",item.title)} onClick={open}><Icon size={15}/></button>}
          <Link href={addresses.href(item.id)} draggable title={item.title}
            onDragStart={event=>card?card.start(event):event.dataTransfer.setData("application/x-zihuabu",item.id)} onDragEnd={card?.end}
            onDoubleClick={event=>{event.preventDefault();clearTimeout(clickTimer.current);setEditing(item.id)}}
            onKeyDown={event=>{if(event.key==="F2"){event.preventDefault();clearTimeout(clickTimer.current);setEditing(item.id)}}}
            onClick={event=>{
              if(event.metaKey||event.ctrlKey||event.shiftKey)return
              event.preventDefault()
              clearTimeout(clickTimer.current)
              if(!event.detail||(event.nativeEvent as PointerEvent).pointerType==="touch") locate()
              else if(event.detail===1)clickTimer.current=setTimeout(locate,240)
            }} data-focused={active||undefined} aria-current={doc?.id === item.id ? "page" : undefined} className={card?"outline-name outline-child":"outline-name"}>
            {!card&&<Icon size={15}/>}<span className="truncate">{item.title}</span>
            {!!counts[item.id] && <span aria-hidden="true" title={t("Visible cards")} className="outline-count">{t("{0} items",counts[item.id])}</span>}
          </Link></>}
        {!editing&&<DropdownMenu open={options===item.id} onOpenChange={open=>setOptions(open?item.id:"")}>
          <DropdownMenuTrigger render={<Button variant="ghost" className="outline-action outline-more" aria-label={t("Options for {0}",item.title)}><MoreHorizontal/></Button>}/>
          <DropdownMenuContent className="w-48">
            {card&&<DropdownMenuItem onClick={open}>{t(item.type==="whiteboard"?"Open child canvas":"Open page")}</DropdownMenuItem>}
            <DropdownMenuItem onClick={()=>setEditing(item.id)}>{t("Edit name")}</DropdownMenuItem>
            <DropdownMenuItem onClick={()=>setPins(remember("pins",pins.includes(item.id)?pins.filter(id=>id!==item.id):[item.id,...pins]))}>{t(pins.includes(item.id)?"Unpin from directory":"Pin to directory")}</DropdownMenuItem>
            <DropdownMenuItem onClick={()=>perform(copyRow(item))}>{t("Duplicate document")}</DropdownMenuItem>
            {!item.parent_object_id&&<DropdownMenuItem onClick={()=>moveDialog({id:item.id,kind:"document",title:item.title,home:item.folder_id})}>{t("Move document to a folder")}</DropdownMenuItem>}
            <DropdownMenuItem className="flex-col items-start" onClick={()=>perform(trashDocument(item))}>{t(item.type === "whiteboard" && item.parent_document_id ? "Move child canvas to trash" : "Move to trash")}
              {item.type==="whiteboard" && <span aria-hidden="true" className="text-xs text-graphite">{t("{0} visible cards · {1} subpages",counts[item.id]??"–",docs.filter(d=>d.parent_document_id===item.id&&d.kind==="standard").length)}</span>}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>}
        </div>
        <div hidden={hasChildren&&folded.includes(item.id)}>
        {extra}
        {item.type === "whiteboard"
          ? <CanvasOutline key={item.id} drag={drag} toggle={toggleRow} folded={folded} report={report} board={item.id} active={doc?.id === item.id}
              held={docs.filter(row => row.kind === "standard" && row.parent_document_id === item.id).sort((a,b) => a.position - b.position)}
              store={session.store} focus={item.id===selected?.board ? selected.id??undefined : undefined}
              visit={visitCard} renderDocument={documentRow} />
          : tree(null,item.id)}</div>
      </li>
  }

  const title = (compact: boolean) => doc && <DocumentTitle key={doc.id+doc.title} project={{ ...addresses.project, orgId, projectId: project.id }}
    documentId={doc.id} title={doc.title} editable compact={compact} icon={doc.icon ?? null} />
  const breadcrumb = doc && <DocumentBreadcrumb projectName={project.name} projectIcon={project.icon} trail={trail} current={doc.title} currentIcon={doc.icon} />
  return <>
    <QuickStart open={guide} onOpen={setGuide} />
    <Dialog open={!!move} onOpenChange={(open) => { if (!open) setMove(null) }}>
      <DialogContent>
        <DialogTitle>{move && t("Move “{0}”", move.title)}</DialogTitle>
        <label>{t("Destination folder")}
          <select className="mt-1 block w-full rounded border border-rule bg-sheet p-2" value={moveTo} onChange={(event) => setMoveTo(event.target.value)}>
            <option value="">{t("Project root")}</option>
            {project.folders.flatMap((entry) => {
              const label = folderPath(entry.id, move?.kind === "folder" ? move.id : null)
              return label ? [<option key={entry.id} value={entry.id}>{label}</option>] : []
            })}
          </select>
        </label>
        <Button onClick={() => {
          if (!move) return
          if (move.kind === "folder") perform(editFolder(move.id, { parent_folder_id: moveTo || null }))
          else perform(session.patch(move.id, { parent_document_id:null,folder_id: moveTo || null }))
          setMove(null)
        }}>{t("Move")}</Button>
      </DialogContent>
    </Dialog>
    <CommandDialog open={commandsOpen} onOpen={setCommandsOpen} commands={commands} />
    <SettingsDialog open={settings} onOpen={setSettings} commands={commands} />
    <ExportDialog key={exportFormat} initialFormat={exportFormat} open={exportOptions} onOpen={setExportOptions} project={project} document={doc?.id ?? ""} locale={locale} />
    {presentation && <Presentation steps={presentation} onClose={() => {
      setPresentation(null)
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    }} />}
    <SearchPanel open={search} onOpen={setSearch} projectId={project.id} reload={session.reload} go={(hit) => {
      setNav(false)
      if(hit.project===project.id && hit.document===doc?.id && hit.object && doc?.type==="whiteboard"){
        visitCard(doc.id,hit.object)
        return
      }
      const parameters = new URLSearchParams(hit.object ? { focus: hit.object } : {})
      router.push(`/workspace/${hit.project}/d/${hit.document}${parameters.size ? `?${parameters}` : ""}`)
    }} />
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-rule px-3 py-1.5">
      <Link href="/" className={buttonVariants({ variant: "ghost", size: "sm" })}><ArrowLeft />{t("Projects")}</Link>
      {trail.length>0 && <Button variant="ghost" size="icon-sm" title={t("Go to parent canvas")} aria-label={t("Go to parent canvas")} onClick={()=>router.push(addresses.href(trail.at(-1)!.id,trail.slice(0,-1).map(d=>d.id)))}><ChevronRight className="-rotate-90"/></Button>}
      <Button variant="ghost" size="icon-sm" className="hidden sm:flex" aria-label={t("Toggle directory")} onClick={()=>setHideNav(!hideNav)}><PanelLeft/></Button>
      <Button variant="ghost" size="icon-sm" className="hidden sm:flex" aria-label={t("Focus mode")} aria-pressed={focusMode} onClick={()=>{setFocusMode(!focusMode);if(document.fullscreenElement)void document.exitFullscreen();else void document.documentElement.requestFullscreen?.().catch(()=>{})}}><Maximize/></Button>
      <Button variant="ghost" size="sm" className="sm:hidden" aria-expanded={nav} onClick={() => setNav(!nav)}>{t("Documents")}</Button>
      <Button variant="ghost" size="sm" className="max-w-[min(12rem,40vw)] overflow-hidden" title={t("Rename project")} onClick={() => {
        const name = window.prompt(t("Project name"), project.name)?.trim().slice(0, 120)
        if (name) perform(session.change((value) => ({ ...value, name })))
      }}><span className="truncate">{project.name}</span></Button>
      <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setSearch(true)}><Search />{t("Search")}</Button>
      {doc?.type === "whiteboard" && <Button size="sm" variant="outline" onClick={present}><PresentIcon />{t("Presentation")}</Button>}
      <Button size="icon-sm" variant="ghost" onClick={() => setCommandsOpen(true)} aria-label={t("Command palette")}><Menu /></Button>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="outline" size="sm" disabled={exporting}><FileArchive/>{t(exporting?"Exporting…":"Export")}<ChevronDown/></Button>}/>
        <DropdownMenuContent align="end" className="w-52">
          {doc?.type==="whiteboard" && <>
            <DropdownMenuItem onClick={()=>showExport("png")}>{t("Export picture")}</DropdownMenuItem>
            <DropdownMenuItem onClick={()=>showExport("pdf")}>{t("Export PDF")}</DropdownMenuItem>
            <DropdownMenuItem onClick={()=>showExport("svg")}>{t("Export formats")}</DropdownMenuItem>
          </>}
          <DropdownMenuItem onClick={()=>void exportZip()}>{t("Export project")}</DropdownMenuItem>
          <p className="px-2 py-1 text-xs text-graphite">{t("Includes files for editing on another device.")}</p>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    {status && <div role="status" className="flex shrink-0 items-center justify-between gap-2 border-b border-rule px-4 py-1.5 text-sm text-graphite">
      {t(status)}
      <Button variant="ghost" size="sm" onClick={() => setStatus("")}>{t("Close")}</Button>
    </div>}
    <div className="relative flex min-h-0 flex-1">
      {nav&&<button className="absolute inset-0 z-20 bg-black/10 sm:hidden" aria-label={t("Close directory")} onClick={()=>setNav(false)}/>}
      <aside style={{"--directory-width":width+"px"} as React.CSSProperties} className={`project-directory ${nav ? "flex" : "hidden"} absolute inset-y-0 left-0 z-30 w-64 min-h-0 flex-col border-r border-rule bg-sheet sm:relative ${hideNav||focusMode?"sm:hidden":"sm:flex"} sm:w-[var(--directory-width)]`}>
        {handle}
        <div className="flex items-center gap-1.5 border-b border-rule px-3 py-2">
          <DropdownMenu>
            <DropdownMenuTrigger render={
              <Button size="sm" variant="outline" className="flex-1 justify-start gap-2 text-cobalt">
                <Plus />{t("New")}<ChevronDown className="ml-auto text-graphite" />
              </Button>
            } />
            <DropdownMenuContent align="start" className="w-48">
              <DropdownMenuItem onClick={() => void newDocument("whiteboard")}><SquareDashed />{t("Blank canvas")}</DropdownMenuItem>
              <DropdownMenuItem onClick={() => void newDocument("text")}><FileText />{t("Page")}</DropdownMenuItem>
              <div className="mt-1 border-t border-rule px-2 pt-2 pb-1 text-xs text-graphite">{t("Canvas templates")}</div>
              <DropdownMenuItem onClick={() => void newDocument("whiteboard","plain")}><Workflow />{t("Flowchart")}</DropdownMenuItem>
              <DropdownMenuItem onClick={() => void newDocument("whiteboard","mind")}><GitBranch />{t("Mind map")}</DropdownMenuItem>
              <DropdownMenuItem onClick={() => void newDocument("whiteboard","grid")}><Table2 />{t("Data table")}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button size="icon-sm" variant="ghost" title={t("New folder")} aria-label={t("New folder")} onClick={() => perform(newFolder())}><FolderPlus /></Button>
        </div>
        <nav ref={directory} data-filter={filter} className="flex-1 overflow-auto p-2" aria-label={t("Documents")}>
          <div className="sticky top-0 left-0 z-10 mb-1 flex items-center justify-between bg-sheet px-1 text-xs text-graphite"><span className="truncate" title={t("Project outline")}>{t("Project outline")}</span>
            <OutlineOptions filter={filter} choose={value=>{setFilter(value);if(value)setFolded([])}} expand={expandLevel}/>
            <button type="button" aria-label={t("Find in project")} title={t("Find in project")} className="rounded p-1.5 hover:bg-paper" onClick={()=>setSearch(true)}><Search className="size-3.5"/></button>
            <button type="button" className="rounded p-1.5 hover:bg-paper" aria-label={t("Collapse all")} title={t("Collapse all")} onClick={()=>expandLevel(1)}><ChevronDown className="size-3.5 rotate-180"/></button>
          </div>
          {filter>0&&<button className="mb-1 w-full rounded bg-cobalt/10 px-2 py-1 text-left text-xs text-cobalt" onClick={()=>setFilter(0)}>{t(["","Child canvases","Cards only","Sticky notes","Attachments"][filter])} ×</button>}
          {shortcuts(pins,"Pinned")}
          {shortcuts(recent.filter(id=>id!==doc?.id),"Recently visited")}
          {tree(null, null)}
          {filter>0&&<p className="outline-empty p-2 text-xs text-graphite">{t("No matching items in the outline.")}</p>}
          <Button size="sm" variant="ghost" aria-expanded={trash} className="mt-2" onClick={() => setTrash(!trash)}><Trash2 />{t("Trash")}</Button>
          {trash && !project.folders.some(item => item.deleted) && !project.documents.some(item => item.deleted) &&
            <p className="px-3 py-2 text-sm text-graphite">{t("Project trash is empty.")}</p>}
          {trash && project.folders.filter((item) => item.deleted).map((item) => <Button key={item.id} variant="ghost" size="sm"
            className="w-full justify-start" onClick={() => perform(editFolder(item.id, { deleted: false }))}><Folder />{t("Restore")} {item.name}</Button>)}
          {trash && project.documents.filter((item) => item.deleted).map((item) => <Button key={item.id} variant="ghost" size="sm" title={[project.documents.find(d=>d.id===item.parent_document_id)?.title,project.folders.find(f=>f.id===item.folder_id)?.name,item.deletedAt&&new Date(item.deletedAt).toLocaleString(locale)].filter(Boolean).join(" · ")} className="w-full justify-start" onClick={() => { toast.dismiss("trash"); perform(restoreRow(item.id)) }}>{t("Restore")} <span className="truncate">{item.title}</span></Button>)}
        </nav>
        {lastBackup && <div className="border-t border-rule p-2 text-xs text-graphite">{t("Last backup download")}<br/>{lastBackup}</div>}
      </aside>
      <main id="main" className="flex min-h-0 min-w-0 flex-1 flex-col">
        {doc ? doc.type === "whiteboard"
          ? <WhiteboardDocument key={doc.id} documentId={doc.id} editable context={{ ...context, whiteboardId: doc.id, focus: new URLSearchParams(query).get("focus") ?? undefined }} user={{ ...user, name: t("You") }} repository={null}
            breadcrumb={breadcrumb} title={title(true)} actions={<Button size="icon-sm" variant="ghost" aria-label={t("Move document to trash")} onClick={() => perform(trashDocument(doc))}><Trash2 /></Button>} />
          : <div className="flex min-h-0 flex-1 flex-col overflow-auto">
            <div className="flex items-center justify-end px-3 py-1">
              <Button size="icon-sm" variant="ghost" aria-label={t("Move document to trash")} onClick={() => perform(trashDocument(doc))}><Trash2 /></Button>
            </div>
            <TextDocument key={doc.id} documentId={doc.id} editable user={{ ...user, name: t("You") }} context={context} page={{ breadcrumb, title: title(false) }} />
          </div>
          : <div className="m-auto space-y-3 p-5 text-center text-sm text-graphite">
            <p>{t("Create a whiteboard or page to get started.")}</p>
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={() => void newDocument("whiteboard")}>{t("New whiteboard")}</Button>
              <Button variant="outline" onClick={() => void newDocument("text")}>{t("New page")}</Button>
              <Button variant="ghost" onClick={() => { setNav(true); setTrash(true) }}>{t("Open trash")}</Button>
            </div>
          </div>}
      </main>
    </div>
  </>
}

createRoot(document.getElementById("app")!).render(<Application />)
