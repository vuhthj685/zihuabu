import { inflateSync, strFromU8 } from "fflate"
import { Doc, encodeStateAsUpdate } from "yjs"

import { listZip,readZipEntry } from "@/lib/import/zip"
import type { Layer } from "@/lib/whiteboard/layers"
import { drawDiagram } from "@/lib/mermaid/draw"
import { parseMermaid } from "@/lib/mermaid/parse"
import { fromBase64 } from "@/lib/sync/encoding"
import { attachmentFormat, mediaPath, mediaTypeOf, storedFileFormat } from "@/lib/whiteboard/media"
import { portId, type PortSide } from "@/lib/whiteboard/nested"
import { canvasOptions, edgesMap, nodesMap, toYMap, type WbEdge, type WbNode } from "@/lib/whiteboard/schema"

import { addProject, orgId, type BrowserDocument, type BrowserProject } from "./database"

type Scene = { layers?:Map<string|null,Layer[]>; nodes: WbNode[]; edges: WbEdge[]; warnings: number; images: Map<string, Blob>; aliases: Map<string, string> }
type Position = { x: number; y: number; width: number; height: number }

function blank(): Scene { return { nodes: [], edges: [], warnings: 0, images: new Map(), aliases: new Map() } }
function box(id: string, title: string, position: Position, fields: Partial<WbNode> = {}): WbNode {
  return {
    id, title, ...position, kind: "plain", parentId: null, description: "", color: "default",
    docId: null, docType: null, openMode: "panel", path: null, codeUrl: null, shape: "rectangle", icon: null, emoji: null,
    mediaPath: null, mediaType: null, mediaWidth: null, mediaHeight: null, alt: "", linkUrl: null, linkSite: "", ...fields,
  }
}
function line(source: string, target: string, label = "", fields: Partial<WbEdge> = {}): WbEdge {
  return {
    id: crypto.randomUUID(), source, target, label, sourceHandle: null, targetHandle: null, fixedSides: false,
    shape: "spline", stroke: "solid", direction: "forward", color: "default", icon: null, emoji: null,
    codeUrl: null, docId: null, docType: null, openMode: "panel", ...fields,
  }
}

type ImportedPosition = Partial<Position>
function rect(value?: ImportedPosition): Position {
  const number = (n: number | undefined, fallback = 0) => Number.isFinite(n) ? n! : fallback
  return { x: number(value?.x), y: number(value?.y), width: Math.max(30, number(value?.width, 160)), height: Math.max(28, number(value?.height, 64)) }
}

function imageData(url: string | undefined) {
  const match = url?.match(/^data:(image\/(?:png|jpeg|gif|webp|avif));base64,([A-Za-z0-9+/=]+)$/)
  return match && match[2].length <= 14_000_000
    ? new Blob([Uint8Array.from(fromBase64(match[2]))], { type: match[1] }) : null
}

