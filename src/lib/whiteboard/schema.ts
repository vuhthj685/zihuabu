import * as Y from "yjs"
import { noteSchema, type Note } from "./sticky"
import { readExtras, type Block } from "./content"
import { browserEdition } from "@/lib/edition"

import { parseCodeUrl } from "./code-link"
import { COLOR_KEYS, iconName, singleEmoji, type ColorKey } from "./marks"
import { attachmentFormat, mediaTypeOf, parseMediaPath, type MediaType } from "./media"
import { NODE_SHAPES, type NodeShape } from "./shapes"

// The shape of a whiteboard inside its Y.Doc. See docs/ARCHITECTURE.md,
// section 3. Every object is a Y.Map of flat scalar fields, so two people
// changing different properties of the same object merge cleanly.

export type NodeKind = "plain" | "text" | "group" | "media" | "link"
export type EdgeShape = "spline" | "step" | "straight"
export type EdgeStroke = "solid" | "dotted" | "dashed" | "double"
export const ENDS = ["triangle","open","dot","diamond","bar"] as const
export type EndStyle = typeof ENDS[number]
export type EdgeDirection = "none" | "forward" | "reverse" | "both"
// How a page an object holds opens (R4.8): beside the whiteboard in the side
// panel, in a pop-up over it, or as a page of its own.
export const OPEN_MODES = ["panel", "modal", "navigate"] as const
export type OpenMode = (typeof OPEN_MODES)[number]
export type DocType = "text" | "whiteboard"

export type WbNode = {
  id: string
  kind: NodeKind
  richText?: string
  note?: Note
  fillHex?: string
  fillOpacity?: number
  strokeHex?: string
  x: number
  y: number
  width: number | null
  height: number | null
  parentId: string | null
  summary?:string
  boundary?:boolean
  topic?:string
  folded?:boolean
  skipped?:boolean
  concealed?:boolean
  layout?:string
  tags?:string[]
  block?:Block
  expanded?: boolean
  expandedWidth?: number
  expandedHeight?: number
  layer?: string
  rotation?: number
  freeResize?: boolean
  compactPreview?: boolean
  ink?: number[]
  penWidth?: number
  fontFamily?: "sans-serif" | "serif" | "monospace"
  fontSize?: number
  textAlign?: "left" | "center" | "right"
  textStyle?: "normal" | "bold" | "italic"
  skipInPresentation?: boolean
  title: string
  attachments?: {name:string;path:string}[]
  description: string
  color: ColorKey
  docId: string | null
  // Kept beside docId so the canvas knows how to open it without a lookup.
  // A document never changes type.
  docType: DocType | null
  openMode: OpenMode
  // The repository folder this node stands for, when it came from an import
  // ("services/payments"). It is the node's identity there: the title can be
  // changed freely and the node still follows the folder.
  path: string | null
  // A code link (code-link.ts): the https address of the code this node
  // stands for. A node with a `path` in an imported project links to that
  // folder without one.
  codeUrl: string | null
  // The outline of a plain node. Text and groups have one look.
  shape: NodeShape
  // A Lucide icon name and an emoji, each shown as a badge on the corner.
  // Either, both or neither.
  icon: string | null
  emoji: string | null
  // A media node: the picture or video it shows, as the name of a file in
  // Storage (media.ts). The title is its caption. Whether it is a picture or
  // a video is read off the file's extension, so the two cannot disagree.
  mediaPath: string | null
  mediaType: MediaType | null
  // The file's own size in pixels, which a resize never changes.
  mediaWidth: number | null
  mediaHeight: number | null
  // What a picture shows, for someone who cannot see it.
  alt: string
  // A link node: the web page it is a card for (lib/links). Its title and
  // description are the page's, read when the card was made and editable
  // after; its picture is a mediaPath like a media node's; `linkSite` is
  // the site's name ("YouTube · Fireship").
  linkUrl: string | null
  linkSite: string
}

