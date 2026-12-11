"use client"

import { useLocale, useTranslations } from "@/lib/i18n/client"
import "@blocknote/shadcn/style.css"
import "katex/dist/katex.min.css"

import { BlockNoteSchema, defaultBlockSpecs, defaultInlineContentSpecs } from "@blocknote/core"
import { filterSuggestionItems, insertOrUpdateBlockForSlashMenu } from "@blocknote/core/extensions"
import { en, zh } from "@blocknote/core/locales"
import { withCollaboration } from "@blocknote/core/yjs"
import {
  getDefaultReactSlashMenuItems,
  SuggestionMenuController,
  useCreateBlockNote,
  type DefaultReactSuggestionItem,
} from "@blocknote/react"
import { BlockNoteView } from "@blocknote/shadcn"
import {
  getMultiColumnSlashMenuItems,
  locales as multiColumnLocales,
  multiColumnDropCursor,
  withMultiColumn,
} from "@blocknote/xl-multi-column"
import { Bookmark, FileText, Link2, ListTree, Lightbulb, Paperclip, Radical, Sigma, Workflow } from "lucide-react"
import { useTheme } from "next-themes"
import { useRouter } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { prosemirrorToYXmlFragment } from "y-prosemirror"

import { importMermaid } from "@/app/[org]/[project]/import-actions"
import { DocumentPicker } from "@/components/document-picker"
import { useProjectAddresses } from "@/components/project-addresses"
import { useShowRefusal } from "@/components/limit-refusal"
import { Button } from "@/components/ui/button"
import type { Locale } from "@/lib/i18n/locale"
import type { LinkedObject } from "@/lib/document-links"
import { useDocumentStore } from "@/lib/documents/store"
import { browserEdition } from "@/lib/edition"
import type { DocProvider } from "@/lib/sync/doc-provider"
import { TEXT_FRAGMENT } from "@/lib/sync/text-fragment"
import { useSyncStatus } from "@/lib/sync/use-document-sync"
import type { DocumentType } from "@/lib/tree"
import { classifyMedia, MEDIA_ACCEPT } from "@/lib/whiteboard/media"

import { createBookmark } from "./blocks/bookmark"
import { createCallout } from "./blocks/callout"
import { createEquation, inlineEquation } from "./blocks/equation"
import { createTableOfContents } from "./blocks/table-of-contents"
import { adopt, resolveFileUrl, uploader, useUploadCleanup } from "./media"
import { SideMenuWithMermaid, type MermaidBlock } from "./mermaid-block-item"
import {
  createDocumentLink,
  TextDocumentContextProvider,
  type TextDocumentContext,
} from "./document-link-block"

// `avatarUrl` is the profile picture others see beside this person's name
// in the document (PresenceAvatars); carets and cursors show the name.
export type EditorUser = { id: string; name: string; color: string; avatarUrl?: string | null }

// The app says picture, not image (REQUIREMENTS.md, glossary), so BlockNote's
// own words for its image block say so too. Search aliases are left alone.
function picturesNotImages<T>(value: T): T {
  if (typeof value === "string") return value.replace(/\bimage\b/g, "picture").replace(/\bImage\b/g, "Picture") as T
  if (Array.isArray(value) || value === null || typeof value !== "object") return value
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, picturesNotImages(inner)])) as T
}

// BlockNote files pictures, videos, audio and files under "Media"; the app
// keeps that word for the whiteboard's Media button, so the page's menu
// names the group for what it holds.
const EMBEDS_GROUP = "Pictures and more"