type Excali = ImportedPosition & {
  id: string; type: string; isDeleted?: boolean; frameId?: string | null; containerId?: string | null;
  text?: string; name?: string; angle?: number; fileId?: string; points?: number[][];
  startBinding?: { elementId: string } | null; endBinding?: { elementId: string } | null;
  strokeStyle?: string; startArrowhead?: string | null; endArrowhead?: string | null;
}
function excalidraw(text: string) {
  const data = JSON.parse(text) as { elements?: Excali[]; files?: Record<string, { dataURL?: string }> }
  if (!Array.isArray(data.elements) || data.elements.length > 12000) throw new Error("This Excalidraw file could not be read.")
  const scene = blank()
  const elements = data.elements.filter((item) => item && !item.isDeleted && typeof item.id === "string")
  const ids = new Map(elements.map(({ id }) => [id, crypto.randomUUID()]))
  const originals = new Map(elements.map((item) => [item.id, item]))
  const labels = new Map(elements.flatMap((item): [string, string][] => item.type === "text" && item.containerId ? [[item.containerId, item.text ?? ""]] : []))
  const supported = new Set(["rectangle", "ellipse", "diamond", "text", "frame", "magicframe", "image", "freedraw"])
  for (const item of elements) {
    if (item.type === "arrow" || item.type === "line" || (item.type === "text" && item.containerId && originals.has(item.containerId))) continue
    if (!supported.has(item.type)) { scene.warnings++; continue }
    const position = rect(item)
    const parent = item.frameId ? originals.get(item.frameId) : undefined
    if (parent) { position.x -= parent.x ?? 0; position.y -= parent.y ?? 0 }
    const mode = item.type === "frame" || item.type === "magicframe" ? "group" : item.type === "text" ? "text" : item.type === "image" ? "media" : "plain"
    const node = box(ids.get(item.id)!, labels.get(item.id) ?? item.text ?? item.name ?? "", position, {
      kind: mode,
      parentId: parent ? ids.get(parent.id)! : null,
      shape: item.type === "ellipse" ? "ellipse" : item.type === "diamond" ? "diamond" : "rectangle",
      ...(Number.isFinite(item.angle) && item.angle ? { rotation: item.angle * 180 / Math.PI } : {}),
    })
    if (item.type === "freedraw") {
      const ink = item.points?.slice(0, 6000).flatMap((point) => point.length >= 2 && point.slice(0, 2).every(Number.isFinite) ? point.slice(0, 2) : [])
      if (ink && ink.length >= 4) { node.ink = ink; node.penWidth = 3 }
    }
    if (item.type === "image") {
      const file = imageData(item.fileId ? data.files?.[item.fileId]?.dataURL : undefined)
      if (file) scene.images.set(node.id, file)
      else { scene.warnings++; node.kind = "plain" }
    }
    scene.nodes.push(node)
  }
  const existing = new Set(scene.nodes.map(({ id }) => id))
  for (const item of elements) {
    if (item.type !== "arrow" && item.type !== "line") continue
    const points = item.points?.filter((p) => p.length >= 2 && p.slice(0, 2).every(Number.isFinite)) ?? []
    const scope = item.frameId && originals.get(item.frameId)
    function endpoint(binding: { elementId: string } | null | undefined, point: number[] | undefined) {
      const id = binding && ids.get(binding.elementId)
      if (id && existing.has(id)) return id
      if (!point) return null
      const x = (item.x ?? 0) + point[0] - (scope ? scope.x ?? 0 : 0)
      const y = (item.y ?? 0) + point[1] - (scope ? scope.y ?? 0 : 0)
      const pin = box(crypto.randomUUID(), "", { x, y, width: 28, height: 28 }, {
        shape: "ellipse", parentId: scope ? ids.get(scope.id) ?? null : null,
      })
      scene.nodes.push(pin)
      return pin.id
    }
    const from = endpoint(item.startBinding, points.at(0))
    const to = endpoint(item.endBinding, points.at(-1))
    if (!from || !to) { scene.warnings++; continue }
    scene.edges.push(line(from, to, labels.get(item.id), {
      direction: item.startArrowhead ? item.endArrowhead ? "both" : "reverse" : item.endArrowhead ? "forward" : "none",
      stroke: item.strokeStyle === "dashed" ? "dashed" : item.strokeStyle === "dotted" ? "dotted" : "solid",
      shape: "straight", points: points.slice(1, 65).slice(0, -1).map(([x, y]) => ({ x: x + (item.x ?? 0), y: y + (item.y ?? 0) })),
    }))
  }
  return scene
}

