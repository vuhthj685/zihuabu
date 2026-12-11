import { ArrowLeft, FileArchive, FileText, Folder, FolderPlus, Globe, Plus, Trash2, Workflow } from "lucide-react"
import { ThemeProvider } from "next-themes"
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { createRoot } from "react-dom/client"

import { DocumentBreadcrumb } from "@/components/document-breadcrumb"
import { DocumentTitle } from "@/components/editor/document-title"
import { TextDocument } from "@/components/editor/text-document"
import { Wordmark } from "@/components/logo"
import { ProjectAddresses, useProjectAddresses } from "@/components/project-addresses"
import { Button, buttonVariants } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { WhiteboardDocument } from "@/components/whiteboard/whiteboard-document"
import { DocumentStoreProvider } from "@/lib/documents/store"
import { LanguageProvider, useLocale, useTranslations } from "@/lib/i18n/client"
import { hasTranslation } from "@/lib/i18n/messages"
import { codeFromSegment, parseVia } from "@/lib/navigation"
import { userColor } from "@/lib/user-color"
import "../src/app/globals.css"
import "./page.css"

import { addProject, deleteProject, listProjects, orgId, type BrowserDocument, type BrowserFolder, type BrowserProject } from "./database"
import { newSample } from "./sample"
import Link, { useRoute, useRouter } from "./routing"
import { codeOf, visibleDocuments, workspace } from "./workspace"

const user = { id: "visitor", name: "", color: userColor("visitor") }
const localeKey = "zihuabu-browser-language"
const chosenLocale = () => {
  try { return localStorage.getItem(localeKey) === "en" ? "en" as const : "zh-CN" as const }
  catch { return "zh-CN" as const }
}

