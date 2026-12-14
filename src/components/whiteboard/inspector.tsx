"use client"

import { useTranslations } from "@/lib/i18n/client"
import { ArrowRight, Code, ExternalLink, Paintbrush, Trash2, X } from "lucide-react"
import { useState } from "react"

import type { EditorUser } from "@/components/editor/text-editor"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Textarea } from "@/components/ui/textarea"
import { browserEdition } from "@/lib/edition"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import type { ProjectSource } from "@/lib/github/source"
import { codeLinkOf, codeUrlFromInput, describeCodeUrl, type CodeLink } from "@/lib/whiteboard/code-link"
import type { WhiteboardContext } from "@/lib/whiteboard/description-document"
import { uploadMedia } from "@/lib/whiteboard/media-upload"
import { toast } from "sonner"
import { attachmentFormat, ATTACHMENT_MAX_BYTES, mediaPath, mediaHref } from "@/lib/whiteboard/media"
import { useMediaUrl } from "@/lib/whiteboard/media-urls"
import {
  COLOR_KEYS,
  ENDS,
  COLORS,
  type ColorKey,
  type OpenMode,
  type WbEdge,
  type WbNode,
} from "@/lib/whiteboard/schema"
import { MAX_ALT, MAX_BODY_TEXT, MAX_LABEL, MAX_TITLE, reshape } from "@/lib/whiteboard/limits"
import type { NodeShape } from "@/lib/whiteboard/shapes"
import { nodeLabel } from "@/lib/whiteboard/use-whiteboard"
import { cn } from "@/lib/utils"

import { KEYS } from "./hint-bar"
import { ObjectDocument } from "./object-document"
import { EmojiField, IconField, ShapeField } from "./pickers"

// The panel that opens from the right when one object is selected (R4.3).
// On a wide screen it sits beside the canvas, so nothing is hidden. On a
// narrow one it rises from the bottom as a sheet over the canvas. Its width
// there is the canvas's to give: see panel-resizer.tsx.
export function Inspector({
  selection,
  editable,
  locked,
  context,
  sourceId,
  user,
  repository,
  onNodeChange,
  onEdgeChange,
  onDelete,
  onNext,
  onClose,
}: {
  selection: { node: WbNode } | { edge: WbEdge }
  editable: boolean
  // The whiteboard is locked: this person may edit, but not until it is unlocked.
  locked: boolean
  context: WhiteboardContext
  sourceId?:string
  user: EditorUser
  repository: ProjectSource | null
  onNodeChange: (id: string, patch: Partial<Omit<WbNode, "id">>) => void
  onEdgeChange: (id: string, patch: Partial<Omit<WbEdge, "id">>) => void
  // Deletes the object, as the Delete key does. Absent when it cannot be.
  onDelete?: () => void
  onNext?: () => void
  onClose: () => void
}) {
  const translate = useTranslations()

  const isNode = "node" in selection
  const name = isNode ? selection.node.title : selection.edge.label
  const what = isNode ? nodeLabel(selection.node) : "Arrow"
  const onNode = (patch: Partial<Omit<WbNode, "id">>) => isNode && onNodeChange(selection.node.id, patch)
  const onEdge = (patch: Partial<Omit<WbEdge, "id">>) => !isNode && onEdgeChange(selection.edge.id, patch)

  return (
    <aside
      data-object-settings=""
      aria-label={translate("Object settings")}
      className={cn(
        "z-20 flex flex-col overflow-y-auto border-rule bg-sheet",
        // Narrow: a bottom sheet over the canvas.
        "absolute inset-x-0 bottom-0 max-h-[70%] rounded-t-2xl border-t shadow-[0_-8px_30px_rgb(0_0_0/0.12)]",
        // Wide: a column beside the canvas.
        "md:relative md:inset-auto md:max-h-none md:w-(--panel-width) md:shrink-0 md:rounded-none md:border-t-0 md:border-l md:shadow-none"
      )}
    >
      {/* The object's name is typed in the heading, and how it looks is in the
          Style menu beside it, so the panel below is left to what the object
          holds: its page, written at full length. */}
      <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-rule bg-sheet/95 px-4 py-2.5 backdrop-blur">
        <span className="shrink-0 rounded-[5px] border border-rule px-1.5 py-px font-mono text-[10px] tracking-wide text-graphite uppercase">
          {translate(what)}
        </span>
        {editable ? (
          <NameField selection={selection} onNodeChange={onNode} onEdgeChange={onEdge} />
        ) : (
          <h2 className="min-w-0 flex-1 truncate font-sans text-sm font-medium tracking-normal">
            {name || (isNode ? translate("Untitled") : translate("No label"))}
          </h2>
        )}
        {editable && (
          <StyleMenu what={what}>
            {isNode ? (
              <NodeStyle
                node={selection.node}
                link={codeLinkOf(selection.node, repository)}
                onChange={onNode}
              />
            ) : (
              <EdgeStyle edge={selection.edge} onChange={onEdge} />
            )}
          </StyleMenu>
        )}
        {onDelete && (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={translate("Delete {0}", translate(what.toLowerCase()))}
                  className="hover:bg-destructive/10 hover:text-destructive"
                  onClick={onDelete}
                >
                  <Trash2 />
                </Button>
              }
            />
            <TooltipContent>{translate("Delete {0}", translate(KEYS.remove))}</TooltipContent>
          </Tooltip>
        )}
        <Button variant="ghost" size="icon-sm" aria-label={translate("Close panel")} onClick={onClose}>
          <X />
        </Button>
      </header>

      {/* What is worth reading about the object, above its page. On a locked
          whiteboard the controls that change it are left out, not greyed out. */}
      <fieldset disabled={!editable} className="flex flex-col gap-5 p-4 empty:hidden">
        {isNode ? (
          <NodeFields
            node={selection.node}
            link={codeLinkOf(selection.node, repository)}
            editable={editable}
            onChange={onNode}
          />
        ) : (
          <EdgeFields edge={selection.edge} />
        )}
      </fieldset>

      {onNext && <div className="flex border-t border-rule px-4 py-2">
        <Button variant="outline" size="sm" onClick={onNext}><ArrowRight />{translate("Add connected node")}</Button>
      </div>}
      {browserEdition && isNode && <NodeAttachments key={"files:"+selection.node.id} node={selection.node} editable={editable} context={context} patch={onNode}/>}
      {isNode ? (
        <ObjectDocument
          key={selection.node.id}
          objectId={sourceId ?? selection.node.id}
          objectTitle={selection.node.title}
          docId={selection.node.docId}
          docType={selection.node.docType}
          openMode={selection.node.openMode}
          editable={editable}
          locked={locked}
          context={context}
          user={user}
          onChange={onNode}
        />
      ) : (
        <ObjectDocument
          key={selection.edge.id}
          objectId={sourceId ?? selection.edge.id}
          objectTitle={selection.edge.label}
          docId={selection.edge.docId}
          docType={selection.edge.docType}
          openMode={selection.edge.openMode}
          editable={editable}
          locked={locked}
          context={context}
          user={user}
          onChange={onEdge}
        />
      )}
    </aside>
  )
}

