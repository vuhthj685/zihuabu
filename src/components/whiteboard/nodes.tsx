"use client"

import { ChevronDown } from "lucide-react"
import { useTranslations } from "@/lib/i18n/client"
import { Handle, NodeResizer, Position, useNodeConnections, useNodeId, useStore, useUpdateNodeInternals, type NodeProps } from "@xyflow/react"
import { Code, Download, ExternalLink, FileText, Globe, ImageIcon, ImageOff, Play, Video, Workflow } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import { youtubeId } from "@/lib/links/page"
import { codeLinkOf, codeLinkText } from "@/lib/whiteboard/code-link"
import { iconLabel, iconNode } from "@/lib/whiteboard/icons"
import { paperInk } from "@/lib/whiteboard/colors"
import { Sticky } from "./sticky"
import { maxNote } from "@/lib/whiteboard/sticky"
import { MAX_NODE_SIDE, MIN_NODE_SIZE } from "@/lib/whiteboard/limits"
import { attachmentFormat } from "@/lib/whiteboard/media"
import { useMediaUrl } from "@/lib/whiteboard/media-urls"
import { COLORS, DEFAULT_SIZE, linkPictureHeight, type DocType, type WbNode } from "@/lib/whiteboard/schema"
import { linesThatFit, shapeGeometry, type Point, type Side } from "@/lib/whiteboard/shapes"
import type { FlowNode, Upload } from "@/lib/whiteboard/use-whiteboard"
import { cn } from "@/lib/utils"

import { useWhiteboardActions, type NameEnd } from "./actions-context"
import { ContentBlock } from "./content-block"
import { WhiteboardIcon } from "./icon"

// One handle per side. The canvas runs in loose connection mode, so every
// handle can start or end an edge. `anchors` moves each handle onto the
// outline of a shape whose sides are not the sides of its box; an edge ends
// where its handle is.
function Handles({ visible, anchors }: { visible: boolean; anchors?: Record<Side, Point> }) {
  const id = useNodeId()
  const connected = useNodeConnections()
  const occupied = new Set(connected.map(c => c.source === id ? c.sourceHandle : c.targetHandle))
  return (
    <>
      {(["top", "right", "bottom", "left"] as const).map((side) => (
        <Handle
          key={side}
          data-occupied={occupied.has(side)?"":undefined}
          id={side}
          type="source"
          position={Position[(side[0].toUpperCase() + side.slice(1)) as keyof typeof Position]}
          style={
            anchors && {
              left: anchors[side].x,
              top: anchors[side].y,
              right: "auto",
              bottom: "auto",
              transform: "translate(-50%, -50%)",
            }
          }
          className={cn(
            "canvas-port !size-2.5 !rounded-full !border-2 !border-sheet !bg-cobalt transition-opacity",
            visible ? "opacity-100" : "opacity-0 group-hover/node:opacity-100"
          )}
        />
      ))}
    </>
  )
}

// The limits are the ones the MCP tools hold agents to (lib/whiteboard/limits).
function Resizer({
  selected,
  kind,
  keepAspectRatio = false,
}: {
  selected: boolean
  kind: "plain" | "group" | "media" | "link"
  keepAspectRatio?: boolean
}) {
  return (
    <NodeResizer
      isVisible={selected}
      minWidth={MIN_NODE_SIZE[kind].width}
      minHeight={MIN_NODE_SIZE[kind].height}
      maxWidth={MAX_NODE_SIDE}
      maxHeight={MAX_NODE_SIDE}
      keepAspectRatio={keepAspectRatio}
      lineClassName="!border-cobalt/60"
      handleClassName="!size-2 !rounded-[2px] !border-cobalt !bg-sheet"
    />
  )
}

// A small square on an object that does something when clicked.
const MARK =
  "nodrag nopan pointer-events-auto flex size-5 items-center justify-center rounded-[5px] border border-rule bg-sheet text-graphite outline-none transition-colors hover:border-cobalt hover:text-cobalt focus-visible:ring-2 focus-visible:ring-ring"