export type WbEdge = {
  branch?:boolean
  id: string
  source: string
  target: string
  sourceHandle: string | null
  targetHandle: string | null
  // An arrow leaves and enters by the sides of its nodes that face each
  // other, worked out again wherever the nodes are (sides.ts), so it never
  // loops back across one. Only an arrow whose sides were chosen to go
  // around something (a Mermaid diagram's back edges) keeps the handles
  // above; for the rest they are only where it was first drawn.
  fixedSides: boolean
  layer?: string
  points?: { x: number; y: number }[]
  arrowSize?: number
  startStyle?: EndStyle
  endStyle?: EndStyle
  lineWidth?: number
  strokeHex?: string
  lineOpacity?: number
  shape: EdgeShape
  stroke: EdgeStroke
  direction: EdgeDirection
  color: ColorKey
  label: string
  // Shown in the label, before the words.
  icon: string | null
  emoji: string | null
  // A code link (code-link.ts), as a node has.
  codeUrl: string | null
  docId: string | null
  // Kept beside docId so the canvas knows how to open it without a lookup.
  // A document never changes type.
  docType: DocType | null
  openMode: OpenMode
}

// Colors, icon names and emoji are checked in marks.ts, which a page can load
// without this file's sync library.
export { COLOR_KEYS, colorKey, iconName, singleEmoji, type ColorKey } from "./marks"

export { COLORS } from "./colors"

export const DEFAULT_SIZE: Record<NodeKind, { width: number | null; height: number | null }> = {
  plain: { width: 160, height: 64 },
  text: { width: 240, height: null },
  group: { width: 360, height: 240 },
  // Only a fallback: a media node is created at its file's proportions.
  media: { width: 320, height: 240 },
  // A card with a picture; one without is LINK_PLAIN_HEIGHT tall.
  link: { width: 320, height: 268 },
}

export const LINK_PLAIN_HEIGHT = 92

// How tall a link card's picture is drawn: 16:9 across the card, leaving
// room under it for the title and the site.
export const linkPictureHeight = (node: Pick<WbNode, "mediaPath">, width: number, height: number) =>
  node.mediaPath ? Math.max(0, Math.min(width * (9 / 16), height - 64)) : 0

const MAX_LINK_URL = 2000

// A link node's address: a web page, and nothing a click could run.
export function parseLinkUrl(value: unknown) {
  if (typeof value !== "string" || value.length > MAX_LINK_URL) return null
  try {
    const url = new URL(value)
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null
  } catch {
    return null
  }
}

// Transactions made by this client's UI carry this origin, which is what
// the undo manager tracks. Remote changes are never undone locally.
export const LOCAL_ORIGIN = "whiteboard-local"

export function nodesMap(doc: Y.Doc) {
  return doc.getMap<Y.Map<unknown>>("nodes")
}

export function canvasOptions(doc: Y.Doc) {
  return doc.getMap<unknown>("canvas-options")
}

export function edgesMap(doc: Y.Doc) {
  return doc.getMap<Y.Map<unknown>>("edges")
}

function pick<T>(map: Y.Map<unknown>, key: string, allowed: readonly T[], fallback: T): T {
  const value = map.get(key) as T
  return allowed.includes(value) ? value : fallback
}

const text = (map: Y.Map<unknown>, key: string) => {
  const value = map.get(key)
  return typeof value === "string" ? value : ""
}
const textOrNull = (map: Y.Map<unknown>, key: string) => {
  const value = map.get(key)
  return typeof value === "string" && value ? value : null
}
const number = (map: Y.Map<unknown>, key: string, fallback: number) => {
  const value = map.get(key)
  return typeof value === "number" && Number.isFinite(value) ? value : fallback
}
const numberOrNull = (map: Y.Map<unknown>, key: string) => {
  const value = map.get(key)
  return typeof value === "number" && Number.isFinite(value) ? value : null
}


export function validHex(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)
}

function readColor(map: Y.Map<unknown>, key: "fillHex" | "strokeHex") {
  const value = map.get(key)
  return validHex(value) ? { [key]: value } : {}
}