// The name, typed in the panel's heading: a box's title, a picture's
// caption, an arrow's label. Its id is what Enter on the canvas selects
// (whiteboard.tsx, enterSelection).
function NameField({
  selection,
  onNodeChange,
  onEdgeChange,
}: {
  selection: { node: WbNode } | { edge: WbEdge }
  onNodeChange: (patch: Partial<Omit<WbNode, "id">>) => void
  onEdgeChange: (patch: Partial<Omit<WbEdge, "id">>) => void
}) {
  const translate = useTranslations()

  const field = "min-w-0 flex-1 rounded-md border-0 bg-transparent px-1.5 py-1 text-sm font-medium shadow-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 md:text-sm"
  if ("edge" in selection)
    return (
      <Input
        id="wb-label"
        aria-label={translate("Label")}
        value={selection.edge.label}
        maxLength={MAX_LABEL}
        placeholder={translate("What this arrow means")}
        className={field}
        onChange={(event) => onEdgeChange({ label: event.target.value })}
      />
    )
  const { node } = selection
  return (
    <Input
      id="wb-title"
      aria-label={node.kind === "media" ? translate("Caption") : translate("Title")}
      value={node.title}
      maxLength={MAX_TITLE}
      placeholder={node.kind === "media" ? translate("A caption") : translate("Untitled")}
      className={field}
      onChange={(event) => onNodeChange({ title: event.target.value })}
    />
  )
}

// How the object looks, in a menu of its own: the panel is for what it holds.
function StyleMenu({ what, children }: { what: string; children: React.ReactNode }) {
  const translate = useTranslations()

  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              render={
                <Button variant="ghost" size="icon-sm" aria-label={translate("Style the {0}", translate(what.toLowerCase()))}>
                  <Paintbrush />
                </Button>
              }
            />
          }
        />
        <TooltipContent>{translate("Style")}</TooltipContent>
      </Tooltip>
      <PopoverContent
        align="end"
        aria-label={translate("Style")}
        // Its keys are the whiteboard's too: undo works from here (whiteboard.tsx).
        data-whiteboard-menu=""
        className="max-h-[min(36rem,var(--available-height))] w-80 gap-5 overflow-y-auto p-4"
      >
        {children}
      </PopoverContent>
    </Popover>
  )
}

