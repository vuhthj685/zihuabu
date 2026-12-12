import { composeScene, loadExpanded } from "@/lib/whiteboard/scene"
import { strToU8, zipSync } from "fflate"
import { applyUpdate, Doc } from "yjs"

import { safeName } from "@/lib/export/layout"
import { readWhiteboard } from "@/lib/export/whiteboard"
import type { Locale } from "@/lib/i18n/locale"
import { fromBase64, toBase64 } from "@/lib/sync/encoding"
import { visibleInLayers } from "@/lib/whiteboard/layers"
import { boundaryIdentity } from "@/lib/whiteboard/nested"
import { renderWhiteboardSvg } from "@/lib/whiteboard/render-svg"

import { get, type BrowserProject } from "./database"
import { imageDataForCanvas } from "./image-data"
import { downloadFile, projectZip } from "./project-files"
import { visibleDocuments } from "./workspace"

type Format = "svg" | "png" | "pdf" | "markdown" | "mermaid" | "json"
export type ExportOptions = { format: Format; all: boolean; editable: boolean; theme: "light" | "dark"; transparent: boolean; grid: boolean; copy: boolean }
const PROJECT_KEY = "zihuabu.project"
const MARKER = "zihuabu-backup-1"
const MAX_BACKUP = 360_000_000
const decoder = new TextDecoder()

function backupJSON(backup: string) { return JSON.stringify({ format: MARKER, compression: "zip", project: backup }) }

function pngChunk(id: string, value: Uint8Array) {
  const bytes = new Uint8Array(value.length + 12)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, value.length)
  bytes.set(strToU8(id), 4)
  bytes.set(value, 8)
  let crc = 0xffffffff
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let value = i
    for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    table[i] = value
  }
  for (let i = 4; i < bytes.length - 4; i++) crc = table[(crc ^ bytes[i]) & 255] ^ (crc >>> 8)
  view.setUint32(bytes.length - 4, ~crc)
  return bytes
}

function pngBackup(data: ArrayBuffer) {
  const view = new DataView(data)
  const bytes = new Uint8Array(data)
  for (let at = 8; at + 12 <= bytes.length;) {
    const length = view.getUint32(at)
    if (length > bytes.length - at - 12) break
    if (decoder.decode(bytes.subarray(at + 4, at + 8)) === "tEXt") {
      const value = bytes.subarray(at + 8, at + 8 + length)
      const end = value.indexOf(0)
      if (end > 0 && decoder.decode(value.subarray(0, end)) === PROJECT_KEY) return decoder.decode(value.subarray(end + 1))
    }
    at += length + 12
  }
  return ""
}

export async function backupFile(file: File) {
  const type = file.name.split(".").at(-1)?.toLowerCase()
  if (type === "zip") return file
  if (file.size > MAX_BACKUP) throw new Error("This project backup is too large.")
  let backup: unknown
  if (type === "png") backup = pngBackup(await file.arrayBuffer())
  else if (type === "svg") backup = (await file.text()).match(/<metadata id="zihuabu-project">([A-Za-z0-9+/=]+)<\/metadata>/)?.[1]
  else if (type === "json") {
    const value = JSON.parse(await file.text())
    if (value?.format === MARKER) backup = value.project
  }
  if (typeof backup !== "string" || !backup.length || backup.length > MAX_BACKUP)
    throw new Error("This file does not contain an editable project.")
  return new Blob([Uint8Array.from(fromBase64(backup))], { type: "application/zip" })
}

async function raster(svg: string, format: "image/png" | "image/jpeg") {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }))
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const scale = Math.min(2, 3200 / Math.max(img.width, img.height))
    const canvas = document.createElement("canvas")
    canvas.width = Math.max(1, Math.round(img.width * scale))
    canvas.height = Math.max(1, Math.round(img.height * scale))
    const context = canvas.getContext("2d")!
    if (format === "image/jpeg") { context.fillStyle = "#fff"; context.fillRect(0, 0, canvas.width, canvas.height) }
    context.drawImage(img, 0, 0, canvas.width, canvas.height)
    const file = await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("The image could not be exported.")), format, 0.92))
    return { file, width: canvas.width, height: canvas.height }
  } finally { URL.revokeObjectURL(url) }
}