// What an object holds, and the way in (R4.7, R4.9).
export function DocumentMark({
  objectId,
  docType,
  className,
}: {
  objectId: string
  docType: DocType | null
  className?: string
}) {
  const { openObject, toggleExpansion } = useWhiteboardActions()
  const translate = useTranslations()
  const Icon = docType === "whiteboard" ? Workflow : FileText
  const label = translate(docType === "whiteboard" ? "Open the whiteboard inside" : "Open the document inside")
  const open = (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={(event) => {
        // Kept from the object under it, whose click would select it first
        // and open the panel for a moment before the way in is taken. When
        // the way in is the panel, openObject selects it itself.
        event.stopPropagation()
        openObject(objectId)
      }}
      onDoubleClick={(event) => event.stopPropagation()}
      className={MARK}
    >
      <Icon className="size-3" />
    </button>
  )
  return (
    <span className={cn("inline-flex items-center gap-0.5", className)}>
      {open}
      {docType === "whiteboard" && toggleExpansion && (
        <button
          type="button"
          className={MARK}
          aria-label={translate("Expand child canvas")}
          title={translate("Expand child canvas")}
          onClick={(event) => { event.stopPropagation(); toggleExpansion(objectId) }}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          <ChevronDown className="size-3" />
        </button>
      )}
    </span>
  )
}

// The code behind an object, and the way to it: a link that opens the
// address in a new tab, on a locked whiteboard and on a public page too.
export function CodeMark({ url, className }: { url: string; className?: string }) {
  const translate = useTranslations()

  const text = codeLinkText(url)
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      aria-label={translate("Open code: {0} (opens in a new tab)", text)}
      title={text}
      // Kept from the object under it, which would be selected or opened.
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      className={cn(MARK, className)}
    >
      <Code aria-hidden className="size-3" />
    </a>
  )
}

const CHIP =
  "flex size-5 items-center justify-center rounded-[5px] border border-rule bg-sheet"

// The icon and the emoji an object wears, as small sheets of their own. Not
// controls: they say something about the object and do nothing.
export function Badges({ object }: { object: { icon: string | null; emoji: string | null; color: WbNode["color"] } }) {
  const translate = useTranslations()

  return (
    <>
      {iconNode(object.icon) && (
        <span
          role="img"
          aria-label={translate("Icon: {0}", translate(iconLabel(object.icon) ?? "Icon"))}
          className={CHIP}
          style={{ color: object.color === "default" ? "var(--ink)" : COLORS[object.color].text }}
        >
          <WhiteboardIcon name={object.icon} className="size-3" />
        </span>
      )}
      {object.emoji && <span className={cn(CHIP, "text-[12px] leading-none")}>{object.emoji}</span>}
    </>
  )
}

// What hangs on a node's top right corner: its icon, its emoji, the way to
// its code, and the way into its document, in one row. The row ends
// centered on `at`, so the document mark is where it has always been and
// the rest line up to its left, along the top edge.
function Corner({ wb, at }: { wb: WbNode; at: Point }) {
  const { repository } = useWhiteboardActions()
  const code = codeLinkOf(wb, repository)
  if (!iconNode(wb.icon) && !wb.emoji && !code && !wb.docId) return null
  return (
    <div
      className="pointer-events-none absolute flex -translate-y-1/2 items-center gap-[3px]"
      style={{ right: `calc(100% - ${at.x}px - 0.625rem)`, top: at.y }}
    >
      <Badges object={wb} />
      {code && <CodeMark url={code.url} />}
      {wb.docId && <DocumentMark objectId={wb.id} docType={wb.docType} />}
    </div>
  )
}