function NodeStyle({
  node,
  link,
  onChange,
}: {
  node: WbNode
  link: CodeLink | null
  onChange: (patch: Partial<Omit<WbNode, "id">>) => void
}) {
  const t = useTranslations()
  // A box still at the size its shape came in takes the new shape's size.
  const changeShape = (shape: NodeShape) => onChange(reshape(node, shape))
  return (
    <>
      {node.docId && node.docType === "text" && (
        <OpenModeChoice value={node.openMode} onChange={(openMode) => onChange({ openMode })} />
      )}
      {node.kind !== "link" && (
        <CodeField
          key={node.id}
          codeUrl={node.codeUrl}
          link={link}
          editable
          showCard={false}
          onChange={(codeUrl) => onChange({ codeUrl })}
        />
      )}
      {(node.kind === "plain" || node.kind === "text") && !node.ink && !node.id.startsWith("pin:") && <>
        <label className="flex items-center justify-between gap-2 text-xs">{t("Font size")}
          <input type="number" min={8} max={64} value={node.fontSize ?? (node.kind === "text" ? 18 : 13)}
            className="w-20 rounded border border-rule bg-sheet px-2 py-1"
            onChange={(event) => { if (event.target.valueAsNumber >= 8 && event.target.valueAsNumber <= 64) onChange({ fontSize: event.target.valueAsNumber }) }} />
        </label>
        <Choice label={t("Text alignment")} value={node.textAlign ?? (node.kind === "plain" ? "center" : "left")}
          options={[{ value: "left", label: t("Left") }, { value: "center", label: t("Center") }, { value: "right", label: t("Right") }]}
          onChange={(textAlign) => onChange({ textAlign })} />
        <Choice label={t("Text style")} value={node.textStyle ?? "normal"}
          options={[{ value: "normal", label: t("Default") }, { value: "bold", label: t("Bold") }, { value: "italic", label: t("Italic") }]}
          onChange={(textStyle) => onChange({ textStyle })} />
      </>}
      {node.kind === "media" && node.mediaType === "image" && !(node.mediaPath && attachmentFormat(node.mediaPath)) && <>
        <label className="flex items-center justify-between gap-2 text-xs">{t("Rotation (degrees)")}
          <input type="number" min={-359} max={359} step={1} value={node.rotation ?? 0} className="w-20 rounded border border-rule bg-sheet px-2 py-1"
            onChange={(event) => { if (Number.isFinite(event.target.valueAsNumber)) onChange({ rotation: event.target.valueAsNumber % 360 }) }} />
        </label>
        <label className="flex items-center justify-between gap-2 text-xs">{t("Keep image proportions")}
          <input type="checkbox" checked={!node.freeResize} onChange={(event) => onChange({ freeResize: !event.target.checked })} />
        </label>
        <label className="flex items-center justify-between gap-2 text-xs">{t("Use a compressed preview")}
          <input type="checkbox" checked={Boolean(node.compactPreview)} onChange={(event) => onChange({ compactPreview: event.target.checked })} />
        </label>
      </>}
      <label className="flex items-center justify-between gap-2 text-xs">{t("Skip in presentation")}
        <input type="checkbox" checked={Boolean(node.skipInPresentation)} onChange={(event) => onChange({ skipInPresentation: event.target.checked })} />
      </label>
      {node.kind === "plain" && <ShapeField value={node.shape} onChange={changeShape} />}
      {node.kind !== "media" && node.kind !== "link" && (
        <ColorField value={node.color} onChange={(color) => onChange({ color })} />
      )}
      <IconField value={node.icon} onChange={(icon) => onChange({ icon })} />
      <EmojiField value={node.emoji} onChange={(emoji) => onChange({ emoji })} />
    </>
  )
}

type LineProps = {edge: WbEdge;onChange:(patch:Partial<Omit<WbEdge,"id">>)=>void}

