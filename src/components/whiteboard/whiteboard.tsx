"use client"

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
  useNodesInitialized,
  useReactFlow,
  useStoreApi,
  type NodeChange,
} from "@xyflow/react"
import { CircleDot, Copy, Map as MapIcon, Eraser, Layers3, Lasso, LayoutGrid, Pencil, Trash2 } from "lucide-react"
import dynamic from "next/dynamic"
import { useTheme } from "next-themes"
import { useRouter } from "next/navigation"
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react"
import { toast } from "sonner"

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
import { useCanvasPreferences } from "@/lib/whiteboard/preferences"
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
  const { resolvedTheme } = useTheme()
  const root = useRef<HTMLDivElement>(null)
  const wrapper = useRef<HTMLDivElement>(null)
  // Where the pointer is while it is over the canvas, for paste.
  const pointer = useRef<{ x: number; y: number } | null>(null)
  const pasteCount = useRef(0)
  const addCount = useRef(0)
  const filePicker = useRef<HTMLInputElement>(null)
  // Where the canvas was right-clicked to add a picture, while the file
  // dialog is open.
  const mediaAt = useRef<{ x: number; y: number } | null>(null)
  // True while files are being dragged over the canvas.
  const [dropping, setDropping] = useState(false)
  const [dismissed, setDismissed] = useState<string | null>(null)
  // Mermaid pasted here, waiting for the person to say it should be drawn.
  const [pastedMermaid, setPastedMermaid] = useState<string | null>(null)
  // The node whose name is being typed on the canvas, and the box drawn with
  // Tab a moment ago, which Escape takes away again while it has no name.
  const [naming, setNaming] = useState<string | null>(null)
  const drawn = useRef<string | null>(null)
  // Link cards whose page is still being read.
  const [pendingLinks, setPendingLinks] = useState<ReadonlySet<string>>(new Set())
  const [shortcutsOpen, setShortcutsOpen] = useShortcutsOpen()
  const panel = usePanelWidth(root)
  const [mapOpen, setMapOpen] = useState(false)
  const [pinMode, setPinMode] = useState(false)
  const [shapeToDraw, setShapeToDraw] = useState<NodeKind | null>(null)
  const [ring, setRing] = useState<{ x: number; y: number } | null>(null)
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
    void flow.fitView(FIT_VIEW)
  }, [nodesInitialized, context.whiteboardId, flow])

  const focused = useRef<string | null>(null)
  useEffect(() => {
    const id = context.focus
    if (!id || id === focused.current || !nodesInitialized) return
    const node = flow.getInternalNode(id)
    const edge = flow.getEdge(id)
    if (!node && !edge) return
    focused.current = id
    wb.setNodes((rows) => rows.map((row) => ({ ...row, selected: row.id === id })))
    wb.setEdges((rows) => rows.map((row) => ({ ...row, selected: row.id === id })))
    const target = node?.internals.positionAbsolute
    if (target) void flow.setCenter(target.x + (node.measured.width ?? 0) / 2, target.y + (node.measured.height ?? 0) / 2, { zoom: 1, duration: 200 })
    else if (edge) void flow.fitView({ ...FIT_VIEW, nodes: [{ id: edge.source }, { id: edge.target }], duration: 200 })
  }, [context.focus, flow, nodesInitialized, wb])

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
    return wb.nodes.filter((node) => ids.has(node.id)).map((node) => coarse && !node.selected ? { ...node, draggable: false } : node)
  }, [coarse, wb.nodes, visible.nodes])

  const nested = useNestedCanvas(context.whiteboardId, nodes, resolvedTheme === "dark" ? "dark" : "light", !browser || preferences.showPorts)

  // Every arrow by the sides its nodes face each other with, where the nodes
  // are now, a node being dragged included, so an arrow follows a box round
  // instead of looping back across it (lib/whiteboard/sides.ts).
  const edges = useMemo(() => {
    const byId = new Map(nested.nodes.map((node) => [node.id, node]))
    const absolute = (node: FlowNode) => {
      let { x, y } = node.position
      for (let parent = node.parentId && byId.get(node.parentId); parent; parent = parent.parentId && byId.get(parent.parentId)) {
        x += parent.position.x
        y += parent.position.y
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
    const visibleEdges = wb.edges.filter(({ id }) => ids.has(id))
    const lanes = parallelOffsets(visibleEdges, (edge) => edge, ({ data }) => data?.wb.shape === "step" && !data.wb.points?.length)
    return nested.projectEdges(visibleEdges.map((edge) => {
      const source = byId.get(edge.source)
      const target = byId.get(edge.target)
      if (!source || !target || !edge.data) return edge
      const sides = sidesOf(edge.data.wb, absolute(source), absolute(target))
      const lane = lanes.get(edge.id)
      return sides.sourceHandle === edge.sourceHandle && sides.targetHandle === edge.targetHandle && lane === undefined
        ? edge : { ...edge, ...sides, data: lane === undefined ? edge.data : { ...edge.data, lane } }
    }))
  }, [nested, wb.edges, visible.edges])

  const selectedNodes = useMemo(() => nodes.filter((node) => node.selected), [nodes])
  const selectedEdges = useMemo(() => edges.filter((edge) => edge.selected), [edges])

  // The panel shows when exactly one object is selected.
  const selection = useMemo(() => {
    if (selectedNodes.length + selectedEdges.length !== 1) return null
    const picked: { node: WbNode } | { edge: WbEdge } = selectedNodes[0]
      ? { node: selectedNodes[0].data.wb }
      : { edge: selectedEdges[0].data!.wb }
    return picked
  }, [selectedNodes, selectedEdges])
  const selectedId = selection ? ("node" in selection ? selection.node.id : selection.edge.id) : null

  // How many times something was selected here while nothing was, in this
  // browser, for the hint bar (below).
  const [selections, setSelections] = useState(() => Number(localStorage.getItem(SELECTIONS_KEY)) || 0)
  const hadSelection = useRef(false)
  const hintsWanted = selections <= HINTED_SELECTIONS

  // Closing the panel lasts until the selection moves off that object.
  const onSelectionChange = useCallback(
    ({ nodes, edges }: { nodes: FlowNode[]; edges: FlowEdge[] }) => {
      setDismissed((current) =>
        current && [...nodes, ...edges].some((item) => item.id === current) ? current : null
      )
      const has = nodes.length + edges.length > 0
      if (has && !hadSelection.current)
        setSelections((count) => {
          localStorage.setItem(SELECTIONS_KEY, String(count + 1))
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
        wb.nodes.find((node) => node.id === objectId)?.data.wb ??
        wb.edges.find((edge) => edge.id === objectId)?.data?.wb
      if (!object?.docId) return

      if (object.docType === "whiteboard" || object.openMode === "navigate") {
        router.push(addresses.href(object.docId, [...context.via, context.whiteboardId]))
        return
      }
      if (object.openMode === "modal") return setPeek(object.docId)
      setDismissed(null)
      wb.setNodes((nodes) => nodes.map((node) => ({ ...node, selected: node.id === objectId })))
      wb.setEdges((edges) => edges.map((edge) => ({ ...edge, selected: edge.id === objectId })))
    },
    [wb, router, context, addresses]
  )
  // Typing a name on the canvas (nodes.tsx, NameField).
  const { updateNode } = wb
  const rename = useCallback((nodeId: string, title: string) => updateNode(nodeId, { title }), [updateNode])
  // The latest version of what ending a name does, which needs this
  // render's nodes, behind one function the nodes can hold on to.
  const endNaming = useRef<(nodeId: string, end: NameEnd) => void>(() => {})
  useEffect(() => {
    endNaming.current = (nodeId, end) => {
      setNaming(null)
      const fresh = drawn.current === nodeId
      drawn.current = null
      if (end === "cancel" && fresh && !wb.nodes.find((node) => node.id === nodeId)?.data.wb.title)
        wb.removeObjects([nodeId])
      else if (end === "right" || end === "below") drawNext(end, nodeId)
    }
  })
  const finishNaming = useCallback((nodeId: string, end: NameEnd) => endNaming.current(nodeId, end), [])
  const toggleExpansion = useCallback((id: string) => {
    const node = wb.nodes.find((item) => item.id === id)?.data.wb
    if (canEdit && node?.docType === "whiteboard" && node.docId)
      wb.updateNode(id, { expanded: node.expanded ? undefined : true })
  }, [canEdit, wb])
  const canExpand = !!documents.readWhiteboard && canEdit
  const actions = useMemo(
    () => ({ openObject, repository, naming, rename, finishNaming, pendingLinks, toggleExpansion: canExpand ? toggleExpansion : undefined, patchEdge: canExpand ? wb.updateEdge : undefined }),
    [openObject, repository, naming, rename, finishNaming, pendingLinks, canExpand, toggleExpansion, wb.updateEdge]
  )
  const updateProjectedNodes = (changes: NodeChange<FlowNode>[]) => wb.onNodesChange(changes.flatMap((change) => {
    if (!("id" in change) || boundaryIdentity(change.id)) return []
    const offset = nested.offsets.get(change.id)
    if (offset && change.type === "position" && change.position) {
      return [{ ...change, position: { ...change.position, x: change.position.x - offset } }]
    }
    return [change]
  }))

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
  function nextSpot() {
    const box = wrapper.current!.getBoundingClientRect()
    const center = flow.screenToFlowPosition({
      x: box.left + box.width / 2,
      y: box.top + box.height / 2,
    })
    // Cascade repeated adds so they do not land exactly on top of each other.
    const step = (addCount.current++ % 8) * 24
    return { x: center.x + step, y: center.y + step }
  }

  // On the grid, as a dragged box would land: where the canvas was
  // right-clicked, or else the middle of the view.
  function add(kind: NodeKind, at: { x: number; y: number } | null = null) {
    const spot = at ? flow.screenToFlowPosition(at) : nextSpot()
    const width = DEFAULT_SIZE[kind].width ?? 0
    // A text node grows with its text; addNode centres it as 40 high.
    const height = DEFAULT_SIZE[kind].height ?? 40
    const snap = (middle: number, side: number) => snapEnabled ? Math.round((middle - side / 2) / GRID) * GRID + side / 2 : middle
    selectOnly([wb.addNode(kind, { x: snap(spot.x, width), y: snap(spot.y, height) }, browser ? { title: preferences.defaultName, fontSize: preferences.fontSize === 13 ? undefined : preferences.fontSize } : undefined)])
  }

  // The innermost group under a point, leaving out the ones `skip` names and
  // any no larger than `largerThan`.
  const groupAt = useCallback(
    (point: { x: number; y: number }, skip: (groupId: string) => boolean, largerThan = 0) => {
      let found: { id: string; x: number; y: number; area: number } | null = null
      for (const other of flow.getNodes()) {
        if (other.type !== "wb-group" || skip(other.id)) continue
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
      if (browser && preferences.shapeSize === "draw") { setDrawing(null); setShapeToDraw(what); return }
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
    void uploadFiles(files, at ? flow.screenToFlowPosition(at) : nextSpot())
  }

  // Dropping a node on a group puts it inside; dragging it off takes it out.
  const onNodeDragStop = useCallback(
    (_: unknown, __: FlowNode, dragged: FlowNode[]) => {
      if (!canEdit) return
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
        if (node.parentId && draggedIds.has(node.parentId)) continue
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
        if (!internal) return []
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
    },
    [canEdit, flow, groupAt, wb]
  )

  // The selected nodes, with their real place and size on the canvas.
  function clipOfSelection() {
    const sources = wb.nodes.flatMap((node) => {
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
      wb.edges.map((edge) => edge.data!.wb),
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
    const nodes = await Promise.all(
      clip.nodes.map(async (node) => {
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
    const clip = await withMediaHere(clipboard)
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
    setTimeout(() => void flow.fitView({ ...FIT_VIEW, nodes: ids.map((id) => ({ id })), duration: 300 }), 50)
    const boxes = drawn.nodes.filter((node) => node.kind !== "group").length
    toast.success(translate("Added {0} {1} and {2} {3}.", boxes, translate(boxes === 1 ? "box" : "boxes"), drawn.edges.length, translate(drawn.edges.length === 1 ? "arrow" : "arrows")), {
      description:
        drawn.pages.length && !documents.can.mermaidDocuments ? translate("The pages inside the boxes need an account, so they were left out.") : undefined,
    })
  }

  function cut() {
    if (!canEdit) return
    copy()
    removeSelection()
  }

  function duplicate() {
    const clip = canEdit && clipOfSelection()
    if (!clip) return
    const offset = { x: PASTE_OFFSET, y: PASTE_OFFSET }
    const copyBranches = documents.copyBranches
    const hasChild = [...clip.nodes, ...clip.edges].some((object) => object.docId)
    if (!copyBranches || !hasChild || !window.confirm(translate("Include nested canvases and documents in this copy?"))) {
      insert(clip, offset, false)
      return
    }
    const ids = new Map([...clip.nodes, ...clip.edges].map(({ id }) => [id, crypto.randomUUID()]))
    void copyBranches(context.whiteboardId, ids).then((copies) => {
      const nodes = place(clip, offset, false).map((node) => {
        const id = ids.get(node.id)!
        const docId = copies.get(id) ?? null
        return { ...node, id, docId, docType: docId ? node.docType : null,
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
    if (!canEdit || selectedNodes.length + selectedEdges.length === 0) return
    wb.removeObjects(
      selectedNodes.map((node) => node.id),
      selectedEdges.map((edge) => edge.id)
    )
    store.setState({ nodesSelectionActive: false })
  }

  function select(all: boolean) {
    wb.setNodes((nodes) => nodes.map((node) => ({ ...node, selected: all })))
    wb.setEdges((edges) => edges.map((edge) => ({ ...edge, selected: all })))
    store.setState({ nodesSelectionActive: false })
  }

  function nudge(dx: number, dy: number) {
    const selected = new Set(selectedNodes.map((node) => node.id))
    // A node inside a selected group moves with the group, not twice.
    const moving = selectedNodes.filter((node) => !node.parentId || !selected.has(node.parentId))
    wb.moveNodes(
      moving.map((node) => node.id),
      dx,
      dy
    )
  }

  function arrangeSelection() {
    if (!canEdit || selectedNodes.length < 2) return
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
    canEdit && !!node && (node.data.wb.kind === "plain" || node.data.wb.kind === "text")

  // Tab and Shift+Tab (lib/whiteboard/keyboard-drawing.ts): the next box,
  // to the right of `fromId` with an arrow from it, or below it with arrows
  // from whatever points at it, so a column of alternatives fans out of one
  // box. It looks like the box it came from, and its name is typed next.
  function drawNext(direction: "right" | "below", fromId: string) {
    const from = wb.nodes.find((node) => node.id === fromId)
    if (!canEdit || !from || from.data.wb.kind === "group") return
    const place = from.parentId ?? null
    const near = wb.nodes.filter((node) => node.id !== from.id && (node.parentId ?? null) === place)
    const size = { width: DEFAULT_SIZE.plain.width!, height: DEFAULT_SIZE.plain.height! }
    const at = placeNext(boxOf(from), near.map(boxOf), direction, size)
    const sources =
      direction === "right"
        ? [from]
        : wb.edges.flatMap((edge) => {
            const source = edge.target === from.id ? near.find((node) => node.id === edge.source) : undefined
            return source ? [source] : []
          })
    const like = from.data.wb.kind === "plain" ? from.data.wb : ({ color: "default", shape: "rectangle" } as const)
    const id = wb.addLinkedNode(
      { ...at, ...size, parentId: place },
      like,
      sources.map((node) => ({ id: node.id, ...boxOf(node) }))
    )
    drawn.current = id
    selectOnly([id])
    setNaming(id)
    bringIntoView(id, at, size)
  }

  // A pasted link becomes a card (lib/links): drawn at once with the link's
  // site, then filled in with the page's title, description and picture
  // once the server has read it.
  async function addLink(url: string, at: { x: number; y: number } | null) {
    const spot = at ? flow.screenToFlowPosition(at) : nextSpot()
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
    setNaming(id)
  }

  // Pans, without zooming, when a box drawn from the keyboard would land
  // off the canvas.
  function bringIntoView(id: string, at: { x: number; y: number }, size: { width: number; height: number }) {
    const parent = wb.nodes.find((node) => node.id === id)?.parentId
    const offset = parent ? flow.getInternalNode(parent)?.internals.positionAbsolute : undefined
    const middle = { x: at.x + (offset?.x ?? 0) + size.width / 2, y: at.y + (offset?.y ?? 0) + size.height / 2 }
    const onScreen = flow.flowToScreenPosition(middle)
    const area = wrapper.current?.getBoundingClientRect()
    const margin = 80
    if (
      area &&
      (onScreen.x < area.left + margin ||
        onScreen.x > area.right - margin ||
        onScreen.y < area.top + margin ||
        onScreen.y > area.bottom - margin)
    )
      void flow.setCenter(middle.x, middle.y, { zoom: flow.getZoom(), duration: 200 })
  }

  // Alt with an arrow: the selection moves to the nearest box that way, or
  // with nothing selected, to the box nearest the middle of the canvas.
  function moveSelection(direction: Direction) {
    const placed = flow
      .getNodes()
      .filter((node) => node.type !== "wb-group")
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
    selectOnly([next.id])
    const box = placed.find((candidate) => candidate.id === next.id)!
    const onScreen = flow.flowToScreenPosition({ x: box.x + box.width / 2, y: box.y + box.height / 2 })
    const area = wrapper.current!.getBoundingClientRect()
    if (onScreen.x < area.left || onScreen.x > area.right || onScreen.y < area.top || onScreen.y > area.bottom)
      void flow.setCenter(box.x + box.width / 2, box.y + box.height / 2, { zoom: flow.getZoom(), duration: 200 })
  }

  // Enter goes into the selected object: to what it holds, or else to its
  // name, typed on the box itself or, for an arrow, in the panel.
  function enterSelection() {
    if (!selection) return
    const object = "node" in selection ? selection.node : selection.edge
    if (object.docId) return openObject(object.id)
    if ("node" in selection && canName(selectedNodes[0])) return setNaming(object.id)
    setDismissed(null)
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
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const target = event.target as HTMLElement
    if (event.defaultPrevented || typing(target)) return
    if (!ownTarget(target)) return

    const key = event.key.toLowerCase()
    const run = (action: () => void) => {
      event.preventDefault()
      action()
    }

    if (isModKey(event)) {
      // Selected text (a title in the panel, say) is what copy means then.
      const textSelected = !!window.getSelection()?.toString()
      if (key === "z") run(event.shiftKey ? wb.redo : wb.undo)
      else if (key === "y") run(wb.redo)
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
    if (key === "escape" && (drawing || shapeToDraw || ring || pinMode)) return run(() => { setDrawing(null); setShapeToDraw(null); setRing(null); setPinMode(false) })
    if (canEdit && documents.readWhiteboard && (key === "p" || key === "x" || key === "l")) {
      return run(() => setDrawing(key === "p" ? "pen" : key === "x" ? "eraser" : "lasso"))
    }
    if (key === "escape" && selectedNodes.length + selectedEdges.length) run(() => select(false))
    else if (key === "escape") return
    else if (key === "?") run(() => setShortcutsOpen(!shortcutsOpen))
    else if (key === "a" && event.shiftKey) run(arrangeSelection)
    else if (key === "backspace" || key === "delete") run(removeSelection)
    else if (target.closest(OWN_KEYS)) return
    else if (key === "enter") run(enterSelection)
    else if (key === "tab" && canEdit && selectedNodes.length === 1 && !selectedEdges.length)
      run(() => drawNext(event.shiftKey ? "below" : "right", selectedNodes[0].id))
    // With nothing selected, Tab draws the first box, so a diagram can be
    // started without the mouse.
    else if (key === "tab" && canEdit && !selectedNodes.length && !selectedEdges.length && target === document.body)
      run(drawFirst)
    else if (key.startsWith("arrow") && canEdit && selectedNodes.length) {
      const step = event.shiftKey ? BIG_NUDGE : NUDGE
      run(() =>
        nudge(
          key === "arrowleft" ? -step : key === "arrowright" ? step : 0,
          key === "arrowup" ? -step : key === "arrowdown" ? step : 0
        )
      )
    }
  })
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event)
    window.addEventListener("keydown", listener)
    return () => window.removeEventListener("keydown", listener)
  }, [])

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
  const showHints = (canEdit && wb.nodes.length === 0) || (selectedNodes.length + selectedEdges.length > 0 && hintsWanted)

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
            if (Date.now() - lastTap.current < 380) { wb.undo(); lastTap.current = 0 }
            else lastTap.current = Date.now()
          }
          gesture.current = null
        }}
        onTouchCancel={() => { gesture.current = null }}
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
          ariaLabelConfig={ariaLabelConfig}
          nodes={nested.nodes}
          edges={edges}
          nodeTypes={canvasNodeTypes}
          edgeTypes={edgeTypes}
          onNodesChange={updateProjectedNodes}
          onEdgesChange={wb.onEdgesChange}
          onConnect={(connection) => {
            if (!connectionBelongsOnCanvas(connection.source, connection.target)) return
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
          onPaneClick={() => setRing(null)}
          onPaneContextMenu={(event) => {
            if (!canEdit || !browser || preferences.toolStyle !== "ring") return
            event.preventDefault()
            event.stopPropagation()
            const bounds = wrapper.current?.getBoundingClientRect()
            if (bounds) setRing({ x: Math.max(68, Math.min(bounds.width - 68, event.clientX - bounds.x)),
              y: Math.max(68, Math.min(bounds.height - 68, event.clientY - bounds.y)) })
          }}
          isValidConnection={({ source, target }) => connectionBelongsOnCanvas(source, target)}
          onNodeDragStop={onNodeDragStop}
          snapToGrid={snapEnabled}
          snapGrid={[GRID, GRID]}
          onNodeDoubleClick={(_, node) => {
            const { wb: object } = node.data
            if (object.kind === "link" && object.linkUrl && !object.docId)
              return void window.open(object.linkUrl, "_blank", "noopener,noreferrer")
            if (object.docId || !canName(node)) openObject(node.id)
            else setNaming(node.id)
          }}
          onEdgeDoubleClick={(_, edge) => openObject(edge.id)}
          zoomOnDoubleClick={false}
          onSelectionChange={onSelectionChange}
          colorMode={resolvedTheme === "dark" ? "dark" : "light"}
          connectionMode={ConnectionMode.Loose}
          panOnScroll
          panOnDrag={PAN_BUTTONS}
          selectionOnDrag
          // Touching a node with the rectangle is enough to select it.
          selectionMode={SelectionMode.Partial}
          nodesDraggable={canEdit}
          nodesConnectable={canEdit}
          edgesReconnectable={canEdit && !!documents.readWhiteboard}
          onReconnect={(edge, connection) => {
            if (!edge.id.includes(":projection:") && connectionBelongsOnCanvas(connection.source, connection.target) &&
              (!boundaryIdentity(connection.source) || wb.nodes.some(({ id }) => id === connection.source)) &&
              (!boundaryIdentity(connection.target) || wb.nodes.some(({ id }) => id === connection.target)))
              wb.reconnect(edge.id, connection)
          }}
          // Deleting is done here, so that nodes and arrows go in one step.
          deleteKeyCode={null}
          connectionRadius={24}
          minZoom={0.1}
          maxZoom={3}
          fitView
          fitViewOptions={FIT_VIEW}
          // Allowed by React Flow's MIT license. The README credits it.
          proOptions={{ hideAttribution: true }}
          data-locked={canEdit ? undefined : ""}
        >
          {/* Drafting paper: a non-photo blue grid that never competes with the ink. */}
          {(!browser || preferences.grid !== "none") && <Background
            variant={!browser || preferences.grid === "dots" ? BackgroundVariant.Dots : preferences.grid === "lines" ? BackgroundVariant.Lines : BackgroundVariant.Cross}
            gap={GRID} size={1.5} color="var(--blueline)" bgColor={paper} />}
          {mapOpen && <MiniMap position="bottom-left" className="!ml-14 !h-20 !w-32 sm:!h-30 sm:!w-48" pannable zoomable />}
          <Controls showInteractive={false} fitViewOptions={FIT_VIEW} />
          {shortcutsOpen && (
            // Beside the zoom buttons, clear of the tools and the panel.
            <Panel position="bottom-left" className="!ml-14">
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
                onAdd={(what) => addition(what)}
                onUndo={wb.undo}
                onRedo={wb.redo}
                onLock={lock}
                onShortcuts={() => setShortcutsOpen(true)}
              />
            </Panel>
          )}
          {canEdit && documents.readWhiteboard && (
            <Panel position="bottom-right" className="!z-20">
              <div className="flex justify-end gap-1 rounded-lg border border-rule bg-sheet p-1 shadow-sm">
                <Button size="icon-sm" variant="ghost" aria-label={translate("Layers")} aria-expanded={layersOpen} onClick={() => setLayersOpen(!layersOpen)}><Layers3 /></Button>
                <Button size="icon-sm" variant="ghost" aria-label={translate("Mini Map")} aria-pressed={mapOpen} onClick={() => setMapOpen(!mapOpen)}><MapIcon /></Button>
                <Button size="icon-sm" variant="ghost" aria-label={translate("Floating endpoint")} aria-pressed={pinMode}
                  title={translate("Drag a connection onto the canvas to place a floating endpoint.")}
                  onClick={() => { setDrawing(null); setShapeToDraw(null); setPinMode(!pinMode) }}><CircleDot /></Button>
                {(["pen", "eraser", "lasso"] as const).map((mode) => {
                  const Icon = mode === "pen" ? Pencil : mode === "eraser" ? Eraser : Lasso
                  return <Button key={mode} size="icon-sm" variant={drawing === mode ? "outline" : "ghost"}
                    aria-label={translate(mode === "pen" ? "Pen" : mode === "eraser" ? "Eraser" : "Lasso")}
                    aria-pressed={drawing === mode} onClick={() => { setShapeToDraw(null); setDrawing(drawing === mode ? null : mode) }}><Icon /></Button>
                })}
                {drawing === "pen" && <>
                  <select aria-label={translate("Pen color")} value={brushColor} onChange={(event) => setBrushColor(event.target.value as ColorKey)} className="rounded bg-sheet text-xs">
                    {Object.entries(COLORS).map(([color, item]) => <option key={color} value={color}>{translate(item.label)}</option>)}
                  </select>
                  <select aria-label={translate("Pen width")} value={brushWidth} onChange={(event) => setBrushWidth(Number(event.target.value))} className="rounded bg-sheet text-xs">
                    <option value={2}>{translate("Thin")}</option><option value={3}>{translate("Medium")}</option><option value={6}>{translate("Thick")}</option>
                  </select>
                </>}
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
            accept={browser ? `${MEDIA_ACCEPT},.pdf,.docx,.xlsx` : MEDIA_ACCEPT}
            // The + menu is the control; this only opens the dialog.
            hidden
            onChange={(event) => {
              addFiles([...(event.target.files ?? [])], mediaAt.current)
              mediaAt.current = null
              // So that choosing the same file again is a change.
              event.target.value = ""
            }}
          />

          {wb.nodes.length === 0 && (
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
            <Panel position="bottom-center" className="flex flex-col items-center gap-2">
              {canEdit && selectedNodes.length > 1 && (
                <div
                  role="toolbar"
                  aria-label={translate("Selected nodes")}
                  className="flex items-center gap-0.5 rounded-xl border border-rule bg-sheet p-1 shadow-sm"
                >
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
            add={wb.addInk} draw={(first, last) => {
              if (!shapeToDraw) return
              const defaults = DEFAULT_SIZE[shapeToDraw]
              const width = Math.max(shapeToDraw === "plain" ? 48 : 100, Math.min(2400, Math.abs(last.x - first.x)))
              const height = Math.max(40, Math.min(2400, Math.abs(last.y - first.y)))
              selectOnly([wb.addNode(shapeToDraw, { x: Math.min(first.x, last.x) + width / 2, y: Math.min(first.y, last.y) + height / 2 },
                { width, height: defaults.height === undefined ? undefined : height, title: preferences.defaultName,
                  fontSize: preferences.fontSize === 13 ? undefined : preferences.fontSize })])
              setShapeToDraw(null)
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
        {ring && !drawing && !shapeToDraw && canEdit && <div className="absolute z-20 size-0" style={{ left: ring.x, top: ring.y }}
          role="group" aria-label={translate("Tool ring")}>
          {(["plain", "text", "group", "media"] as const).map((item, index) => {
            const angle = (index + 0.5) * Math.PI / 2
            return <Button key={item} variant="outline" size="sm" className="absolute -translate-1/2 rounded-full shadow"
              style={{ left: Math.cos(angle) * 53, top: Math.sin(angle) * 53 }} onClick={() => {
                const bounds = wrapper.current!.getBoundingClientRect()
                addition(item, { x: bounds.left + ring.x, y: bounds.top + ring.y }); setRing(null)
              }}>{translate(item === "plain" ? "Box" : item === "text" ? "Text" : item === "group" ? "Group" : "Picture")}</Button>
          })}
          <Button size="icon-sm" variant="outline" className="absolute -translate-1/2 rounded-full" aria-label={translate("Close")}
            onClick={() => setRing(null)}>×</Button>
        </div>}
      </div>
      </CanvasMenu>

      {/* Not while a name is typed on the canvas: the box is being named
          where it is, and the panel would only narrow the canvas under it. */}
      {selection && selectedId !== dismissed && !naming && (
        <>
          <PanelResizer area={root} {...panel} />
          <Inspector
            selection={selection}
            editable={canEdit}
            locked={editable && locked}
            context={context}
            user={user}
            repository={repository}
            onNodeChange={wb.updateNode}
            onEdgeChange={(id, change) => {
              if (change.fixedSides === true) {
                const edge = edges.find((item) => item.id === id)
                const isSide = (value?: string | null): value is "top" | "bottom" | "left" | "right" =>
                  value === "top" || value === "bottom" || value === "left" || value === "right"
                if (isSide(edge?.sourceHandle) && isSide(edge?.targetHandle)) {
                  wb.updateEdge(id, { ...change, sourceHandle: edge.sourceHandle, targetHandle: edge.targetHandle })
                  return
                }
              }
              wb.updateEdge(id, change)
            }}
            // The same as the Delete key, for a touch screen that has none.
            onDelete={canEdit ? removeSelection : undefined}
            onClose={() => setDismissed(selectedId)}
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
  destructive = false,
  onClick,
  children,
}: {
  label: string
  hint?: string
  iconOnly?: boolean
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
