"use client"

import { InlineTypeTools } from "./inline-type-tools"
import { useTranslations } from "@/lib/i18n/client"
import "@xyflow/react/dist/style.css"

import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  Controls,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  SelectionMode,
  ViewportPortal,
  useNodesInitialized,
  useUpdateNodeInternals,
  useReactFlow,
  useStoreApi,
} from "@xyflow/react"
import {NoteExport} from "./note-export"
import { Download,Lock,LockOpen, ChevronsUp,ChevronsDown, StickyNote, Plus, CircleDot, Copy, Map as MapIcon, Eraser, Layers3, Lasso, LayoutGrid, Pencil, Trash2 } from "lucide-react"
import dynamic from "next/dynamic"
import { useTheme } from "next-themes"
import { layouts, placeDiagram, traceLinks, type Layout } from "@/lib/whiteboard/diagram-layout"
import { edgesMap, nodesMap, patchYMap, toYMap } from "@/lib/whiteboard/schema"
import { useRouter } from "next/navigation"
import { useCallback, useLayoutEffect, useEffect, useEffectEvent, useMemo, useRef, useState } from "react"
import { toast } from "sonner"
import { notifyTrash } from "@/lib/trash-notification"

import { writeMermaidPages } from "@/app/[org]/[project]/import-actions"
import { readLinkCard } from "@/app/[org]/[project]/link-actions"
import type { EditorUser } from "@/components/editor/text-editor"
import { useShowRefusal } from "@/components/limit-refusal"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import type { DocProvider } from "@/lib/sync/doc-provider"
import { useDocumentStore } from "@/lib/documents/store"
import type { ProjectSource } from "@/lib/github/source"
import { useProjectAddresses } from "@/components/project-addresses"
import { adoptions } from "@/lib/whiteboard/adopt"
import { visibleInLayers } from "@/lib/whiteboard/layers"
import { arrange } from "@/lib/whiteboard/arrange"
import { collectClip, placeClip, type Clip } from "@/lib/whiteboard/clipboard"
import type { Diagram } from "@/lib/mermaid/diagram"
import { drawDiagramBeside } from "@/lib/mermaid/draw"
import { looksLikeMermaid } from "@/lib/mermaid/parse"
import type { WhiteboardContext } from "@/lib/whiteboard/description-document"
import { setLocked } from "@/lib/whiteboard/lock"
import { isFreePlanStorageLimit, MEDIA_ACCEPT, mediaDocumentId } from "@/lib/whiteboard/media"
import { nearestBox, placeNext, type Direction } from "@/lib/whiteboard/keyboard-drawing"
import { parallelOffsets } from "@/lib/whiteboard/edge-path"
import { setPreferences, useCanvasPreferences } from "@/lib/whiteboard/preferences"
import { boundaryIdentity } from "@/lib/whiteboard/nested"
import { sidesOf } from "@/lib/whiteboard/sides"
import { copyMediaTo } from "@/lib/whiteboard/media-upload"
import { COLORS, DEFAULT_SIZE, LINK_PLAIN_HEIGHT, parseLinkUrl, type ColorKey, type NodeKind, type WbEdge, type WbNode } from "@/lib/whiteboard/schema"
import {
  useWhiteboard,
  type FlowEdge,
  type FlowNode,
} from "@/lib/whiteboard/use-whiteboard"

import { WhiteboardActionsContext, type NameEnd } from "./actions-context"
import { DrawingSurface, InkNode, insideLasso, LayerPanel } from "./canvas-tools"
import { Cursors } from "./cursors"
import { edgeTypes } from "./edge"
import { HintBar, isModKey, KEYS, type HintState } from "./hint-bar"
import { freeSpot } from "@/lib/whiteboard/content"
import { editTopics,topicFields,structures,type TopicCommand } from "@/lib/whiteboard/topics"
import { NODE_SHAPES, SHAPE_LABELS, shapeGeometry } from "@/lib/whiteboard/shapes"
import { Settings2, Check, Tag, Paperclip, Palette, Ellipsis, GitBranch, Shapes } from "lucide-react"
import { alignBoxes, alignments, snapper, type Guide } from "@/lib/whiteboard/alignment"
import { newNote } from "@/lib/whiteboard/note-doc"
import { NoteTools } from "./sticky"
import { NodePaint } from "./paint"
import { InsertMenu,items,ToolRing,type Item,type Point,type Popup,type ToolKey } from "./quick-tools"
import { ConnectorTools, type Palette as PaletteMenu } from "./connector-tools"
import { SelectionBar } from "./selection-bar"
import { useCanvasZoom, ZoomReadout, MIN_ZOOM, MAX_ZOOM } from "./canvas-zoom"
import { Inspector } from "./inspector"
import { mediaOnClipboard } from "./media-release"
import { nodeTypes } from "./nodes"
import { BoundaryNode, connectionBelongsOnCanvas, ExpandedCanvasNode, useNestedCanvas } from "./nested-canvas"
import { PagePeek } from "./page-peek"
import { PanelResizer, usePanelWidth } from "./panel-resizer"
import { ShortcutSheet, useShortcutsOpen } from "./shortcuts"
import { useHeldContent } from "./use-held-content"
import { useLocked } from "./use-locked"
import { useMediaUploads } from "./use-media-uploads"
import { CanvasMenu, WhiteboardTools, type Addition } from "./whiteboard-menus"

// Asked only when Mermaid is pasted, so loaded then.
const MermaidPasteDialog = dynamic(
  () => import("./mermaid-paste-dialog").then((module) => module.MermaidPasteDialog),
  { ssr: false }
)

const canvasNodeTypes = { ...nodeTypes, "wb-boundary": BoundaryNode, "wb-expanded": ExpandedCanvasNode, "wb-ink": InkNode }

const PASTE_OFFSET = 24
// The dots on the sheet, which a dragged box snaps to. The arrow keys nudge
// by less, for the box that has to sit just so; Shift+arrow by one dot.
const GRID = 20
const NUDGE = 5
const BIG_NUDGE = GRID
const FIT_VIEW = { maxZoom: 1, padding: 0.2 }
// The middle mouse button. The left one draws a selection, and the right
// one opens the menu of what can be added (whiteboard-menus.tsx).
const PAN_BUTTONS = [1]

// Where typing belongs to the text, not to the canvas.
const TYPING = "input, textarea, select, [contenteditable=true], [role=dialog], [role=menu], [role=listbox]"
// Controls that use Enter, Space and the arrow keys themselves. A video that
// has the focus seeks with the arrows.
const OWN_KEYS = "button, a, video, [role=separator], [role=radio]"

// The hint bar shows for this many selections in a browser.
const SELECTIONS_KEY = "subcanvas:hinted-selections"
const HINTED_SELECTIONS = 5

// Said to an editor who tries to add something to a locked whiteboard.
const LOCKED_MESSAGE = "This whiteboard is locked. To change it, click Locked at the top right."

// Shared by every whiteboard in the tab, so objects can be pasted across them.
let clipboard: Clip | null = null

export type WhiteboardProps = {
  provider: DocProvider
  editable: boolean
  context: WhiteboardContext
  user: EditorUser
  // The repository the project was imported from, if it was: a box drawn
  // for one of its folders links to that folder.
  repository: ProjectSource | null
  // The trail of sheets above this one. It belongs on the canvas, in the same
  // space as the tools: laid out against the whole area instead, it slides
  // over the tools whenever the object panel opens.
  breadcrumb?: React.ReactNode
}

export default function Whiteboard(props: WhiteboardProps) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  )
}