const tips={triangle:"Solid arrow",open:"Open arrow",dot:"Solid dot",diamond:"Diamond",bar:"End bar"}
function EndpointControls({edge,onChange}:LineProps){
  const t=useTranslations()
  return <div className="grid grid-cols-2 gap-2 text-xs">
    {(["startStyle","endStyle"] as const).map(side=>{
      const start=side==="startStyle"
      const active=edge.direction==="both"||edge.direction===(start?"reverse":"forward")
      const opposite=edge.direction==="both"||edge.direction===(start?"forward":"reverse")
      return <label key={side}>{t(start?"Start style":"End style")}
        <select className="mt-1 block h-8 w-full rounded border border-rule bg-sheet" value={active?edge[side]??"triangle":"none"}
          onChange={e=>{
            const style=e.target.value
            const direction=style==="none"?(opposite?(start?"forward":"reverse"):"none"):(opposite?"both":start?"reverse":"forward")
            onChange({direction,...(style==="none"?{}:{[side]:style})})
          }}>
          <option value="none">{t("None")}</option>
          {ENDS.map(k=><option value={k} key={k}>{t(tips[k])}</option>)}
        </select>
      </label>
    })}
    <label>{t("Line width")}
      <select className="mt-1 block h-8 w-full rounded border border-rule bg-sheet" value={edge.lineWidth??1.5} onChange={e=>onChange({lineWidth:Number(e.target.value)})}>
        {[1,1.5,2,3,4,6].map(value=><option value={value} key={value}>{value}</option>)}
      </select>
    </label>
    <label>{t("Opacity")}
      <select className="mt-1 block h-8 w-full rounded border border-rule bg-sheet" value={edge.lineOpacity??1} onChange={e=>onChange({lineOpacity:Number(e.target.value)})}>
        {[1,.8,.6,.4,.2].map(value=><option value={value} key={value}>{value*100}%</option>)}
      </select>
    </label>
  </div>
}

export function ConnectorTools({edge,onChange}:LineProps){
  const t=useTranslations()
  const buttons=[["forward","Forward arrow","→"],["both","Both ends","↔"],["reverse","Reverse arrow","←"],["none","No arrows","—"]] as const
  const css="h-8 max-w-20 rounded border border-rule bg-sheet text-xs"
  return <>
    {buttons.map(([value,label,symbol])=>
      <button key={value} type="button" title={t(label)} aria-label={t(label)} aria-pressed={value===edge.direction}
        className="size-8 shrink-0 rounded-md text-lg hover:bg-paper aria-pressed:bg-cobalt/10 aria-pressed:text-cobalt"
        onClick={()=>onChange({direction:value})}>{symbol}</button>)}
    <select className={css} value={edge.shape} aria-label={t("Connector path")}
      onChange={e=>onChange({shape:e.target.value as WbEdge["shape"],points:[]})}>
      <option value="straight">{t("Straight")}</option>
      <option value="spline">{t("Curved")}</option>
      <option value="step">{t("Angled")}</option>
    </select>
    <select className={css} value={edge.stroke} aria-label={t("Stroke")}
      onChange={e=>onChange({stroke:e.target.value as WbEdge["stroke"]})}>
      <option value="solid">{t("Solid")}</option>
      <option value="dashed">{t("Dashed line")}</option>
      <option value="dotted">{t("Dotted line")}</option>
      <option value="double">{t("Double line")}</option>
    </select>
    <Popover>
      <PopoverTrigger render={<Button variant="ghost" size="icon-sm" title={t("Connector style")} aria-label={t("Connector style")}><Paintbrush/></Button>}/>
      <PopoverContent data-whiteboard-menu="" aria-label={t("Connector style")} className="max-h-[min(28rem,var(--available-height))] w-72 overflow-auto">
        <EndpointControls edge={edge} onChange={onChange}/>
        <ColorField value={edge.color} onChange={color=>onChange({color})}/>
        <label className="flex items-center justify-between text-xs">{t("Arrow size")}
          <select className={css} value={edge.arrowSize??14} onChange={e=>onChange({arrowSize:Number(e.target.value)})}>
            <option value={10}>{t("Small")}</option><option value={14}>{t("Medium")}</option><option value={20}>{t("Large")}</option>
          </select>
        </label>
        {(edge.sourceHandle||edge.targetHandle)&&
          <Button size="sm" variant="outline" onClick={()=>onChange({fixedSides:!edge.fixedSides})}>{t(edge.fixedSides?"Use automatic endpoints":"Restore original endpoints")}</Button>}
      </PopoverContent>
    </Popover>
  </>
}

