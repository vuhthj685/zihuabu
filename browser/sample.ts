import { Doc, encodeStateAsUpdate } from "yjs"

import type { Locale } from "@/lib/i18n/locale"
import { edgesMap, nodesMap, toYMap } from "@/lib/whiteboard/schema"

import { addProject, type BrowserDocument, type BrowserProject } from "./database"

// A fresh copy of the selected-language example belongs to each visitor.
export type SampleKind = "order" | "breakdown" | "swot"
export async function newSample(locale: Locale, kind: SampleKind = "order") {
  const order = locale === "zh-CN"
    ? { project: "订单处理示例", main: "订单处理流程", child: "报价流程", mainNodes: ["收到询价", "制作报价", "确认收款", "安排发货"], childNodes: ["确认需求", "核算成本", "发送报价单"] }
    : { project: "Customer order example", main: "Order workflow", child: "Quote details", mainNodes: ["Receive inquiry", "Prepare quote", "Confirm payment", "Ship order"], childNodes: ["Confirm requirements", "Calculate cost", "Send quote"] }
  const breakdown = locale === "zh-CN"
    ? { project: "项目拆解模板", main: "项目拆解", child: "方案设计", mainNodes: ["项目目标", "方案设计", "落地执行", "复盘验收"], childNodes: ["明确范围", "画出草稿", "评审定稿"] }
    : { project: "Project breakdown template", main: "Project breakdown", child: "Design plan", mainNodes: ["Project goal", "Design plan", "Implementation", "Review"], childNodes: ["Define scope", "Draft ideas", "Review design"] }
  const swot = locale === "zh-CN"
    ? { project: "优劣势分析模板", main: "优劣势分析", child: "优势分析", mainNodes: ["分析目标", "优势分析", "劣势", "机会", "风险"], childNodes: ["资源", "经验", "优势举例"] }
    : { project: "SWOT template", main: "SWOT analysis", child: "Strengths", mainNodes: ["Analysis goal", "Strengths", "Weaknesses", "Opportunities", "Threats"], childNodes: ["Resources", "Experience", "Examples"] }
  const words = kind === "breakdown" ? breakdown : kind === "swot" ? swot : order
  const mainId = crypto.randomUUID()
  const childId = crypto.randomUUID()
  const quoteId = crypto.randomUUID()

  function draw(titles: string[], attach: boolean) {
    const doc = new Doc()
    const ids = titles.map((_, index) => attach && index === 1 ? quoteId : crypto.randomUUID())
    titles.forEach((title, index) => {
      const nested = attach && index === 1
      const branch = attach && kind !== "order"
      const x = branch && index ? 270 + ((index - 1) % 2) * 220 : 32 + index * 215
      const y = branch && index ? 28 + Math.floor((index - 1) / 2) * 185 : 120
      nodesMap(doc).set(ids[index], toYMap({
        kind: "plain", title, x, y, width: 166, height: 66,
        ...(nested ? { color: "blue", docId: childId, docType: "whiteboard", openMode: "navigate" } : {}),
      }))
      if (index) edgesMap(doc).set(crypto.randomUUID(), toYMap({ source: ids[branch ? 0 : index - 1], target: ids[index], direction: "forward" }))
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