function pdf(images: { bytes: Uint8Array<ArrayBuffer>; width: number; height: number }[]) {
  const contents: BlobPart[] = []
  const positions: number[] = [0]
  let length = 0
  const add = (value: string | Uint8Array<ArrayBuffer>) => {
    const bytes = typeof value === "string" ? strToU8(value) : value
    contents.push(bytes)
    length += bytes.length
  }
  function object(id: number, body: string, bytes?: Uint8Array<ArrayBuffer>) {
    positions[id] = length
    add(`${id} 0 obj\n${body}\n`)
    if (bytes) { add("stream\n"); add(bytes); add("\nendstream\n") }
    add("endobj\n")
  }
  add("%PDF-1.4\n")
  object(1, "<< /Type /Catalog /Pages 2 0 R >>")
  object(2, `<< /Type /Pages /Count ${images.length} /Kids [${images.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] >>`)
  for (const [i, image] of images.entries()) {
    const id = 3 + i * 3
    const scale = Math.min(1, 1100 / Math.max(image.width, image.height))
    const width = Math.ceil(image.width * scale), height = Math.ceil(image.height * scale)
    object(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /Im ${id + 1} 0 R >> >> /Contents ${id + 2} 0 R >>`)
    object(id + 1, `<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.bytes.length} >>`, image.bytes)
    const data = strToU8(`q ${width} 0 0 ${height} 0 0 cm /Im Do Q`)
    object(id + 2, `<< /Length ${data.length} >>`, data)
  }
  const xref = length
  add(`xref\n0 ${positions.length}\n0000000000 65535 f \n`)
  for (const start of positions.slice(1)) add(`${String(start).padStart(10, "0")} 00000 n \n`)
  add(`trailer\n<< /Size ${positions.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
  return new Blob(contents, { type: "application/pdf" })
}

export async function exportFormat(project: BrowserProject, id: string, locale: Locale, options: ExportOptions) {
  const boards = new Map<string, { title: string; parent: string | null; item: ReturnType<typeof readWhiteboard> }>()
  const rows = visibleDocuments(project)
  if (options.format === "json") {
    const zipped = await projectZip(project, locale)
    const raw = new Uint8Array(await zipped.blob.arrayBuffer())
    if (raw.length > MAX_BACKUP * .7) throw new Error("This project backup is too large.")
    const json = backupJSON(toBase64(raw))
    return { blob: new Blob([json], { type: "application/json" }), text: json, name: zipped.fileName.replace(/\.zip$/, ".json") }
  }
  for (const row of rows.filter((row) => row.type === "whiteboard" && (options.all || row.id === id))) {
    const stored = new Doc()
    try {
      const state = await get<Uint8Array>("states", row.id)
      if (state) applyUpdate(stored, state)
      boards.set(row.id, { title: row.title, parent: row.parent_document_id, item: readWhiteboard(stored) })
    } finally { stored.destroy() }
  }
  const title = options.all ? project.name : boards.get(id)?.title ?? project.name
  const file = safeName(title, "Canvas")
  const boardOrder: string[] = []
  const detected = new Set<string>()
  function order(root: string) {
    if (detected.has(root)) return
    detected.add(root); boardOrder.push(root)
    for (const [id, row] of boards) if (row.parent === root) order(id)
  }
  for (const [key, row] of boards) if (!row.parent || !boards.has(row.parent)) order(key)
  for (const key of boards.keys()) order(key)
  if (!boardOrder.length) throw new Error("Choose a canvas to export.")
  if (options.format === "markdown" || options.format === "mermaid") {
    const names = new Map<string, string>()
    let n = 0
    const symbol = (key: string) => {
      const previous = names.get(key)
      if (previous) return previous
      const next = `N${++n}`
      names.set(key, next)
      return next
    }
    const esc = (text: string) => text.replace(/["\r\n]/g, " ").replace(/&/g, "&amp;").replace(/[<>]/g, "")
    const lines = [options.format === "markdown" ? `# ${title}` : "flowchart LR"]
    function write(key: string, depth: number) {
      const row = boards.get(key)!
      const { nodes, edges } = visibleInLayers(row.item.nodes, row.item.edges, row.item.layers ?? [])
      const byId = new Map(nodes.map((node) => [node.id, node]))
      const localized = nodes.filter((node) => !boundaryIdentity(node.id) && !node.ink)
      if (options.format === "markdown") {
        lines.push("", `${"#".repeat(Math.min(6, depth + 2))} ${row.title}`, "")
        for (const node of localized) lines.push(`- ${node.title || "…" }${node.description ? ` — ${node.description}` : ""}`)
        for (const edge of edges) if (byId.has(edge.source) && byId.has(edge.target))
          lines.push(`- ${byId.get(edge.source)?.title} → ${byId.get(edge.target)?.title}${edge.label ? ` (${edge.label})` : ""}`)
      } else {
        lines.push(`  subgraph ${symbol(key)}["${esc(row.title)}"]`)
        const set = new Set(localized.map(({ id }) => id))
        for (const node of localized) lines.push(`    ${symbol(key + "/" + node.id)}["${esc(node.title)}"]`)
        for (const edge of edges) if (set.has(edge.source) && set.has(edge.target)) {
          const a = symbol(key + "/" + edge.source), b = symbol(key + "/" + edge.target)
          const arrow = edge.direction === "both" ? "<-->" : edge.direction === "reverse" ? "<--" : edge.direction === "none" ? "---" : "-->"
          lines.push(`    ${a} ${arrow}${edge.label ? `|"${esc(edge.label).replace(/\|/g, "")}"|` : ""} ${b}`)
        }
      }
      for (const child of boardOrder.filter((candidate) => boards.get(candidate)?.parent === key)) write(child, depth + 1)
      if (options.format === "mermaid") lines.push("  end")
    }
    for (const key of boardOrder.filter((candidate) => !boards.has(boards.get(candidate)?.parent ?? ""))) write(key, 0)
    const text = lines.join("\n") + "\n"
    return { blob: new Blob([text], { type: "text/plain;charset=utf-8" }), text, name: file + (options.format === "mermaid" ? ".mmd" : ".md") }
  }
  let backup = ""
  if (options.editable && options.format !== "pdf") {
    const archive = await projectZip(project, locale)
    if (archive.blob.size > MAX_BACKUP * .7) throw new Error("This project backup is too large.")
    backup = toBase64(new Uint8Array(await archive.blob.arrayBuffer()))
  }
  const pictures: Record<string, Uint8Array> = {}
  const pages: { bytes: Uint8Array<ArrayBuffer>; width: number; height: number }[] = []
  for (const [index, key] of boardOrder.entries()) {
    const { item:source, title } = boards.get(key)!
    const children = await loadExpanded(key,source,async id => {
      if (boards.has(id)) return boards.get(id)!.item
      if (!rows.some(row=>row.id===id && row.type==="whiteboard")) return null
      const doc = new Doc()
      try {
        const state=await get<Uint8Array>("states",id)
        if (state) applyUpdate(doc,state)
        return readWhiteboard(doc)
      } finally { doc.destroy() }
    })
    const item = composeScene(key,source,children)
    const mediaUrls = await imageDataForCanvas(visibleInLayers(item.nodes, item.edges, []).nodes)
    let svg = renderWhiteboardSvg({ ...item, title, host: "", theme: options.theme, mediaUrls,
      transparent: options.transparent, grid: options.grid, emptyMessage: locale === "zh-CN" ? "空白画布" : "Empty whiteboard" })
    const name = options.all ? `${String(index + 1).padStart(3, "0")}-${safeName(title, "Canvas")}` : file
    if (options.format === "svg") {
      if (backup) svg = svg.replace("</svg>", `<metadata id="zihuabu-project">${backup}</metadata></svg>`)
      pictures[`${name}.svg`] = strToU8(svg)
    } else {
      const image = await raster(svg, options.format === "pdf" ? "image/jpeg" : "image/png")
      const bytes = new Uint8Array(await image.file.arrayBuffer())
      if (options.format === "pdf") pages.push({ bytes, width: image.width, height: image.height })
      else if (backup) {
        const chunk = pngChunk("tEXt", strToU8(`${PROJECT_KEY}\0${backup}`))
        const data = new Uint8Array(bytes.length + chunk.length)
        const end = bytes.length - 12
        data.set(bytes.subarray(0, end))
        data.set(chunk, end)
        data.set(bytes.subarray(end), end + chunk.length)
        pictures[`${name}.png`] = data
      } else pictures[`${name}.png`] = bytes
    }
  }
  if (options.format === "pdf") return { blob: pdf(pages), name: file + ".pdf" }
  if (options.all) return { blob: new Blob([Uint8Array.from(zipSync(pictures))], { type: "application/zip" }), name: file + ".zip" }
  return { blob: new Blob([Uint8Array.from(Object.values(pictures)[0])], { type: options.format === "svg" ? "image/svg+xml" : "image/png" }), name: Object.keys(pictures)[0] }
}

type Picker = (options: { suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<FileSystemFileHandle>
type FileTarget = { id: string; handle: FileSystemFileHandle; pending: Promise<void> }
let fileTarget: FileTarget | null = null
export async function saveProjectFile(project: BrowserProject, id: string, locale: Locale, asNew: boolean, choose: boolean) {
  const picker = (window as Window & { showSaveFilePicker?: Picker }).showSaveFilePicker
  if (choose && picker && (asNew || fileTarget?.id !== project.id)) {
    const handle = await picker({ suggestedName: safeName(project.name, "Project") + ".json", types: [{ description: "JSON", accept: { "application/json": [".json"] } }] })
    fileTarget = { id: project.id, handle, pending: Promise.resolve() }
  }
  const target = fileTarget?.id === project.id ? fileTarget : null
  if (!choose && !target) return false
  async function snapshot() {
    const latest = await get<BrowserProject>("projects", project.id)
    if (!latest) throw new Error("This project is no longer available.")
    return exportFormat(latest, id, locale, { format: "json", all: true, editable: true, theme: "light", transparent: false, grid: false, copy: false })
  }
  if (target) {
    const write = target.pending.catch(() => {}).then(async () => {
      const output = await snapshot()
      const writer = await target.handle.createWritable()
      try { await writer.write(output.blob); await writer.close() }
      catch (error) { await writer.abort().catch(() => {}); throw error }
    })
    target.pending = write
    await write
  } else {
    const output = await snapshot()
    downloadFile(output.blob, output.name)
  }
  return true
}