function EdgeStyle({ edge, onChange }: { edge: WbEdge; onChange: (patch: Partial<Omit<WbEdge, "id">>) => void }) {
  const translate = useTranslations()

  return (
    <>
      {edge.docId && edge.docType === "text" && (
        <OpenModeChoice value={edge.openMode} onChange={(openMode) => onChange({ openMode })} />
      )}
      <CodeField
        key={edge.id}
        codeUrl={edge.codeUrl}
        link={edge.codeUrl ? { url: edge.codeUrl, derived: false } : null}
        editable
        showCard={false}
        onChange={(codeUrl) => onChange({ codeUrl })}
      />
      <div className="grid grid-cols-2 gap-4">
        <Choice
          label={translate("Line")}
          value={edge.shape}
          options={[
            { value: "straight", label: translate("Straight") },
            { value: "spline", label: translate("Curved") },
            { value: "step", label: translate("Angled") },
          ]}
          onChange={(shape) => onChange({ shape })}
        />
        <Choice
          label={translate("Stroke")}
          value={edge.stroke}
          options={[
            { value: "solid", label: translate("Solid") },
            { value: "dashed", label: translate("Dashed") },
            { value: "dotted", label: translate("Dotted") },
            { value: "double", label: translate("Double line") },
          ]}
          onChange={(stroke) => onChange({ stroke })}
        />
      </div>
      <Choice
        label={translate("Arrowheads")}
        value={edge.direction}
        options={[
          { value: "none", label: translate("None") },
          { value: "forward", label: translate("End") },
          { value: "reverse", label: translate("Start") },
          { value: "both", label: translate("Both") },
        ]}
        onChange={(direction) => onChange({ direction })}
      />
      <EndpointControls edge={edge} onChange={onChange}/>
      <label className="flex items-center justify-between gap-2 text-xs">{translate("Arrow size")}
        <select value={edge.arrowSize ?? 14} onChange={(event) => onChange({ arrowSize: Number(event.target.value) })} className="rounded border border-rule bg-sheet px-2 py-1">
          <option value={10}>{translate("Small")}</option><option value={14}>{translate("Medium")}</option><option value={20}>{translate("Large")}</option>
        </select>
      </label>
      <div className="flex flex-wrap gap-1">
        <Button variant="outline" size="sm" disabled={!edge.points?.length && !edge.fixedSides}
          onClick={() => onChange({ points: [], fixedSides: false })}>{translate("Reset routing")}</Button>
        <Button variant="outline" size="sm" onClick={() => onChange({ fixedSides: !edge.fixedSides })}>{translate(edge.fixedSides ? "Use automatic endpoints" : "Fix endpoints")}</Button>
      </div>
      <ColorField value={edge.color} onChange={(color) => onChange({ color })} />
      <IconField value={edge.icon} onChange={(icon) => onChange({ icon })} />
      <EmojiField value={edge.emoji} onChange={(emoji) => onChange({ emoji })} />
    </>
  )
}

// How the page the object holds opens, this object's own setting (R4.8):
// beside the whiteboard in this panel, in a pop-up over it, or as a page of
// its own. Clicking the object, double-clicking it, Enter and its page mark
// all follow it.
function OpenModeChoice({ value, onChange }: { value: OpenMode; onChange: (openMode: OpenMode) => void }) {
  const translate = useTranslations()

  return (
    <Choice
      label={translate("Its page opens in")}
      value={value}
      options={[
        { value: "panel", label: translate("Side panel") },
        { value: "modal", label: translate("Pop-up") },
        { value: "navigate", label: translate("Full page") },
      ]}
      onChange={onChange}
    />
  )
}

// What is worth reading about a node, above its page: a text node's body
// text, where an imported box came from, and the code it links to.
function NodeFields({
  node,
  link,
  editable,
  onChange,
}: {
  node: WbNode
  link: CodeLink | null
  editable: boolean
  onChange: (patch: Partial<Omit<WbNode, "id">>) => void
}) {
  const translate = useTranslations()

  if (node.kind === "media") return <MediaFields node={node} link={link} editable={editable} onChange={onChange} />
  if (node.kind === "link") return <LinkFields node={node} editable={editable} onChange={onChange} />

  return (
    <>
      {node.kind === "text" && !editable && node.description !== "" && (
        <p className="text-sm leading-relaxed whitespace-pre-wrap">{node.description}</p>
      )}
      {node.kind === "text" && editable && (
        <Field label={translate("Body text")} htmlFor="wb-description" hint="Shown on the whiteboard, under the heading.">
          <Textarea
            id="wb-description"
            value={node.description}
            rows={4}
            maxLength={MAX_BODY_TEXT}
            onChange={(event) => onChange({ description: event.target.value })}
          />
        </Field>
      )}
      {node.path && (
        // Set by the import and owned by the repository, so it is shown, not
        // edited. Its code link, unless the box has one of its own, is the
        // folder: the folder is then shown as that link, not twice.
        <div className="flex flex-col gap-1.5">
          <span className="text-xs text-graphite">{translate("Folder")}</span>
          {link?.derived ? (
            <CodeCard url={link.url} label={node.path} />
          ) : (
            <p className="rounded-lg border border-rule bg-paper px-2.5 py-1.5 font-mono text-xs break-all text-ink">
              {node.path}
            </p>
          )}
          {/* The README's first paragraph: left out when the README is the
              page right below. */}
          {node.kind === "plain" && node.description && !node.docId && (
            <p className="text-xs leading-relaxed text-graphite">{node.description}</p>
          )}
        </div>
      )}
      <OwnCode link={link} />
    </>
  )
}

