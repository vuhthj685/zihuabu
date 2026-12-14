"use client"
import { DOMSerializer } from "prosemirror-model"
import { toast } from "sonner"
import { useTranslations } from "@/lib/i18n/client"
import { readNote, noteSchemaPM, noteMetrics } from "@/lib/whiteboard/note-doc"
import type { WbNode } from "@/lib/whiteboard/schema"
import { signedMediaUrl } from "@/lib/whiteboard/media-urls"
import { toBase64 } from "@/lib/sync/encoding"
import { noteSvg } from "@/lib/whiteboard/note-svg"
import { escapeXml, charWidth } from "@/lib/whiteboard/render-svg"

async function images(node: WbNode) {
  const urls = new Map<string, string>()
  for (const file of node.attachments ?? []) {
    if (!/[.](png|jpg|gif|webp|avif)$/i.test(file.path)) continue
    const src = await signedMediaUrl(file.path)
    if (!src) continue
    const blob = await (await fetch(src)).blob()
    if (/^image\/(png|jpeg|gif|webp|avif)$/.test(blob.type))
      urls.set(file.path, "data:" + blob.type + ";base64," + toBase64(new Uint8Array(await blob.arrayBuffer())))
  }
  return urls
}
async function html(node: WbNode) {
  const container = document.createElement("main")
  container.append(DOMSerializer.fromSchema(noteSchemaPM).serializeFragment(readNote(node).content))
  const urls = await images(node)
  container.querySelectorAll<HTMLElement>("[data-file]").forEach((el) => {
    const file = node.attachments?.find((a) => a.name === el.dataset.file)
    if (!file || !urls.has(file.path)) return
    const image = new Image()
    image.src = urls.get(file.path)!
    image.alt = file.name
    el.replaceChildren(image)
  })
  const m = noteMetrics(node, node.width ?? 320, node.height ?? 240)
  Object.assign(container.style, {
    fontFamily: m.font,
    fontSize: m.size + "px",
    lineHeight: String(m.line),
    color: node.strokeHex,
    textAlign: m.align,
    fontWeight: node.note?.bold ? "700" : "400",
    fontStyle: node.note?.italic ? "italic" : "normal",
  })
  return new Blob(
    [
      '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>',
      escapeXml(node.title.split("\n")[0]),
      '</title><style>main{max-width:740px;margin:4em auto;padding:0 1em;white-space:pre-wrap;overflow-wrap:anywhere;counter-reset:item}img{max-width:100%}td{border:1px solid #aaa;padding:.2em .5em}table{width:100%;border-collapse:collapse}p{margin:0 0 .4em}[data-kind=heading]{font-size:1.4em;font-weight:bold}[data-kind=subtitle]{font-size:1.15em;font-weight:bold}[data-kind=quote]{padding-left:1em;border-left:3px solid #aaa}[data-kind=bullet]:before{content:"• "}[data-kind=number]:before{counter-increment:item;content:counter(item) ". "}[data-done=yes]{text-decoration:line-through}</style>',
      container.outerHTML,
    ],
    { type: "text/html" }
  )
}
async function png(node: WbNode) {
  const w = node.width ?? 320,
    h = node.height ?? 240
  const angle = ((node.rotation ?? 0) * Math.PI) / 180
  const a = Math.abs(Math.cos(angle)),
    b = Math.abs(Math.sin(angle))
  const width = Math.ceil(w * a + h * b) + 12,
    height = Math.ceil(h * a + w * b) + 12
  const body = noteSvg(node, w, h, await images(node), escapeXml, charWidth)
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    width +
    '" height="' +
    height +
    '"><g transform="translate(' +
    width / 2 +
    " " +
    height / 2 +
    ") rotate(" +
    (node.rotation ?? 0) +
    ") translate(" +
    -w / 2 +
    " " +
    -h / 2 +
    ')">' +
    body +
    "</g></svg>"
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }))
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const canvas = document.createElement("canvas"),
      scale = Math.min(2, 3800 / Math.max(width, height))
    canvas.width = width * scale
    canvas.height = height * scale
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject())))
  } finally {
    URL.revokeObjectURL(url)
  }
}
export function NoteExport({ node }: { node: WbNode }) {
  const t = useTranslations()
  async function run(key: string) {
    try {
      if (key === "copy") await navigator.clipboard.writeText(node.title)
      else if (key === "image") await navigator.clipboard.write([new ClipboardItem({ "image/png": png(node) })])
      else {
        const blob =
          key === "html"
            ? await html(node)
            : key === "png"
              ? await png(node)
              : new Blob(["\ufeff", node.title], { type: "text/plain;charset=utf-8" })
        const link = document.createElement("a")
        link.href = URL.createObjectURL(blob)
        link.download =
          (node.title
            .split("\n")[0]
            .replace(/[^\p{L}\p{N} _-]/gu, "")
            .slice(0, 42)
            .trim() || t("Sticky note")) +
          "." +
          key
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 10000)
        return
      }
      toast.success(t("Copied"))
    } catch {
      toast.error(t("Could not copy or export"))
    }
  }
  return (
    <>
      {[
        ["copy", "Copy text"],
        ["image", "Copy image"],
        ["png", "Export picture"],
        ["txt", "Export text"],
        ["html", "Export document"],
      ].map(([key, label]) => (
        <button type="button" key={key} onClick={() => void run(key)}>
          {t(label)}
        </button>
      ))}
    </>
  )
}