function parseXml(text: string) {
  const xml = new DOMParser().parseFromString(text, "application/xml")
  if (xml.querySelector("parsererror")) throw new Error("This draw.io file could not be read.")
  return xml
}
function drawio(text: string) {
  const xml = parseXml(text)
  const documents = [...xml.querySelectorAll("mxfile > diagram")]
  const diagrams = documents.length ? documents.map((page) => {
    let model = page.querySelector("mxGraphModel")
    if (!model) {
      const raw = page.textContent?.trim() ?? ""
      model = raw.startsWith("<") ? parseXml(raw).documentElement
        : parseXml(decodeURIComponent(strFromU8(inflateSync(fromBase64(raw))))).documentElement
    }
    return { model, name: page.getAttribute("name") ?? "", page: page.getAttribute("id") ?? "" }
  }) : [{ model: xml.querySelector("mxGraphModel"), name: "", page: "" }]
  const multi = diagrams.length > 1
  const scene = blank()
  const pageIds = new Map(diagrams.map(({ page }) => [page, crypto.randomUUID()]))
  const plain = (value: string) => new DOMParser().parseFromString(value, "text/html").body.textContent ?? ""
  diagrams.forEach(({ model, name, page }, index) => {
    if (!model) throw new Error("This draw.io file could not be read.")
    const root = pageIds.get(page)!
    if (multi) scene.nodes.push(box(root, name, { x: index % 4 * 260, y: Math.floor(index / 4) * 140, width: 192, height: 80 }, { kind: "group" }))
    const cells = [...model.querySelectorAll("mxCell")]
    if (cells.length > 12000) throw new Error("This draw.io file is too large to import.")
    const idOf = (cell: Element) => cell.getAttribute("id") ?? cell.parentElement?.getAttribute("id") ?? ""
    const vertices = cells.filter((cell) => cell.getAttribute("vertex") === "1")
    const ids = new Map(vertices.map((cell) => [idOf(cell), crypto.randomUUID()]))
    const groups = new Set(vertices.filter((cell) => /(^|;)(swimlane|group|container=1|shape=swimlane)(;|$)/.test(cell.getAttribute("style") ?? "") ||
      vertices.some((candidate) => candidate.getAttribute("parent") === idOf(cell))).map(idOf))
    for (const cell of vertices) {
      const id = idOf(cell)
      const style = cell.getAttribute("style") ?? ""
      const geo = cell.querySelector("mxGeometry")
      const value = cell.getAttribute("value") ?? cell.parentElement?.getAttribute("label") ?? ""
      const holder = ids.get(cell.getAttribute("parent") ?? "") ?? (multi ? root : null)
      const position = rect({ x: Number(geo?.getAttribute("x")), y: Number(geo?.getAttribute("y")), width: Number(geo?.getAttribute("width")) || 160, height: Number(geo?.getAttribute("height")) || 64 })
      const title = plain(value.replace(/<br\s*\/?\s*>/gi, "\n"))
      const node = box(ids.get(id)!, title, position, {
        parentId: holder, kind: groups.has(id) ? "group" : /(^|;)text(;|$)/.test(style) ? "text" : "plain",
        shape: /(^|;)ellipse(;|$)/.test(style) ? "ellipse" : /(^|;)rhombus(;|$)/.test(style) ? "diamond" : "rectangle",
      })
      const link = cell.getAttribute("link") ?? cell.parentElement?.getAttribute("link") ?? ""
      const linked = pageIds.get(link.match(/^data:page\/id,([^;]+)/)?.[1] ?? "")
      if (linked && multi) scene.aliases.set(node.id, linked)
      if (/shape=mxgraph\.|gradientColor=|shadow=1/.test(style)) scene.warnings++
      scene.nodes.push(node)
    }
    for (const cell of cells.filter((cell) => cell.getAttribute("edge") === "1")) {
      const source = ids.get(cell.getAttribute("source") ?? "")
      const target = ids.get(cell.getAttribute("target") ?? "")
      if (!source || !target) { scene.warnings++; continue }
      const style = cell.getAttribute("style") ?? ""
      const points = [...cell.querySelectorAll("Array[as=points] > mxPoint")].slice(0, 64)
        .map((point) => ({ x: Number(point.getAttribute("x")), y: Number(point.getAttribute("y")) }))
      scene.edges.push(line(source, target, plain(cell.getAttribute("value") ?? ""), {
        shape: /edgeStyle=orthogonal/.test(style) ? "step" : "straight",
        stroke: /dashed=1/.test(style) ? "dashed" : "solid", points,
        direction: /startArrow=(?!none)[^;]+/.test(style) ? /endArrow=none/.test(style) ? "reverse" : "both" : /endArrow=none/.test(style) ? "none" : "forward",
      }))
    }
  })
  return scene
}