// A link card (lib/links): the page's title and description, read when it
// was pasted and the card's own to change, and the address it opens.
function LinkFields({
  node,
  editable,
  onChange,
}: {
  node: WbNode
  editable: boolean
  onChange: (patch: Partial<Omit<WbNode, "id">>) => void
}) {
  const translate = useTranslations()

  return (
    <>
      {editable ? (
        <>
          <Field label={translate("Description")} htmlFor="wb-description" hint="Shown on the card when it has no picture.">
            <Textarea
              id="wb-description"
              value={node.description}
              rows={3}
              maxLength={MAX_BODY_TEXT}
              onChange={(event) => onChange({ description: event.target.value })}
            />
          </Field>
        </>
      ) : (
        node.description !== "" && <p className="text-sm leading-relaxed">{node.description}</p>
      )}
      {node.linkUrl && (
        <div className="flex flex-col gap-1.5">
          <span className="text-xs text-graphite">{translate("Link")}</span>
          <a
            href={node.linkUrl}
            target="_blank"
            rel="noreferrer"
            className="rounded-lg border border-rule bg-paper px-2.5 py-1.5 font-mono text-xs break-all text-cobalt underline-offset-2 hover:underline"
          >
            {node.linkUrl}
          </a>
        </div>
      )}
    </>
  )
}

// A picture or a video: its title is the caption under it.
function MediaFields({
  node,
  link,
  editable,
  onChange,
}: {
  node: WbNode
  link: CodeLink | null
  editable: boolean
  onChange: (patch: Partial<Omit<WbNode, "id">>) => void
}) {
  const translate = useTranslations()
  const localFile = useMediaUrl(browserEdition ? node.mediaPath : null)
  const fileHref = browserEdition ? localFile.url : node.mediaPath && mediaHref(node.mediaPath)
  const attachment = node.mediaPath && attachmentFormat(node.mediaPath)

  return (
    <>
      {editable && !attachment ? (
        <>
          <Field
            label={translate("Alt text")}
            htmlFor="wb-alt"
            hint={node.mediaType === "video" ? "What this video shows, for someone who cannot see it." : "What this picture shows, for someone who cannot see it."}
          >
            <Textarea
              id="wb-alt"
              value={node.alt}
              rows={3}
              maxLength={MAX_ALT}
              onChange={(event) => onChange({ alt: event.target.value })}
            />
          </Field>
        </>
      ) : (
        node.alt !== "" && (
          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-graphite">{translate("Alt text")}</span>
            <p className="text-sm leading-relaxed">{node.alt}</p>
          </div>
        )
      )}
      {node.mediaPath && (
        <div className="flex items-center justify-between gap-2 text-xs text-graphite">
          {node.mediaWidth && node.mediaHeight && (
            <span className="tabular-nums">
              {node.mediaWidth} × {node.mediaHeight} px
            </span>
          )}
          {fileHref && <a
            href={fileHref}
            target={attachment ? undefined : "_blank"}
            download={attachment ? node.title || undefined : undefined}
            rel="noreferrer"
            className="ml-auto inline-flex items-center gap-1 text-cobalt underline-offset-2 hover:underline"
          >
            {translate(attachment ? "Download" : "Open the file") + " "}<ExternalLink aria-hidden className="size-3" />
          </a>}
        </div>
      )}
      <OwnCode link={link} />
    </>
  )
}

// An arrow's label is the panel's heading and its look is in the Style
// menu: what is left to read here is the code it links to.
function EdgeFields({ edge }: { edge: WbEdge }) {
  return <OwnCode link={edge.codeUrl ? { url: edge.codeUrl, derived: false } : null} />
}

// The code an object links to of its own accord (not the folder it was
// imported from, shown as the folder), as a card to open.
function OwnCode({ link }: { link: CodeLink | null }) {
  const translate = useTranslations()

  if (!link || link.derived) return null
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs text-graphite">{translate("Code")}</span>
      <CodeCard url={link.url} />
    </div>
  )
}

