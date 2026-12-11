import { toBase64 } from "@/lib/sync/encoding"
import { attachmentFormat } from "@/lib/whiteboard/media"
import type { WbNode } from "@/lib/whiteboard/schema"

import { readFile } from "./database"

export async function imageDataForCanvas(nodes: WbNode[]) {
  const urls = new Map<string, string>()
  for (const node of nodes) {
    if (!node.mediaPath || node.mediaType !== "image" || attachmentFormat(node.mediaPath) || urls.has(node.mediaPath)) continue
    const file = await readFile(node.mediaPath)
    if (file) urls.set(node.mediaPath, `data:${file.type};base64,${toBase64(new Uint8Array(await file.arrayBuffer()))}`)
  }
  return urls
}