// A node's name, typed where it is drawn: after Enter or a double-click, or
// in a box just drawn with Tab. Each keystroke is saved as it is typed, so
// others see it. Enter keeps it, Tab and Shift+Tab keep it and draw the next
// box, Escape puts back the name it had, and clicking away keeps it.
function NameField({ id, title, className, note=false }: { id: string; title: string; className?: string; note?:boolean }) {
  const translate = useTranslations()

  const { rename, finishNaming, caret } = useWhiteboardActions()
  const [value, setValue] = useState(title)
  const [before] = useState(title)
  const field = useRef<HTMLTextAreaElement>(null)
  const ended = useRef(false)
  useEffect(() => {
    const input=field.current
    input?.focus({preventScroll:true})
    if(caret===undefined) input?.select()
    else input?.setSelectionRange(caret,caret)
  }, [caret])

  function end(how: NameEnd) {
    if (ended.current) return
    ended.current = true
    if (how === "cancel" && value !== before) rename(id, before)
    finishNaming(id, how)
  }

  return (
    <textarea
      ref={field}
      aria-label={translate("Name")}
      placeholder={translate(note?"Write a note":"Name")}
      rows={1}
      value={value}
      maxLength={note?maxNote:200}
      className={cn(
        "nodrag nopan nowheel pointer-events-auto field-sizing-content w-full max-h-full max-w-full cursor-text resize-none bg-transparent text-center outline-none placeholder:text-graphite",
        className
      )}
      onChange={(event) => {
        const next = event.target.value
        setValue(next)
        rename(id, next)
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return
        if (event.key === "Enter" && (note ? !event.ctrlKey && !event.metaKey : event.shiftKey)) {
          event.stopPropagation()
          return
        }
        const how: NameEnd | null =
          event.key === "Enter" || (note && event.key==="Tab") ? "keep" : event.key === "Tab" ? (event.shiftKey ? "below" : "right") : event.key === "Escape" ? "cancel" : null
        if (!how) return
        event.preventDefault()
        event.stopPropagation()
        end(how)
      }}
      onBlur={() => end("keep")}
    />
  )
}

// The box whose outline is the selection ring: the node's own, grown so the
// ring runs three pixels outside the border. A diamond has no side that faces
// straight out, so its box grows by more to move its edges out as far.
function ringBox(shape: WbNode["shape"], { width, height }: { width: number; height: number }) {
  const diagonal = Math.hypot(width, height)
  const [dx, dy] = shape === "diamond" ? [(3 * diagonal) / height, (3 * diagonal) / width] : [3, 3]
  return { x: -dx, y: -dy, width: width + dx * 2, height: height + dy * 2 }
}

const LINE_HEIGHT = 17.875
const PATH_ROOM = 14.5