// A code link: the address of the code behind the object, opened in a new
// tab. Typing does not change the whiteboard until the address is done (on
// Enter, or on leaving the field), so nobody else sees half an address and
// one change is one step to undo. Escape puts back what was there.
function CodeField({
  codeUrl,
  link,
  editable,
  showCard = true,
  onChange,
}: {
  codeUrl: string | null
  // What the object opens: its own link, or the folder it was imported from.
  link: CodeLink | null
  editable: boolean
  // Off in the Style menu, where the panel beside it shows the card already.
  showCard?: boolean
  onChange: (codeUrl: string | null) => void
}) {
  const translate = useTranslations()

  const [draft, setDraft] = useState(codeUrl ?? "")
  const [problem, setProblem] = useState<string | null>(null)
  // Someone else (or undo) changed it: show what is there now.
  const [shown, setShown] = useState(codeUrl)
  if (shown !== codeUrl) {
    setShown(codeUrl)
    setDraft(codeUrl ?? "")
    setProblem(null)
  }

  // Shown here unless the folder it was imported from shows it already.
  const own = link && !link.derived ? link : null
  if (!editable && !own) return null

  function commit() {
    const result = codeUrlFromInput(draft)
    if ("problem" in result) return setProblem(result.problem)
    setProblem(null)
    setDraft(result.url ?? "")
    if (result.url !== codeUrl) onChange(result.url)
  }

  const hint = link?.derived
    ? "Opens the folder above. A link here opens that instead."
    : "The https link to a file or a folder. Lines too, like #L10-L20."

  return (
    <div className="flex flex-col gap-1.5">
      {editable ? (
        <Label htmlFor="wb-code" className="text-xs text-graphite">
          {translate("Code")}
        </Label>
      ) : (
        <span className="text-xs text-graphite">{translate("Code")}</span>
      )}
      {own && showCard && <CodeCard url={own.url} />}
      {editable && (
        <>
          <div className="flex items-center gap-1">
            <Input
              id="wb-code"
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              value={draft}
              placeholder="https://github.com/owner/repo/blob/main/src/file.ts"
              aria-invalid={problem ? true : undefined}
              aria-describedby="wb-code-hint"
              className="font-mono text-xs md:text-xs"
              onChange={(event) => {
                setDraft(event.target.value)
                setProblem(null)
              }}
              onBlur={commit}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || event.keyCode === 229) return
                if (event.key === "Enter") {
                  event.preventDefault()
                  commit()
                } else if (event.key === "Escape") {
                  setDraft(codeUrl ?? "")
                  setProblem(null)
                }
              }}
            />
            {codeUrl && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={translate("Remove the code link")}
                title={translate("Remove the code link")}
                onClick={() => {
                  setDraft("")
                  setProblem(null)
                  onChange(null)
                }}
              >
                <X />
              </Button>
            )}
          </div>
          <p
            id="wb-code-hint"
            role={problem ? "alert" : undefined}
            className={cn("text-xs", problem ? "text-destructive" : "text-graphite/80")}
          >
            {problem ?? hint}
          </p>
        </>
      )}
    </div>
  )
}

// A code link as a card: what it points at, whose it is, and the way there.
function CodeCard({ url, label }: { url: string; label?: string }) {
  const translate = useTranslations()

  const described = describeCodeUrl(url)
  const name = label ?? described.label
  const repository = described.repository && described.repository !== name ? described.repository : null
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      title={url}
      aria-label={translate("Open code: {0} (opens in a new tab)", repository ? `${name} in ${repository}` : name)}
      className="group/code flex items-start gap-2 rounded-lg border border-rule bg-paper px-2.5 py-1.5 outline-none transition-colors hover:border-cobalt focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Code aria-hidden className="mt-0.5 size-3.5 shrink-0 text-graphite group-hover/code:text-cobalt" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-mono text-xs break-all text-ink">{name}</span>
        {repository && <span className="truncate text-xs text-graphite">{repository}</span>}
      </span>
      <span className="inline-flex shrink-0 items-center gap-1 text-xs text-cobalt group-hover/code:underline">
        {translate("Open") + " "}<ExternalLink aria-hidden className="size-3" />
      </span>
    </a>
  )
}