function Canvas({ provider, editable, context, user, repository, breadcrumb }: WhiteboardProps) {
  const translate = useTranslations()
  const ariaLabelConfig = useMemo<NonNullable<React.ComponentProps<typeof ReactFlow>["ariaLabelConfig"]>>(() => ({
    "controls.ariaLabel": translate("Control Panel"),
    "controls.zoomIn.ariaLabel": translate("Zoom In"),
    "controls.zoomOut.ariaLabel": translate("Zoom Out"),
    "controls.fitView.ariaLabel": translate("Fit View"),
    "controls.interactive.ariaLabel": translate("Toggle Interactivity"),
    "node.a11yDescription.default": translate("Press enter or space to select a node. Press delete to remove it and escape to cancel."),
    "node.a11yDescription.keyboardDisabled": translate("Press enter or space to select a node. You can then use the arrow keys to move the node around. Press delete to remove it and escape to cancel."),
    "node.a11yDescription.ariaLiveMessage": ({ direction, x, y }) =>
      translate("Moved selected node {0}. New position, x: {1}, y: {2}", translate(direction), x, y),
    "edge.a11yDescription.default": translate("Press enter or space to select an edge. You can then press delete to remove it or escape to cancel."),
    "minimap.ariaLabel": translate("Mini Map"),
    "handle.ariaLabel": translate("Handle"),
  }), [translate])

  // Someone who may edit is always editing, unless the whiteboard is locked
  // (lib/whiteboard/lock.ts), which holds for everyone until it is unlocked.
  const locked = useLocked(provider.doc)
  const canEdit = editable && !locked

  const showRefusal = useShowRefusal()
  const documents = useDocumentStore()
  const preferences = useCanvasPreferences()
  const browser = Boolean(documents.readWhiteboard)
  const snapEnabled = !browser || preferences.snap
  const paper = !browser || preferences.background === "paper" ? "var(--paper)" : preferences.background === "warm"
    ? "color-mix(in oklab, var(--paper) 93%, #d99118)" : "color-mix(in oklab, var(--paper) 94%, var(--ink))"
  const followHeld = useHeldContent(context)
  const wb = useWhiteboard(provider.doc, canEdit, followHeld)
  const flow = useReactFlow<FlowNode, FlowEdge>()
  const store = useStoreApi()
  const router = useRouter()
  const addresses = useProjectAddresses()
  const liveWhiteboards = useMemo(() => browser
    ? new Set(documents.listDocuments?.().filter(doc => doc.type === "whiteboard" && addresses.code(doc.id)).map(doc => doc.id))
    : undefined, [addresses, browser, documents])

  const { resolvedTheme } = useTheme()
  const root = useRef<HTMLDivElement>(null)
  const wrapper = useRef<HTMLDivElement>(null)
  // Where the pointer is while it is over the canvas, for paste.
  const pointer = useRef<{ x: number; y: number } | null>(null)
  const pasteCount = useRef(0)
  const filePicker = useRef<HTMLInputElement>(null)
  // Where the canvas was right-clicked to add a picture, while the file
  // dialog is open.
  const mediaAt = useRef<{ x: number; y: number } | null>(null)
  // True while files are being dragged over the canvas.
  const [dropping, setDropping] = useState(false)
  const [inspectorFor, setInspectorFor] = useState<string | null>(null)
  const [dismissed, setDismissed] = useState<string | null>(null)
  // Mermaid pasted here, waiting for the person to say it should be drawn.
  const [pastedMermaid, setPastedMermaid] = useState<string | null>(null)
  // The node whose name is being typed on the canvas, and the box drawn with
  // Tab a moment ago, which Escape takes away again while it has no name.
  const [{id:naming, caret,notePoint}, editName] = useState<{id:string|null;caret?:number;notePoint?:{left:number;top:number}}>({id:null})
  const setNaming = useCallback((id:string|null, caret?:number)=>editName({id,caret}),[])
  const drawn = useRef<string | null>(null)
  // Link cards whose page is still being read.
  const [pendingLinks, setPendingLinks] = useState<ReadonlySet<string>>(new Set())
  const [shortcutsOpen, setShortcutsOpen] = useShortcutsOpen()
  const panel = usePanelWidth(root)
  const [mapOpen, setMapOpen] = useState(false)
  const [pinMode, setPinMode] = useState(false)
  const previousInsertion=useRef<Item|null>(null)
  const [continuous,setContinuous]=useState(false)
  const dragCopy=useRef<{id:string;start:Point;clip:Clip}|null>(null)
  const [brush,setBrush]=useState<Partial<WbNode>|null>(null)
  const [batchColor,setBatchColor]=useState(false)
  const [shapeToDraw, setShapeToDraw] = useState<NodeKind | null>(null)
  const [ring, setRing] = useState<Popup|null>(null)
  const [menu,setMenu]=useState<(Point&{at:Point|null})|null>(null)
  const [palette,setPalette]=useState<PaletteMenu>(null)
  const [outline,setOutline]=useState<WbNode["shape"]>("rectangle")
  const [panning,setPanning]=useState(false)
  const [connecting,setConnecting]=useState<string|null>(null)
  const pressedAt=useRef<Point|null>(null)
  const magnet = useRef<{id:string; origin:Point; offset:Point; snap:ReturnType<typeof snapper>}|null>(null)
  const [guides,setGuides]=useState<{lines:Guide[];origin:Point}|null>(null)
  const branchDrag=useRef<{id:string;start:Point;positions:Map<string,Point>}|null>(null)
  const hold=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
  const heldAt=useRef<Point|null>(null)
  const cancelHold=useCallback(()=>{clearTimeout(hold.current);heldAt.current=null},[])
  useEffect(()=>{
    window.addEventListener("pointerup",cancelHold,true)
    window.addEventListener("pointercancel",cancelHold,true)
    window.addEventListener("blur",cancelHold)
    return ()=>{cancelHold();window.removeEventListener("pointerup",cancelHold,true);window.removeEventListener("pointercancel",cancelHold,true);window.removeEventListener("blur",cancelHold)}
  },[cancelHold])
  const gesture = useRef<{ time: number; points: { x: number; y: number }[] } | null>(null)
  const lastTap = useRef(0)
  const [layersOpen, setLayersOpen] = useState(false)
  const [drawing, setDrawing] = useState<"pen" | "eraser" | "lasso" | null>(null)
  const [brushColor, setBrushColor] = useState<ColorKey>("blue")
  const [brushWidth, setBrushWidth] = useState(3)

  // React Flow's own fit on mount measures before every node has a size, so
  // a sheet opened with the sidebar beside it came up off centre. Fit again
  // once every node has been measured, once per sheet.
  const nodesInitialized = useNodesInitialized()
  const fittedFor = useRef<string | null>(null)
  useEffect(() => {
    if (!nodesInitialized || fittedFor.current === context.whiteboardId) return
    fittedFor.current = context.whiteboardId
    if (browser) {
      try {
        const saved = JSON.parse(localStorage.getItem("canvas-view:"+context.whiteboardId) ?? "null")
        if (saved && [saved.x,saved.y,saved.zoom].every(Number.isFinite) && saved.zoom>0) {
          void flow.setViewport(saved)
          return
        }
      } catch { /* Fit an invalid or missing viewport. */ }
    }
    if (!context.focus) void flow.fitView(FIT_VIEW)
  }, [browser, nodesInitialized, context.whiteboardId, context.focus, flow])

  const motion = typeof matchMedia !== "undefined" && preferences.motion === "full" && matchMedia("(prefers-reduced-motion: reduce)").matches ? "reduced" : preferences.motion
  const duration = useCallback((ms:number) => motion === "full" ? ms : motion === "reduced" ? Math.min(100,ms) : 0,[motion])
  const focused = useRef<string | null>(null)
  const focusObject = useEffectEvent((id: string) => {
    const node = flow.getInternalNode(id)
    const edge = flow.getEdge(id)
    if (!node && !edge) return
    wb.setNodes(rows => rows.map(row => ({ ...row, selected: row.id === id })))
    wb.setEdges(rows => rows.map(row => ({ ...row, selected: row.id === id })))
    const target = node?.internals.positionAbsolute
    if (target) void flow.setCenter(target.x + (node.measured.width ?? 0) / 2, target.y + (node.measured.height ?? 0) / 2, { zoom: flow.getZoom(), duration: duration(240) })
    else if (edge) void flow.fitView({ ...FIT_VIEW, nodes: [{ id: edge.source }, { id: edge.target }], duration: duration(300) })
  })
  useEffect(() => {
    const id = context.focus
    // Consume a route once. Subsequent sidebar clicks must win over the old URL.
    if (!id) focused.current = null
    else if (id !== focused.current && nodesInitialized && (flow.getInternalNode(id) || flow.getEdge(id))) {
      focused.current = id
      focusObject(id)
    }
  }, [context.focus, flow, nodesInitialized, wb])
  useEffect(() => {
    const onFocus = (event: Event) => {
      focused.current = context.focus ?? null
      focusObject((event as CustomEvent<string>).detail)
    }
    window.addEventListener("zihuabu-outline-focus", onFocus)
    return () => window.removeEventListener("zihuabu-outline-focus", onFocus)
  }, [context.focus])

  // A saved desktop viewport can put every object outside a smaller window.
  // Respect deliberate panning. Only check on initial layout and size changes.
  useEffect(() => {
    const element = wrapper.current
    if (!browser || !element || !nodesInitialized) return
    let timer: ReturnType<typeof setTimeout>
    const observer = new ResizeObserver(() => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        const { width, height } = element.getBoundingClientRect()
        if (!width || !height) return
        const view = flow.getViewport()
        const visible = flow.getNodes().filter(n => !n.hidden && !n.parentId)
        const intersects = visible.some(n => {
          const x = n.position.x * view.zoom + view.x, y = n.position.y * view.zoom + view.y
          return x < width - 12 && y < height - 12 &&
            x + (n.measured?.width ?? 160) * view.zoom > 12 && y + (n.measured?.height ?? 64) * view.zoom > 12
        })
        if (visible.length && !intersects) void flow.fitView({...FIT_VIEW, duration: 0})
      }, 340)
    })
    observer.observe(element)
    return () => { observer.disconnect(); clearTimeout(timer) }
  }, [browser, flow, nodesInitialized])

  function lock(next: boolean) {
    setLocked(provider.doc, next)
    toast.message(next ? translate("Locked. Nothing here changes until someone unlocks it.") : translate("Unlocked."))
  }

  // On a touch screen a finger that starts on a box pans past it, as it does
  // on the paper, unless the box was tapped first: a box moves only once it
  // is selected. With a mouse, any box can be dragged.
  const [coarse] = useState(() => matchMedia("(pointer: coarse)").matches)
  const visible = useMemo(() => visibleInLayers(wb.nodes.map(({ data }) => data.wb),
    wb.edges.flatMap(({ data }) => data ? [data.wb] : []), wb.layers), [wb.nodes, wb.edges, wb.layers])
  const nodes = useMemo(() => {
    const ids = new Set(visible.nodes.map(({ id }) => id))
    const layers=new Map(wb.layers.map((l,i)=>[l.id,{...l,index:i+1}]))
    return wb.nodes.filter(n => ids.has(n.id)).map(n=>{
      // Keep handle bounds through edits that arrive before the first resize
      // notification, e.g. quickly typing and tabbing through several shapes.
      if (browser && !n.measured && n.width && n.height)
        n = { ...n, measured: { width: n.width, height: n.height } }
      const layer=layers.get(n.data.wb.layer??"")
      if (!layer) return coarse && !n.selected ? {...n,draggable:false} : n
      return {...n,zIndex:(n.zIndex??0)+layer.index,style:{...n.style,opacity:layer.opacity},
        ...(layer.locked?{selected:false,draggable:false,selectable:false,connectable:false}:coarse&&!n.selected?{draggable:false}:{})}
    })
  }, [browser, coarse, wb.nodes, wb.layers, visible.nodes])

  const nested = useNestedCanvas(context.whiteboardId, nodes, wb, provider.doc, canEdit, !browser || preferences.showPorts, liveWhiteboards)

  // Every arrow by the sides its nodes face each other with, where the nodes
  // are now, a node being dragged included, so an arrow follows a box round
  // instead of looping back across it (lib/whiteboard/sides.ts).
  const routes = useMemo(() => {
    const byId = new Map(nested.stableNodes.map((node) => [node.id, node]))
    const absolute = (node: FlowNode, drag?:Map<string,Point>) => {
      let { x, y } = drag?.get(node.id) ?? node.position
      for (let parent = node.parentId && byId.get(node.parentId); parent; parent = parent.parentId && byId.get(parent.parentId)) {
        const p=drag?.get(parent.id)??parent.position
        x += p.x
        y += p.y
      }
      const size = DEFAULT_SIZE[node.data.wb.kind]
      return {
        x,
        y,
        width: node.measured?.width ?? node.width ?? node.data.wb.width ?? size.width ?? 0,
        height: node.measured?.height ?? node.height ?? node.data.wb.height ?? size.height ?? 0,
      }
    }
    const ids = new Set(visible.edges.map(({ id }) => id))
    const visibleEdges = nested.edges.filter(edge=>(nested.scene || ids.has(edge.id))&&!byId.get(edge.source)?.data.wb.concealed&&!byId.get(edge.target)?.data.wb.concealed)
    const layers=new Map(wb.layers.map(l=>[l.id,l]))
    const lanes = parallelOffsets(visibleEdges, (edge) => edge, ({ data }) => data?.wb.shape === "step" && !data.wb.points?.length)
    const linked = new Map<string,number[]>()
    const route = (edge:typeof visibleEdges[number],drag?:Map<string,Point>) => {
      const layer=layers.get(edge.data?.wb.layer??"")
      if(layer) edge={...edge,style:{...edge.style,opacity:layer.opacity},...(layer.locked?{selected:false,reconnectable:false,selectable:false}:{})}
      if(edge.data?.wb.branch) edge={...edge,selectable:false,reconnectable:false}
      const source = byId.get(edge.source)
      const target = byId.get(edge.target)
      if (!source || !target || !edge.data) return edge
      const sides = sidesOf(edge.data.wb, absolute(source,drag), absolute(target,drag))
      const lane = lanes.get(edge.id)
      return sides.sourceHandle === edge.sourceHandle && sides.targetHandle === edge.targetHandle && lane === undefined
        ? edge : { ...edge, ...sides, data: lane === undefined ? edge.data : { ...edge.data, lane } }
    }
    const base=visibleEdges.map((edge,i)=>{
      if(nested.scene)for(const id of [edge.source,edge.target]){
        for(let n=byId.get(id);n;n=n.parentId?byId.get(n.parentId):undefined){
          const list=linked.get(n.id)??[]
          list.push(i)
          linked.set(n.id,list)
        }
      }
      return route(edge)
    })
    return {base,linked,route,visibleEdges}
  }, [nested.stableNodes, nested.edges, nested.scene, visible.edges,wb.layers])
  // During an inner drag only the incident routes can change.
  const edges=useMemo(()=>{
    if(!nested.draft.size)return routes.base
    const result=routes.base.slice()
    const changed=new Set<number>()
    for(const id of nested.draft.keys())for(const index of routes.linked.get(id)??[])changed.add(index)
    for(const index of changed)result[index]=routes.route(routes.visibleEdges[index],nested.draft)
    return result
  },[routes,nested.draft])

  const displayed=useMemo(()=>nested.nodes.map(node=>{
    const object=node.data.wb
    // Keep the stored link so restoring the document restores its entry point.
    const n=liveWhiteboards && object.docId && object.docType === "whiteboard" && !liveWhiteboards.has(object.docId)
      ? {...node,data:{...node.data,wb:{...object,docId:null,docType:null,expanded:false}}} : node
    const note=n.data.wb.note
    if(n.data.wb.concealed)return {...n,hidden:true,selected:false}
    if(!note)return n
    return {...n,zIndex:(n.zIndex??0)+(note.order??0),...(note.locked?{draggable:false,connectable:false,deletable:false}: {})}
  }),[nested.nodes,liveWhiteboards])
  const selectedNodes = useMemo(() => displayed.filter((node) => node.selected), [displayed])
  const selectedEdges = useMemo(() => edges.filter((edge) => edge.selected), [edges])

  const [toolsOpen, setToolsOpen] = useState(false)
  const [trace, setTrace] = useState<Parameters<typeof traceLinks>[2] | "Off">("Off")
  const [hover, setHover] = useState<string | null>(null)
  const [alt, setAlt] = useState(false)
  const [proposal, setProposal] = useState<{ id: string; key: string; x: number; y: number; sourceX: number; sourceY: number } | null>(
    null
  )
  useEffect(() => {
    if (!browser) return
    const down = (e: KeyboardEvent) => {
      if (e.key === "Alt") setAlt(true)
    }
    const up = (e: KeyboardEvent) => {
      if (e.key === "Alt") setAlt(false)
    }
    const blur = () => setAlt(false)
    window.addEventListener("keydown", down)
    window.addEventListener("keyup", up)
    window.addEventListener("blur", blur)
    return () => {
      window.removeEventListener("keydown", down)
      window.removeEventListener("keyup", up)
      window.removeEventListener("blur", blur)
    }
  }, [browser])
  const focusId = alt ? hover : trace !== "Off" ? selectedNodes[0]?.id : null
  const highlighted = useMemo(() => {
    if (!focusId) return null
    const ids = traceLinks(
      focusId,
      edges.map((e) => ({ ...e, direction: e.data?.wb.direction })),
      trace === "Off" ? "Both ways" : trace
    )
    const parents = new Map(nested.nodes.map((n) => [n.id, n.parentId]))
    for (const id of ids) if (parents.get(id)) ids.add(parents.get(id)!)
    return ids
  }, [focusId, trace, edges, nested.nodes])
  const transitions = useRef(new Map<string, { x: number; y: number }>())
  const lastFrames = useRef("")
  const animating = useRef<Animation[]>([])
  const layoutRequested = useRef(false)
  const frameKey = [...(nested.scene?.frames.keys() ?? [])].join("|")
  const updateHandles=useUpdateNodeInternals()
  useEffect(() => {
    if (!browser || !edges.length) return
    const frame = requestAnimationFrame(() => {
      const missing = new Set<string>()
      for (const edge of flow.getEdges()) {
        for (const id of [edge.source, edge.target]) {
          const node = flow.getInternalNode(id)
          if (node && !node.internals.handleBounds && /^[a-z0-9_:%./-]+$/i.test(id)) missing.add(id)
        }
      }
      if (missing.size) updateHandles([...missing])
    })
    return () => cancelAnimationFrame(frame)
  }, [browser, edges.length, flow, updateHandles])
  // Firefox can receive the old handle bounds when a plain node is
  // replaced by a frame. Remeasure the actual endpoints in one batch.
  useEffect(()=>{
    if(!browser || !frameKey) return
    const ids=new Set<string>()
    for(const edge of flow.getEdges()) {
      if (edge.source.includes("/")!==edge.target.includes("/")) {
        ids.add(edge.source)
        ids.add(edge.target)
      }
    }
    if(ids.size) updateHandles([...ids].filter(id=>/^[a-z0-9_:%./-]+$/i.test(id)))
  },[browser,frameKey,flow,updateHandles])
  useLayoutEffect(() => {
    if (!browser || motion === "none" || nested.nodes.length > 450) return
    const animate = lastFrames.current !== frameKey || layoutRequested.current
    lastFrames.current = frameKey
    layoutRequested.current = false
    const before = transitions.current
    transitions.current = new Map(nested.nodes.map((n) => [n.id, n.position]))
    if (!animate || !before.size || nested.nodes.length > 450) return
    animating.current.forEach((a) => a.cancel())
    animating.current = []
    wrapper.current?.querySelectorAll<HTMLElement>(".react-flow__node").forEach((el) => {
      const id = el.dataset.id!
      const p = before.get(id),
        next = transitions.current.get(id)
      if (!next || (p && p.x === next.x && p.y === next.y)) return
      const frames =
        p && motion === "full"
          ? [{ translate: p.x - next.x + "px " + (p.y - next.y) + "px" }, { translate: "0px 0px" }]
          : [
              { opacity: 0, scale: motion === "full" ? "0.96" : "1" },
              { opacity: 1, scale: "1" },
            ]
      animating.current.push(el.animate(frames, { duration: motion === "full" ? 245 : 90, easing: "cubic-bezier(.22,1,.36,1)" }))
    })
  }, [browser, motion, frameKey, nested.nodes])
  function applyLayout(kind: Layout) {
    if (!canEdit) return
    const picked = selectedNodes.length > 1 ? selectedNodes : nested.nodes.filter((n) => !n.parentId)
    const boxes = picked
      .filter((n) => n.selectable !== false && !n.data.port)
      .map((n) => ({ id: n.id, ...boxOf(n), parentId: n.parentId ?? null }))
    if (boxes.length < 2 || boxes.some((n) => n.parentId !== boxes[0].parentId)) {
      toast.message(translate("Choose at least two shapes on the same level."))
      return
    }
    const positions = placeDiagram(
      boxes,
      edges.map((e) => ({ ...e, direction: e.data?.wb.direction })),
      kind
    )
    const owner = nested.child(boxes[0].id)
    const inset = nested.scene?.frames.get(boxes[0].parentId ?? "")?.inset
    layoutRequested.current = true
    nested.modify(owner?.board ?? context.whiteboardId, (doc) => {
      for (const [id, p] of positions) {
        const node = nodesMap(doc).get(nested.child(id)?.original ?? id)
        if (node) patchYMap(node, { x: p.x - (inset?.x ?? 0), y: p.y - (inset?.y ?? 0) })
      }
    })
    setToolsOpen(false)
    requestAnimationFrame(() => void flow.fitView({ ...FIT_VIEW, duration: duration(300) }))
  }

  // The panel shows when exactly one object is selected.
  const selection = useMemo(() => {
    if (selectedNodes.length + selectedEdges.length !== 1) return null
    const picked: { node: WbNode } | { edge: WbEdge } = selectedNodes[0]
      ? { node: selectedNodes[0].data.wb }
      : { edge: selectedEdges[0].data!.wb }
    return picked
  }, [selectedNodes, selectedEdges])
  const selectedId = selection ? ("node" in selection ? selection.node.id : selection.edge.id) : null

  useEffect(()=>{
    if(!browser)return
    const owner=selectedId ? nested.child(selectedId) : null
    window.dispatchEvent(new CustomEvent("zihuabu-selection",{detail:{board:owner?.board??context.whiteboardId,id:owner?.original??selectedId}}))
  },[browser,context.whiteboardId,selectedId]) // eslint-disable-line react-hooks/exhaustive-deps

  // Opening the inspector reduces the usable canvas. Keep the selected
  // shape visible without changing its coordinates or zoom.
  useCanvasZoom(wrapper, browser, motion === "full", preferences.zoomStep)
  const panelOpen = (browser ? !!selectedId && inspectorFor === selectedId : selectedId !== dismissed) && !naming
  const inspecting = panelOpen && selectedNodes.length === 1 ? selectedId : null
  const adjusting = useRef(false)
  const lastDrop = useRef(-Infinity)
  useEffect(() => {
    const id = naming ?? inspecting
    if (!browser || !id) return
    const reposition = () => {
      const canvas = wrapper.current
      const node = flow.getInternalNode(id)
      if (!canvas || !node || node.dragging || adjusting.current || node.data.nested) return
      const view = canvas.getBoundingClientRect()
      const sheet = root.current?.querySelector("[data-object-settings]")?.getBoundingClientRect()
      const bottom = sheet && sheet.left < view.right - 1 ? sheet.top : view.bottom
      const { x, y } = flow.flowToScreenPosition(node.internals.positionAbsolute)
      const viewport = flow.getViewport()
      const shift = (start: number, size: number, min: number, max: number) =>
        size > max - min ? (min + max - size) / 2 - start : Math.max(min - start, Math.min(0, max - start - size))
      const dx = shift(x, (node.measured.width ?? 160) * viewport.zoom, view.left + 18, view.right - 18)
      const dy = shift(y, (node.measured.height ?? 64) * viewport.zoom, view.top + 60, bottom - (bottom < view.bottom ? 12 : 68))
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
        void flow.setViewport({ ...viewport, x: viewport.x + dx, y: viewport.y + dy }, { duration: duration(160) })
      }
    }
    // A second click may be a double-click to rename or open the shape.
    const timer = window.setTimeout(reposition, naming ? 40 : 310)
    const cancel = () => clearTimeout(timer)
    window.addEventListener("pointerdown", cancel, { once: true })
    window.addEventListener("wheel", cancel, { once: true })
    return () => {
      cancel()
      window.removeEventListener("pointerdown", cancel)
      window.removeEventListener("wheel", cancel)
    }
  }, [browser, naming, inspecting, flow, duration, panel.width])

  // How many times something was selected here while nothing was, in this
  // browser, for the hint bar (below).
  const [selections, setSelections] = useState(() => {
    try { return Number(localStorage.getItem(SELECTIONS_KEY)) || 0 } catch { return 0 }
  })
  const hadSelection = useRef(false)
  const hintsWanted = selections <= HINTED_SELECTIONS

  // Closing the panel lasts until the selection moves off that object.
  const onSelectionChange = useCallback(
    ({ nodes, edges }: { nodes: FlowNode[]; edges: FlowEdge[] }) => {
      setInspectorFor(current => nodes.length + edges.length === 1 && (nodes[0]?.id ?? edges[0]?.id) === current ? current : null)
      setDismissed((current) =>
        current && [...nodes, ...edges].some((item) => item.id === current) ? current : null
      )
      setPalette(null)
      const has = nodes.length + edges.length > 0
      if (has && !hadSelection.current)
        setSelections((count) => {
          try { localStorage.setItem(SELECTIONS_KEY, String(count + 1)) } catch { /* optional */ }
          return count + 1
        })
      hadSelection.current = has
    },
    []
  )

  // The page open in a pop-up over the whiteboard, if any.
  const [peek, setPeek] = useState<string | null>(null)

  // How an object's page opens is the object's own setting (R4.8):
  // whiteboards and "full page" pages navigate, extending the breadcrumb
  // trail; a "pop-up" page opens over the whiteboard; a "side panel" page
  // shows in the side panel, with the object selected.
  const openObject = useCallback(
    (objectId: string) => {
      const object =
        nested.nodes.find((node) => node.id === objectId)?.data.wb ??
        nested.edges.find((edge) => edge.id === objectId)?.data?.wb
      if (!object?.docId) return

      if (object.docType === "whiteboard" || object.openMode === "navigate") {
        if (browser && (!addresses.code(object.docId) || object.docId === context.whiteboardId)) {
          toast.info(translate("This child canvas is unavailable. Check the trash."))
          return
        }
        const owner = nested.child(objectId)
        const trail = [...new Set([...context.via, ...(owner?.via ?? []), owner?.board ?? context.whiteboardId])]
        const ancestor = trail.indexOf(object.docId)
        router.push(addresses.href(object.docId, ancestor < 0 ? trail : trail.slice(0, ancestor)))
        return
      }
      if (object.openMode === "modal") return setPeek(object.docId)
      setDismissed(null)
      setInspectorFor(objectId)
      if (nested.child(objectId)) nested.select(objectId)
      else nested.clear()
      wb.setNodes((nodes) => nodes.map((node) => ({ ...node, selected: node.id === objectId })))
      wb.setEdges((edges) => edges.map((edge) => ({ ...edge, selected: edge.id === objectId })))
    },
    [wb, router, context, addresses, nested, browser, translate, setPeek, setInspectorFor, setDismissed]
  )
  // Typing a name on the canvas (nodes.tsx, NameField).
  const updateNode = nested.patchNode
  const rename = useCallback((nodeId: string, title: string) => updateNode(nodeId, { title }), [updateNode])
  // The latest version of what ending a name does, which needs this
  // render's nodes, behind one function the nodes can hold on to.
  const endNaming = useRef<(nodeId: string, end: NameEnd) => void>(() => {})
  const finishNaming = useCallback((nodeId: string, end: NameEnd) => endNaming.current(nodeId, end), [])
  const toggleExpansion = useCallback((id: string) => {
    const node = nested.nodes.find((item) => item.id === id)?.data.wb
    if (canEdit && node?.docType === "whiteboard" && node.docId) {
      nested.patchNode(id, { expanded: node.expanded ? undefined : true })
    }
  }, [canEdit, nested])
  const canExpand = !!documents.readWhiteboard && canEdit
  // Pointer motion should only repaint the moving nodes and their edges.
  // Keep the event handlers fresh without invalidating every context consumer.
  function focusNew(id:string, board?:string) {
    selectOnly(board?[]:[id])
    if(board)nested.select(id)
    else nested.clear()
    setNaming(id)
  }
  function topic(id:string,action:TopicCommand,target=""){
    const owner=nested.child(id)
    const key=owner?.original??id
    const board=owner?.board??context.whiteboardId
    if(!canEdit)return
    if(action==="hide")select(false)
    layoutRequested.current=true
    nested.modify(board,doc=>{
      const created=editTopics(doc,key,action,translate(action==="sub"?"Subtopic":"Branch topic"),target)
      if(created) focusNew(owner?id.slice(0,id.lastIndexOf("/")+1)+created:created,owner?.board)
    })
  }
  async function newPage(id:string,title:string,type:"text"|"whiteboard"){
    if(!canEdit)return
    const home=nested.child(id)?.board??context.whiteboardId
    const result=await documents.createInside({...context,documentId:home},type)
    if("error" in result){toast.error(translate(result.error));return}
    const rename=await documents.rename({...addresses.project,orgId:context.orgId,projectId:context.projectId},result.id,title)
    if("error" in rename)toast.error(translate(rename.error))
    return result.id
  }
  function popupAt(at:Point,width:number,height:number){
    const b=wrapper.current!.getBoundingClientRect()
    return {x:Math.max(0,Math.min(at.x-b.left,b.width-width)),y:Math.max(0,Math.min(at.y-b.top,b.height-height))}
  }
  function showRing(at:Point,node?:string,held=false){
    if(!canEdit||!browser)return
    const p=popupAt({x:at.x-120,y:at.y-120},240,240)
    if(node){
      if(nested.child(node)){selectOnly([]);nested.select(node)}
      else {nested.clear();selectOnly([node])}
    }
    setConnecting(null);setPanning(false);setPinMode(false)
    setRing({x:p.x+120,y:p.y+120,node,held})
    setToolsOpen(false);setMenu(null);setDrawing(null);setShapeToDraw(null);setInspectorFor(null)
  }
  function showMenu(at:Point|null){
    if(!canEdit||!browser)return
    const b=wrapper.current!.getBoundingClientRect()
    setConnecting(null);setPanning(false);setPinMode(false)
    setMenu({at,...popupAt(at??{x:b.right-254,y:b.top+60},246,428)})
    setRing(null);setDrawing(null);setShapeToDraw(null);setToolsOpen(false)
  }
  function placeItem(k:Item,at:Point|null,custom?:Partial<WbNode>){
    if(!canEdit)return
    setMenu(null)
    if(k!=="media"&&k!=="board"&&k!=="page")previousInsertion.current=k
    else previousInsertion.current=null
    if(k==="media")return addition("media",at)
    if(k==="group"||k==="text"||k==="plain")return add(k,at)
    // A deliberate insertion point on an empty canvas takes priority over initial fit.
    if (at && browser && !wb.nodes.length) fittedFor.current=context.whiteboardId
    const spot=at?flow.screenToFlowPosition(at):nextSpot(0)
    const frame=at?frameAt(spot):undefined
    const board=frame?.frame.board??context.whiteboardId
    const key=crypto.randomUUID(),id=frame?frame.id+"/"+key:key
    const baseTitle=translate(items[k][0])
    let title=baseTitle
    if(k==="board" || k==="page"){
      const taken=new Set(documents.listDocuments?.().map(item=>item.title))
      for(let i=2;taken.has(title);i++)title=baseTitle+" "+i
    }
    let fields:Partial<WbNode>={kind:"plain",width:240,height:114,title}
    if(k==="mind") fields={...fields,...topicFields(translate("Central topic"))} as Partial<WbNode>
    else if(k==="note")fields={...fields,...newNote()}
    else if(k==="tag")fields={...fields,width:112,height:38,color:"green",shape:"rounded"}
    else if(k==="template"){
      const value=localStorage.getItem("canvas-block-template")
      if(!value)return toast.info(translate("Select a card and save it as a template first."))
      fields={...fields,...JSON.parse(value)}
    }
    else if(k==="page"||k==="board")fields={...fields,width:180,height:66}
    else if(k==="grid"||k==="kanban"||k==="gantt"||k==="gallery"||k==="calendar")
      fields={...fields,width:680,height:372,block:{kind:"records",view:k,rows:[],fields:[]}}
    else if(k==="table") fields={...fields,width:440,height:222,block:{kind:k,cells:Array.from({length:3},()=>["","",""])}}
    else if(k==="columns")fields={...fields,width:400,height:176,block:{kind:k,cells:[["",""]]}}
    else if(k==="highlight")fields={...fields,color:"yellow",width:280,height:138,block:{kind:k}}
    else fields={...fields,width:296,height:k==="button"?96:142,block:{kind:k}}
    fields={...fields,...custom}
    const width=Number(fields.width),height=Number(fields.height)
    if(!at){
      const occupied=wb.nodes.filter(n=>!n.parentId&&!n.hidden).map(n=>({
        ...n.position,width:n.measured?.width??n.data.wb.width??160,height:n.measured?.height??n.data.wb.height??60
      }))
      Object.assign(spot,freeSpot(spot,width,height,occupied))
    }
    nested.modify(board,doc=>nodesMap(doc).set(key,toYMap({...fields,layer:frame?undefined:wb.layer,
      x:spot.x-(frame?.x??0)-Number(fields.width)/2,y:spot.y-(frame?.y??0)-Number(fields.height)/2})))
    if(!frame && (!at||fields.block))bringIntoView(id,{x:spot.x-width/2,y:spot.y-height/2},{width,height},true)
    if(k==="mind"||k==="tag"||k==="note")focusNew(id,frame?.id)
    else if(frame){selectOnly([]);nested.select(id)}
    else{nested.clear();selectOnly([key])}
    if(k==="board")void createBoard(key,board,title)
    if(k==="page"&&documents.createChildPage)void documents.createChildPage({...context,whiteboardId:board},key,title).then(result=>{
      if("error" in result){toast.error(translate(result.error));return}
      nested.modify(board,doc=>{
        const node=nodesMap(doc).get(key)
        if(node)patchYMap(node,{docId:result.id,docType:"text",openMode:"modal"})
      })
    })
    else if(k==="sync")void newPage(id,title,"text").then(docId=>{
      if(docId)nested.modify(board,doc=>{
        const node=nodesMap(doc).get(key)
        if(node)patchYMap(node,{docId,docType:"text",openMode:"modal"})
      })
    })
  }
  async function createBoard(key:string,board:string,title:string){
    const result=await documents.createChildWhiteboard({...context,whiteboardId:board},key,title)
    if("error" in result){toast.error(translate(result.error));return}
    nested.modify(board,doc=>{
      const n=nodesMap(doc).get(key)
      if(n)patchYMap(n,{docId:result.id,docType:"whiteboard",openMode:"navigate"})
    })
  }
  function chooseTool(k:ToolKey){
    setContinuous(false);setBrush(null)
    if(!canEdit)return
    const id=ring?.node??selectedId
    const n=displayed.find(n=>n.id===id)?.data.wb
    const bounds=wrapper.current!.getBoundingClientRect()
    const at=ring?{x:ring.x+bounds.left,y:ring.y+bounds.top}:null
    setRing(null);setDrawing(null);setShapeToDraw(null);setPinMode(false);setPanning(k==="pan");if(k!=="color"&&k!=="shape"&&k!=="tag")setPalette(null)
    setConnecting(k==="connect"?"":null)
    if(k==="more")return showMenu(at)
    if(k==="select")return select(false)
    if(k==="pen"||k==="lasso"||k==="eraser")return setDrawing(k)
    if(k==="rectangle"||k==="ellipse"||k==="diamond"||k==="text"){
      setOutline(k==="text"?"rectangle":k)
      return setShapeToDraw(k==="text"?"text":"plain")
    }
    if(!id)return
    if(k==="settings"||k==="file"){
      setInspectorFor(id)
      if(k==="file")requestAnimationFrame(()=>root.current?.querySelector<HTMLElement>("[data-attachments]")?.scrollIntoView({block:"nearest"}))
    }
    if(!n)return
    if(n.note?.locked)return toast.info(translate("Unlock the note first"))
    if(k==="rename"){if(n.kind==="plain"||n.kind==="text")setNaming(id);else setInspectorFor(id)}
    if(k==="copy")duplicate()
    if(k==="child"){
      const owner=nested.child(id)
      if(n.docId)openObject(id)
      else void createBoard(owner?.original??id,owner?.board??context.whiteboardId,n.title)
    }
    if(k==="shape"&&n.note)return setPalette("note")
    if(k==="color"||k==="shape"||k==="tag")setPalette(old=>old===k?null:k)
    if(k==="sub"||k==="peer"||k==="parent"||k==="fold")topic(id,k)
  }
  async function trashChildCanvas(node: WbNode) {
    if (!documents.trashChildWhiteboard || !node.docId || node.docType !== "whiteboard") return
    const owner = nested.child(node.id)
    const result = await documents.trashChildWhiteboard(owner?.board ?? context.whiteboardId, owner?.original ?? node.id, node.docId)
    if ("error" in result) return toast.error(translate(result.error))
    const child = result.documents[0]
    if (!child) return
    const parent = owner?.board ?? context.whiteboardId, object = owner?.original ?? node.id
    const step = {childId:child.id,run:async(redo:boolean)=>{
      const reply = redo ? await documents.trashChildWhiteboard!(parent,object,child.id) : await documents.restoreChild?.(child.id) ?? await documents.restoreHeld([child.id])
      if ("error" in reply) { toast.error(translate(reply.error)); return false }
      toast.dismiss("trash")
      return true
    }}
    nested.record(step)
    notifyTrash(translate("Moved “{0}” to trash.", child.title), translate("Undo"), () => nested.undo(false,step))
  }
  function saveTemplate(n:WbNode){
    const {title,width,height,shape,color,block,tags}=n
    try{
      localStorage.setItem("canvas-block-template",JSON.stringify({title,richText:n.richText,note:n.note,fontFamily:n.fontFamily,fontSize:n.fontSize,textAlign:n.textAlign,fillHex:n.fillHex,strokeHex:n.strokeHex,fillOpacity:n.fillOpacity,width:width??200,height:height??80,shape,color,tags,block:block?.kind==="sync"?undefined:block?.kind==="records"?{...block,rows:[]}:block}))
      toast.success(translate("Template saved."))
    }catch{toast.error(translate("This browser could not save the changes."))}
  }

  const noteHome=(id:string)=>({orgId:context.orgId,projectId:context.projectId,documentId:nested.child(id)?.board??context.whiteboardId})
  const handlers=useRef({noteHome,openObject,rename,toggleExpansion,patchEdge:nested.patchEdge,patchNode:nested.patchNode,topic,newPage})
  useLayoutEffect(()=>{handlers.current={noteHome,openObject,rename,toggleExpansion,patchEdge:nested.patchEdge,patchNode:nested.patchNode,topic,newPage}})
  const actions = useMemo<import("./actions-context").WhiteboardActions>(
    () => ({
      repository,naming,caret,finishNaming,pendingLinks,notePoint,
      noteHome:id=>handlers.current.noteHome(id),
      editNote:canExpand?id=>{setPalette(null);setInspectorFor(null);setNaming(id)}:undefined,
      patchNode:canExpand?(id,patch)=>handlers.current.patchNode(id,patch):undefined,
      addTopic:canExpand?id=>handlers.current.topic(id,"sub"):undefined,
      findTag:tag=>window.dispatchEvent(new CustomEvent("find-tag",{detail:tag})),
      newPage:canExpand?(id,title,type)=>handlers.current.newPage(id,title,type):undefined,
      openObject:id=>handlers.current.openObject(id),
      rename:(id,title)=>handlers.current.rename(id,title),
      toggleExpansion:canExpand?id=>handlers.current.toggleExpansion(id):undefined,
      patchEdge:canExpand?(id,patch)=>handlers.current.patchEdge(id,patch):undefined,
    }),[repository,naming,caret,finishNaming,pendingLinks,canExpand,setNaming,notePoint]
  )
  // Keep the index of references in step with the content (R1.7). Debounced,
  // and keyed on the links alone so moving things around does not trigger it.
  const linkSignature = useMemo(
    () =>
      [...wb.nodes.map((node) => node.data.wb), ...wb.edges.map((edge) => edge.data!.wb)]
        .filter((object) => object.docId)
        .map((object) => `${object.id} ${object.docId}`)
        .sort()
        .join("\n"),
    [wb.nodes, wb.edges]
  )
  useEffect(() => {
    if (!editable) return
    const timer = setTimeout(() => {
      const linked = linkSignature
        ? linkSignature.split("\n").map((line) => {
            const [objectId, docId] = line.split(" ")
            return { objectId, docId }
          })
        : []
      void documents.reconcileLinks({ orgId: context.orgId, documentId: context.whiteboardId }, linked)
    }, 1500)
    return () => clearTimeout(timer)
  }, [editable, linkSignature, documents, context.orgId, context.whiteboardId])

  const selectOnly = useCallback(
    (ids: string[]) => {
      const wanted = new Set(ids)
      // Runs after the Yjs observer has added the new nodes to state.
      queueMicrotask(() =>
        wb.setNodes((nodes) => nodes.map((node) => ({ ...node, selected: wanted.has(node.id) })))
      )
    },
    [wb]
  )

  // The middle of the canvas as it is on screen, for what + adds.
  function nextSpot(width = 160, height = 64) {
    const box = wrapper.current!.getBoundingClientRect()
    const center = flow.screenToFlowPosition({ x: box.left + box.width / 2, y: box.top + box.height / 2 })
    if (!width) return center
    return freeSpot(center,width,height,flow.getNodes().filter(n=>!n.parentId&&!n.hidden).map(boxOf))
  }

  // On the grid, as a dragged box would land: where the canvas was
  // right-clicked, or else the middle of the view.
  function add(kind: NodeKind, at: { x: number; y: number } | null = null) {
    const spot = at ? flow.screenToFlowPosition(at) : nextSpot(DEFAULT_SIZE[kind].width ?? 160, DEFAULT_SIZE[kind].height ?? 64)
    const container = frameAt(spot)
    if (container) {
      const id = crypto.randomUUID()
      nested.modify(container.frame.board, doc => nodesMap(doc).set(id,toYMap({ kind,
        x: spot.x - container.x - (DEFAULT_SIZE[kind].width ?? 160)/2,
        y: spot.y - container.y - (DEFAULT_SIZE[kind].height ?? 40)/2,
        ...DEFAULT_SIZE[kind], title: preferences.defaultName||translate(kind==="plain"?"Box":kind==="group"?"Group":"Text") })))
      selectOnly([])
      nested.select(container.id + "/" + id)
      return
    }
    const width = DEFAULT_SIZE[kind].width ?? 0
    // A text node grows with its text; addNode centres it as 40 high.
    const height = DEFAULT_SIZE[kind].height ?? 40
    const snap = (middle: number, side: number) => snapEnabled ? Math.round((middle - side / 2) / GRID) * GRID + side / 2 : middle
    const id=wb.addNode(kind, { x: snap(spot.x, width), y: snap(spot.y, height) }, browser ? { title: preferences.defaultName||translate(kind==="plain"?"Box":kind==="group"?"Group":"Text"), fontSize: preferences.fontSize === 13 ? undefined : preferences.fontSize } : undefined)
    selectOnly([id])
    if (!at) bringIntoView(id,{x:spot.x-width/2,y:spot.y-height/2},{width,height},true)
    if(browser && kind==="plain" && !at)setNaming(id)
  }

  function frameAt(at: { x:number; y:number }) {
    for (const [id,frame] of [...(nested.scene?.frames ?? [])].reverse()) {
      const p = flow.getInternalNode(id)?.internals.positionAbsolute
      if (p && at.x >= p.x && at.x < p.x + frame.width && at.y > p.y + 32 && at.y < p.y + frame.height)
        return { id, frame, x:p.x+frame.inset.x, y:p.y+frame.inset.y }
    }
  }

  // The innermost group under a point, leaving out the ones `skip` names and
  // any no larger than `largerThan`.
  const groupAt = useCallback(
    (point: { x: number; y: number }, skip: (groupId: string) => boolean, largerThan = 0) => {
      let found: { id: string; x: number; y: number; area: number } | null = null
      for (const other of flow.getNodes()) {
        if (other.type !== "wb-group" || other.id.includes("/") || skip(other.id)) continue
        const group = flow.getInternalNode(other.id)
        if (!group) continue
        const { x, y } = group.internals.positionAbsolute
        const width = group.measured.width ?? 0
        const height = group.measured.height ?? 0
        const contains =
          width * height > largerThan &&
          point.x >= x && point.x <= x + width && point.y >= y && point.y <= y + height
        if (contains && (!found || width * height < found.area))
          found = { id: other.id, x, y, area: width * height }
      }
      return found
    },
    [flow]
  )

  const mediaHome = useMemo(
    () => ({ orgId: context.orgId, projectId: context.projectId, documentId: context.whiteboardId }),
    [context.orgId, context.projectId, context.whiteboardId]
  )
  // A picture that lands on a group goes inside it.
  const settleInGroup = useCallback(
    (node: WbNode) => {
      const group = groupAt({ x: node.x + (node.width ?? 0) / 2, y: node.y + (node.height ?? 0) / 2 }, () => false)
      return group ? { ...node, parentId: group.id, x: node.x - group.x, y: node.y - group.y } : node
    },
    [groupAt]
  )
  const uploadFiles = useMediaUploads({ wb, home: mediaHome, settle: settleInGroup, onAdded: selectOnly })

  function addition(what: Addition, at: { x: number; y: number } | null = null) {
    if (what !== "media") {
      if (browser && preferences.shapeSize === "draw") { setDrawing(null); setOutline("rectangle"); setShapeToDraw(what); return }
      return add(what, at)
    }
    mediaAt.current = at
    filePicker.current?.click()
  }

  // Files from the + menu, a drop or a paste. `at` is where on the screen
  // they were dropped; without one they go to the middle of the canvas.
  function addFiles(files: File[], at: { x: number; y: number } | null) {
    if (!files.length) return
    if (!documents.can.media) {
      toast.message(translate("Pictures and videos need an account."))
      return
    }
    if (!canEdit) {
      if (editable) toast.message(translate(LOCKED_MESSAGE))
      return
    }
    void uploadFiles(files, at ? flow.screenToFlowPosition(at) : nextSpot(320,240))
  }

  const movingBetween = useRef(false)
  async function transfer(request: import("@/lib/whiteboard/transfer").TransferRequest) {
    if (!documents.transfer || !canEdit || movingBetween.current) return
    movingBetween.current = true
    try {
      await documents.transfer(request)
      select(false)
      setToolsOpen(false)
      toast.success(translate("Moved between canvases."))
    } catch {
      toast.error(translate("Move failed. Open the original canvas and check groups, locks and connectors."))
    } finally {
      movingBetween.current = false
    }
  }
  const containerId = selectedNodes[0]?.parentId
  const outerFrame = containerId && nested.scene?.frames.get(containerId)
  function changeLevel(out: boolean) {
    if (!selectedNodes.length || selectedNodes.some((n) => n.parentId !== containerId || n.data.port)) return
    const family=new Set(selectedNodes.map(n=>nested.child(n.id)?.original??n.id))
    const moving=[...selectedNodes]
    if(selectedNodes.some(n=>n.data.wb.topic)){
      for(const id of family)for(const n of nested.nodes)if(n.parentId===containerId&&n.data.wb.topic===id){
        const key=nested.child(n.id)?.original??n.id
        if(!family.has(key)){family.add(key);moving.push(n)}
      }
    }
    if (out && outerFrame && containerId) {
      const frame = flow.getNode(containerId)
      if (!frame) return
      const positions = new Map(
        moving.map((n) => [
          nested.child(n.id)!.original,
          { x: frame.position.x + outerFrame.width + 48 + n.position.x, y: frame.position.y + n.position.y },
        ])
      )
      void transfer({
        parent: nested.child(containerId)?.board ?? context.whiteboardId,
        child: outerFrame.board,
        frame: nested.child(containerId)?.original ?? containerId,
        positions,
        into: false,
      })
    } else if (!out) {
      const title = window.prompt(translate("New canvas name"), translate("Whiteboard"))?.trim()
      if (!title) return
      const x = Math.min(...moving.map((n) => n.data.wb.x)),
        y = Math.min(...moving.map((n) => n.data.wb.y))
      const positions = new Map(
        moving.map((n) => [nested.child(n.id)?.original ?? n.id, { x: n.data.wb.x - x, y: n.data.wb.y - y }])
      )
      void transfer({
        parent: nested.child(selectedNodes[0].id)?.board ?? context.whiteboardId,
        frame: crypto.randomUUID(),
        create: { title: title.slice(0, 120), x, y },
        positions,
        into: true,
      })
    }
  }

  // Dropping a node on a group puts it inside; dragging it off takes it out.
  function onNodeDragStop(event: unknown, __: FlowNode, dragged: FlowNode[]) {
    if (!canEdit) return
    const moving=branchDrag.current
    branchDrag.current=null
    if(moving){
      const hit=flow.getIntersectingNodes(__).find(n=>n.data.wb.topic&&!moving.positions.has(n.id)&&n.id!==__.id&&n.parentId===__.parentId&&!n.hidden&&n.selectable!==false)
      if(hit)topic(__.id,"move",nested.child(hit.id)?.original??hit.id)
      return
    }
    if ((event as MouseEvent)?.shiftKey && dragged.length === 1 && documents.transfer) {
      const node = dragged[0],
        point = flow.getInternalNode(node.id)?.internals.positionAbsolute
      if (point) {
        const at = frameAt({ x: point.x + (node.measured?.width ?? 0) / 2, y: point.y + (node.measured?.height ?? 0) / 2 })
        const source = nested.child(node.id)
        if (at && at.id !== node.id && nested.child(at.id)?.board === source?.board) {
          void transfer({
            parent: source?.board ?? context.whiteboardId,
            child: at.frame.board,
            frame: nested.child(at.id)?.original ?? at.id,
            positions: new Map([[source?.original ?? node.id, { x: point.x - at.x, y: point.y - at.y }]]),
            into: true,
          })
          return
        }
        const frame = node.parentId && nested.scene?.frames.get(node.parentId)
        if (!at && frame && source && node.parentId) {
          const upper = nested.child(node.parentId)
          void transfer({
            parent: upper?.board ?? context.whiteboardId,
            child: frame.board,
            frame: upper?.original ?? node.parentId,
            positions: new Map([[source.original, { x: point.x - (upper?.origin.x ?? 0), y: point.y - (upper?.origin.y ?? 0) }]]),
            into: false,
          })
          return
        }
      }
    }
    const draggedIds = new Set(dragged.map((node) => node.id))

    const isInside = (candidateId: string, ancestorId: string) => {
      let current = flow.getInternalNode(candidateId)
      while (current?.parentId) {
        if (current.parentId === ancestorId) return true
        current = flow.getInternalNode(current.parentId)
      }
      return false
    }

    for (const node of dragged) {
      // A node moving along with its group keeps its place in it.
      if (nested.child(node.id) || (node.parentId && draggedIds.has(node.parentId))) continue
      const internal = flow.getInternalNode(node.id)
      if (!internal) continue

      const abs = internal.internals.positionAbsolute
      const center = {
        x: abs.x + (internal.measured.width ?? 0) / 2,
        y: abs.y + (internal.measured.height ?? 0) / 2,
      }
      // A group cannot go inside itself, or inside what it holds, and only
      // goes into something larger: a group dropped over a smaller one
      // takes it in (below), it does not go inside it.
      const area = (internal.measured.width ?? 0) * (internal.measured.height ?? 0)
      const target = groupAt(center, (id) => id === node.id || isInside(id, node.id), area)

      if ((target?.id ?? null) === (node.parentId ?? null)) continue
      wb.updateNode(node.id, {
        parentId: target?.id ?? null,
        x: abs.x - (target?.x ?? 0),
        y: abs.y - (target?.y ?? 0),
      })
    }

    // The other way round: a group dropped over nodes takes in the ones
    // that lie wholly inside it.
    const placed = flow.getNodes().flatMap((node) => {
      const internal = flow.getInternalNode(node.id)
      if (!internal || nested.child(node.id) || node.selectable === false) return []
      const { x, y } = internal.internals.positionAbsolute
      const { width = 0, height = 0 } = internal.measured
      return [{ id: node.id, parentId: node.parentId ?? null, x, y, width, height }]
    })
    wb.updateNodes(
      dragged
        .filter((node) => node.type === "wb-group")
        .flatMap((group) => adoptions(group.id, placed))
        // A node dragged along with the group was placed by the loop above.
        .filter((adoption) => !draggedIds.has(adoption.id))
        .map(({ id, ...patch }) => ({ id, patch }))
    )
  }

  // The selected nodes, with their real place and size on the canvas.
  function clipOfSelection() {
    const sources = nested.nodes.filter(n=>!n.data.port).flatMap((node) => {
      const internal = flow.getInternalNode(node.id)
      if (!internal) return []
      return {
        wb: node.data.wb,
        absolute: internal.internals.positionAbsolute,
        width: internal.measured.width ?? 0,
        height: internal.measured.height ?? 0,
      }
    })
    return collectClip(
      sources,
      nested.edges.map((edge) => edge.data!.wb),
      selectedNodes.map((node) => node.id)
    )
  }

  function place(clip: Clip, delta: { x: number; y: number }, underPointer: boolean) {
    return placeClip(clip, delta, (node, absolute) => {
      // Pasted somewhere else, a copy joins whatever group it lands on.
      if (underPointer)
        return groupAt(
          { x: absolute.x + (node.width ?? 0) / 2, y: absolute.y + (node.height ?? 0) / 2 },
          () => false
        )
      // Beside the original, it stays in the original's group.
      const parent = node.parentId ? flow.getInternalNode(node.parentId) : undefined
      return parent ? { id: parent.id, ...parent.internals.positionAbsolute } : null
    })
  }

  function insert(clip: Clip, delta: { x: number; y: number }, underPointer: boolean) {
    selectOnly(wb.insertCopies(place(clip, delta, underPointer), clip.edges))
  }

  function copy() {
    const clip = clipOfSelection()
    if (!clip) return
    clipboard = clip
    mediaOnClipboard(clip.nodes.flatMap((node) => node.mediaPath ?? []))
    pasteCount.current = 0
    // Best effort: the whiteboard pastes from its own clipboard, this is for
    // pasting into anything else. A browser that refuses is not an error.
    navigator.clipboard?.writeText(clip.text).catch(() => {})
  }

  // Pictures copied on another whiteboard get files of their own on this
  // one first (media-upload.ts). One that cannot be copied is left out.
  async function withMediaHere(clip: Clip): Promise<Clip> {
    let full: string | null = null
    const local = new Set(documents.listDocuments?.().map(item=>item.id))
    const nodes = await Promise.all(
      clip.nodes.map(async (node) => {
        if (node.block?.kind==="sync" && node.docId && !local.has(node.docId))
          node={...node,docId:null,docType:null}
        if (node.block?.kind==="records" && node.block.rows)
          node={...node,block:{...node.block,rows:node.block.rows.map(row=>row.page&&!local.has(row.page)?{...row,page:undefined}:row)}}
        if (node.attachments?.length) {
          const attachments = await Promise.all(node.attachments.map(async file=>{
            if (mediaDocumentId(file.path)===context.whiteboardId) return file
            const path=await copyMediaTo(mediaHome,file.path)
            if (typeof path!=="string") throw Error("File unavailable")
            return {...file,path}
          }))
          node={...node,attachments}
        }
        if (!node.mediaPath || mediaDocumentId(node.mediaPath) === context.whiteboardId) return node
        const mediaPath = await copyMediaTo(mediaHome, node.mediaPath)
        if (typeof mediaPath === "string") return { ...node, mediaPath }
        if (mediaPath) full = mediaPath.full
        return null
      })
    )
    const kept = nodes.filter((node) => node !== null)
    if (full)
      showRefusal({
        error: translate("Pictures and videos were left out. {0}", full),
        ...(isFreePlanStorageLimit(full) ? { limit: true as const } : {}),
      })
    else if (kept.length < nodes.length) toast.error(translate("A picture or video could not be copied to this whiteboard."))
    return { ...clip, nodes: kept }
  }

  async function paste() {
    if (!clipboard || !canEdit) return
    // Each paste steps further, so repeated pastes do not pile up.
    const step = PASTE_OFFSET * pasteCount.current++
    const at = pointer.current && flow.screenToFlowPosition(pointer.current)
    const clip = await withMediaHere(clipboard).catch(()=>{toast.error(translate("File unavailable"));return null})
    if(!clip) return
    if (!clip.nodes.length) return
    const { bounds } = clip
    const toPointer = at && {
      x: at.x - (bounds.x + bounds.width / 2) + step,
      y: at.y - (bounds.y + bounds.height / 2) + step,
    }
    // Under the pointer when it is over the canvas. With the pointer still on
    // the original, that would hide the copy behind it, so it goes beside.
    if (toPointer && Math.hypot(toPointer.x, toPointer.y) >= PASTE_OFFSET) insert(clip, toPointer, true)
    else insert(clip, { x: step + PASTE_OFFSET, y: step + PASTE_OFFSET }, false)
  }

  // A Mermaid diagram, drawn beside what is here. Pages inside its boxes (an
  // ER diagram's attributes) are made first, so the boxes arrive holding
  // them and one undo takes all of it away.
  async function addMermaid(diagram: Diagram) {
    if (!canEdit) return
    const taken = flow.getNodes().flatMap((node) => {
      const internal = !node.parentId && flow.getInternalNode(node.id)
      if (!internal) return []
      return { ...internal.internals.positionAbsolute, width: internal.measured.width ?? 0, height: internal.measured.height ?? 0 }
    })
    const drawn = drawDiagramBeside(diagram, taken)
    let nodes = drawn.nodes
    if (drawn.pages.length && documents.can.mermaidDocuments) {
      const result = await writeMermaidPages(
        { ...addresses.project, orgId: context.orgId, projectId: context.projectId },
        context.whiteboardId,
        drawn.pages
      )
      if ("error" in result) showRefusal({ ...result, error: translate("The pages inside the boxes could not be made. {0}", result.error) })
      else nodes = nodes.map((node) => (result.ids?.[node.id] ? { ...node, docId: result.ids[node.id], docType: "text" } : node))
    }
    const ids = wb.insertDrawn(nodes, drawn.edges)
    selectOnly(ids)
    // Once the new nodes have been measured.
    setTimeout(() => void flow.fitView({ ...FIT_VIEW, nodes: ids.map((id) => ({ id })), duration: duration(300) }), 50)
    const boxes = drawn.nodes.filter((node) => node.kind !== "group").length
    toast.success(translate("Added {0} {1} and {2} {3}.", boxes, translate(boxes === 1 ? "box" : "boxes"), drawn.edges.length, translate(drawn.edges.length === 1 ? "arrow" : "arrows")), {
      description:
        drawn.pages.length && !documents.can.mermaidDocuments ? translate("The pages inside the boxes need an account, so they were left out.") : undefined,
    })
  }

  function cut() {
    if (!canEdit) return
    if (!clipOfSelection()) return
    copy()
    removeSelection()
  }

  function sampleStyle(node:WbNode) {
    const {color,fillHex,fillOpacity,strokeHex,fontFamily,fontSize,textAlign,textStyle}=node
    setBrush({color,fillHex,fillOpacity,strokeHex,fontFamily,fontSize,textAlign,textStyle})
    setPalette(null)
  }
  const canGroup = browser && selectedNodes.length>1 && selectedNodes.every(n=>
    !n.parentId && !n.data.port && !n.data.wb.topic && !n.data.wb.note?.locked && !n.data.wb.expanded &&
    n.draggable!==false && n.data.wb.layer===selectedNodes[0].data.wb.layer)
  function groupSelection(){
    if(!canGroup || !canEdit)return
    const boxes=selectedNodes.map(boxOf)
    const x=Math.min(...boxes.map(n=>n.x))-24, y=Math.min(...boxes.map(n=>n.y))-48
    const width=Math.max(...boxes.map(n=>n.x+n.width))-x+24
    const height=Math.max(...boxes.map(n=>n.y+n.height))-y+24
    const id=crypto.randomUUID()
    nested.modify(context.whiteboardId,doc=>{
      const rows=nodesMap(doc)
      if(selectedNodes.some(n=>!rows.has(n.id)))return
      rows.set(id,toYMap({kind:"group",title:translate("Group"),layer:selectedNodes[0].data.wb.layer,x,y,width,height}))
      for(const n of selectedNodes)patchYMap(rows.get(n.id)!,{parentId:id,x:n.position.x-x,y:n.position.y-y})
    })
    setToolsOpen(false)
    requestAnimationFrame(()=>selectOnly([id]))
  }
  function paintSelection(patch:Partial<WbNode>) {
    const byBoard=new Map<string,string[]>()
    for(const node of selectedNodes){
      if(node.data.port||node.data.wb.note?.locked||node.draggable===false)continue
      const owner=nested.child(node.id), board=owner?.board??context.whiteboardId
      const list=byBoard.get(board)??[]
      list.push(owner?.original??node.id)
      byBoard.set(board,list)
    }
    for(const [board,ids] of byBoard)nested.modify(board,doc=>{
      for(const id of ids){
        const node=nodesMap(doc).get(id)
        if(node)patchYMap(node,patch)
      }
    })
  }

  function duplicate() {
    const clip = canEdit && clipOfSelection()
    if (!clip) return
    const offset = { x: PASTE_OFFSET, y: PASTE_OFFSET }
    const copyBranches = clip.nodes.some(n=>n.block?.kind==="sync")?undefined:documents.copyBranches
    const hasChild = [...clip.nodes, ...clip.edges].some((object) => object.docId)
    if (!copyBranches || !hasChild || selectedNodes.some(n=>nested.child(n.id)) || !window.confirm(translate("Include nested canvases and documents in this copy?"))) {
      if (selectedNodes.some(n=>nested.child(n.id))) {
        void withMediaHere(clip).then(c=>insert(c,offset,false)).catch(()=>toast.error(translate("File unavailable")))
        return
      }
      insert(clip, offset, false)
      return
    }
    const ids = new Map([...clip.nodes, ...clip.edges].map(({ id }) => [id, crypto.randomUUID()]))
    void copyBranches(context.whiteboardId, ids).then((copies) => {
      const nodes = place(clip, offset, false).map((node) => {
        const id = ids.get(node.id)!
        const docId = copies.get(id) ?? null
        return { ...node, id, topic:node.topic?(ids.get(node.topic)??"@"):undefined, docId, docType: docId ? node.docType : null,
          expanded: docId ? node.expanded : undefined, parentId: node.parentId && (ids.get(node.parentId) ?? node.parentId) }
      })
      const arrows = clip.edges.map((edge) => {
        const id = ids.get(edge.id)!
        const docId = copies.get(id) ?? null
        return { ...edge, id, docId, docType: docId ? edge.docType : null, source: ids.get(edge.source)!, target: ids.get(edge.target)! }
      })
      selectOnly(wb.insertDrawn(nodes, arrows))
    }).catch(() => toast.error(translate("The nested canvas could not be copied.")))
  }

  function removeSelection() {
    if(selectedNodes.some(n=>n.data.wb.note?.locked))return toast.info(translate("Unlock the note first"))
    if (!canEdit || selectedNodes.length + selectedEdges.length === 0) return
    if(selectedId&&selectedNodes[0]?.data.wb.topic){
      const owner=nested.child(selectedId)
      const hasChildren=nested.nodes.some(n=>n.data.wb.topic===(owner?.original??selectedId))
      if(hasChildren){setInspectorFor(null);setPalette("more");return}
      return topic(selectedId,"remove")
    }
    const removed=new Set(selectedNodes.map(n=>n.id))
    if(selectedNodes.some(n=>n.data.wb.topic)){
      for(const key of removed)for(const n of nested.nodes){
        if(n.data.wb.topic===(nested.child(key)?.original??key)&&nested.child(key)?.board===nested.child(n.id)?.board)removed.add(n.id)
      }
      if(removed.size>selectedNodes.length&&!window.confirm(translate("Delete selected topics and their subtopics?")))return
    }
    nested.remove([...removed,...selectedEdges.map(n=>n.id)])
    wb.removeObjects(
      [...removed],
      selectedEdges.map((edge) => edge.id)
    )
    store.setState({ nodesSelectionActive: false })
  }

  function select(all: boolean) {
    nested.clear()
    wb.setNodes((nodes) => nodes.map((node) => ({ ...node, selected: all && !node.data.wb.concealed })))
    wb.setEdges((edges) => edges.map((edge) => ({ ...edge, selected: all })))
    store.setState({ nodesSelectionActive: false })
  }

  function nudge(dx: number, dy: number) {
    const selected = new Set(selectedNodes.map((node) => node.id))
    // A node inside a selected group moves with the group, not twice.
    const moving = selectedNodes.filter((node) => !node.parentId || !selected.has(node.parentId))
    for (const n of moving) if (nested.child(n.id)) nested.patchNode(n.id,{x:n.data.wb.x+dx,y:n.data.wb.y+dy})
    wb.moveNodes(
      moving.filter(n=>!nested.child(n.id)).map((node) => node.id),
      dx,
      dy
    )
  }

  function arrangeSelection() {
    if (!canEdit || selectedNodes.length < 2) return
    if(selectedNodes.some(n=>nested.child(n.id))) return applyLayout("Horizontal tree")
    const nodes = wb.nodes.flatMap((node) => {
      const internal = flow.getInternalNode(node.id)
      if (!internal) return []
      const { x, y, parentId } = node.data.wb
      // The size on screen: a text node's height is never stored.
      return { id: node.id, x, y, parentId, width: internal.measured.width ?? 0, height: internal.measured.height ?? 0 }
    })
    wb.applyArrangement(
      arrange(
        nodes,
        wb.edges.map((edge) => edge.data!.wb),
        selectedNodes.map((node) => node.id)
      )
    )
  }

  // A node's position and size, in the space of whatever it is inside.
  const boxOf = (node: FlowNode) => ({
    x: node.position.x,
    y: node.position.y,
    width: node.measured?.width ?? node.width ?? node.data.wb.width ?? DEFAULT_SIZE.plain.width!,
    height: node.measured?.height ?? node.height ?? node.data.wb.height ?? DEFAULT_SIZE.plain.height!,
  })
  const canName = (node: FlowNode | undefined) =>
    canEdit && !!node && !node.data.wb.note?.locked && !node.data.wb.note?.collapsed && (node.data.wb.kind === "plain" || node.data.wb.kind === "text")

  // Tab and Shift+Tab (lib/whiteboard/keyboard-drawing.ts): the next box,
  // to the right of `fromId` with an arrow from it, or below it with arrows
  // from whatever points at it, so a column of alternatives fans out of one
  // box. It looks like the box it came from, and its name is typed next.
  function drawNext(direction: "right" | "below", fromId: string) {
    const from = nested.nodes.find((node) => node.id === fromId)
    if (!canEdit || !from || from.data.wb.kind === "group") return
    const place = from.parentId ?? null
    const near = nested.nodes.filter((node) => !node.data.port && node.id !== from.id && (node.parentId ?? null) === place)
    const current=from.data.wb
    const size = current.note ? {width:boxOf(from).width,height:boxOf(from).height} :
      { width: DEFAULT_SIZE.plain.width!, height: DEFAULT_SIZE.plain.height! }
    const at = placeNext(boxOf(from), near.map(boxOf), direction, size)
    const sources =
      direction === "right"
        ? [from]
        : nested.edges.flatMap((edge) => {
            const source = edge.target === from.id ? near.find((node) => node.id === edge.source) : undefined
            return source ? [source] : []
          })
    const {shape,color,strokeHex,fillHex,fillOpacity,note,textAlign,fontSize}=current
    const like = current.kind === "plain" ? {shape,color,strokeHex,fillHex,fillOpacity,note,textAlign,fontSize} :
      ({ color: "default", shape: "rectangle" } as const)
    const owner = nested.child(from.id)
    if (owner) {
      const key=crypto.randomUUID()
      const id=from.id.slice(0,from.id.lastIndexOf("/")+1)+key
      const frame=nested.scene?.frames.get(place ?? "")
      nested.modify(owner.board,doc=>{
        nodesMap(doc).set(key,toYMap({...size,kind:"plain",...like,
          x:at.x-(frame?.inset.x ?? 0),y:at.y-(frame?.inset.y ?? 0),parentId:from.data.wb.parentId}))
        for (const n of sources) {
          const origin=nested.child(n.id)
          if (origin?.board===owner.board) edgesMap(doc).set(crypto.randomUUID(),toYMap({source:origin.original,target:key,direction: "forward", startStyle: "open", endStyle: "open",shape:preferences.line}))
        }
      })
      selectOnly([])
      nested.select(id)
      drawn.current = id
      setNaming(id)
      return
    }
    const id = wb.addLinkedNode(
      { ...at, ...size, parentId: place },
      like,
      sources.map((node) => ({ id: node.id, ...boxOf(node) }))
    )
    drawn.current = id
    selectOnly([id])
    setNaming(id)
    if (!browser) bringIntoView(id, at, size)
  }

  useEffect(() => {
    endNaming.current = (nodeId, end) => {
      setNaming(null)
      const fresh = drawn.current === nodeId
      drawn.current = null
      if (end === "cancel" && fresh) {
        if (nested.child(nodeId)) nested.remove([nodeId])
        else wb.removeObjects([nodeId])
      } else if (end === "right" || end === "below") {
        if(nested.nodes.find(n=>n.id===nodeId)?.data.wb.topic)topic(nodeId,end==="right"?"sub":"parent")
        else drawNext(end,nodeId)
      }
    }
  })

  // A pasted link becomes a card (lib/links): drawn at once with the link's
  // site, then filled in with the page's title, description and picture
  // once the server has read it.
  async function addLink(url: string, at: { x: number; y: number } | null) {
    const spot = at ? flow.screenToFlowPosition(at) : nextSpot(DEFAULT_SIZE.link.width ?? 320, LINK_PLAIN_HEIGHT)
    const width = DEFAULT_SIZE.link.width!
    const snap = (value: number) => Math.round(value / GRID) * GRID
    const site = new URL(url).hostname.replace(/^www\./, "")
    const id = wb.addLinkNode(
      { x: snap(spot.x - width / 2), y: snap(spot.y - LINK_PLAIN_HEIGHT / 2), width, height: LINK_PLAIN_HEIGHT },
      url,
      site
    )
    selectOnly([id])
    // Without a server to read the page, the card keeps the link's site.
    if (!documents.can.linkCards) return
    setPendingLinks((current) => new Set(current).add(id))
    const card = await readLinkCard(
      { orgId: context.orgId, projectId: context.projectId, documentId: context.whiteboardId },
      url
    ).catch(() => ({ error: translate("The page could not be read.") }))
    setPendingLinks((current) => {
      const next = new Set(current)
      next.delete(id)
      return next
    })
    if ("error" in card) return
    wb.fillLinkNode(id, {
      linkUrl: card.url,
      title: card.title,
      description: card.description,
      linkSite: card.site,
      mediaPath: card.mediaPath,
      height: card.mediaPath ? DEFAULT_SIZE.link.height : LINK_PLAIN_HEIGHT,
    })
  }

  // Tab on an empty selection: a box in the middle of the view, named next.
  function drawFirst() {
    const spot = nextSpot()
    const size = { width: DEFAULT_SIZE.plain.width!, height: DEFAULT_SIZE.plain.height! }
    const snap = (middle: number, side: number) => Math.round((middle - side / 2) / GRID) * GRID
    const at = { x: snap(spot.x, size.width), y: snap(spot.y, size.height) }
    const id = wb.addLinkedNode({ ...at, ...size, parentId: null }, { color: "default", shape: "rectangle" }, [])
    drawn.current = id
    selectOnly([id])
    bringIntoView(id,at,size,true)
    setNaming(id)
  }

  // Pans, without zooming, when a box drawn from the keyboard would land
  // off the canvas.
  function bringIntoView(id: string, at: { x: number; y: number }, size: { width: number; height: number }, whole=false) {
    const parent = wb.nodes.find((node) => node.id === id)?.parentId
    const offset = parent ? flow.getInternalNode(parent)?.internals.positionAbsolute : undefined
    const middle = { x: at.x + (offset?.x ?? 0) + size.width / 2, y: at.y + (offset?.y ?? 0) + size.height / 2 }
    const onScreen = flow.flowToScreenPosition(middle)
    const area = wrapper.current?.getBoundingClientRect()
    const mx = whole ? 18 + size.width*flow.getZoom()/2 : 80
    const my = whole ? 64 + size.height*flow.getZoom()/2 : 80
    if (
      area &&
      (onScreen.x < area.left + mx ||
        onScreen.x > area.right - mx ||
        onScreen.y < area.top + my ||
        onScreen.y > area.bottom - my)
    )
      void flow.setCenter(middle.x, middle.y, { zoom: flow.getZoom(), duration: duration(300) })
  }

  // Alt with an arrow: the selection moves to the nearest box that way, or
  // with nothing selected, to the box nearest the middle of the canvas.
  function moveSelection(direction: Direction) {
    const placed = flow
      .getNodes()
      .filter((node) => node.type !== "wb-group" && !node.data.wb.concealed)
      .map((node) => {
        const internal = flow.getInternalNode(node.id)
        const { x, y } = internal?.internals.positionAbsolute ?? node.position
        return { id: node.id, x, y, width: internal?.measured.width ?? 0, height: internal?.measured.height ?? 0 }
      })
    const current = placed.find((box) => box.id === selectedNodes[0]?.id)
    let next: { id: string } | null
    if (current) next = nearestBox(current, placed.filter((box) => box.id !== current.id), direction)
    else {
      const area = wrapper.current!.getBoundingClientRect()
      const middle = flow.screenToFlowPosition({ x: area.left + area.width / 2, y: area.top + area.height / 2 })
      const distance = (box: (typeof placed)[number]) =>
        Math.hypot(box.x + box.width / 2 - middle.x, box.y + box.height / 2 - middle.y)
      next = placed.toSorted((a, b) => distance(a) - distance(b))[0] ?? null
    }
    if (!next) return
    selectOnly(nested.child(next.id)?[]:[next.id])
    if (nested.child(next.id)) nested.select(next.id)
    else nested.clear()
    const box = placed.find((candidate) => candidate.id === next.id)!
    const onScreen = flow.flowToScreenPosition({ x: box.x + box.width / 2, y: box.y + box.height / 2 })
    const area = wrapper.current!.getBoundingClientRect()
    if (onScreen.x < area.left || onScreen.x > area.right || onScreen.y < area.top || onScreen.y > area.bottom)
      void flow.setCenter(box.x + box.width / 2, box.y + box.height / 2, { zoom: flow.getZoom(), duration: duration(300) })
  }

  // Enter goes into the selected object: to what it holds, or else to its
  // name, typed on the box itself or, for an arrow, in the panel.
  function enterSelection() {
    if (!selection) return
    const object = "node" in selection ? selection.node : selection.edge
    if (object.docId) return openObject(object.id)
    if ("node" in selection && canName(selectedNodes[0])) return setNaming(object.id)
    if (browser && canEdit && "edge" in selection) {setInspectorFor(null);setPalette("label");return}
    setDismissed(null)
    setInspectorFor(object.id)
    if (!canEdit) return
    // After the panel has rendered, if it was closed.
    requestAnimationFrame(() => root.current?.querySelector<HTMLInputElement>("#wb-title, #wb-label")?.select())
  }

  // Keys and pastes are this whiteboard's when they land on the page body,
  // on the canvas, or in a menu it opened (the panel's Style menu), which is
  // drawn outside the canvas.
  const ownTarget = (target: HTMLElement) =>
    target === document.body || !!root.current?.contains(target) || !!target.closest("[data-whiteboard-menu]")
  // Where keys mean typing: a field, an editor, or someone else's dialog or
  // menu. The whiteboard's own menu is a dialog too, but only its fields are.
  const typing = (target: HTMLElement) => {
    const at = target.closest(TYPING)
    return !!at && !at.matches("[data-whiteboard-menu]")
  }

  // On the window, because a click on the empty canvas leaves focus on the
  // page body, where a handler on the canvas would never hear a key.
  const finishProposal = useEffectEvent((event: KeyboardEvent) => {
    if (!proposal || ![proposal.key, "meta", "control"].includes(event.key.toLowerCase())) return
    setProposal(null)
    const from = selectedNodes[0]
    if (!canEdit || !from || proposal.id !== from.id || event.isComposing || typing(event.target as HTMLElement)) return
    const owner = nested.child(from.id)
    const origin = owner?.origin ?? { x: 0, y: 0 }
    const offset = from.data.wb.parentId && from.parentId ? flow.getInternalNode(from.parentId)?.internals.positionAbsolute : origin
    const id = crypto.randomUUID()
    const viewId = owner ? from.id.slice(0, from.id.lastIndexOf("/") + 1) + id : id
    nested.modify(owner?.board ?? context.whiteboardId, (doc) => {
      nodesMap(doc).set(
        id,
        toYMap({
          x: proposal.x - (offset?.x ?? 0),
          y: proposal.y - (offset?.y ?? 0),
          parentId: from.data.wb.parentId,
          ...DEFAULT_SIZE.plain,
          kind: "plain",
          title: preferences.defaultName,
          shape: from.data.wb.shape,
          color: from.data.wb.color,
          fillHex: from.data.wb.fillHex,
          fillOpacity: from.data.wb.fillOpacity,
          strokeHex: from.data.wb.note ? undefined : from.data.wb.strokeHex,
          layer: from.data.wb.layer,
        })
      )
      edgesMap(doc).set(
        crypto.randomUUID(),
        toYMap({
          source: owner?.original ?? from.id,
          target: id,
          direction: "forward", startStyle: "open", endStyle: "open",
          shape: preferences.line,
          layer: from.data.wb.layer,
        })
      )
    })
    selectOnly(owner ? [] : [id])
    if (owner) nested.select(viewId)
    else nested.clear()
    setNaming(viewId)
    bringIntoView(viewId, proposal, DEFAULT_SIZE.plain as { width: number; height: number })
  })
  useEffect(()=>{
    const expand=(e:Event)=>handlers.current.topic((e as CustomEvent<string>).detail,"fold")
    window.addEventListener("expand-topic",expand)
    return ()=>window.removeEventListener("expand-topic",expand)
  },[])
  const seed=useEffectEvent((k:Item,board:string)=>{if(context.whiteboardId===board)placeItem(k,null)})
  useEffect(()=>{
    if(!browser||!canEdit||!provider.loaded)return
    let k:string|null=null
    try{k=sessionStorage.getItem("start:"+context.whiteboardId)}catch{return}
    if(k==="mind"||k==="grid"||k==="plain"){
      sessionStorage.removeItem("start:"+context.whiteboardId)
      requestAnimationFrame(()=>{if(wrapper.current)seed(k as Item,context.whiteboardId)})
    }
  },[browser,canEdit,provider.loaded,context.whiteboardId])
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const target = event.target as HTMLElement
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || typing(target)) return
    if (!ownTarget(target)) return

    const key = event.key.toLowerCase()
    const run = (action: () => void) => {
      event.preventDefault()
      action()
    }

    if (target.closest("[data-selection-tools]") && (key==="enter"||key===" ")) return
    if(key==="escape" && (toolsOpen||layersOpen))return run(()=>{setLayersOpen(false);setToolsOpen(false)})
    if(key==="escape" && (brush||batchColor)) return run(()=>{setBrush(null);setBatchColor(false)})
    if(browser&&key==="escape"&&(palette||inspectorFor||panning||connecting!==null||menu||drawing||shapeToDraw||ring||pinMode)){
      return run(()=>{setInspectorFor(null);setPalette(null);setPanning(false);setConnecting(null);setMenu(null);setDrawing(null);setShapeToDraw(null);setRing(null);setPinMode(false)})
    }
    if (selectedNodes.some(n=>n.data.wb.note?.locked) &&
        (key==="tab"||key==="enter"||key==="f2"||key.startsWith("arrow")||isModKey(event)&&["g","x"].includes(key))) {
      return run(()=>toast.info(translate("Unlock the note first")))
    }
    if(browser&&canEdit&&key==="f4"&&!event.altKey&&!isModKey(event)&&previousInsertion.current)return run(()=>placeItem(previousInsertion.current!,null))
    if(browser&&canEdit&&key==="/"&&!isModKey(event))return run(()=>showMenu(pointer.current))
    if(browser&&selectedId&&canName(selectedNodes[0])&&key==="f2")return run(()=>setNaming(selectedId))
    if(browser&&canEdit&&selectedId&&selectedNodes[0]?.data.wb.topic&&!isModKey(event)&&!event.altKey&&!target.closest(OWN_KEYS)){
      if(key==="tab")return run(()=>topic(selectedId,event.shiftKey?"parent":"sub"))
      if(key==="enter")return run(()=>topic(selectedId,"peer"))
      if(key.startsWith("arrow"))return run(()=>moveSelection(key.slice(5) as Direction))
    }
    if (browser && canEdit && isModKey(event) && key.startsWith("arrow") && selectedNodes.length === 1) {
      const from = selectedNodes[0]
      const abs = flow.getInternalNode(from.id)?.internals.positionAbsolute
      if (!abs || from.data.port || from.data.nested) return
      const b = boxOf(from)
      const sign = key === "arrowleft" || key === "arrowup" ? -1 : 1
      const horizontal = key === "arrowleft" || key === "arrowright"
      const sourceX = abs.x + b.width / 2,
        sourceY = abs.y + b.height / 2
      const x = sourceX - 80 + (horizontal ? sign * (b.width / 2 + 160) : 0)
      const y = sourceY - 32 + (!horizontal ? sign * (b.height / 2 + 72) : 0)
      return run(() => setProposal({ id: from.id, key, x, y, sourceX, sourceY }))
    }
    if (key === "escape" && proposal) return run(() => setProposal(null))
    if (isModKey(event)) {
      // Selected text (a title in the panel, say) is what copy means then.
      const textSelected = !!window.getSelection()?.toString()
      if (browser && key === "l" && event.shiftKey) return run(() => applyLayout("Horizontal tree"))
      if (browser && key === "enter") return
      if (browser && key === "g" && !event.shiftKey && selectedNodes.length > 1) return run(() => changeLevel(false))
      if (key === "z") run(() => nested.undo(event.shiftKey))
      else if (key === "y") run(() => nested.undo(true))
      else if (key === "c" && !textSelected) run(copy)
      else if (key === "x" && !textSelected) run(cut)
      else if (key === "d") run(duplicate)
      else if (key === "a") run(() => select(true))
      else if (key === "g" && event.shiftKey && canExpand && selectedId) run(() => toggleExpansion(selectedId))
      return
    }
    if (event.altKey && key === "backspace" && context.via.length) {
      const trail = context.via.slice(0, -1)
      return run(() => router.push(addresses.href(context.via.at(-1)!, trail)))
    }
    if (event.altKey && !event.ctrlKey && !event.metaKey && key.startsWith("arrow"))
      return run(() => moveSelection(key.slice(5) as Direction))
    if (event.altKey || event.ctrlKey || event.metaKey) return

    // Only when there is a selection to clear: Escape has other jobs too.
    if (key === "escape" && (drawing || shapeToDraw || ring || pinMode))
      return run(() => {
        setDrawing(null)
        setShapeToDraw(null)
        setRing(null)
        setPinMode(false)
      })
    if (canEdit && documents.readWhiteboard && (key === "p" || key === "x" || key === "l")) {
      return run(() => chooseTool(key === "p" ? "pen" : key === "x" ? "eraser" : "lasso"))
    }
    if (key === "escape" && selectedNodes.length + selectedEdges.length) run(() => select(false))
    else if (key === "escape") return
    else if (key === "?") run(() => setShortcutsOpen(!shortcutsOpen))
    else if (key === "a" && event.shiftKey) run(arrangeSelection)
    else if (key === "backspace" || key === "delete") run(removeSelection)
    else if (target.closest(OWN_KEYS)) return
    else if (key === "enter") run(enterSelection)
    else if (browser && preferences.keymap === "flow" && key === "tab" && selectedNodes.length === 1)
      run(() => {
        const id = selectedNodes[0].id
        const edge = edges.find((e) => (event.shiftKey ? e.target : e.source) === id)
        if (!edge) return drawNext(event.shiftKey ? "below" : "right", id)
        const next = event.shiftKey ? edge.source : edge.target
        selectOnly(nested.child(next) ? [] : [next])
        if (nested.child(next)) nested.select(next)
        else nested.clear()
        void flow.fitView({ nodes: [{ id: next }, { id }], maxZoom: 1, duration: duration(230) })
      })
    else if (key === "tab" && canEdit && selectedNodes.length === 1 && !selectedEdges.length)
      run(() => drawNext(event.shiftKey ? "below" : "right", selectedNodes[0].id))
    // With nothing selected, Tab draws the first box, so a diagram can be
    // started without the mouse.
    else if (key === "tab" && canEdit && !selectedNodes.length && !selectedEdges.length && target === document.body) run(drawFirst)
    else if (key.startsWith("arrow") && canEdit && selectedNodes.length) {
      const step = event.shiftKey ? BIG_NUDGE : NUDGE
      run(() =>
        nudge(key === "arrowleft" ? -step : key === "arrowright" ? step : 0, key === "arrowup" ? -step : key === "arrowdown" ? step : 0)
      )
    }
  })
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event)
    const preview = (event: KeyboardEvent) => {
      if (browser && isModKey(event) && event.key.startsWith("Arrow")) {
        onKeyDown(event)
        if (event.defaultPrevented) event.stopPropagation()
      }
    }
    window.addEventListener("keydown", preview, true)
    const release = (event: KeyboardEvent) => finishProposal(event)
    const cancel = () => setProposal(null)
    window.addEventListener("keydown", listener)
    window.addEventListener("keyup", release)
    window.addEventListener("blur", cancel)
    window.addEventListener("pointerdown", cancel)
    return () => {
      window.removeEventListener("keydown", preview, true)
      window.removeEventListener("keydown", listener)
      window.removeEventListener("keyup", release)
      window.removeEventListener("blur", cancel)
      window.removeEventListener("pointerdown", cancel)
    }
  }, [browser])

  // Paste is heard as the browser's own event, not as a key: only that event
  // carries what is on the system clipboard. A picture copied anywhere (a
  // screenshot, an image on a web page) becomes a media node, and Mermaid
  // text is offered as a diagram; otherwise paste means the nodes last
  // copied here.
  const onPaste = useEffectEvent((event: ClipboardEvent) => {
    const target = event.target as HTMLElement
    if (event.defaultPrevented || typing(target)) return
    if (!ownTarget(target)) return
    event.preventDefault()
    const files = [...(event.clipboardData?.files ?? [])]
    const text = event.clipboardData?.getData("text/plain") ?? ""
    const link = /^\S+$/.test(text.trim()) ? parseLinkUrl(text.trim()) : null
    if (files.length) addFiles(files, pointer.current)
    else if (link) {
      if (canEdit) void addLink(link, pointer.current)
      else if (editable) toast.message(translate(LOCKED_MESSAGE))
    } else if (looksLikeMermaid(text)) {
      if (canEdit) setPastedMermaid(text)
      else if (editable) toast.message(translate(LOCKED_MESSAGE))
    } else void paste()
  })
  useEffect(() => {
    const listener = (event: ClipboardEvent) => onPaste(event)
    window.addEventListener("paste", listener)
    return () => window.removeEventListener("paste", listener)
  }, [])

  // A trackpad pinch arrives as a wheel event with Ctrl held. The canvas
  // zooms on it; anywhere else on the whiteboard (the tools, the panel) it
  // would zoom the whole page, which is never what the pinch was for.
  useEffect(() => {
    const element = root.current
    if (!element) return
    const listener = (event: WheelEvent) => {
      if (event.ctrlKey) event.preventDefault()
    }
    element.addEventListener("wheel", listener, { passive: false })
    return () => element.removeEventListener("wheel", listener)
  }, [])

  const hints: HintState = canEdit
    ? {
        looking: false,
        nodes: selectedNodes.length,
        edges: selectedEdges.length,
        holds: selectedNodes.length === 1 && !!selectedNodes[0].data.wb.docId,
      }
    : { looking: true }
  // The keys are taught while they are new: on an empty whiteboard, and for
  // the first few selections made in this browser. After that, ? and the •••
  // menu have them all.
  const showHints = !browser && ((canEdit && wb.nodes.length === 0) || (selectedNodes.length + selectedEdges.length > 0 && hintsWanted))

  return (
    <WhiteboardActionsContext value={actions}>
    <div
      ref={root}
      className="relative flex size-full"
      style={{ ["--panel-width" as string]: `${panel.width}px` }}
    >
      <CanvasMenu enabled={canEdit && (!browser || preferences.toolStyle !== "ring")} media={documents.can.media} onAdd={addition}>
      <div
        ref={wrapper}
        className="@container relative min-w-0 flex-1 bg-paper"
        style={{ backgroundColor: paper }}
        onTouchStart={(event) => {
          if (!browser || !canEdit || event.touches.length !== 2) return
          gesture.current = { time: Date.now(), points: Array.from(event.touches, ({ clientX: x, clientY: y }) => ({ x, y })) }
        }}
        onTouchMove={(event) => {
          if (gesture.current && Array.from(event.touches).some((touch, index) => {
            const start = gesture.current?.points[index]
            return !start || Math.hypot(start.x - touch.clientX, start.y - touch.clientY) > 15
          })) gesture.current = null
        }}
        onTouchEnd={(event) => {
          if (!gesture.current || event.touches.length) return
          if (Date.now() - gesture.current.time < 280) {
            if (Date.now() - lastTap.current < 380) { nested.undo(); lastTap.current = 0 }
            else lastTap.current = Date.now()
          }
          gesture.current = null
        }}
        onTouchCancel={() => { gesture.current = null }}
        onDoubleClick={e=>{if((e.target as Element).classList.contains("react-flow__pane"))showMenu({x:e.clientX,y:e.clientY})}}
        onPointerDownCapture={e=>{
          cancelHold()
          if(!canEdit||!browser||e.button!==0||!e.isPrimary||e.shiftKey||panning||drawing||shapeToDraw||preferences.toolStyle!=="ring"||!(e.target as Element).classList.contains("react-flow__pane"))return
          const at={x:e.clientX,y:e.clientY}
          heldAt.current=at
          hold.current=setTimeout(()=>showRing(at,undefined,true),320)
        }}
        onPointerMoveCapture={e=>{if(heldAt.current&&Math.hypot(e.clientX-heldAt.current.x,e.clientY-heldAt.current.y)>6)cancelHold()}}
        onPointerMove={(event) => (pointer.current = { x: event.clientX, y: event.clientY })}
        onPointerLeave={() => (pointer.current = null)}
        // Files dragged in from the desktop. Always taken, even when they
        // cannot be added: a browser left to itself would open the file in
        // place of the whiteboard.
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes("Files")) return
          event.preventDefault()
          event.dataTransfer.dropEffect = canEdit && documents.can.media ? "copy" : "none"
          setDropping(canEdit && documents.can.media)
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false)
        }}
        onDrop={(event) => {
          if (!event.dataTransfer.types.includes("Files")) return
          event.preventDefault()
          setDropping(false)
          addFiles([...event.dataTransfer.files], { x: event.clientX, y: event.clientY })
        }}
      >
        {dropping && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-2 z-10 rounded-xl border-2 border-dashed border-cobalt bg-cobalt/5"
          />
        )}
        {/* Navigation is a drawing tool's: two fingers (or the wheel) pan, a
            pinch or the command key with the wheel zooms, and a drag on the
            empty canvas selects. Holding Space, or the middle button, drags
            the canvas. A finger on a touch screen pans. */}
        <ReactFlow
          onMoveEnd={(_,view) => {
            if (browser && fittedFor.current === context.whiteboardId) {
              try { localStorage.setItem("canvas-view:"+context.whiteboardId,JSON.stringify(view)) } catch { /* optional preference */ }
            }
          }}
          data-motion={browser ? motion : undefined}
          ariaLabelConfig={ariaLabelConfig}
          onPointerDownCapture={(event) => {
            pressedAt.current=event.isPrimary && event.button===0 ? {x:event.clientX,y:event.clientY}:null
            animating.current.forEach(a => a.cancel())
            animating.current = []
            // The drag library suppresses click for the rest of the drop
            // task. A fresh press on a wire still means select that wire.
            if (!browser || performance.now() - lastDrop.current > 80 || event.button !== 0 ||
              event.pointerType !== "mouse" || event.shiftKey || event.ctrlKey || event.metaKey ||
              !(event.target instanceof Element) || !event.target.matches(".react-flow__edge-interaction")) return
            const id = event.target.closest(".react-flow__edge")?.getAttribute("data-id")
            if (id && flow.getEdge(id)?.selectable !== false && !store.getState().multiSelectionActive) {
              store.setState({ nodesSelectionActive: false })
              store.getState().addSelectedEdges([id])
            }
          }}
          onNodeMouseEnter={(_,n)=>{if (browser) setHover(n.id)}}
          onNodeMouseLeave={()=>setHover(null)}
          onlyRenderVisibleElements={browser && nested.nodes.length>1500 && nested.nodes.every(n=>!!n.height)}
          data-large={browser && nested.nodes.length>300 ? "true":undefined}
          nodes={highlighted ? displayed.map(n=>highlighted.has(n.id)?n:{...n,style:{...n.style,opacity:0.18}}) : displayed}
          edges={highlighted ? edges.map(e=>highlighted.has(e.source)&&highlighted.has(e.target)?e:{...e,style:{...e.style,opacity:0.12}}) : edges}
          nodeTypes={canvasNodeTypes}
          edgeTypes={edgeTypes}
          onNodesChange={changes=>{
            const active=magnet.current
            if(active) changes=changes.map(change=>{
              if(change.type!=="position"||change.id!==active.id||!change.position||change.dragging===undefined)return change
              const result=active.snap({x:change.position.x+active.offset.x,y:change.position.y+active.offset.y},flow.getZoom())
              setGuides(change.dragging&&result.guides.length?{lines:result.guides,origin:active.origin}:null)
              return {...change,position:result.position}
            })
            const copy=dragCopy.current
            if(copy)changes=changes.map(c=>c.type==="position" && c.id===copy.id && c.dragging===false?{...c,position:copy.start}:c)
            const branch=branchDrag.current
            if(!branch)return nested.nodeChanges(changes)
            const change=changes.find(item=>item.type==="position"&&item.id===branch.id)
            if(!change||change.type!=="position"||!change.position)return nested.nodeChanges(changes)
            const dx=change.position.x-branch.start.x,dy=change.position.y-branch.start.y
            nested.nodeChanges([...changes,...Array.from(branch.positions,([id,p])=>({
              type:"position" as const,id,dragging:change.dragging,position:{x:p.x+dx,y:p.y+dy}
            }))])
          }}
          onEdgesChange={nested.edgeChanges}
          onConnect={(connection) => {
            if (!connectionBelongsOnCanvas(connection.source, connection.target)) return
            if (nested.connect(connection, preferences.line)) return
            const ports = [connection.source, connection.target].flatMap((id) => nested.seeds.get(id) ?? [])
            wb.onConnect(connection, ports, browser ? preferences.line : undefined)
          }}
          onConnectEnd={(event, connection) => {
            const from = connection.fromNode
            if (!pinMode || !canEdit || connection.isValid || !from || !connection.to ||
              !(event.target instanceof Element) || !event.target.closest(".react-flow__pane")) return
            const id = `pin:${crypto.randomUUID()}`
            const pin = { id, x: connection.to.x - 8, y: connection.to.y - 8 }
            const start = { id: from.id, handle: connection.fromHandle?.id ?? null }
            const end = { id, handle: null }
            const [source, target] = connection.fromHandle?.type === "target" ? [end, start] : [start, end]
            wb.onConnect({ source: source.id, target: target.id, sourceHandle: source.handle, targetHandle: target.handle },
              [nested.seeds.get(from.id)].flatMap((port) => port ?? []), preferences.line, pin)
            setPinMode(false)
          }}
          onPaneClick={() => { setPalette(null);setToolsOpen(false);setLayersOpen(false) }}
          onNodeContextMenu={(event,node)=>{
            if(!canEdit||!browser||node.selectable===false)return
            event.preventDefault();showRing({x:event.clientX,y:event.clientY},node.id)
          }}
          onPaneContextMenu={(event) => {
            if (!canEdit || !browser || preferences.toolStyle !== "ring") return
            event.preventDefault()
            event.stopPropagation()
            showRing({x:event.clientX,y:event.clientY})
          }}
          isValidConnection={({ source, target }) => connectionBelongsOnCanvas(source, target) && nested.child(source)?.board === nested.child(target)?.board}
          onMoveStart={(event)=>{if(event){setMenu(null);setRing(null);setPalette(null);setBatchColor(false);setLayersOpen(false);setToolsOpen(false)}}}
          nodeDragThreshold={browser?4:1}
          multiSelectionKeyCode={browser?["Meta","Control","Shift"]:undefined}
          onNodeDragStart={(event,n,dragged) => {
            dragCopy.current=null
            if(browser && "altKey" in event && event.altKey && dragged.length===1 && !n.parentId && !n.data.wb.docId && !n.data.wb.topic && n.data.wb.kind!=="group" && !n.data.nested && !n.data.port){
              const source=flow.getInternalNode(n.id)
              if(source){
                const clip=collectClip([{wb:n.data.wb,absolute:source.internals.positionAbsolute,width:n.measured?.width??160,height:n.measured?.height??64}],[],[n.id])
                if(clip)dragCopy.current={id:n.id,start:{...n.position},clip}
              }
            }
            adjusting.current=true
            branchDrag.current=null
            magnet.current=null
            if(browser && preferences.guides && dragged.length===1 && !n.data.wb.topic){
              const siblings=displayed.filter(o=>o.id!==n.id && !o.hidden && !o.data.port && !o.data.wb.ink && o.parentId===n.parentId)
              const origin=n.parentId?flow.getInternalNode(n.parentId)?.internals.positionAbsolute:undefined
              // XYFlow starts the grab at the first move past the threshold. Restore
              // that first delta, which can be substantial during quick drags.
              const press=pressedAt.current, zoom=flow.getZoom()
              const offset=press&&"clientX" in event ?
                {x:(event.clientX-press.x)/zoom,y:(event.clientY-press.y)/zoom}:{x:0,y:0}
              magnet.current={id:n.id,offset,origin:origin??{x:0,y:0},snap:snapper(boxOf(n),siblings.map(boxOf),snapEnabled?GRID:0)}
            }
            if(!n.data.wb.topic || dragged.length>1)return
            const positions=new Map<string,Point>()
            const children=new Map<string,FlowNode[]>()
            for(const item of nested.nodes){
              const p=item.data.wb.topic
              if(p&&item.parentId===n.parentId&&item.selectable!==false){
                if(!children.has(p))children.set(p,[])
                children.get(p)!.push(item)
              }
            }
            const ids=new Set([nested.child(n.id)?.original??n.id])
            for(const key of ids)for(const child of children.get(key)??[]){
              if(child.id!==n.id)positions.set(child.id,{...child.position})
              ids.add(nested.child(child.id)?.original??child.id)
            }
            branchDrag.current={id:n.id,start:{...n.position},positions}
          }}
          onNodeDragStop={(event, node, dragged) => {
            magnet.current=null
            setGuides(null)
            lastDrop.current = performance.now()
            adjusting.current = false
            const copy=dragCopy.current
            dragCopy.current=null
            if(copy && copy.id===node.id){
              insert(copy.clip,{x:node.position.x-copy.start.x,y:node.position.y-copy.start.y},false)
              return
            }
            onNodeDragStop(event, node, dragged)
          }}
          onNodeClick={(_, node) => {
            if(brush&&canEdit&&!node.data.port&&!node.data.wb.note?.locked&&node.draggable!==false){
              nested.patchNode(node.id,brush)
              setBrush(null)
              return
            }
            if (!browser && node.id === dismissed) setDismissed(null)
            if(canEdit&&connecting!==null){
              if(!connecting)return setConnecting(node.id)
              if(node.id!==connecting&&nested.child(node.id)?.board===nested.child(connecting)?.board){
                const c={source:connecting,target:node.id,sourceHandle:null,targetHandle:null}
                if(nested.child(node.id))nested.connect(c,preferences.line)
                else wb.onConnect(c,[],preferences.line)
                setConnecting(null)
              }
            } }}
          snapToGrid={snapEnabled&&(!browser||!preferences.guides||selectedNodes.length>1||!!selectedNodes[0]?.data.wb.topic)}
          snapGrid={[GRID, GRID]}
          onNodeDoubleClick={(event, node) => {
            const target = event.target as Element
            if (target.closest("textarea,input,button,select,[contenteditable=true]")) return
            if(node.data.wb.note?.locked)return
            if(node.data.wb.note?.collapsed){nested.patchNode(node.id,{note:{...node.data.wb.note,collapsed:false},height:node.data.wb.note.expandedHeight??240});return}
            if (browser && canEdit && canName(node)) {
              if(node.data.wb.note)return editName({id:node.id,notePoint:{left:event.clientX,top:event.clientY}})
              const label=target.closest("[data-name]")
              const length=node.data.wb.title.length
              const bounds=(label??target.closest(".react-flow__node"))?.getBoundingClientRect()
              let offset=bounds && event.clientX<bounds.left+bounds.width/2 ? 0 : length
              if(label){
                const pos=document.caretPositionFromPoint?.(event.clientX,event.clientY)
                const range=pos?null:document.caretRangeFromPoint?.(event.clientX,event.clientY)
                const part=pos?.offsetNode??range?.startContainer
                if(part && label.contains(part) && part.nodeType===Node.TEXT_NODE)
                  offset=pos?.offset??range?.startOffset??offset
              }
              return setNaming(node.id,offset)
            }
            if (browser && canEdit) return setInspectorFor(node.id)
            const { wb: object } = node.data
            if (object.kind === "link" && object.linkUrl && !object.docId)
              return void window.open(object.linkUrl, "_blank", "noopener,noreferrer")
            if (object.docId || !canName(node)) openObject(node.id)
            else setNaming(node.id)
          }}
          onEdgeDoubleClick={(_, edge) => {
            if(edge.data?.wb.docId) return openObject(edge.id)
            if(browser&&canEdit){setInspectorFor(null);setPalette("label")}
            else setInspectorFor(edge.id)
          }}
          zoomOnDoubleClick={false}
          onSelectionChange={onSelectionChange}
          colorMode={resolvedTheme === "dark" ? "dark" : "light"}
          connectionMode={ConnectionMode.Loose}
          panOnScroll
          panOnDrag={panning?true:PAN_BUTTONS}
          selectionOnDrag={!panning}
          // Touching a node with the rectangle is enough to select it.
          selectionMode={SelectionMode.Partial}
          nodesDraggable={canEdit}
          nodesConnectable={canEdit}
          edgesReconnectable={canEdit && !!documents.readWhiteboard}
          onReconnect={(edge, connection) => {
            if (nested.child(edge.id)) { nested.connect(connection,preferences.line,edge.id); return }
            if (nested.child(connection.source) || nested.child(connection.target)) return
            if (!edge.id.includes(":projection:") && connectionBelongsOnCanvas(connection.source, connection.target) &&
              (!boundaryIdentity(connection.source) || wb.nodes.some(({ id }) => id === connection.source)) &&
              (!boundaryIdentity(connection.target) || wb.nodes.some(({ id }) => id === connection.target)))
              wb.reconnect(edge.id, connection)
          }}
          // Deleting is done here, so that nodes and arrows go in one step.
          deleteKeyCode={null}
          connectionRadius={24}
          minZoom={browser ? MIN_ZOOM : 0.1}
          maxZoom={browser ? MAX_ZOOM : 3}
          fitView={!browser}
          fitViewOptions={FIT_VIEW}
          // Allowed by React Flow's MIT license. The README credits it.
          proOptions={{ hideAttribution: true }}
          data-tool={panning?"pan":connecting!==null?"connect":undefined}
          data-locked={canEdit ? undefined : ""}
        >
          {/* Drafting paper: a non-photo blue grid that never competes with the ink. */}
          {(!browser || preferences.grid !== "none") && <Background
            variant={!browser || preferences.grid === "dots" ? BackgroundVariant.Dots : preferences.grid === "lines" ? BackgroundVariant.Lines : BackgroundVariant.Cross}
            gap={GRID} size={1.5} color="var(--blueline)" bgColor={paper} />}
          {mapOpen && <MiniMap position="bottom-left" className="!ml-14 !h-20 !w-32 sm:!h-30 sm:!w-48" pannable zoomable />}
          {guides&&<ViewportPortal><svg data-guides="" aria-hidden width="1" height="1" className="pointer-events-none absolute overflow-visible" style={{zIndex:1000,left:guides.origin.x,top:guides.origin.y}}>
            {guides.lines.map((line,i)=><line key={i} {...line} stroke="#5592ff" strokeWidth="1" strokeDasharray="4 4" vectorEffect="non-scaling-stroke"/>)}
          </svg></ViewportPortal>}
          {displayed.some(n=>n.data.wb.summary||n.data.wb.boundary)&&<ViewportPortal>
            {displayed.filter(n=>!n.hidden&&(n.data.wb.summary||n.data.wb.boundary)).map(n=>{
              const members=new Set([nested.child(n.id)?.original??n.id])
              const list=[n]
              for(const key of members)for(const item of displayed)if(!item.hidden&&item.parentId===n.parentId&&item.data.wb.topic===key){
                list.push(item);members.add(nested.child(item.id)?.original??item.id)
              }
              const home=n.parentId?flow.getInternalNode(n.parentId)?.internals.positionAbsolute:undefined
              const left=Math.min(...list.map(v=>v.position.x))-20,top=Math.min(...list.map(v=>v.position.y))-24
              const width=Math.max(...list.map(v=>v.position.x+boxOf(v).width))-left+20
              const height=Math.max(...list.map(v=>v.position.y+boxOf(v).height))-top+24
              return <div key={n.id} className={"pointer-events-none absolute rounded-2xl "+(n.data.wb.boundary?"border border-dashed border-cobalt":"")} style={{left:left+(home?.x??0),top:top+(home?.y??0),width,height}}>
                {n.data.wb.summary&&<span className="absolute -top-3 left-4 max-w-full truncate rounded-md border border-rule bg-sheet px-2 py-1 text-xs text-cobalt">{n.data.wb.summary}</span>}
              </div>
            })}
          </ViewportPortal>}
          {proposal && <ViewportPortal>
            <svg data-proposal="true" className="pointer-events-none absolute top-0 left-0 overflow-visible text-cobalt" width="1" height="1" aria-hidden>
              <line x1={proposal.sourceX} y1={proposal.sourceY} x2={proposal.x+80} y2={proposal.y+32} stroke="currentColor" strokeDasharray="6 5"/>
              <rect x={proposal.x} y={proposal.y} width="160" height="64" rx="8" stroke="currentColor" strokeDasharray="6 5" fill="var(--sheet)" fillOpacity=".8"/>
            </svg>
          </ViewportPortal>}
          {browser&&canEdit&&naming&&selectedId===naming&&selectedNodes.length===1&&canName(selectedNodes[0])&&
            !selectedNodes[0].data.wb.note&&!selectedNodes[0].data.wb.block&&
            <SelectionBar id={naming} close={()=>{}}><InlineTypeTools node={selectedNodes[0].data.wb} apply={paintSelection}/></SelectionBar>}
          {browser&&selectedId&&!panelOpen&&!naming&&!ring&&!menu&&!drawing&&!shapeToDraw&&!panning&&connecting===null&&!selectedNodes[0]?.dragging&&<SelectionBar key={selectedId} id={selectedNodes[0]?.id} edge={selectedEdges[0]} close={()=>setPalette(null)}>
            {canEdit&&selectedNodes[0]?.data.wb.note&&(()=>{
 const n=selectedNodes[0].data.wb,note=n.note!
 const action=(patch:Partial<WbNode>)=>{setPalette(null);nested.patchNode(selectedId,patch)}
 return <>
 {!note.locked&&!note.collapsed&&<Tool iconOnly label={translate("Edit note")} onClick={()=>{setPalette(null);setNaming(selectedId)}}><Pencil/></Tool>}
 {!note.locked&&<Tool iconOnly label={translate(note.collapsed?"Expand note":"Collapse note")} onClick={()=>action({height:note.collapsed?note.expandedHeight??240:48,note:{...note,collapsed:!note.collapsed,expandedHeight:note.collapsed?undefined:n.height??240}})}>{note.collapsed?<ChevronsDown/>:<ChevronsUp/>}</Tool>}
 <Tool iconOnly expanded={palette==="noteExport"} label={translate("Copy and export")} onClick={()=>setPalette(palette==="noteExport"?null:"noteExport")}><Download/></Tool>
 <Tool iconOnly label={translate(note.locked?"Unlock note":"Lock note")} onClick={()=>action({note:{...note,locked:!note.locked}})}>{note.locked?<LockOpen/>:<Lock/>}</Tool></>
 })()}
 {canEdit&&selectedNodes[0]&&!selectedNodes[0].data.wb.note?.locked&&!selectedNodes[0].data.wb.note?.collapsed&&<>
              {selectedNodes[0].data.wb.topic?<><Tool iconOnly label={translate("Add subtopic")} onClick={()=>topic(selectedId,"sub")}><Plus/></Tool>
              <Tool iconOnly label={translate("Toggle branch")} onClick={()=>topic(selectedId,"fold")}><GitBranch/></Tool></>:
              selectedNodes[0].data.wb.kind==="plain"&&!selectedNodes[0].data.wb.note&&!selectedNodes[0].data.wb.block&&!selectedNodes[0].data.nested&&
              <Tool iconOnly label={translate("Add connected node")} onClick={()=>drawNext("right",selectedId)}><Plus/></Tool>}
              <i/>
              <Tool iconOnly expanded={palette==="color"} label={translate("Change color")} onClick={()=>chooseTool("color")}><Palette/></Tool>
              {selectedNodes[0].data.wb.note?<Tool iconOnly expanded={palette==="note"} label={translate("Note style and text")} onClick={()=>setPalette(palette==="note"?null:"note")}><StickyNote/>{translate("Note style")}</Tool>:
              <Tool iconOnly expanded={palette==="shape"} label={translate("Change shape")} onClick={()=>chooseTool("shape")}><Shapes/></Tool>}
              <Tool iconOnly expanded={palette==="tag"} label={translate("Color tag")} onClick={()=>chooseTool("tag")}><Tag/></Tool>
              <Tool iconOnly label={translate("Attach a file")} onClick={()=>chooseTool("file")}><Paperclip/></Tool>
            </>}
            {canEdit&&selection&&"edge" in selection&&
              <ConnectorTools edge={selection.edge} onChange={patch=>{
                if(preferences.rememberPaint){
                  const {color,stroke,direction,startStyle,endStyle,lineWidth,arrowSize,strokeHex,lineOpacity}={...selection.edge,...patch}
                  setPreferences({edgePaint:{color,stroke,direction,startStyle,endStyle,lineWidth,arrowSize,strokeHex,lineOpacity},...(patch.shape?{line:patch.shape}:{})})
                }
                nested.patchEdge(selectedId,patch)
              }}
                menu={palette} open={setPalette} settings={()=>setInspectorFor(selectedId)} remove={removeSelection}/>}
            {selectedNodes[0]&&canEdit&&!selectedNodes[0].data.wb.note?.locked&&<i/>}
            {(selectedNodes[0]||!canEdit)&&!selectedNodes[0]?.data.wb.note?.locked&&!selectedNodes[0]?.data.wb.note?.collapsed&&<Tool iconOnly label={translate("Object settings")} onClick={()=>{setPalette(null);setInspectorFor(selectedId)}}><Settings2/></Tool>}
            {canEdit&&selectedNodes[0]&&!selectedNodes[0].data.wb.note?.locked&&!selectedNodes[0].data.wb.note?.collapsed&&<Tool iconOnly expanded={palette==="more"} label={translate("More actions")} onClick={()=>setPalette(palette==="more"?null:"more")}><Ellipsis/></Tool>}
          {selectedNodes[0]&&palette&&canEdit&&
             <div data-selection-popup={palette} data-whiteboard-menu="" role="group" className="nowheel" onClick={event=>{
               if(palette!=="tag"&&palette!=="color"&&palette!=="note"&&(event.target as HTMLElement).closest("button"))setPalette(null)
             }}>
             {palette==="noteExport"?<NoteExport node={selectedNodes[0].data.wb}/>:palette==="tag"?<form onSubmit={event=>{
               event.preventDefault()
               const tag=String(new FormData(event.currentTarget).get("tag")??"").trim()
               if(tag)nested.patchNode(selectedId,{tags:[...new Set([...(selectedNodes[0].data.wb.tags??[]),tag])].slice(0,32)})
               setPalette(null)
             }}>
               <input autoFocus name="tag" maxLength={80} aria-label={translate("Tag name")} placeholder={translate("Tag name")}/>
               <button type="submit" aria-label={translate("Done")}><Check size={16}/></button>
             </form>:palette==="color"?<NodePaint node={selectedNodes[0].data.wb} onChange={patch=>{
               const node=selectedNodes[0].data.wb
               if(preferences.rememberPaint&&!node.note){
                 const {color,fillHex,strokeHex,fillOpacity}={...node,...patch}
                 setPreferences({nodePaint:{color,fillHex,strokeHex,fillOpacity}})
               }
               nested.patchNode(selectedId,patch)
             }}/>
              :palette==="note"&&selectedNodes[0].data.wb.note?<NoteTools node={selectedNodes[0].data.wb} onChange={patch=>nested.patchNode(selectedId,patch)}/>
              :palette==="shape"?NODE_SHAPES.map(shape=>{
                const icon=shapeGeometry(shape,{x:2,y:2,width:34,height:22})
                return <button type="button" key={shape} aria-label={translate(SHAPE_LABELS[shape])} title={translate(SHAPE_LABELS[shape])}
                  aria-pressed={selectedNodes[0].data.wb.shape===shape} onClick={()=>nested.patchNode(selectedId,{shape})}>
                  <svg width="30" height="22" viewBox="0 0 38 26" stroke="currentColor" fill="none" strokeWidth="1.7" strokeLinejoin="round">
                    <path d={icon.outline}/>{icon.detail&&<path d={icon.detail}/>}
                  </svg>
                </button>
              }):<>
              {selectedNodes[0].data.wb.topic&&<>
                {([["peer","Add sibling"],["parent","Add parent"],["up","Move topic up"],["down","Move topic down"],["hide","Hide only this topic"],["restore","Show hidden topics"],["collapse","Fold all topics"],["expand","Expand all topics"]] as const).map(([cmd,label])=>
                <Button key={cmd} size="sm" variant="ghost" onClick={()=>topic(selectedId,cmd)}>{translate(label)}</Button>)}
                {[2,3].map(depth=><Button key={depth} size="sm" variant="ghost" onClick={()=>topic(selectedId,"depth",String(depth))}>{translate(depth===2?"Show two levels":"Show three levels")}</Button>)}
                {Object.entries(structures).map(([key,label])=><Button key={key} variant="outline" size="sm" onClick={()=>topic(selectedId,"layout",key)}>{translate(label)}</Button>)}
                <Button variant="ghost" size="sm" onClick={()=>topic(selectedId,"promote")}>{translate("Remove topic only")}</Button>
                <Button variant="ghost" size="sm" className="text-destructive" onClick={()=>{if(confirm(translate("Delete branch")+"?"))topic(selectedId,"remove")}}>{translate("Delete branch")}</Button>
              </>}
              {selectedNodes[0].data.wb.topic&&<>
              <Button variant="ghost" size="sm" onClick={()=>{const summary=prompt(translate("Branch summary"),selectedNodes[0].data.wb.summary??"");if(summary!==null)nested.patchNode(selectedId,{summary:summary.trim().slice(0,160)})}}>{translate("Branch summary")}</Button>
              <Button size="sm" variant="ghost" onClick={()=>nested.patchNode(selectedId,{boundary:!selectedNodes[0].data.wb.boundary})}>{translate("Branch boundary")}</Button>
              <Button size="sm" variant="ghost" onClick={()=>changeLevel(false)}>{translate("Pack into child canvas")}</Button>
              </>}
              {!selectedNodes[0].data.wb.note&&canName(selectedNodes[0])&&<Button variant="ghost" size="sm" onClick={()=>setNaming(selectedId)}>{translate("Edit name")}</Button>}
              <Button variant="ghost" size="sm" onClick={()=>chooseTool("child")}>{translate(selectedNodes[0].data.wb.docId?"Open":"Create child canvas")}</Button>
              {documents.trashChildWhiteboard && selectedNodes[0].data.wb.docType === "whiteboard" &&
                <Button variant="ghost" size="sm" onClick={()=>void trashChildCanvas(selectedNodes[0].data.wb)}>{translate("Move child canvas to trash")}</Button>}
              <Button variant="ghost" size="sm" onClick={()=>sampleStyle(selectedNodes[0].data.wb)}>{translate("Format painter")}</Button>
              <Button variant="ghost" size="sm" onClick={duplicate}>{translate("Duplicate")}</Button>
              <Button variant="ghost" size="sm" onClick={()=>saveTemplate(selectedNodes[0].data.wb)}>{translate("Save card as template")}</Button>
              {!selectedNodes[0].data.wb.topic&&<Button variant="ghost" size="sm" onClick={removeSelection}>{translate("Delete")}</Button>}
             </>}
             </div>}
          </SelectionBar>}
          {brush&&canEdit&&<Panel position="top-center" className="!top-14 !z-30"><Button size="sm" variant="outline" onClick={()=>setBrush(null)}>{translate("Apply formatting to another card · Esc to cancel")}</Button></Panel>}
          {(shapeToDraw||panning||connecting!==null||drawing||pinMode)&&canEdit&&<Panel position="top-center" className="!top-14 !z-30">
            <Button variant="outline" size="sm" onClick={()=>chooseTool("select")} title={translate("Escape to cancel")}>
              <strong role="status">{translate(pinMode?"Floating endpoint":connecting!==null?"Connect":panning?"Pan":drawing==="pen"?"Pen":drawing==="eraser"?"Eraser":drawing==="lasso"?"Lasso":shapeToDraw==="text"?"Text":SHAPE_LABELS[outline])}</strong>
              <span className="hidden sm:inline">{translate(pinMode?"Drag a connection onto the canvas to place a floating endpoint.":connecting!==null?connecting?"Click the next shape":"Click the first shape":shapeToDraw?"Click to place, drag to resize":drawing==="pen"?"Drag to draw":drawing==="eraser"?"Drag across strokes to erase":drawing==="lasso"?"Draw around objects to select":"Drag to pan")}</span>
              <span aria-label={translate("Exit tool")}>×</span>
            </Button>
            {shapeToDraw&&<Button variant={continuous?"default":"outline"} size="sm" aria-pressed={continuous} onClick={()=>setContinuous(!continuous)}>{translate("Keep drawing")}</Button>}
          </Panel>}
          <Controls showInteractive={false} fitViewOptions={FIT_VIEW}>{browser && <ZoomReadout/>}</Controls>
          {shortcutsOpen && (
            // Beside the zoom buttons, clear of the tools and the panel.
            <Panel position={selectedNodes[0] && (flow.getInternalNode(selectedNodes[0].id)?.internals.positionAbsolute.x??0) < 360 ? "bottom-right":"bottom-left"} className="!mx-14 !bottom-12">
              <ShortcutSheet onClose={() => setShortcutsOpen(false)} />
            </Panel>
          )}
          <Cursors awareness={provider.awareness} user={user} editable={editable} surface={wrapper} />

          {breadcrumb && (
            // Level with the tools in the other corner, and narrow enough to
            // leave them room: they take about 8rem at their widest (Locked
            // and •••), and each panel is inset 15px from its edge.
            <Panel
              position="top-left"
              className="hidden h-[42px] md:flex max-w-[calc(100%-11rem)] items-center overflow-hidden rounded-xl border border-rule bg-sheet px-3 shadow-sm"
            >
              {breadcrumb}
            </Panel>
          )}

          {editable && (
            <Panel position="top-right" className="!z-20">
              <WhiteboardTools
                locked={locked}
                media={documents.can.media}
                onInsert={browser?()=>showMenu(null):undefined}
                onAdd={(what) => addition(what)}
                canUndo={nested.canUndo} canRedo={nested.canRedo}
                onUndo={() => nested.undo()}
                onRedo={() => nested.undo(true)}
                onLock={lock}
                onShortcuts={() => setShortcutsOpen(true)}
              />
            </Panel>
          )}
          {canEdit && documents.readWhiteboard && (
            <Panel position="bottom-right" className="canvas-tools !z-20">
              <div className="flex flex-wrap justify-end gap-1 rounded-lg border border-rule bg-sheet p-1 shadow-sm">
                <Button size="sm" variant="ghost" aria-expanded={toolsOpen} onClick={()=>{setToolsOpen(!toolsOpen);setLayersOpen(false)}}>{translate("Layout")}</Button>
                {toolsOpen && <section className="absolute bottom-11 right-0 max-h-[min(60dvh,28rem)] w-72 max-w-[90vw] overflow-y-auto rounded-lg border border-rule bg-sheet p-3 text-sm shadow-md">
                  <p className="mb-2 font-medium">{translate(selectedNodes.length>1?"Arrange selection":"Arrange current canvas")}</p>
                  {selectedNodes.length>1&&selectedNodes.every(n=>n.parentId===selectedNodes[0].parentId && !n.data.port && n.draggable!==false)&&
                    <div className="mb-3 grid grid-cols-3 gap-1 border-b border-rule pb-3">{alignments.filter((_,i)=>i<6||selectedNodes.length>2).map(method=>
                      <Button key={method} size="sm" variant="outline" className="h-auto min-h-8 whitespace-normal px-1 text-xs" onClick={()=>{
                        const positions=alignBoxes(selectedNodes.map(boxOf),method)
                        nested.nodeChanges(selectedNodes.map((n,i)=>({id:n.id,type:"position",position:positions[i],dragging:false})))
                        setToolsOpen(false)
                      }}>{translate(method)}</Button>)}
                      {canGroup&&<Button size="sm" variant="outline" onClick={groupSelection}>{translate("Group cards")}</Button>}
                    </div>}
                  <div className="grid grid-cols-3 gap-1">{layouts.filter(k=>k!=="Mind map").map(k=><Button key={k} variant="outline" size="sm" onClick={()=>applyLayout(k)}>{translate(k)}</Button>)}</div>
                  <label className="my-3 flex justify-between">{translate("Trace connections")}
                    <select value={trace} onChange={e=>setTrace(e.target.value as typeof trace)} className="bg-sheet">
                      {(["Off","Upstream","Downstream","Both ways"] as const).map(k=><option key={k} value={k}>{translate(k)}</option>)}
                    </select>
                  </label>
                  {documents.transfer && selectedNodes.length>0 && selectedNodes.every(n=>n.parentId===containerId) &&
                    <div className="mb-2 flex flex-wrap gap-1">
                      <Button size="sm" variant="outline" onClick={()=>changeLevel(false)}>{translate("Pack into child canvas")}</Button>
                      {outerFrame && <Button size="sm" variant="outline" onClick={()=>changeLevel(true)}>{translate("Move up one level")}</Button>}
                    </div>}
                  <div className="flex gap-1">{[true,false].map(expand=><Button key={String(expand)} size="sm" variant="outline"
                    onClick={()=>{wb.updateNodes(nodes.filter(n=>n.selectable!==false && n.data.wb.docType==="whiteboard").map(n=>({id:n.id,patch:{expanded:expand||undefined}})));setToolsOpen(false)}}>
                    {translate(expand?"Expand this level":"Collapse this level")}</Button>)}</div>
                </section>}
                <Button size="icon-sm" variant="ghost" aria-label={translate("Layers")} aria-expanded={layersOpen} onClick={() => {setToolsOpen(false);setLayersOpen(!layersOpen)}}><Layers3 /></Button>
                <Button size="icon-sm" variant="ghost" aria-label={translate("Mini Map")} aria-pressed={mapOpen} onClick={() => setMapOpen(!mapOpen)}><MapIcon /></Button>
                {(connecting!==null || selectedEdges.length===1 || pinMode)&& <Button size="icon-sm" variant="ghost" aria-label={translate("Floating endpoint")} aria-pressed={pinMode}
                  title={translate("Drag a connection onto the canvas to place a floating endpoint.")}
                  onClick={() => { chooseTool("select"); setPinMode(!pinMode) }}><CircleDot /></Button>}
                {(["pen", "eraser", "lasso"] as const).map((mode) => {
                  const Icon = mode === "pen" ? Pencil : mode === "eraser" ? Eraser : Lasso
                  return <Button key={mode} size="icon-sm" variant={drawing === mode ? "outline" : "ghost"}
                    aria-label={translate(mode === "pen" ? "Pen" : mode === "eraser" ? "Eraser" : "Lasso")}
                    aria-pressed={drawing === mode} onClick={() => chooseTool(drawing===mode?"select":mode)}><Icon /></Button>
                })}
                {drawing === "pen" && <div className="pen-options flex items-center gap-1">
                  <select aria-label={translate("Pen color")} value={brushColor} onChange={(event) => setBrushColor(event.target.value as ColorKey)} className="rounded bg-sheet text-xs">
                    {Object.entries(COLORS).map(([color, item]) => <option key={color} value={color}>{translate(item.label)}</option>)}
                  </select>
                  <select aria-label={translate("Pen width")} value={brushWidth} onChange={(event) => setBrushWidth(Number(event.target.value))} className="rounded bg-sheet text-xs">
                    <option value={2}>{translate("Thin")}</option><option value={3}>{translate("Medium")}</option><option value={6}>{translate("Thick")}</option>
                  </select>
                </div>}
              </div>
              {layersOpen && <div className="absolute right-0 bottom-10"><LayerPanel layers={wb.layers} active={wb.layer} onActive={wb.setActiveLayer}
                onUpdate={wb.updateLayers} onRemove={wb.removeLayer} hasSelection={selectedNodes.length + selectedEdges.length > 0}
                onMove={(id) => wb.moveToLayer(selectedNodes.map(({ id }) => id), selectedEdges.map(({ id }) => id), id)} /></div>}
            </Panel>
          )}
          <input
            ref={filePicker}
            type="file"
            multiple
            accept={browser ? undefined : MEDIA_ACCEPT}
            // The + menu is the control; this only opens the dialog.
            hidden
            onChange={(event) => {
              addFiles([...(event.target.files ?? [])], mediaAt.current)
              mediaAt.current = null
              // So that choosing the same file again is a change.
              event.target.value = ""
            }}
          />

          {browser && canEdit && wb.nodes.length === 0 && !drawing && !shapeToDraw ? (
            <Panel position="top-center" className="!top-1/2 !m-0 w-[min(92%,24rem)] !-translate-y-1/2 text-center">
              <Button onClick={drawFirst}><Plus />{translate("Add first node")}</Button>
              <p className="mt-3 text-sm text-graphite">{translate("Name the node, then choose Add connected node to continue.")}</p>
              {documents.can.media && <Button variant="link" size="sm" onClick={() => addition("media")}>{translate("Insert a picture or file")}</Button>}
            </Panel>
          ) : wb.nodes.length === 0 && !drawing && !shapeToDraw && (
            <Panel position="top-center" className="!top-1/2 !-translate-y-1/2">
              <div className="flex max-w-sm flex-col items-center gap-2 text-center">
                <p className="font-heading text-xl font-semibold">{translate("Nothing here yet")}</p>
                <p className="text-sm text-graphite">
                  {canEdit
                    ? translate("Press Tab to draw a box and name it, and Tab again for the next. Right-click to add text, a group or a picture, or paste a Mermaid diagram. Any box can hold a page of notes, or a whole whiteboard of its own.")
                    : translate("Nothing has been added here yet.")}
                </p>
              </div>
            </Panel>
          )}
          {(showHints || (canEdit && selectedNodes.length > 1)) && (
            <Panel position="bottom-center" className={browser ? "flex flex-col items-center gap-2 !bottom-12 @min-[1180px]:!bottom-0" : "flex flex-col items-center gap-2"}>
              {canEdit && selectedNodes.length > 1 && (
                <div
                  role="toolbar"
                  aria-label={translate("Selected nodes")}
                  className="flex items-center gap-0.5 rounded-xl border border-rule bg-sheet p-1 shadow-sm"
                >
                  {browser && <><Tool iconOnly label={translate("Batch formatting")} onClick={()=>setBatchColor(!batchColor)}><Palette/></Tool>
                  {batchColor && <div className="absolute bottom-full left-0 mb-2 max-h-[50vh] w-60 overflow-auto rounded-lg border border-rule bg-sheet p-2 shadow-lg">
                    <div className="flex items-center justify-between gap-1 pb-2">
                      {[12,16,20,24,32].map(size=><Button key={size} variant="ghost" size="sm" onClick={()=>paintSelection({fontSize:size})}>{size}</Button>)}
                    </div>
                    <NodePaint node={selectedNodes[0].data.wb} onChange={paintSelection}/>
                  </div>}</>}
                  <span className="px-2 text-xs text-graphite tabular-nums">{translate("{0} selected", selectedNodes.length)}</span>
                  <Separator orientation="vertical" className="mx-1 h-5" />
                  <Tool
                    label={translate("Arrange")}
                    hint={translate("Lay them out so nothing overlaps and every label shows {0}", `${KEYS.shift}A`)}
                    onClick={arrangeSelection}
                  >
                    <LayoutGrid />
                  </Tool>
                  <Tool label={translate("Duplicate")} hint={`${translate("Duplicate")} ${KEYS.mod}D`} iconOnly onClick={duplicate}>
                    <Copy />
                  </Tool>
                  <Tool label={translate("Delete")} hint={`${translate("Delete")} ${translate(KEYS.remove)}`} iconOnly destructive onClick={removeSelection}>
                    <Trash2 />
                  </Tool>
                </div>
              )}
              {showHints && <HintBar state={hints} />}
            </Panel>
          )}
          {(drawing || shapeToDraw) && canEdit && <DrawingSurface mode={shapeToDraw ? "shape" : drawing!} color={brushColor} width={brushWidth}
            key={shapeToDraw??drawing} shape={outline} kind={shapeToDraw}
            openRing={preferences.toolStyle==="ring"?at=>showRing(at):undefined}
            add={wb.addInk} draw={(center,width,height) => {
              if (!shapeToDraw) return
              fittedFor.current=context.whiteboardId
              const key=wb.addNode(shapeToDraw,center,
                {width,height:shapeToDraw==="text"?undefined:height,title:preferences.defaultName||translate(shapeToDraw==="text"?"Text":"Box"),shape:outline})
              if(!continuous){focusNew(key);setShapeToDraw(null)}
            }} erase={(ids) => { if (ids.length) wb.removeObjects(ids) }}
            lasso={(path) => {
              selectOnly(nodes.flatMap((node) => {
                const internal = flow.getInternalNode(node.id)
                const position = internal?.internals.positionAbsolute
                if (!position) return []
                const point = { x: position.x + (internal.measured.width ?? 0) / 2, y: position.y + (internal.measured.height ?? 0) / 2 }
                return insideLasso(point, path) ? [node.id] : []
              }))
              setDrawing(null)
            }} />}
        </ReactFlow>
        {ring && canEdit && <ToolRing at={ring} full={motion==="full"} topic={!!nested.nodes.find(n=>n.id===ring.node)?.data.wb.topic} pick={chooseTool} close={()=>setRing(null)}/>}
        {menu && canEdit && <InsertMenu at={menu} pick={k=>placeItem(k,menu.at)} close={()=>setMenu(null)}/>}
      </div>
      </CanvasMenu>

      {/* Not while a name is typed on the canvas: the box is being named
          where it is, and the panel would only narrow the canvas under it. */}
      {selection && panelOpen && (
        <>
          <PanelResizer area={root} {...panel} />
          <Inspector
            selection={selection}
            sourceId={selectedId ? nested.child(selectedId)?.original : undefined}
            editable={canEdit}
            locked={editable && locked}
            context={selectedId && nested.child(selectedId) ? { ...context, whiteboardId:nested.child(selectedId)!.board, via:[...context.via,...nested.child(selectedId)!.via] } : context}
            user={user}
            repository={repository}
            onNodeChange={nested.patchNode}
            onEdgeChange={(id, change) => {
              if (change.fixedSides === true) {
                const edge = edges.find((item) => item.id === id)
                const isSide = (value?: string | null): value is "top" | "bottom" | "left" | "right" =>
                  value === "top" || value === "bottom" || value === "left" || value === "right"
                if (isSide(edge?.sourceHandle) && isSide(edge?.targetHandle)) {
                  nested.patchEdge(id, { ...change, sourceHandle: edge.sourceHandle, targetHandle: edge.targetHandle })
                  return
                }
              }
              nested.patchEdge(id, change)
            }}
            // The same as the Delete key, for a touch screen that has none.
            onNext={browser && canEdit && !selectedNodes[0]?.data.wb.topic && !selectedNodes[0]?.data.wb.block && !selectedNodes[0]?.data.wb.note && selectedNodes[0]?.data.wb.kind === "plain" && !selectedNodes[0].data.nested && !selectedNodes[0].data.port
              ? () => drawNext("right", selectedNodes[0].id) : undefined}
            onDelete={canEdit ? removeSelection : undefined}
            onClose={() => {setInspectorFor(null);setDismissed(selectedId)}}
          />
        </>
      )}
      {peek && <PagePeek docId={peek} editable={editable} context={context} user={user} onClose={() => setPeek(null)} />}
      {pastedMermaid !== null && (
        <MermaidPasteDialog text={pastedMermaid} onAdd={addMermaid} onClose={() => setPastedMermaid(null)} />
      )}
    </div>
    </WhiteboardActionsContext>
  )
}

function Tool({
  label,
  hint,
  iconOnly = false,
  expanded,
  destructive = false,
  onClick,
  children,
}: {
  label: string
  hint?: string
  iconOnly?: boolean
  expanded?:boolean
  destructive?: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size={iconOnly ? "icon" : "default"}
            data-popup-trigger={expanded===undefined?undefined:""}
            aria-expanded={expanded}
            aria-label={iconOnly ? label : undefined}
            className={destructive ? "text-ink hover:bg-destructive/10 hover:text-destructive" : "text-ink"}
            onClick={onClick}
          >
            {children}
            {!iconOnly && label}
          </Button>
        }
      />
      <TooltipContent>{hint ?? label}</TooltipContent>
    </Tooltip>
  )
}