// Reads are defensive: the document is shared, so another client (or a
// future version) may have written something unexpected.
export function readNode(id: string, map: Y.Map<unknown>): WbNode {
  const ink: unknown = map.get("ink")
  const linkedFiles = map.get("attachments")
  const attachments=browserEdition && Array.isArray(linkedFiles) ? linkedFiles.slice(0,100).flatMap(item=>{
    const path=parseMediaPath(item?.path)
    return path && typeof item.name==="string" ? [{name:item.name.slice(0,255),path}] : []
  }) : []
  const storedPath = parseMediaPath(map.get("mediaPath"))
  const mediaPath = storedPath && (browserEdition || !attachmentFormat(storedPath)) ? storedPath : null
  return {
    id,
    kind: pick(map, "kind", ["plain", "text", "group", "media", "link"] as const, "plain"),
    x: number(map, "x", 0),
    y: number(map, "y", 0),
    width: numberOrNull(map, "width"),
    height: numberOrNull(map, "height"),
    parentId: textOrNull(map, "parentId"),
    ...(map.has("note") && text(map,"richText") ? { richText:text(map,"richText") }:{}),
    ...(map.has("note") ? { note: noteSchema.safeParse(map.get("note")).data } : {}),
    ...(browserEdition ? readExtras(key=>map.get(key)) : {}),
    ...(numberOrNull(map, "expandedWidth") ? { expandedWidth: Math.min(16000, number(map,"expandedWidth",320)) } : {}),
    ...(numberOrNull(map, "expandedHeight") ? { expandedHeight: Math.min(16000, number(map,"expandedHeight",168)) } : {}),
    ...(map.get("expanded") === true ? { expanded: true } : {}),
    ...(typeof map.get("layer") === "string" ? { layer: text(map, "layer") } : {}),
    ...(map.get("freeResize") === true ? { freeResize: true } : {}),
    ...(map.get("compactPreview") === true ? { compactPreview: true } : {}),
    ...(numberOrNull(map, "rotation") !== null ? { rotation: number(map, "rotation", 0) % 360 } : {}),
    ...(Array.isArray(ink) && ink.length >= 4 && ink.length <= 12000 && ink.length % 2 === 0 && ink.every(Number.isFinite)
      ? { ink, penWidth: Math.max(1, Math.min(24, number(map, "penWidth", 3))) } : {}),
    ...(textOrNull(map, "fontFamily") ? { fontFamily: pick(map, "fontFamily", ["sans-serif","serif","monospace"] as const, "sans-serif") } : {}),
    ...(numberOrNull(map, "fontSize") !== null ? { fontSize: Math.max(8, Math.min(64, number(map, "fontSize", 14))) } : {}),
    ...(textOrNull(map, "textAlign") ? { textAlign: pick(map, "textAlign", ["left", "center", "right"] as const, "left") } : {}),
    ...(textOrNull(map, "textStyle") ? { textStyle: pick(map, "textStyle", ["normal", "bold", "italic"] as const, "normal") } : {}),
    ...(map.get("skipInPresentation") === true ? { skipInPresentation: true } : {}),
    title: text(map, "title"),
    ...(attachments.length? {attachments}:{}),
    description: text(map, "description"),
    ...readColor(map, "strokeHex"),
    ...readColor(map, "fillHex"),
    ...(map.has("fillOpacity") ? { fillOpacity: Math.min(1, Math.max(0, number(map, "fillOpacity", 1))) } : {}),
    color: pick(map, "color", COLOR_KEYS, "default"),
    docId: textOrNull(map, "docId"),
    docType: textOrNull(map, "docId")
      ? pick(map, "docType", ["text", "whiteboard"] as const, "text")
      : null,
    openMode: pick(map, "openMode", OPEN_MODES, "panel"),
    path: textOrNull(map, "path"),
    codeUrl: parseCodeUrl(map.get("codeUrl")),
    shape: pick(map, "shape", NODE_SHAPES, "rectangle"),
    icon: iconName(map.get("icon")),
    emoji: singleEmoji(map.get("emoji")),
    mediaPath,
    mediaType: mediaPath ? mediaTypeOf(mediaPath) : null,
    mediaWidth: numberOrNull(map, "mediaWidth"),
    mediaHeight: numberOrNull(map, "mediaHeight"),
    alt: text(map, "alt"),
    linkUrl: parseLinkUrl(map.get("linkUrl")),
    linkSite: text(map, "linkSite"),
  }
}