export function PlainNode({ id, data, selected, width, height }: NodeProps<FlowNode>) {
  const translate = useTranslations()

  const { wb } = data
  const { patchNode,findTag,addTopic }=useWhiteboardActions()
  const { naming } = useWhiteboardActions()
  const color = COLORS[wb.color]
  const tinted = wb.color !== "default"
  const stroke = wb.strokeHex ?? (tinted ? color.stroke : "color-mix(in oklch, var(--ink) 55%, var(--sheet))")
  const size = {
    width: width ?? wb.width ?? DEFAULT_SIZE.plain.width!,
    height: height ?? wb.height ?? DEFAULT_SIZE.plain.height!,
  }
  const box = { x: 0, y: 0, ...size }
  const geometry = shapeGeometry(wb.shape, box)
  const stacked = wb.docType === "whiteboard"

  // React Flow measures where the handles are when a node changes size. A
  // change of shape moves them too, and it has to be told.
  const updateNodeInternals = useUpdateNodeInternals()
  // React Flow measures each new node on mount. Repeating that query once
  // per shape stalls the first paint of a large document.
  const measuredShape=useRef(wb.shape)
  useEffect(() => {
    if (measuredShape.current===wb.shape) return
    measuredShape.current=wb.shape
    updateNodeInternals(id)
  }, [id, wb.shape, updateNodeInternals])

  // The name gives way before the folder path does: two lines with a path,
  // three without, and never more than the shape has room for.
  const isPin = wb.id.split("/").at(-1)!.startsWith("pin:") || wb.id.includes("/pin%3A")
  const lines = linesThatFit(geometry.text.height - (wb.path ? PATH_ROOM : 0), wb.fontSize ? wb.fontSize * 1.375 : LINE_HEIGHT, wb.path ? 2 : 3)

  return (
    <div className={cn("group/node relative size-full text-center text-[13px] leading-snug font-medium",
      naming===id && !wb.block && "nodrag nopan cursor-text")}
      onPointerDown={event=>{
        if(naming!==id || wb.block || event.button!==0 || (event.target as Element).closest("textarea,button,input,select,.react-flow__resize-control")) return
        const field=event.currentTarget.querySelector("textarea")
        if(!field)return
        event.preventDefault()
        const rect=field.getBoundingClientRect()
        const offset=event.clientX<rect.left+rect.width/2?0:field.value.length
        field.focus({preventScroll:true})
        field.setSelectionRange(offset,offset)
      }}
    >
      {wb.note?<Sticky node={wb} id={id} {...size} editor={naming===id?<NameField id={id} title={wb.title} note className="note-editor"/>:null}/>:<>
      {/* The shape is drawn, not styled, so that every outline is a crisp
          one pixel line at any size. Only the painted shape takes the
          pointer: the empty corners of a diamond's box belong to the canvas. */}
      <svg aria-hidden width={size.width} height={size.height} className="pointer-events-none absolute inset-0 overflow-visible">
        {/* The signature. An object that holds a whiteboard is drawn as a
            stack of sheets, because there are more sheets inside it. A
            description is a note on the same sheet: the mark, no stack. */}
        {stacked &&
          [2, 1].map((sheet) => (
            <path
              key={sheet}
              d={shapeGeometry(wb.shape, { ...box, x: geometry.stackStep.x * sheet, y: geometry.stackStep.y * sheet }).outline}
              fill="var(--sheet)"
              stroke={tinted ? color.stroke : "var(--blueline)"}
              strokeLinejoin="round"
            />
          ))}
        <path
          d={geometry.outline}
          data-shape={wb.shape}
          fill={wb.fillHex ?? color.fill}
          fillOpacity={wb.fillOpacity}
          stroke={stroke}
          strokeLinejoin="round"
          className="pointer-events-auto"
          style={stacked ? undefined : { filter: "drop-shadow(0 1px 1px rgb(0 0 0 / 0.05))" }}
        />
        {geometry.detail && <path d={geometry.detail} fill="none" stroke={stroke} />}
        {selected && (
          <path
            className="shape-selection"
            d={shapeGeometry(wb.shape, ringBox(wb.shape, size)).outline}
            fill="none"
            stroke="var(--cobalt)"
            strokeWidth={2}
            strokeLinejoin="round"
          />
        )}
      </svg>
      {wb.block?<ContentBlock node={wb} heading={naming===id?<NameField id={id} title={wb.title}/>:<span data-name="" className="truncate">{wb.title}</span>}/>:<div
        className="pointer-events-none absolute flex flex-col items-center justify-center gap-0.5"
        style={{
          color: paperInk(wb.fillHex,wb.fillOpacity),
          left: geometry.text.x,
          top: geometry.text.y,
          width: geometry.text.width,
          height: geometry.text.height,
          ...(naming===id?{fontSize:wb.fontSize,fontWeight:wb.textStyle==="bold"?700:undefined,fontStyle:wb.textStyle==="italic"?"italic":undefined}:{}),
        }}
      >
        {!isPin && (naming === id ? (
          <NameField id={id} title={wb.title} className={wb.textAlign==="left"?"text-left":wb.textAlign==="right"?"text-right":""} />
        ) : (
          <span data-name="" className="pointer-events-auto line-clamp-3 max-w-full whitespace-pre-wrap break-words" style={{ WebkitLineClamp: lines, fontSize: wb.fontSize, textAlign: wb.textAlign,
            fontWeight: wb.textStyle === "bold" ? 700 : undefined, fontStyle: wb.textStyle === "italic" ? "italic" : undefined }}>
            {wb.title || translate("Untitled")}
          </span>
        ))}
        {wb.path && (
          // A node that stands for a repository folder says which one, under
          // its name.
          <span
            title={wb.path}
            className="pointer-events-auto max-w-full truncate font-mono text-[10px] leading-tight font-normal tracking-tight text-graphite"
          >
            {wb.path}
          </span>
        )}
      </div>}
      </>}
      {!isPin && <Resizer selected={selected} kind="plain" keepAspectRatio={!!wb.note} />}
      {wb.topic&&addTopic&&(selected||wb.folded)&&<button className="nodrag nopan pointer-events-auto absolute top-1/2 -right-7 z-10 grid size-5 -translate-y-1/2 place-items-center rounded-full border border-cobalt bg-sheet text-cobalt" aria-label={translate(wb.folded?"Toggle branch":"Add subtopic")} onClick={event=>{event.stopPropagation();if(wb.folded)window.dispatchEvent(new CustomEvent("expand-topic",{detail:id}));else addTopic(id)}}>{wb.folded?"…":"+"}</button>}
      {!!wb.tags?.length&&<div className="nodrag nopan pointer-events-auto absolute -bottom-3 left-1 flex max-w-full gap-1 overflow-auto">{wb.tags.map(tag=><button key={tag} className="rounded-full bg-cobalt px-2 py-0.5 text-[10px] whitespace-nowrap text-white" title={translate("Click to search, right-click to remove")} onClick={()=>findTag?.(tag)} onContextMenu={e=>{e.preventDefault();e.stopPropagation();patchNode?.(id,{tags:wb.tags?.filter(v=>v!==tag)})}}>{tag}</button>)}</div>}
      {!!wb.attachments?.length && <span className="absolute right-1 bottom-0.5 rounded bg-sheet px-1 text-[10px] text-cobalt" aria-label={translate("Attachments")}>↗ {wb.attachments.length}</span>}
      <Corner wb={wb} at={geometry.badge} />
      <Handles visible={selected} anchors={geometry.anchors} />
    </div>
  )
}

