import type { Locale } from "@/lib/i18n/locale"

import { MANIFEST_FILE, type ExportLayout } from "./layout"

// The two files at the top of a project's export: README.txt for a person,
// and subcanvas-export.json for a program, which is also how Import files
// knows a zip is one of these (lib/import/collect.ts).

export type LeftOut = { path: string; reason: string }

export const EXPORT_FORMAT = "subcanvas-export"
const FORMAT_DOCS = "https://github.com/subcanvas/subcanvas/blob/main/docs/EXPORTING.md"

type About = {
  project: { id: string; name: string }
  layout: ExportLayout
  origin: string
  exportedAt: Date
  leftOut: LeftOut[]
}

const when = (date: Date) => `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`

export function readmeText({ project, origin, exportedAt, leftOut }: About, browser?: { locale: Locale; url: string; restorable: boolean }) {
  if (browser?.locale === "zh-CN") {
    const date = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Shanghai" }).format(exportedAt)
    return [
      project.name,
      `导出时间：${date}（北京时间）`,
      "",
      "文件说明",
      "  画布图可直接预览，文档可用文本编辑器打开。子画布、文档和附件按项目层级存放。",
      "",
      "换设备继续编辑",
      browser.restorable
        ? "  打开子画布网页版，在「我的项目」点「导入项目」，选中整个压缩包即可。无需先解压，画布、节点、连线、文档和附件会一起恢复。"
        : "  压缩包里可查看已导出的内容。需要恢复成可编辑项目时，请重新导出完整的项目压缩包。",
      "",
      `  网页地址：${browser.url}`,
      "",
    ].join("\n")
  }
  const host = new URL(origin).host
  const lines = [
    project.name,
    "",
    `Exported from ${host} on ${when(exportedAt)}: everything in the project`,
    "that the person exporting it could read, apart from the trash.",
    "",
    "What is where",
    "",
    "  Folders are the project's folders.",
    "  Name.md    A page, as Markdown. It opens with its title.",
    "  Name.svg   A whiteboard, as a picture.",
    "  Name.json  The same whiteboard's contents: every box, arrow and group,",
    "             and what each one holds.",
    "  Name/      What a page or a whiteboard holds: the pages and whiteboards",
    "             inside it, the documents its boxes hold (a box's description",
    "             is a page there), and the pictures and videos it shows.",
    "",
    "Links between documents in this zip point at their files. Anything else",
    `points at its address on ${host}. ${MANIFEST_FILE} lists every folder`,
    "and document with its id. Both JSON formats are described at",
    FORMAT_DOCS,
    "",
    "Bringing it back",
    "",
    ...(browser
      ? browser.restorable
        ? ["On the Projects screen in Subcanvas, choose Restore project ZIP", "and pick the entire ZIP to keep editing the whiteboards and pages.", browser.url]
        : ["This ZIP contains the exported files. Export the full project again", "to restore it for editing."]
      : [
          "In a Subcanvas project, choose Import files and pick this zip. Pages come",
          "back with their pictures, videos and links. Whiteboards do not; the",
          "documents their boxes held come back in a folder named after the",
          "whiteboard.",
        ]),
  ]
  if (leftOut.length)
    lines.push("", "Left out", "", ...leftOut.map(({ path, reason }) => `  ${path}: ${reason}`))
  return `${lines.join("\n")}\n`
}

export function manifestJson({ project, layout, origin, exportedAt, leftOut }: About) {
  return JSON.stringify(
    {
      format: EXPORT_FORMAT,
      version: 1,
      exported_at: exportedAt.toISOString(),
      from: origin,
      project,
      folders: layout.folders,
      documents: layout.documents,
      left_out: leftOut,
    },
    null,
    2
  )
}