// A media node as it is first made: the file it shows and the size it takes,
// and the defaults for everything else.
export function newMediaNode(
  fields: Pick<WbNode, "id" | "x" | "y" | "width" | "height" | "mediaWidth" | "mediaHeight"> & { mediaPath: string }
): WbNode {
  return {
    kind: "media",
    parentId: null,
    title: "",
    description: "",
    color: "default",
    docId: null,
    docType: null,
    openMode: "panel",
    path: null,
    codeUrl: null,
    shape: "rectangle",
    icon: null,
    emoji: null,
    mediaType: mediaTypeOf(fields.mediaPath),
    alt: "",
    linkUrl: null,
    linkSite: "",
    ...fields,
  }
}

export function readEdge(id: string, map: Y.Map<unknown>): WbEdge {
  const points = map.get("points")
  return {
    id,
    ...(map.get("branch") === true ? {branch:true}:{}),
    source: text(map, "source"),
    target: text(map, "target"),
    sourceHandle: textOrNull(map, "sourceHandle"),
    targetHandle: textOrNull(map, "targetHandle"),
    fixedSides: map.get("fixedSides") === true,
    ...(typeof map.get("layer") === "string" ? { layer: text(map, "layer") } : {}),
    ...(Array.isArray(points) && points.length <= 64 && points.every((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y)) ? { points } : {}),
    ...(numberOrNull(map, "arrowSize") !== null ? { arrowSize: Math.max(8, Math.min(28, number(map, "arrowSize", 14))) } : {}),
    shape: pick(map, "shape", ["spline", "step", "straight"] as const, "spline"),
    stroke: pick(map, "stroke", ["solid", "dotted", "dashed", "double"] as const, "solid"),
    ...(map.has("startStyle") ? {startStyle:pick(map,"startStyle",ENDS,"triangle")} : {}),
    ...(map.has("endStyle") ? {endStyle:pick(map,"endStyle",ENDS,"triangle")} : {}),
    ...(map.has("lineWidth") ? {lineWidth: Math.min(6,Math.max(1,number(map,"lineWidth",1.5)))} : {}),
    ...readColor(map, "strokeHex"),
    ...(map.has("lineOpacity") ? {lineOpacity: Math.min(1,Math.max(.15,number(map,"lineOpacity",1)))} : {}),
    direction: pick(map, "direction", ["none", "forward", "reverse", "both"] as const, "forward"),
    color: pick(map, "color", COLOR_KEYS, "default"),
    label: text(map, "label"),
    icon: iconName(map.get("icon")),
    emoji: singleEmoji(map.get("emoji")),
    codeUrl: parseCodeUrl(map.get("codeUrl")),
    docId: textOrNull(map, "docId"),
    docType: textOrNull(map, "docId")
      ? pick(map, "docType", ["text", "whiteboard"] as const, "text")
      : null,
    openMode: pick(map, "openMode", OPEN_MODES, "panel"),
  }
}

export function toYMap(fields: Record<string, unknown>) {
  const map = new Y.Map<unknown>()
  for (const [key, value] of Object.entries(fields))
    if (value !== null && value !== undefined) map.set(key, value)
  return map
}

// Writes only what changed. Null removes the key.
export function patchYMap(map: Y.Map<unknown>, patch: Record<string, unknown>) {
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || value === undefined) {
      if (map.has(key)) map.delete(key)
    } else if (map.get(key) !== value) map.set(key, value)
  }
}
