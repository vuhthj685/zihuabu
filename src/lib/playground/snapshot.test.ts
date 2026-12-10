import { describe, expect, it } from "vitest"

import { readBlocks } from "@/lib/text/blocks"
import { edgesMap, nodesMap } from "@/lib/whiteboard/schema"

import { courseSeed } from "./example-course"
import { shopSeed } from "./shop-seed"
import { snapshotStore } from "./snapshot"

describe("public examples", () => {
  it.each([shopSeed, courseSeed])("uses the same nested addresses across languages", async (getSeed) => {
    const [english, chinese] = await Promise.all([getSeed(), getSeed(true)])
    expect(english.topDocumentId).toBe(chinese.topDocumentId)
    expect(english.documents.map(({ id, parentId }) => ({ id, parentId })).sort(byId))
      .toEqual(chinese.documents.map(({ id, parentId }) => ({ id, parentId })).sort(byId))
    const store = snapshotStore(chinese)
    for (const { id, title, type } of chinese.documents) {
      const provider = store.openDocument(id, true)
      const { doc } = provider
      expect(title).not.toMatch(/[a-z]/i)
      if (type === "text") {
        for (const block of await readBlocks(doc)) {
          expect(block.markdown.replace(/<[^>]+>/g, "").replace(/\[(?:x| )\]/gi, "")).not.toMatch(/[a-z]/i)
        }
      } else {
        for (const node of nodesMap(doc).values()) {
          expect(String(node.get("title") ?? "")).not.toMatch(/[a-z]/i)
          expect(String(node.get("description") ?? "")).not.toMatch(/[a-z]/i)
          expect(node.has("path")).toBe(false)
        }
        for (const edge of edgesMap(doc).values()) expect(String(edge.get("label") ?? "")).not.toMatch(/[a-z]/i)
      }
      provider.destroy()
    }
  })

  it("opens a snapshot and refuses all editor writes", async () => {
    const seed = await courseSeed(true)
    const store = snapshotStore(seed)
    const provider = store.openDocument(seed.topDocumentId, true)
    expect(provider.loaded).toBe(true)
    expect(await store.readMeta(seed.topDocumentId)).toMatchObject({ title: "心理学入门" })
    expect(await store.rename({ slug: "try", orgId: "playground", projectId: "playground", project: "productivity" }, seed.topDocumentId, "New title"))
      .toEqual({ error: "This example is read-only." })
    expect(await store.readMeta(seed.topDocumentId)).toMatchObject({ title: "心理学入门" })
    provider.destroy()
  })
})

function byId(a: { id: string }, b: { id: string }) { return a.id.localeCompare(b.id) }
