import { Doc, encodeStateAsUpdate } from "yjs"

import type { Locale } from "@/lib/i18n/locale"
import { edgesMap, nodesMap, toYMap } from "@/lib/whiteboard/schema"

import { addProject, type BrowserDocument, type BrowserProject } from "./database"

// A fresh copy of the selected-language example belongs to each visitor.
export async function newSample(locale: Locale) {
  const words = locale === "zh-CN"
    ? { project: "订单处理示例", main: "订单处理流程", child: "报价流程", mainNodes: ["收到询价", "制作报价", "确认收款", "安排发货"], childNodes: ["确认需求", "核算成本", "发送报价单"] }
    : { project: "Customer order example", main: "Order workflow", child: "Quote details", mainNodes: ["Receive inquiry", "Prepare quote", "Confirm payment", "Ship order"], childNodes: ["Confirm requirements", "Calculate cost", "Send quote"] }
  const mainId = crypto.randomUUID()
  const childId = crypto.randomUUID()
  const quoteId = crypto.randomUUID()

  function draw(titles: string[], attach: boolean) {
    const doc = new Doc()
    const ids = titles.map((_, index) => attach && index === 1 ? quoteId : crypto.randomUUID())
    titles.forEach((title, index) => {
      const nested = attach && index === 1
      nodesMap(doc).set(ids[index], toYMap({
        kind: "plain", title, x: 32 + index * 215, y: 120, width: 166, height: 66,
        ...(nested ? { color: "blue", docId: childId, docType: "whiteboard", openMode: "navigate" } : {}),
      }))
      if (index) edgesMap(doc).set(crypto.randomUUID(), toYMap({ source: ids[index - 1], target: ids[index], direction: "forward" }))
    })
    const state = encodeStateAsUpdate(doc)
    doc.destroy()
    return state
  }

  const entry = (id: string, title: string, parent_document_id: string | null, parent_object_id: string | null): BrowserDocument => ({
    id, title, parent_document_id, parent_object_id, type: "whiteboard", kind: "standard", folder_id: null, position: 0, icon: null, deleted: false,
  })
  const project: BrowserProject = {
    id: crypto.randomUUID(), name: words.project, icon: null, folders: [],
    documents: [entry(mainId, words.main, null, null), entry(childId, words.child, mainId, quoteId)],
  }
  await addProject(project, new Map([[mainId, draw(words.mainNodes, true)], [childId, draw(words.childNodes, false)]]), new Map())
  return project
}
