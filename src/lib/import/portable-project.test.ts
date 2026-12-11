import { describe, expect, it } from "vitest"
import { Doc, encodeStateAsUpdate } from "yjs"

import { layoutExport } from "@/lib/export/layout"
import { exportMarkdown, readTextBlocks } from "@/lib/export/markdown"
import { MAX_PORTABLE_STATE, portableState, type PortableRows } from "@/lib/export/portable"
import { readWhiteboard } from "@/lib/export/whiteboard"
import { buildProjectZip, type ExportSource } from "@/lib/export/zip"
import { toBase64 } from "@/lib/sync/encoding"
import { TEXT_FRAGMENT } from "@/lib/sync/text-fragment"
import { serverEditor } from "@/lib/text/server-editor"
import { mediaHref, mediaPath, storedFileFormat } from "@/lib/whiteboard/media"
import { edgesMap, nodesMap, toYMap } from "@/lib/whiteboard/schema"

import { openPortableProject, restoreDocumentState } from "./portable-project"

const origin = "https://original.test"
const org = "11111111-1111-4111-8111-111111111111"
const project = "22222222-2222-4222-8222-222222222222"
const board = "33333333-3333-4333-8333-333333333333"
const child = "44444444-4444-4444-8444-444444444444"
const note = "55555555-5555-4555-8555-555555555555"
const folder = "66666666-6666-4666-8666-666666666666"
const file = "77777777-7777-4777-8777-777777777777"
const oldPdf = mediaPath({ orgId: org, projectId: project, documentId: note }, file, "pdf")
const pdf = "%PDF-1.4\nfixture\n%%EOF\n"

async function archive(fileAvailable = true) {
  const portable: PortableRows = {
    icon: { emoji: "📦" },
    folders: [{ id: folder, name: "空文件夹", parent_folder_id: null, position: 0 }],
    documents: [
      { id: note, title: "报价附件", type: "text", kind: "standard", parent_document_id: child, parent_object_id: null, folder_id: null, position: 0, icon: null },
      { id: child, title: "报价细节", type: "whiteboard", kind: "standard", parent_document_id: board, parent_object_id: "quote", folder_id: null, position: 0, icon: null },
      { id: board, title: "客户下单", type: "whiteboard", kind: "standard", parent_document_id: null, parent_object_id: null, folder_id: null, position: 1, icon: null },
    ],
  }
  const main = new Doc()
  nodesMap(main).set("quote", toYMap({ kind: "plain", x: 32, y: 47, title: "报价", docId: child, docType: "whiteboard" }))
  nodesMap(main).set("order", toYMap({ kind: "plain", x: 300, y: 100, title: "下单" }))
  edgesMap(main).set("next", toYMap({ source: "quote", target: "order", label: "确认", fixedSides: true }))
  const page = new Doc()
  serverEditor.blocksToYXmlFragment([
    { id: "file", type: "file", props: { name: "报价单.pdf", url: mediaHref(oldPdf), backgroundColor: "default", caption: "" }, content: undefined, children: [] },
    { id: "card", type: "documentLink", props: { docId: board }, content: undefined, children: [] },
    { id: "link", type: "paragraph", props: { backgroundColor: "default", textColor: "default", textAlignment: "left" },
      content: [{ type: "link", href: `/work/${project}/d/${child}`, content: [{ type: "text", text: "查看报价流程", styles: {} }] }], children: [] },
  ], page.getXmlFragment(TEXT_FRAGMENT))
  const layout = layoutExport(portable.folders, portable.documents)
  const states = new Map([[board, main], [child, new Doc()], [note, page]])
  const source: ExportSource = {
    project: async () => ({ project: { id: project, name: "客户流程", repository: null }, portable, layout }),
    async *documents(ids) {
      for (const id of ids) {
        const doc = states.get(id)!
        const state = toBase64(encodeStateAsUpdate(doc))
        if (id === note) {
          const text = await exportMarkdown(readTextBlocks(doc), { origin, title: "报价附件", documents: new Map() })
          yield { id, type: "text", title: "报价附件", ...text, state }
        } else {
          yield { id, type: "whiteboard", title: "客户流程", svg: "<svg />", ...readWhiteboard(doc), links: {}, media: [], state }
        }
      }
    },
    sign: async (paths) => new Map(paths.map((path) => [path, fileAvailable ? "blob:quote" : null])),
    download: async () => new Blob([pdf], { type: "application/pdf" }),
  }
  return buildProjectZip({ source, origin })
}

describe("portable projects", () => {
  it("restores editable nested boards, attachment bytes and document references with new IDs", async () => {
    const exported = await archive()
    expect(exported.restorable).toBe(true)
    const restored = await openPortableProject(exported.blob)
    expect(restored.documents.map(({ id }) => id)).toEqual([board, child, note])
    expect(restored.documents[1]).toMatchObject({ parent_document_id: board, parent_object_id: "quote" })
    expect(restored.folders).toMatchObject([{ name: "空文件夹" }])
    expect(restored.media).toHaveLength(1)
    const [media] = restored.media
    expect(media.file).toMatch(/报价单\.pdf$/)
    expect(new TextDecoder().decode(await restored.read(media.file, 1000))).toBe(pdf)

    const documentIds = new Map([[board, crypto.randomUUID()], [child, crypto.randomUUID()], [note, crypto.randomUUID()]])
    const newPdf = mediaPath({ orgId: org, projectId: crypto.randomUUID(), documentId: documentIds.get(note)! }, file, "pdf")
    const links = { documentIds, filePaths: new Map([[oldPdf, newPdf]]), origin, projectHref: "/home/restored" }
    const whiteboard = restoreDocumentState(await restored.read(portableState(board), MAX_PORTABLE_STATE), { type: "whiteboard" }, links)
    expect(readWhiteboard(whiteboard).nodes.find(({ id }) => id === "quote")).toMatchObject({ x: 32, y: 47, docId: documentIds.get(child) })
    expect(readWhiteboard(whiteboard).edges[0]).toMatchObject({ source: "quote", target: "order", fixedSides: true })
    nodesMap(whiteboard).get("quote")!.set("title", "修改后报价")
    expect(readWhiteboard(whiteboard).nodes.find(({ id }) => id === "quote")?.title).toBe("修改后报价")

    const restoredPage = restoreDocumentState(await restored.read(portableState(note), MAX_PORTABLE_STATE), { type: "text" }, links)
    expect(readTextBlocks(restoredPage)).toMatchObject([
      { type: "file", props: { name: "报价单.pdf", url: mediaHref(newPdf) } },
      { type: "documentLink", props: { docId: documentIds.get(board) } },
      { type: "paragraph", content: [{ type: "link", href: `/home/restored/d/${documentIds.get(child)}` }] },
    ])
    expect(storedFileFormat(newPdf)).toMatchObject({ type: "application/pdf" })
  })

  it("keeps the readable export but marks a ZIP with a missing file as incomplete", async () => {
    const exported = await archive(false)
    expect(exported.restorable).toBe(false)
    expect(exported.leftOut.some(({ path }) => path.endsWith("报价单.pdf"))).toBe(true)
    await expect(openPortableProject(exported.blob)).rejects.toThrow("Choose a ZIP exported with project backup data.")
  })
})
