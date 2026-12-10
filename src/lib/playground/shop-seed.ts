import "server-only"

import * as Y from "yjs"

import { drawRepository } from "@/lib/github/import-repository"
import { createMemoryProvider } from "@/lib/github/memory-provider"
import { EXAMPLE_FILES, EXAMPLE_REPOSITORY } from "@/lib/playground/example-repository"
import type { PlaygroundSeed } from "@/lib/playground/seed"
import { CHINESE_SHOP } from "@/lib/playground/example-repository.zh"
import { uuidV5 } from "@/lib/whiteboard/description-document"
import { nodesMap } from "@/lib/whiteboard/schema"
import { toBase64 } from "@/lib/sync/encoding"

// The playground's starting project: the example repository, drawn by the
// import as any repository is. Made once when the app is built, and the same
// for every visitor; each keeps their own copy in their browser from then on.
export async function shopSeed(chinese = false): Promise<PlaygroundSeed> {
  const drawn = await drawRepository(createMemoryProvider(EXAMPLE_REPOSITORY, chinese ? CHINESE_SHOP : EXAMPLE_FILES), EXAMPLE_REPOSITORY, {
    orgId: "playground",
    projectId: "playground",
    userId: "playground",
  }, (key) => uuidV5("310b9014-1c04-477f-9f56-99e91829ae41", key))
  const seed: PlaygroundSeed = {
    topDocumentId: drawn.topDocumentId,
    documents: drawn.rows.map((row) => ({
      id: row.id!,
      type: row.type,
      kind: row.kind ?? "standard",
      title: chinese && row.title === "README" ? "说明文档" : row.title ?? (chinese ? "未命名" : "Untitled"),
      parentId: row.parent_document_id ?? null,
      parentObjectId: row.parent_object_id ?? null,
    })),
    contents: Object.fromEntries(
      drawn.contents.map(({ documentId, change }) => {
        const doc = new Y.Doc()
        change(doc)
        // Repository paths are useful on imported projects, but are English demo labels here.
        if (chinese) {
          for (const node of nodesMap(doc).values()) {
            node.delete("path")
            if (node.get("title") === "README") node.set("title", "说明文档")
          }
        }
        return [documentId, toBase64(Y.encodeStateAsUpdate(doc))]
      })
    ),
  }
  return seed
}