type DrillNode = {
  id: string
  label?: string
  type?: string
  x?: number
  y?: number
  w?: number
  h?: number
  portOf?: string
  notes?: string
  childDiagramId?: string
  expanded?: object
  layerId?: string
  fontSize?: number
  rotation?: number
  presentSkip?: boolean
  src?: string
  points?: { x: number; y: number }[]
}
type DrillEdge = {
  id?: string
  from: { nodeId: string }
  to: { nodeId: string }
  label?: string
  arrowType?: string
  edgeStyle?: string
  lineStyle?: string
  layerId?: string
  waypoints?: { x: number; y: number }[]
}
type DrillSheet = { nodes: DrillNode[]; edges: DrillEdge[]; layers?: { id: string; name?: string; title?: string; hidden?: boolean }[] }
const invalidDiagram = "The imported diagram has an invalid group structure."
const plainText = (value: unknown) => (typeof value === "string" ? value.slice(0, 16000) : "")
export function drillFlow(text: string) {
  const data = JSON.parse(text) as { rootDiagramId: string; diagrams: Record<string, DrillSheet> }
  const scene = blank()
  scene.layers = new Map()
  const parents = new Map<string, string | null>()
  const reading = new Set<string>()
  function read(key: string, parentId: string | null, depth: number, ports = new Map<string, string>()) {
    if (depth > 128 || parents.has(key) || typeof key !== "string" || !Object.hasOwn(data.diagrams, key)) throw Error(invalidDiagram)
    const sheet = data.diagrams[key]
    if (
      !Array.isArray(sheet.nodes) ||
      !Array.isArray(sheet.edges) ||
      scene.nodes.length + sheet.nodes.length > 12000 ||
      scene.edges.length + sheet.edges.length > 24000
    )
      throw Error(invalidDiagram)
    parents.set(key, parentId)
    reading.add(key)
    const ids = new Map<string, string>()
    const layers = new Map<string, string>()
    scene.layers!.set(
      parentId,
      (sheet.layers ?? []).map((row) => {
        const id = crypto.randomUUID()
        layers.set(row.id, id)
        return { id, title: plainText(row.name ?? row.title), hidden: !!row.hidden }
      })
    )
    const ends = new Map<string, Map<string, string>>()
    for (const [i, n] of sheet.nodes.entries()) {
      if (typeof n.id !== "string" || !n.id || ids.has(n.id)) throw Error(invalidDiagram)
      const boundary = n.portOf && ports.get(n.portOf)
      if (n.portOf && !boundary) scene.warnings++
      const id = boundary || (n.type === "pin" ? "pin:" : "") + crypto.randomUUID()
      ids.set(n.id, id)
      const nested = n.childDiagramId
      const image = n.type === "image" && typeof n.src === "string" ? imageData(n.src) : null
      if (image) scene.images.set(id, image)
      if ((n.type === "image" && !image) || !["rect", "circle", "text", "image", "diamond", "draw", "pin", undefined].includes(n.type))
        scene.warnings++
      const position = rect({ x: n.x ?? (i % 5) * 220, y: n.y ?? Math.floor(i / 5) * 120, width: n.w, height: n.h })
      if (n.type === "pin") position.width = position.height = 16
      scene.nodes.push(
        box(id, plainText(n.label), position, {
          kind: nested ? "group" : image ? "media" : n.type === "text" ? "text" : "plain",
          parentId,
          shape: n.type === "circle" || n.type === "pin" ? "ellipse" : n.type === "diamond" ? "diamond" : "rectangle",
          layer: layers.get(n.layerId ?? ""),
          description: plainText(n.notes),
          skipInPresentation: !!n.presentSkip,
          rotation: Number.isFinite(n.rotation) ? n.rotation : 0,
          fontSize: Number.isFinite(n.fontSize) ? n.fontSize : undefined,
          ...(nested && n.expanded ? { expanded: true, expandedWidth: position.width, expandedHeight: position.height } : {}),
          ...(n.type === "draw" && Array.isArray(n.points) ? { ink: n.points.slice(0, 6000).flatMap((p) => [p.x, p.y]) } : {}),
        })
      )
    }
    for (const e of sheet.edges) {
      const a = ids.get(e.from.nodeId),
        b = ids.get(e.to.nodeId)
      if (!a || !b) {
        scene.warnings++
        continue
      }
      const edge = line(a, b, plainText(e.label), {
        layer: layers.get(e.layerId ?? ""),
        direction: e.arrowType === "bidirectional" ? "both" : e.arrowType === "undirected" ? "none" : "forward",
        stroke: e.lineStyle === "dashed" || e.lineStyle === "dotted" ? e.lineStyle : "solid",
        shape: e.edgeStyle === "straight" ? "straight" : e.edgeStyle === "orthogonal" ? "step" : "spline",
        points: Array.isArray(e.waypoints)
          ? e.waypoints.slice(0, 500).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
          : undefined,
      })
      scene.edges.push(edge)
      if (e.id)
        for (const id of [a, b]) {
          if (!ends.has(id)) ends.set(id, new Map())
          ends.get(id)!.set(e.id, portId(edge.id, id === a ? "out" : "in"))
        }
    }
    for (const n of sheet.nodes)
      if (n.childDiagramId) {
        const id = ids.get(n.id)!
        if (reading.has(n.childDiagramId)) throw Error(invalidDiagram)
        const owner = parents.get(n.childDiagramId)
        if (owner) {
          scene.aliases.set(id, owner)
          scene.nodes.find((item) => item.id === id)!.kind = "plain"
        } else read(n.childDiagramId, id, depth + 1, ends.get(id))
      }
    reading.delete(key)
  }
  read(data.rootDiagramId, null, 0)
  if (Object.keys(data.diagrams).length !== parents.size) scene.warnings++
  return scene
}