export function TextNode({ id, data, selected, width }: NodeProps<FlowNode>) {
  const translate = useTranslations()

  const { wb } = data
  const { naming } = useWhiteboardActions()
  const color = COLORS[wb.color]
  return (
    <div
      className={cn(
        "group/node relative flex size-full flex-col gap-1 rounded-md p-2",
        selected ? "outline-2 outline-cobalt" : "hover:outline-1 hover:outline-rule"
      )}
    >
      <NodeResizer
        isVisible={selected}
        minWidth={MIN_NODE_SIZE.text.width}
        maxWidth={MAX_NODE_SIDE}
        // Height follows the text.
        shouldResize={(_, params) => params.direction[1] === 0}
        lineClassName="!border-transparent"
        handleClassName="!size-2 !rounded-[2px] !border-cobalt !bg-sheet"
      />
      <h3
        data-name="" className="font-heading text-lg leading-tight font-semibold whitespace-pre-wrap break-words"
        style={{ color: wb.strokeHex ?? (wb.color === "default" ? undefined : color.text), fontSize: wb.fontSize, textAlign: wb.textAlign,
          fontWeight: wb.textStyle === "bold" ? 700 : undefined, fontStyle: wb.textStyle === "italic" ? "italic" : undefined }}
      >
        {naming === id ? <NameField id={id} title={wb.title} className="text-left" /> : wb.title || translate("Untitled")}
      </h3>
      {wb.description ? (
        <p className="text-[13px] leading-relaxed whitespace-pre-wrap break-words text-graphite">
          {wb.description}
        </p>
      ) : (
        // A prompt, not content: shown only while the node is selected.
        selected && <p className="text-[13px] text-graphite italic">{translate("Add body text in the panel.")}</p>
      )}
      <Corner wb={wb} at={{ x: width ?? wb.width ?? DEFAULT_SIZE.text.width!, y: 0 }} />
      <Handles visible={selected} />
    </div>
  )
}

// How thick the band along a group's border is that takes the pointer.
const GRIP = 12