function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string
  htmlFor: string
  hint?: string
  children: React.ReactNode
}) {
  const translate = useTranslations()
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={htmlFor} className="text-xs text-graphite">
        {label}
      </Label>
      {children}
      {hint && <p className="text-xs text-graphite/80">{translate(hint)}</p>}
    </div>
  )
}

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  const translate = useTranslations()
  return (
    <div className="flex flex-col gap-1.5">
      <Label className="text-xs text-graphite">{translate(label)}</Label>
      <ToggleGroup
        aria-label={translate(label)}
        variant="outline"
        size="sm"
        spacing={0}
        value={[value]}
        // One option is always on: clicking the active one changes nothing.
        onValueChange={(next) => {
          const picked = next.find((item) => item !== value) as T | undefined
          if (picked) onChange(picked)
        }}
      >
        {options.map((option) => (
          <ToggleGroupItem
            key={option.value}
            value={option.value}
            className="flex-1 data-pressed:border-cobalt data-pressed:bg-accent data-pressed:text-ink"
          >
            {translate(option.label)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  )
}

function ColorField({ value, onChange }: { value: ColorKey; onChange: (color: ColorKey) => void }) {
  const translate = useTranslations()

  return (
    <div className="flex flex-col gap-1.5">
      <Label className="text-xs text-graphite">
        {translate("Color") + " "}<span className="text-ink">{translate(COLORS[value].label)}</span>
      </Label>
      <div role="radiogroup" aria-label={translate("Color")} className="flex flex-wrap gap-1.5">
        {COLOR_KEYS.map((key) => (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={value === key}
            aria-label={translate(COLORS[key].label)}
            title={translate(COLORS[key].label)}
            onClick={() => onChange(key)}
            className={cn(
              "size-7 rounded-md border outline-none transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 disabled:hover:scale-100",
              value === key && "ring-2 ring-cobalt ring-offset-2 ring-offset-sheet"
            )}
            style={{ borderColor: COLORS[key].stroke, backgroundColor: COLORS[key].fill }}
          />
        ))}
      </div>
    </div>
  )
}

function NodeAttachments({
  node,
  context,
  editable,
  patch,
}: {
  node: WbNode
  context: WhiteboardContext
  editable: boolean
  patch: (change: Partial<WbNode>) => void
}) {
  const t = useTranslations()
  const [busy, setBusy] = useState(false)
  const list = node.attachments ?? []
  async function add(files: File[]) {
    if (!editable || busy || !files.length) return
    if (files.length + list.length > 100) return toast.error(t("Up to 100 attachments per shape."))
    if (files.some((file) => file.size > ATTACHMENT_MAX_BYTES)) return toast.error(t("This attachment is larger than 10 MB."))
    setBusy(true)
    try {
      const attachments = [...list]
      for (const file of files) {
        const format = attachmentFormat(file.name) ?? { extension: "bin", type: "application/octet-stream" }
        const path = mediaPath({ ...context, documentId: context.whiteboardId }, crypto.randomUUID(), format.extension)
        await uploadMedia(new File([file], file.name, { type: format.type }), path, {
          onProgress: () => {},
          signal: new AbortController().signal,
        })
        attachments.push({ name: file.name, path })
      }
      patch({ attachments })
    } catch {
      toast.error(t("This browser could not save your file."))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section data-attachments="" className="grid gap-2 border-t border-rule p-4 text-sm">
      {node.kind === "plain" && (
        <details open={!!node.description} className="text-graphite">
          <summary className="cursor-pointer text-xs">{t("Speaker notes")}</summary>
          <Textarea
            id="node-notes" aria-label={t("Speaker notes")}
            readOnly={!editable}
            rows={2}
            value={node.description}
            onChange={(e) => patch({ description: e.target.value })}
          />
        </details>
      )}
      <div className="flex justify-between">
        <strong>
          {t("Attachments")} · {list.length}
        </strong>
        {editable && (
          <label className="relative cursor-pointer text-cobalt focus-within:ring-2">
            {t(busy ? "Working…" : "Attach files")}
            <input
              type="file"
              multiple
              disabled={busy}
              className="absolute inset-0 w-full cursor-pointer opacity-0"
              onChange={(e) => {
                void add(Array.from(e.target.files ?? []))
                e.target.value = ""
              }}
            />
          </label>
        )}
      </div>
      {editable && <p className="text-xs text-graphite">{t("Any file type, up to 10 MB per file and 100 files per node.")}</p>}
      {list.map((file, index) => (
        <div key={file.path} className="flex items-center gap-1">
          <AttachmentDownload file={file} />
          {editable && (
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={busy}
              aria-label={t("Remove attachment")} title={t("Remove {0}",file.name)}
              onClick={() => patch({ attachments: list.filter((_, i) => i !== index) })}
            >
              <X />
            </Button>
          )}
        </div>
      ))}
    </section>
  )
}

function AttachmentDownload({ file }: { file: { name: string; path: string } }) {
  const t = useTranslations()
  const { url, failed } = useMediaUrl(file.path)
  return (
    <a className="min-w-0 flex-1 truncate text-cobalt underline" title={t("Download {0}",file.name)} download={file.name} href={url ?? undefined}>
      {file.name}
      {failed ? " · " + t("File unavailable") : ""}
    </a>
  )
}