const chineseEmbeds = "图片和附件"
const chineseBasics = "基础"
const chineseDictionary: typeof zh & { multi_column: typeof multiColumnLocales.zh } = {
  ...zh,
  slash_menu: {
    ...zh.slash_menu,
    numbered_list: { ...zh.slash_menu.numbered_list, title: "编号列表", subtext: "按顺序给各项编号" },
    bullet_list: { ...zh.slash_menu.bullet_list, title: "项目符号列表", subtext: "用圆点列出各项" },
    check_list: { ...zh.slash_menu.check_list, title: "待办清单", subtext: "可以逐项勾选完成" },
    quote: { ...zh.slash_menu.quote, group: chineseBasics },
    divider: { ...zh.slash_menu.divider, subtext: "用横线分隔上下内容", group: chineseBasics },
    table: { ...zh.slash_menu.table, subtext: "插入表格", group: chineseBasics },
    image: { ...zh.slash_menu.image, group: chineseEmbeds },
    video: { ...zh.slash_menu.video, group: chineseEmbeds },
    file: { ...zh.slash_menu.file, title: "附件", subtext: "插入文件附件", group: chineseEmbeds },
  },
  placeholders: { ...zh.placeholders, default: "直接输入正文，或输入「/」插入内容", toggleListItem: "折叠项" },
  file_blocks: { ...zh.file_blocks, add_button_text: { ...zh.file_blocks.add_button_text, file: "添加附件" } },
  toggle_blocks: { ...zh.toggle_blocks, add_block_button: "点击添加子项" },
  side_menu: { ...zh.side_menu, add_block_label: "插入内容" },
  formatting_toolbar: {
    ...zh.formatting_toolbar,
    nest: { ...zh.formatting_toolbar.nest, tooltip: "增加缩进" },
    unnest: { ...zh.formatting_toolbar.unnest, tooltip: "减少缩进" },
    align_justify: { ...zh.formatting_toolbar.align_justify, tooltip: "两端对齐" },
    file_caption: { tooltip: "编辑说明", input_placeholder: "输入说明" },
  },
  file_panel: {
    upload: { ...zh.file_panel.upload, title: "本地文件", upload_error: "添加文件失败，请重试。" },
    embed: { ...zh.file_panel.embed, title: "通过链接添加", url_placeholder: "输入文件链接" },
  },
  multi_column: multiColumnLocales.zh,
}

function dictionary(locale: Locale) {
  if (locale === "zh-CN") return chineseDictionary
  const words = picturesNotImages(en)
  const slashMenu = Object.fromEntries(
    Object.entries(words.slash_menu).map(([key, item]) => [
      key,
      item.group === "Media" ? { ...item, group: EMBEDS_GROUP } : item,
    ])
  ) as typeof words.slash_menu
  return { ...words, slash_menu: slashMenu, multi_column: multiColumnLocales.en }
}

// Audio uploads are not supported. Items carry BlockNote's key at runtime.
const REFUSED_BLOCKS = new Set(["audio"])
function offered(item: DefaultReactSuggestionItem) {
  return !REFUSED_BLOCKS.has((item as { key?: string }).key ?? "")
}

// The slash menu draws a heading wherever the group changes, so items of
// one group must be next to each other: ours join BlockNote's groups at
// their ends, and the groups keep the order they first appear in.
function groupTogether(items: DefaultReactSuggestionItem[]) {
  const order = [...new Set(items.map((item) => item.group))]
  return order.flatMap((group) => items.filter((item) => item.group === group))
}

// The same blocks as the server's editor (lib/text/server-editor.ts): what
// one can write, the other must be able to read.
const schema = withMultiColumn(
  BlockNoteSchema.create({
    blockSpecs: {
      ...defaultBlockSpecs,
      documentLink: createDocumentLink(),
      callout: createCallout(),
      equation: createEquation(),
      bookmark: createBookmark(),
      tableOfContents: createTableOfContents(),
    },
    inlineContentSpecs: { ...defaultInlineContentSpecs, inlineEquation },
  })
)