export function GroupNode({ data, selected, width }: NodeProps<FlowNode>) {
  const { wb } = data
  const color = COLORS[wb.color]
  const tinted = wb.color !== "default"
  const border = wb.strokeHex ?? (tinted ? `color-mix(in oklch, ${color.stroke} 60%, var(--sheet))` : "var(--rule)")
  return (
    // A group is a frame, not a surface: it has no fill and its inside does
    // not take the pointer, so it can be dragged over nodes to collect them
    // and they stay within reach underneath it. It is held by its border and
    // its label.
    <div
      className={cn(
        "group/node relative size-full rounded-xl border",
        wb.docType === "whiteboard" && "sheet-stack",
        selected && "outline-2 outline-offset-2 outline-cobalt"
      )}
      style={{
        borderColor: border,
        ["--stack-edge" as string]: tinted ? color.stroke : "var(--blueline)",
      }}
    >
      {(["top", "right", "bottom", "left"] as const).map((side) => (
        <div
          key={side}
          className="pointer-events-auto absolute"
          style={{
            [side]: -GRIP / 2,
            ...(side === "top" || side === "bottom"
              ? { left: 0, right: 0, height: GRIP }
              : { top: 0, bottom: 0, width: GRIP }),
          }}
        />
      ))}
      <Resizer selected={selected} kind="group" />
      {wb.title && (
        // A tab on the top edge, like the label on a folder.
        <div
          className="pointer-events-auto absolute -top-px left-3 max-w-[calc(100%-1.5rem)] -translate-y-1/2 truncate rounded-[5px] border bg-sheet px-1.5 py-px font-mono text-[10px] font-medium tracking-wide uppercase"
          style={{ borderColor: border, color: tinted ? color.text : "var(--graphite)" }}
        >
          {wb.title}
        </div>
      )}
      <Corner wb={wb} at={{ x: width ?? wb.width ?? DEFAULT_SIZE.group.width!, y: 0 }} />
      <Handles visible={selected} />
    </div>
  )
}

// A picture or a video. The node's box is the picture's own, so that a
// resize keeps its proportions and arrows end on its edge; the caption hangs
// underneath, outside the box.
export function MediaNode({ data, selected, width }: NodeProps<FlowNode>) {
  const { wb, upload } = data
  const attachment = wb.mediaPath && attachmentFormat(wb.mediaPath)
  return (
    <div className="group/node relative size-full">
      <Resizer selected={selected} kind="media" keepAspectRatio={!attachment && !wb.freeResize} />
      <div
        className={cn(
          "size-full overflow-hidden rounded-md border border-rule bg-sheet",
          wb.docType === "whiteboard" && "sheet-stack",
          selected && "outline-2 outline-offset-2 outline-cobalt"
        )}
        style={{ ["--stack-edge" as string]: "var(--blueline)", transform: wb.rotation ? `rotate(${wb.rotation}deg)` : undefined }}
      >
        {upload ? <Uploading wb={wb} upload={upload} /> : <Media wb={wb} />}
      </div>
      {wb.title && !attachment && (
        <p className="pointer-events-none absolute inset-x-0 top-full mt-1.5 line-clamp-2 text-center text-xs leading-snug break-words text-graphite">
          {wb.title}
        </p>
      )}
      <Corner wb={wb} at={{ x: width ?? wb.width ?? DEFAULT_SIZE.media.width!, y: 0 }} />
      <Handles visible={selected} />
    </div>
  )
}

function Uploading({ wb, upload }: { wb: WbNode; upload: Upload }) {
  const translate = useTranslations()

  const percent = Math.round(upload.progress * 100)
  const Icon = wb.mediaType === "video" ? Video : ImageIcon
  return (
    <div className="relative flex size-full items-center justify-center bg-paper">
      {upload.preview ? (
        // The uploader's own copy, dimmed until the file is really there.
        // eslint-disable-next-line @next/next/no-img-element -- a local object URL, which next/image cannot load
        <img src={upload.preview} alt="" draggable={false} className="absolute inset-0 size-full opacity-50" />
      ) : (
        <Icon aria-hidden className="size-6 text-graphite" />
      )}
      <div
        role="progressbar"
        aria-label={translate("Uploading {0}", translate(wb.mediaType === "video" ? "video" : "picture"))}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="absolute inset-x-2 bottom-2 h-1.5 overflow-hidden rounded-full bg-sheet/90 ring-1 ring-rule"
      >
        <div className="h-full bg-cobalt transition-[width]" style={{ width: `${percent}%` }} />
      </div>
    </div>
  )
}

// The part of a video, measured from its bottom edge, where the browser
// draws the timeline and the buttons.
const VIDEO_CONTROLS = 64