function Application() {
  const [locale, setLocale] = useState(chosenLocale)
  useEffect(() => {
    document.documentElement.lang = locale
    document.title = locale === "en" ? "Subcanvas" : "子画布"
    try { localStorage.setItem(localeKey, locale) } catch { /* The current tab still retains it. */ }
  }, [locale])
  return <LanguageProvider locale={locale}><ThemeProvider attribute="class" enableSystem><TooltipProvider>
    <Screen switchLanguage={() => setLocale(locale === "en" ? "zh-CN" : "en")} />
    <Toaster />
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
  const chooser = useRef<HTMLInputElement>(null)
  useEffect(() => {
    let active = true
    void listProjects().then((rows) => active && setProjects(rows), () => active && setError("Browser storage is unavailable."))
    return () => { active = false }
  }, [route])
  const [, section, projectId] = route.split("?")[0].split("/")
  const project = section === "workspace" ? projects?.find((item) => item.id === projectId) : undefined
  const missingProject = section === "workspace" && projects && !project

  async function start(task: () => Promise<BrowserProject>, fallback = "This browser could not save the changes.") {
    if (busy) return
    setError("")
    setBusy(true)
    try {
      const project = await task()
      setProjects((rows) => [...(rows ?? []), project])
      setName("")
      router.push(`/workspace/${project.id}`)
    } catch (failure) {
      setError(failure instanceof Error && hasTranslation(failure.message) ? failure.message : fallback)
    } finally { setBusy(false) }
  }

  async function newProject() {
    const title = name.trim()
    if (!title) return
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
        <Button variant="ghost" size="sm" onClick={switchLanguage}><Globe />{locale === "zh-CN" ? "英文" : "简体中文"}</Button>
        <a className={buttonVariants({ variant: "ghost", size: "sm" })} href="./source/zihuabu.zip">{t("Source code")}</a>
      </div>
    </header>
    {error && <div role="alert" className="border-b border-rule bg-paper px-4 py-2 text-sm text-destructive">{t(error)}</div>}
    {project ? <ProjectScreen key={project.id} initial={project} route={route} /> : <main id="main" className="mx-auto w-full max-w-4xl flex-1 overflow-auto px-5 py-8 sm:py-12">
      <h1 className="font-heading text-3xl font-semibold">{t("Projects")}</h1>
      <p className="mt-1 text-sm text-graphite">{t("Projects and attachments are saved in this browser. Move them to another device with a project ZIP.")}</p>
      {missingProject && <p role="status" className="mt-2 rounded bg-paper px-3 py-2 text-sm">{t("This browser has no copy of that project. You can restore its project ZIP here.")}</p>}
      <div className="my-5 flex flex-wrap gap-2">
        <form className="flex flex-1 items-center gap-2 sm:flex-none" onSubmit={(event) => { event.preventDefault(); void newProject() }}>
          <Input className="min-w-0" value={name} maxLength={120} required onChange={(event) => setName(event.currentTarget.value)} aria-label={t("Project name")} placeholder={t("Project name")} />
          <Button type="submit" disabled={busy || !projects}><Plus />{t("New project")}</Button>
        </form>
        <input ref={chooser} type="file" accept=".zip,application/zip" hidden onChange={(event) => {
          const input = event.currentTarget
          const file = input.files?.[0]
          if (file) void start(async () => (await import("./project-files")).restoreProject(file), "The project could not be restored.").finally(() => { input.value = "" })
        }} />
        <Button variant="outline" disabled={busy || !projects} onClick={() => chooser.current?.click()}><FileArchive />{t("Restore project ZIP")}</Button>
        <Button variant="outline" disabled={busy || !projects} onClick={() => void start(() => newSample(locale))}><Workflow />{t("Open an editable example")}</Button>
      </div>
      {busy && <p role="status" className="text-sm text-graphite">{t("Working…")}</p>}
      {projects && <ul className="grid gap-3 sm:grid-cols-2">
        {projects.map((item) => <li className="flex items-center gap-2 rounded-lg border border-rule px-3 py-2" key={item.id}>
          <Link href={`/workspace/${item.id}`} className="flex min-w-0 flex-1 items-center gap-2 rounded px-2 py-2 hover:bg-paper"><Workflow className="size-4 shrink-0" /><span className="truncate font-medium">{item.name}</span></Link>
          <Button size="icon-sm" variant="ghost" aria-label={t("Delete project")} onClick={() => {
            if (!window.confirm(t("Delete “{0}” and its files from this browser?", item.name))) return
            void deleteProject(item).then(() => setProjects((rows) => rows?.filter((row) => row.id !== item.id)), () => setError("This browser could not save the changes."))
          }}><Trash2 /></Button>
        </li>)}
      </ul>}
    </main>}
  </div>
}

function ProjectScreen({ initial, route }: { initial: BrowserProject; route: string }) {
  const t = useTranslations()
  const [session] = useState(() => workspace(initial, t("Untitled")))
  useEffect(() => session.setBlankTitle(t("Untitled")), [session, t])
  const project = useSyncExternalStore(session.subscribe, session.get)
  const docs = useMemo(() => visibleDocuments(project), [project])
  const path = useMemo(() => ({ slug: "workspace", project: project.id, orgId, projectId: project.id }), [project.id])
  const entries = useMemo(() => docs.map(({ id, title }): [string, string, string] => [id, codeOf(id), title]), [docs])
  return <DocumentStoreProvider value={session.store}><ProjectAddresses project={path} documents={entries}>
    <OpenDocument project={project} route={route} docs={docs} session={session} />
  </ProjectAddresses></DocumentStoreProvider>
}

function OpenDocument({ project, route, docs, session }: { project: BrowserProject; route: string; docs: BrowserDocument[]; session: ReturnType<typeof workspace> }) {
  const addresses = useProjectAddresses()
  const t = useTranslations()
  const locale = useLocale()
  const router = useRouter()
  const [status, setStatus] = useState("")
  const [exporting, setExporting] = useState(false)
  const [nav, setNav] = useState(false)
  const [folder, setFolder] = useState<string | null>(null)
  const [trash, setTrash] = useState(false)
  const [pathname, query] = route.split("?")
  const [, , , segment, permalink] = pathname.split("/")
  const id = segment === "d" ? permalink : segment && addresses.idForCode(codeFromSegment(segment) ?? "")
  const doc = docs.find((doc) => doc.id === id) ?? docs.find((doc) => doc.kind === "standard")
  const via = parseVia(new URLSearchParams(query).get("via"))
  const trail = via.flatMap((code) => docs.find((item) => codeOf(item.id) === code) ?? [])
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

  async function newDocument(type: BrowserDocument["type"]) {
    setStatus("")
    const result = await session.create({ type, title: t(type === "text" ? "Page" : "Whiteboard"), folder_id: currentFolder ? currentFolder.id : null })
    if (result.error) setStatus(result.error)
    else if (result.id) { router.push(addresses.href(result.id)); setNav(false) }
  }

  async function newFolder() {
    const name = window.prompt(t("Folder name"))?.trim().slice(0, 120)
    if (!name) return
    const entry: BrowserFolder = { id: crypto.randomUUID(), name, parent_folder_id: currentFolder ? currentFolder.id : null, position: Date.now(), deleted: false }
    await session.change((value) => ({ ...value, folders: [...value.folders, entry] }))
    setFolder(entry.id)
  }

  function perform(action: Promise<unknown>) {
    void action.catch(() => setStatus("This browser could not save the changes."))
  }

  async function exportZip() {
    setExporting(true)
    setStatus("")
    try { await (await import("./project-files")).downloadProject(project, locale); setStatus("Project ZIP saved.") }
    catch (failure) { setStatus(failure instanceof Error && hasTranslation(failure.message) ? failure.message : "The project could not be exported.") }
    finally { setExporting(false) }
  }

  function tree(folderId: string | null, parentId: string | null) {
    const folders = parentId ? [] : project.folders.filter((entry) => !entry.deleted && entry.parent_folder_id === folderId)
    const documents = docs.filter((item) => item.kind === "standard" && item.folder_id === folderId && item.parent_document_id === parentId)
    if (!folders.length && !documents.length) return null
    return <ul className="ml-2 border-l border-rule pl-1">
      {folders.map((entry) => <li key={entry.id}>
        <button type="button" onClick={() => setFolder(folder === entry.id ? null : entry.id)} className={`flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-sm ${folder === entry.id ? "bg-paper font-medium" : "hover:bg-paper"}`}><Folder className="size-4 shrink-0" /><span className="truncate">{entry.name}</span></button>
        {tree(entry.id, null)}
      </li>)}
      {documents.map((item) => <li key={item.id}>
        <Link href={addresses.href(item.id)} onClick={() => { setNav(false); setFolder(item.folder_id) }} aria-current={doc?.id === item.id ? "page" : undefined} className="flex min-w-0 items-center gap-1.5 rounded px-2 py-1.5 text-sm hover:bg-paper aria-[current=page]:bg-paper aria-[current=page]:font-medium">
          {item.type === "whiteboard" ? <Workflow className="size-4 shrink-0" /> : <FileText className="size-4 shrink-0" />}<span className="truncate">{item.title}</span>
        </Link>
        {tree(null, item.id)}
      </li>)}
    </ul>
  }

  const title = (compact: boolean) => doc && <DocumentTitle key={doc.id} project={{ ...addresses.project, orgId, projectId: project.id }}
    documentId={doc.id} title={doc.title} editable compact={compact} icon={doc.icon ?? null} />
  const breadcrumb = doc && <DocumentBreadcrumb projectName={project.name} projectIcon={project.icon} trail={trail} current={doc.title} currentIcon={doc.icon} />
  return <>
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-rule px-3 py-1.5">
      <Link href="/" className={buttonVariants({ variant: "ghost", size: "sm" })}><ArrowLeft />{t("Projects")}</Link>
      <Button variant="ghost" size="sm" className="sm:hidden" aria-expanded={nav} onClick={() => setNav(!nav)}>{t("Documents")}</Button>
      <Button variant="ghost" size="sm" className="max-w-[12rem] truncate" title={t("Rename project")} onClick={() => {
        const name = window.prompt(t("Project name"), project.name)?.trim().slice(0, 120)
        if (name) perform(session.change((value) => ({ ...value, name })))
      }}>{project.name}</Button>
      <Button variant="outline" size="sm" disabled={exporting} className="ml-auto" onClick={() => void exportZip()}><FileArchive />{t(exporting ? "Exporting…" : "Export project")}</Button>
    </div>
    {status && <p role="status" className="shrink-0 border-b border-rule px-4 py-1.5 text-sm text-graphite">{t(status)}</p>}
    <div className="relative flex min-h-0 flex-1">
      <aside className={`${nav ? "flex" : "hidden"} absolute inset-y-0 left-0 z-30 w-64 min-h-0 flex-col border-r border-rule bg-sheet sm:static sm:flex sm:w-56`}>
        <div className="flex flex-wrap items-center gap-1 border-b border-rule p-2">
          <Button size="sm" variant="ghost" onClick={() => void newDocument("whiteboard")}><Plus />{t("Whiteboard")}</Button>
          <Button size="sm" variant="ghost" onClick={() => void newDocument("text")}><Plus />{t("Page")}</Button>
          <Button size="icon-sm" variant="ghost" aria-label={t("New folder")} onClick={() => perform(newFolder())}><FolderPlus /></Button>
        </div>
        <nav className="flex-1 overflow-auto p-2" aria-label={t("Documents")}>{tree(null, null)}
          <Button size="sm" variant="ghost" aria-expanded={trash} className="mt-2" onClick={() => setTrash(!trash)}><Trash2 />{t("Trash")}</Button>
          {trash && project.documents.filter((item) => item.deleted).map((item) => <Button key={item.id} variant="ghost" size="sm" className="w-full justify-start" onClick={() => perform(session.patch(item.id, { deleted: false }))}>{t("Restore")} {item.title}</Button>)}
        </nav>
      </aside>
      <main id="main" className="flex min-h-0 min-w-0 flex-1 flex-col">
        {doc ? doc.type === "whiteboard"
          ? <WhiteboardDocument key={doc.id} documentId={doc.id} editable context={{ ...context, whiteboardId: doc.id }} user={{ ...user, name: t("You") }} repository={null}
            breadcrumb={breadcrumb} title={title(true)} actions={<Button size="icon-sm" variant="ghost" aria-label={t("Move document to trash")} onClick={() => perform(session.patch(doc.id, { deleted: true }))}><Trash2 /></Button>} />
          : <div className="flex min-h-0 flex-1 flex-col overflow-auto">
            <div className="flex items-center justify-end px-3 py-1">
              <Button size="icon-sm" variant="ghost" aria-label={t("Move document to trash")} onClick={() => perform(session.patch(doc.id, { deleted: true }))}><Trash2 /></Button>
            </div>
            <TextDocument key={doc.id} documentId={doc.id} editable user={{ ...user, name: t("You") }} context={context} page={{ breadcrumb, title: title(false) }} />
          </div>
          : <p className="m-auto text-sm text-graphite">{t("Create a whiteboard or page to get started.")}</p>}
      </main>
    </div>
  </>
}

createRoot(document.getElementById("app")!).render(<Application />)