export default function TextEditor({
  provider,
  user,
  editable,
  context,
  autoFocus = false,
}: {
  provider: DocProvider
  user: EditorUser
  editable: boolean
  context: TextDocumentContext
  autoFocus?: boolean
}) {
  const translate = useTranslations()
  const locale = useLocale()

  const router = useRouter()
  const addresses = useProjectAddresses()
  const showRefusal = useShowRefusal()
  const store = useDocumentStore()
  const { resolvedTheme } = useTheme()
  const [picking, setPicking] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  // Pictures and videos are filed under this document (./media.ts).
  const home = { orgId: context.orgId, projectId: context.projectId, documentId: context.documentId }

  const editor = useCreateBlockNote(
    withCollaboration({
      schema,
      // Without files, a picture or video block takes a link instead.
      uploadFile: store.can.media ? uploader(home, showRefusal, translate) : undefined,
      resolveFileUrl: store.can.media ? resolveFileUrl : undefined,
      dictionary: dictionary(locale),
      dropCursor: multiColumnDropCursor,
      collaboration: {
        provider,
        fragment: provider.doc.getXmlFragment(TEXT_FRAGMENT),
        user: { name: user.name, color: user.color },
        showCursorLabels: "activity",
      },
    }),
    [provider, locale]
  )

  // A new document's first empty paragraph exists only in the editor until
  // something is typed; the shared document starts out with nothing at all.
  // Undoing that first typing then empties the shared document, the editor
  // puts a paragraph back to satisfy its schema, and that counts as a fresh
  // change: it wipes the redo stack, and what was undone can never be
  // redone. So once the document has loaded and is still empty, the
  // paragraph is written into it here, with an origin the undo manager does
  // not track. Undo now stops at "one empty paragraph" and redo survives.
  const { loaded } = useSyncStatus(provider)
  useEffect(() => {
    if (!editable || !loaded) return
    const fragment = provider.doc.getXmlFragment(TEXT_FRAGMENT)
    if (fragment.length > 0) return
    provider.doc.transact(() => {
      prosemirrorToYXmlFragment(editor.prosemirrorState.doc, fragment)
    }, "seed")
  }, [editable, loaded, editor, provider])

  useUploadCleanup(context.documentId, editor)

  // A picture that arrives from another document (pasted, dragged, or put
  // there by an agent) is copied to this one, so that its readers see it.
  const adopting = useRef(new Set<string>())
  useEffect(() => {
    if (!editable || !store.can.media) return
    const here = { orgId: context.orgId, projectId: context.projectId, documentId: context.documentId }
    const check = () =>
      editor.forEachBlock((block) => {
        const url = (block.props as { url?: unknown }).url
        if (typeof url !== "string" || adopting.current.has(`${block.id} ${url}`)) return true
        adopting.current.add(`${block.id} ${url}`)
        void adopt(here, url).then((result) => {
          if (typeof result === "string") {
            if (editor.getBlock(block.id)) editor.updateBlock(block.id, { props: { url: result } } as never)
          } else if (result) toast.error(translate(result.failed))
        })
        return true
      })
    check()
    return editor.onChange(check)
  }, [editable, store, editor, context.orgId, context.projectId, context.documentId, translate])

  useEffect(() => {
    if (!autoFocus || !editable) return
    // BlockNoteView attaches the editor's DOM in its own effect, after this one.
    const timer = setTimeout(() => editor.focus(), 50)
    return () => clearTimeout(timer)
  }, [autoFocus, editable, editor])

  // Keep the index of references in step with the content (R1.7).
  const lastLinks = useRef<string | null>(null)
  useEffect(() => {
    if (!editable) return
    let timer: ReturnType<typeof setTimeout>

    const reconcile = () => {
      const linked: LinkedObject[] = []
      editor.forEachBlock((block) => {
        if (block.type === "documentLink" && block.props.docId)
          linked.push({ objectId: block.id, docId: block.props.docId })
        return true
      })
      const signature = JSON.stringify(linked)
      if (signature === lastLinks.current) return
      lastLinks.current = signature
      void store.reconcileLinks({ orgId: context.orgId, documentId: context.documentId }, linked)
    }
    const schedule = () => {
      clearTimeout(timer)
      timer = setTimeout(reconcile, 1500)
    }

    schedule()
    const unsubscribe = editor.onChange(schedule)
    return () => {
      clearTimeout(timer)
      unsubscribe?.()
    }
  }, [editable, store, editor, context.orgId, context.documentId])

  function insertLink(docId: string) {
    const cursor = editor.getTextCursorPosition().block
    const isEmptyParagraph =
      cursor.type === "paragraph" && Array.isArray(cursor.content) && cursor.content.length === 0
    const block = { type: "documentLink" as const, props: { docId } }
    if (isEmptyParagraph) editor.replaceBlocks([cursor], [block])
    else editor.insertBlocks([block], cursor, "after")
  }

  async function addFiles(files: File[]) {
    const upload = uploader(home, showRefusal, translate)
    for (const file of files) {
      try {
        const format = classifyMedia(file)
        const url = await upload(file)
        const type = "error" in format ? "file" : format.mediaType
        const last = editor.document.at(-1)
        if (last) editor.insertBlocks([{ type, props: { url, name: file.name } }], last, "after")
      } catch { /* The uploader shows the file error. */ }
    }
  }

  // A new document whose home is this one (R1.6).
  async function createInside(type: DocumentType) {
    const result = await store.createInside(
      { orgId: context.orgId, projectId: context.projectId, documentId: context.documentId },
      type
    )
    if ("error" in result) return showRefusal(result)
    insertLink(result.id)
    router.refresh()
  }

  // A Mermaid code block drawn as a whiteboard inside this page. The code
  // stays, and a link to the whiteboard goes under it.
  async function drawMermaid(block: MermaidBlock) {
    const result = await importMermaid(
      { ...addresses.project, orgId: context.orgId, projectId: context.projectId },
      { kind: "document", id: context.documentId },
      block.text
    )
    if ("error" in result) return showRefusal(result)
    if (editor.getBlock(block.id))
      editor.insertBlocks([{ type: "documentLink", props: { docId: result.id! } }], block.id, "after")
    router.refresh()
    toast.success(translate("Drawn as a whiteboard inside this page."), {
      description: result.notes?.length ? translate("Not drawn as written: {0}", result.notes.join(" ")) : undefined,
    })
  }

  // Blocks for what Notion pages hold, so an imported page reads the same
  // here and can be written the same way.
  const blockItems = (): DefaultReactSuggestionItem[] => [
    {
      title: translate("Callout"),
      subtext: translate("A shaded block with an emoji, to make a point stand out"),
      aliases: ["callout", "note", "tip", "warning", "aside", "admonition"],
      group: translate("Basic blocks"),
      icon: <Lightbulb size={18} />,
      onItemClick: () => void insertOrUpdateBlockForSlashMenu(editor, { type: "callout" }),
    },
    {
      title: translate("Equation"),
      subtext: translate("Display maths, written in TeX"),
      aliases: ["equation", "math", "maths", "latex", "tex", "formula", "katex"],
      group: translate("Advanced"),
      icon: <Sigma size={18} />,
      onItemClick: () => void insertOrUpdateBlockForSlashMenu(editor, { type: "equation" }),
    },
    {
      title: translate("Inline equation"),
      subtext: translate("Maths inside a line of text"),
      aliases: ["inline math", "inline equation", "latex", "tex"],
      group: translate("Advanced"),
      icon: <Radical size={18} />,
      onItemClick: () => editor.insertInlineContent([{ type: "inlineEquation", props: { latex: "" } }, " "]),
    },
    {
      title: translate("Bookmark"),
      subtext: translate("A link shown as a card"),
      aliases: ["bookmark", "link", "url", "web", "embed"],
      group: translate(EMBEDS_GROUP),
      icon: <Bookmark size={18} />,
      onItemClick: () => void insertOrUpdateBlockForSlashMenu(editor, { type: "bookmark" }),
    },
    {
      title: translate("Table of contents"),
      subtext: translate("The document's headings, kept current"),
      aliases: ["toc", "table of contents", "outline", "contents"],
      group: translate("Others"),
      icon: <ListTree size={18} />,
      onItemClick: () => void insertOrUpdateBlockForSlashMenu(editor, { type: "tableOfContents" }),
    },
  ]

  const documentItems = (): DefaultReactSuggestionItem[] => [
    {
      title: translate("Page"),
      subtext: translate("Create a page inside this one"),
      aliases: ["page", "text", "document", "doc", "nested", "subpage"],
      group: translate("Documents"),
      icon: <FileText size={18} />,
      onItemClick: () => void createInside("text"),
    },
    {
      title: translate("Whiteboard"),
      subtext: translate("Create a whiteboard inside this one"),
      aliases: ["diagram", "canvas", "board", "flow"],
      group: translate("Documents"),
      icon: <Workflow size={18} />,
      onItemClick: () => void createInside("whiteboard"),
    },
    ...(store.can.linkExisting
      ? [
          {
            title: translate("Link to document"),
            subtext: translate("Link a document that lives elsewhere"),
            aliases: ["reference", "embed", "mention"],
            group: translate("Documents"),
            icon: <Link2 size={18} />,
            onItemClick: () => setPicking(true),
          },
        ]
      : []),
  ]

  return (
    <TextDocumentContextProvider value={context}>
      {browserEdition && editable && store.can.media && (
        <div className="mb-2 px-5 md:px-13">
          <Button size="sm" variant="outline" onClick={() => fileInput.current?.click()}><Paperclip />{translate("Add attachments")}</Button>
          <input ref={fileInput} type="file" hidden multiple accept={`${MEDIA_ACCEPT},.pdf,.docx,.xlsx`} onChange={(event) => {
            const input = event.currentTarget
            void addFiles(Array.from(input.files ?? [])).finally(() => { input.value = "" })
          }} />
        </div>
      )}
      <BlockNoteView
        editor={editor}
        editable={editable}
        theme={resolvedTheme === "dark" ? "dark" : "light"}
        slashMenu={false}
        sideMenu={false}
      >
        <SideMenuWithMermaid
          onDraw={editable && store.can.mermaidDocuments ? (block) => void drawMermaid(block) : undefined}
        />
        <SuggestionMenuController
          triggerCharacter="/"
          getItems={async (query) =>
            filterSuggestionItems(
              groupTogether([
                ...getDefaultReactSlashMenuItems(editor).filter(offered),
                ...blockItems(),
                ...getMultiColumnSlashMenuItems(editor),
                ...documentItems(),
              ]),
              query
            )
          }
        />
      </BlockNoteView>
      {store.can.linkExisting && (
        <DocumentPicker
          open={picking}
          onOpenChange={setPicking}
          projectId={context.projectId}
          excludeId={context.documentId}
          onPick={(document) => insertLink(document.id)}
        />
      )}
    </TextDocumentContextProvider>
  )
}