function Media({ wb }: { wb: WbNode }) {
  const translate = useTranslations()

  const { url, failed, retry } = useMediaUrl(wb.mediaPath)
  // A press on a node moves it, unless nothing here can change.
  const movable = useStore((state) => state.nodesDraggable)
  const [preview, setPreview] = useState<{ source: string; url: string } | null>(null)
  const attachment = wb.mediaPath && attachmentFormat(wb.mediaPath)
  const canCompress = wb.mediaType === "image" && !attachment && wb.compactPreview
  useEffect(() => {
    if (!canCompress || !url) return
    let gone = false
    let previewUrl: string | undefined
    const image = new Image()
    image.src = url
    void image.decode().then(() => {
      if (gone) return
      const canvas = document.createElement("canvas")
      const scale = Math.min(1, 1200 / Math.max(image.naturalWidth, image.naturalHeight))
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
      canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height)
      canvas.toBlob((blob) => {
        if (!gone && blob) {
          previewUrl = URL.createObjectURL(blob)
          setPreview({ source: url, url: previewUrl })
        }
      }, "image/webp", 0.78)
    }).catch(() => {})
    return () => { gone = true; if (previewUrl) URL.revokeObjectURL(previewUrl) }
  }, [canCompress, url])
  const video = useRef<HTMLVideoElement>(null)
  // Where a video had got to when its address ran out, to carry on from
  // there with the new one.
  const resumeAt = useRef(0)

  // A video nobody can see stops: scrolled away, it would play on unheard
  // or, worse, heard.
  useEffect(() => {
    const element = video.current
    if (!element) return
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) element.pause()
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [url])

  if (failed)
    return (
      <div className="flex size-full flex-col items-center justify-center gap-1 bg-paper p-2 text-center text-xs text-graphite">
        <ImageOff aria-hidden className="size-5" />
        <span className="line-clamp-2">{translate("This file cannot be shown")}</span>
      </div>
    )
  if (!url) return <div aria-busy className="size-full animate-pulse bg-paper" />
  if (attachment) {
    const name = wb.title || `${translate("File")}.${attachment.extension}`
    return <div className="flex size-full items-center gap-2 p-2">
      <FileText aria-hidden className="size-6 shrink-0 text-cobalt" />
      <span className="min-w-0 flex-1 truncate text-xs" title={name}>{name}</span>
      <a href={url} download={name} className="nodrag rounded p-1 hover:bg-accent" aria-label={translate("Download {0}", name)}
        onClick={(event) => event.stopPropagation()}><Download aria-hidden className="size-4" /></a>
    </div>
  }

  if (wb.mediaType === "video") {
    const overControls = (event: React.MouseEvent<HTMLVideoElement>) =>
      event.nativeEvent.offsetY > event.currentTarget.clientHeight - VIDEO_CONTROLS
    return (
      <video
        ref={video}
        // The fragment makes a browser that would show nothing until play
        // (Safari) show the first frame, which is the poster.
        src={`${url}#t=0.001`}
        controls
        playsInline
        preload="metadata"
        aria-label={wb.alt || wb.title || translate("Video")}
        className="size-full bg-black object-contain"
        onError={(event) => {
          resumeAt.current = event.currentTarget.currentTime
          retry()
        }}
        onLoadedMetadata={(event) => {
          if (resumeAt.current) event.currentTarget.currentTime = resumeAt.current
          resumeAt.current = 0
        }}
        // The timeline is dragged to scrub, so a press on the controls must
        // not start moving the node; anywhere else on the video it does.
        // React Flow looks for this class when the press reaches it, and a
        // pointer event is handled before the mouse or touch event it reads.
        onPointerDownCapture={(event) => event.currentTarget.classList.toggle("nodrag", overControls(event))}
        // While editing, a click on the picture selects the node and a
        // double click opens what it holds. Playing is what the controls are for.
        onClick={(event) => movable && !overControls(event) && event.preventDefault()}
        onDoubleClick={(event) => movable && event.preventDefault()}
      />
    )
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a signed address that changes every hour, which next/image would fetch and cache again each time
    <img
      src={canCompress && preview?.source === url ? preview.url : url}
      alt={wb.alt || wb.title}
      draggable={false}
      className="size-full select-none"
      onError={retry}
    />
  )
}