type Topic = {
  title?: string
  children?: { attached?: Topic[]; detached?: Topic[] }
  notes?: { plain?: { content?: string } }
  image?: unknown
}
export async function readXmindFile(file: Blob) {
  const entry = (await listZip(file)).find((e) => e.name === "content.json")
  if (!entry) throw Error("Only modern mind map files with a JSON sheet are supported.")
  const content = await readZipEntry(file, entry, 16000000)
  if (!content) throw Error(invalidDiagram)
  return new TextDecoder().decode(content)
}
export function xmind(text: string) {
  const sheets = JSON.parse(text) as { rootTopic: Topic; title?: string; relationships?: unknown[] }[]
  if (!Array.isArray(sheets) || sheets.length > 256) throw Error(invalidDiagram)
  const scene = blank()
  for (const [i, sheet] of sheets.entries()) {
    const parentId = sheets.length > 1 ? crypto.randomUUID() : null
    if (parentId)
      scene.nodes.push(box(parentId, plainText(sheet.title), rect({ x: (i % 4) * 240, y: Math.floor(i / 4) * 120 }), { kind: "group" }))
    let row = 0
    function visit(topic: Topic, level: number, source?: string): number {
      if (!topic || level > 128 || scene.nodes.length >= 12000) throw Error(invalidDiagram)
      const id = crypto.randomUUID()
      const n = box(id, plainText(topic.title), rect({ x: level * 252, width: 192 }), {
        parentId,
        topic:source??"@",layout:"right",
        description: plainText(topic.notes?.plain?.content),
      })
      scene.nodes.push(n)
      if (topic.image) scene.warnings++
      if (source) scene.edges.push(line(source, id,"",{direction:"none"}))
      const children = [...(topic.children?.attached ?? []), ...(topic.children?.detached ?? [])]
      const positions = children.map((c) => visit(c, level + 1, id))
      n.y = positions.length ? (positions[0] + positions.at(-1)!) / 2 : row++ * 108
      return n.y
    }
    if (sheet.relationships?.length) scene.warnings += sheet.relationships.length
    visit(sheet.rootTopic, 0)
  }
  return scene
}
export type DiagramKind = "mermaid" | "excalidraw" | "drawio" | "drillflow" | "xmind"
export async function importDiagram(text: string, type: DiagramKind, name: string) {
  let scene: Scene
  if (type==="drillflow") scene=drillFlow(text)
  else if (type==="xmind") scene=xmind(text)
  else if (type === "excalidraw") scene = excalidraw(text)
  else if (type === "drawio") scene = drawio(text)
  else {
    const result = parseMermaid(text)
    if (!result.ok) throw new Error("This Mermaid diagram could not be read.")
    const drawn = drawDiagram(result.diagram)
    scene = { ...blank(), ...drawn, warnings: result.diagram.notes.length }
  }
  if (!scene.nodes.length) throw new Error("No editable shapes were found.")
  const projectId = crypto.randomUUID()
  const id = crypto.randomUUID()
  const root: BrowserDocument = { id, title: name, type: "whiteboard", kind: "standard", folder_id: null, parent_document_id: null,
    parent_object_id: null, position: 0, icon: null, deleted: false }
  const byId = new Map(scene.nodes.map((node) => [node.id, node]))
  const documentIds = new Map(scene.nodes.filter(({ kind }) => kind === "group").map((node) => [node.id, crypto.randomUUID()]))
  const docs = new Map<string | null, Doc>([[null, new Doc()]])
  // Restrict a damaged external group's circular references before writing any data.
  const chain = (id: string) => {
    const path: string[] = [], seen = new Set([id])
    for (let key = byId.get(id)?.parentId; key; key = byId.get(key)?.parentId) {
      if (seen.has(key) || !documentIds.has(key)) throw new Error("The imported diagram has an invalid group structure.")
      path.unshift(key); seen.add(key)
    }
    return path
  }
  const rows = [root]
  const files = new Map<string, { bytes: ArrayBuffer; type: string }>()
  try {
    for (const [key, documentId] of documentIds) {
      const group = byId.get(key)!
      const parent = chain(key).at(-1)
      docs.set(key, new Doc())
      rows.push({ ...root, id: documentId, title: group.title, parent_document_id: parent ? documentIds.get(parent)! : id,
        parent_object_id: key, position: rows.length })
    }
    for (const node of scene.nodes) {
      const scope = chain(node.id).at(-1) ?? null
      const child = documentIds.get(scene.aliases.get(node.id) ?? node.id)
      const fields: Partial<WbNode> = { ...node, parentId: null, ...(child ? {
        kind: "plain", docId: child, docType: "whiteboard", openMode: "navigate",
        ...(node.kind === "group" ? { width: Math.min(node.width ?? 180, 240), height: 66 } : {}),
      } : {}) }
      const image = scene.images.get(node.id)
      if (image) {
        const extension = image.type === "image/jpeg" ? "jpg" : image.type.split("/").at(-1)!
        const home = { orgId, projectId, documentId: scope ? documentIds.get(scope)! : id }
        const path = mediaPath(home, crypto.randomUUID(), extension)
        const format = storedFileFormat(path)
        if (format && image.size <= format.limit && !attachmentFormat(path)) {
          fields.mediaPath = path
          fields.mediaType = mediaTypeOf(path)
          files.set(path, { bytes: await image.arrayBuffer(), type: image.type })
        } else { fields.kind = "plain"; scene.warnings++ }
      }
      nodesMap(docs.get(scope)!).set(node.id, toYMap(fields))
    }
    for (const edge of scene.edges) {
      if (!byId.has(edge.source) || !byId.has(edge.target)) { scene.warnings++; continue }
      const a = chain(edge.source), b = chain(edge.target)
      let level = 0
      while (level < a.length && level < b.length && a[level] === b[level]) level++
      const scope = a[level - 1] ?? null
      const source = a[level] ?? edge.source, target = b[level] ?? edge.target
      const crossing = source !== edge.source || target !== edge.target
      edgesMap(docs.get(scope)!).set(edge.id, toYMap({ ...edge, source, target, ...(type==="xmind"?{branch:true}:{}), ...(crossing ? { points: null } : {}) }))
      function wires(scopes: string[], end: string, outgoing: boolean) {
        let parentEdgeId = edge.id
        for (let at = level; at < scopes.length; at++) {
          const doc = docs.get(scopes[at])!
          const inner = scopes[at + 1] ?? end
          const reverse = edge.direction === "reverse"
          const side: PortSide = outgoing !== reverse ? "out" : "in"
          const port = portId(parentEdgeId, side)
          nodesMap(doc).set(port, toYMap(box(port, byId.get(outgoing ? edge.target : edge.source)!.title, {
            x: side === "in" ? -154 : 500, y: 0, width: 124, height: 26,
          })))
          const wire = line(outgoing ? inner : port, outgoing ? port : inner, "", { color: edge.color, direction: edge.direction, stroke: edge.stroke })
          edgesMap(doc).set(wire.id, toYMap(wire))
          parentEdgeId = wire.id
        }
      }
      wires(a, edge.source, true)
      wires(b, edge.target, false)
    }
    const project: BrowserProject = { id: projectId, name, icon: null, folders: [], documents: rows }
    const states = new Map<string, Uint8Array>()
    for (const [scope, doc] of docs) {
      if (scene.layers?.has(scope)) canvasOptions(doc).set("layers",scene.layers.get(scope))
      if (scene.warnings) canvasOptions(doc).set("importWarnings", scene.warnings)
      states.set(scope ? documentIds.get(scope)! : id, encodeStateAsUpdate(doc))
    }
    await addProject(project, states, files)
    return { project, warnings: scene.warnings }
  } finally { for (const doc of docs.values()) doc.destroy() }
}
