import { DEFAULT_SIZE, type WbNode } from "./schema"
import { nodeContentArea, type Box } from "./shapes"
import { textWidth, wrap } from "./wrap-text"
import { MAX_NODE_SIDE } from "./limits"

export const NODE_LINE_HEIGHT = 1.375

export function canvasNodeSize(node: WbNode) {
  const size = { width: node.width ?? DEFAULT_SIZE[node.kind].width, height: node.height ?? DEFAULT_SIZE[node.kind].height }
  if (node.kind !== "plain" || node.note || node.ink || node.id.split("/").some(id => id.startsWith("pin:") || id.startsWith("canvas-port:"))) return size
  const base: Box = { x: 0, y: 0, width: size.width ?? 160, height: size.height ?? 64 }
  const box = { ...base }
  const font = node.fontSize ?? 13
  const block = node.block
  if (node.shape === "rectangle" && !block && !node.path && !node.title.includes("\n") &&
      base.height >= font * NODE_LINE_HEIGHT + 18 && textWidth(node.title, font) <= base.width - 30) return size

  // Keep the dimensions the user chose as a floor. Changing the outline
  // must leave room for a text caret and the content controls inside.
  const wantedWidth = block ? Math.min(255, Math.max(156, base.width - 26)) : 0
  const blockRoom = block ? Math.min(315, Math.max(52, base.height - 44)) : 0
  for (let i = 0; i < 5; i++) {
    const area = nodeContentArea(node.shape, box)
    if (wantedWidth > area.width) box.width = Math.min(MAX_NODE_SIDE, Math.ceil(box.width * wantedWidth / area.width))
    const lines = wrap(node.title || " ", Math.max(12, area.width - (block ? 10 : 4)), block ? 12 : font)
    const textRoom = Math.ceil(lines.length * (block ? 16.5 : font * NODE_LINE_HEIGHT)) + (node.path ? 19 : 0)
    const bodyLines = block?.text ? wrap(block.text, Math.max(16, area.width - 20), 12).length : 0
    const bodyRoom = block?.kind === "highlight" || block?.kind === "task"
      ? Math.max(blockRoom, Math.min(260, bodyLines * 17 + (block.kind === "task" ? 44 : 12)))
      : blockRoom
    const minRoom = textRoom + (block ? bodyRoom + 12 : 0)
    if (minRoom <= area.height && wantedWidth <= area.width) break
    if (minRoom > area.height) {
      // Some shapes have fixed padding. Use the height ratio of the inside
      // for others, and avoid repeatedly adding fixed padding at tiny sizes.
      const ratio = Math.max(.35, area.height / box.height)
      box.height = Math.min(MAX_NODE_SIDE, Math.ceil(box.height + (minRoom - area.height) / ratio))
    }
  }
  return { width: box.width, height: box.height }
}