// A link card (lib/links): the page's picture, its title and its site. A
// YouTube video plays on the card once its play button is pressed; nothing
// is loaded from YouTube before that, and then from its no-cookie player.
// The picture is the card's own copy, so the card shows the same to everyone
// whatever becomes of the page.
export function LinkNode({ id, data, selected, width, height }: NodeProps<FlowNode>) {
  const translate = useTranslations()

  const { wb } = data
  const { pendingLinks } = useWhiteboardActions()
  const [playing, setPlaying] = useState(false)
  const size = {
    width: width ?? wb.width ?? DEFAULT_SIZE.link.width!,
    height: height ?? wb.height ?? DEFAULT_SIZE.link.height!,
  }
  const picture = linkPictureHeight(wb, size.width, size.height)
  const video = youtubeId(wb.linkUrl ?? "")
  const host = hostOf(wb.linkUrl)
  const pending = pendingLinks.has(id)

  return (
    <div className="group/node relative size-full">
      <Resizer selected={selected} kind="link" />
      <div
        className={cn(
          "flex size-full flex-col overflow-hidden rounded-lg border border-rule bg-sheet shadow-xs",
          selected && "outline-2 outline-offset-2 outline-cobalt"
        )}
      >
        {picture > 0 && (
          <div className="relative shrink-0 overflow-hidden bg-paper" style={{ height: picture }}>
            {playing && video ? (
              <iframe
                src={`https://www.youtube-nocookie.com/embed/${video}?autoplay=1&rel=0`}
                title={wb.title || translate("YouTube video")}
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                allowFullScreen
                className="nodrag nowheel size-full border-0"
              />
            ) : (
              <LinkPicture path={wb.mediaPath} />
            )}
            {video && !playing && (
              <button
                type="button"
                aria-label={translate("Play {0}", wb.title || translate("the video"))}
                onClick={(event) => {
                  event.stopPropagation()
                  setPlaying(true)
                }}
                onDoubleClick={(event) => event.stopPropagation()}
                className="nodrag absolute inset-0 m-auto flex size-12 items-center justify-center rounded-full bg-black/70 text-white outline-none transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Play aria-hidden className="size-5 fill-current" />
              </button>
            )}
          </div>
        )}
        <div className="flex min-h-0 flex-1 flex-col gap-1 p-3 text-left">
          <p className={cn("line-clamp-2 text-[13px] leading-snug font-semibold break-words", pending && "text-graphite")}>
            {pending ? translate("Reading the page…") : wb.title || host}
          </p>
          {!picture && wb.description && (
            <p className="line-clamp-1 text-xs leading-snug text-graphite">{wb.description}</p>
          )}
          <p className="mt-auto flex min-w-0 items-center gap-1 text-[11px] text-graphite">
            <Globe aria-hidden className="size-3 shrink-0" />
            <span className="truncate">{wb.linkSite || host}</span>
          </p>
        </div>
      </div>
      {wb.linkUrl && (
        <a
          href={wb.linkUrl}
          target="_blank"
          rel="noreferrer"
          aria-label={translate("Open {0} (opens in a new tab)", wb.title || host)}
          title={wb.linkUrl}
          onClick={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          className={cn(MARK, "absolute -top-2.5 -right-2.5")}
        >
          <ExternalLink aria-hidden className="size-3" />
        </a>
      )}
      <Handles visible={selected} />
    </div>
  )
}

function LinkPicture({ path }: { path: string | null }) {
  const { url, failed } = useMediaUrl(path)
  if (!url || failed) return <ImageIcon aria-hidden className="absolute inset-0 m-auto size-6 text-graphite" />
  // eslint-disable-next-line @next/next/no-img-element -- a signed Storage address, which next/image would fetch again
  return <img src={url} alt="" draggable={false} className="size-full object-cover" />
}

const hostOf = (url: string | null) => {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, "") : ""
  } catch {
    return ""
  }
}

export const nodeTypes = {
  "wb-plain": PlainNode,
  "wb-text": TextNode,
  "wb-group": GroupNode,
  "wb-media": MediaNode,
  "wb-link": LinkNode,
}
