"use client"

import { readPreferences } from "./preferences"
import { canvasNodeSize } from "./node-layout"
import { patchNodeAndTopics } from "./topics"
import {
  applyEdgeChanges,
  applyNodeChanges,
  MarkerType,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
} from "@xyflow/react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import * as Y from "yjs"

import { useTranslations } from "@/lib/i18n/client"
import type { Translator } from "@/lib/i18n/messages"

import type { Arrangement } from "./arrange"
import type { Box } from "./keyboard-drawing"
import { attachmentFormat } from "./media"
import { edgeSides } from "./sides"
import { baseLayer, readLayers, type Layer } from "./layers"
import type { BoundaryPort } from "./nested"
import type { NestedPreview } from "@/components/whiteboard/nested-canvas"
import {
  canvasOptions,
  COLORS,
  DEFAULT_SIZE,
  edgesMap,
  LOCAL_ORIGIN,
  nodesMap,
  patchYMap,
  readEdge,
  readNode,
  toYMap,
  type NodeKind,
  type WbEdge,
  type WbNode,
} from "./schema"

// `upload` marks a media node that exists on this screen only, while its
// file is on the way to Storage. It joins the document when the file has
// arrived, so nobody else ever sees a picture that is not there yet, and a
// failed upload leaves nothing behind to undo.
export type Upload = { progress: number; preview: string | null }
export type FlowNode = Node<{ wb: WbNode; upload?: Upload; nested?: NestedPreview; port?: BoundaryPort }>
export type FlowEdge = Edge<{ wb: WbEdge; lane?: number }>

const DRAG_WRITE_INTERVAL_MS = 40

// What left the whiteboard, or came back to it, in one step taken here: a
// deletion, an undo, a redo. Objects are nodes and arrows; a media node's
// file is named with it. What they held follows them (the canvas sends it
// to the trash and back), so deleting a box means the same wherever it is
// done, and undo brings all of it back.
export type RecoveryCard = { node: Record<string, unknown>; edges: [string, Record<string, unknown>][] }
export type HeldObject = { id: string; mediaPath: string | null; recovery?: RecoveryCard }
export type ObjectsChange = { removed: HeldObject[]; returned: HeldObject[] }

function objectsOf(yNodes: Y.Map<Y.Map<unknown>>, yEdges: Y.Map<Y.Map<unknown>>) {
  const objects = new Map<string, string | null>()
  for (const [id, map] of yNodes) {
    const mediaPath = map.get("mediaPath")
    objects.set(id, typeof mediaPath === "string" ? mediaPath : null)
  }
  for (const id of yEdges.keys()) objects.set(id, null)
  return objects
}

// React Flow needs a parent before its children.
export function parentsFirst(nodes: WbNode[]) {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const depth = (node: WbNode, seen = new Set<string>()): number => {
    const parent = node.parentId ? byId.get(node.parentId) : undefined
    if (!parent || seen.has(node.id)) return 0
    seen.add(node.id)
    return depth(parent, seen) + 1
  }
  return nodes.map((wb) => ({ wb, depth: depth(wb) })).sort((a, b) => a.depth - b.depth)
}

// What a node is called, in the panel and to a screen reader.
export function nodeLabel(wb: WbNode) {
  if (wb.kind === "media") return wb.mediaPath && attachmentFormat(wb.mediaPath) ? "File" : wb.mediaType === "video" ? "Video" : "Picture"
  if (wb.kind === "link") return "Link"
  return wb.kind === "plain" ? "Box" : wb.kind === "text" ? "Text" : "Group"
}

export function toFlowNode(wb: WbNode, depth: number, existing: FlowNode | undefined, known: Set<string>, translate: Translator): FlowNode {
  // A parent that no longer exists (deleted by someone else) is ignored.
  const parentId = wb.parentId && known.has(wb.parentId) ? wb.parentId : undefined
  const { width, height } = canvasNodeSize(wb)
  return {
    ...existing,
    id: wb.id,
    // Prefixed so React Flow's built-in styles for "group" do not apply.
    type: wb.ink ? "wb-ink" : `wb-${wb.kind}`,
    ...(wb.ink ? { connectable: false } : {}),
    position: { x: wb.x, y: wb.y },
    parentId,
    width: width ?? undefined,
    height: height ?? undefined,
    // Groups sit behind every node, inner groups over outer ones. Far enough
    // down that React Flow lifting a selected group still leaves it there.
    zIndex: wb.kind === "group" ? depth - 2000 : 0,
    // What a screen reader announces: what it is, what it is called, and
    // whether there is something inside to open.
    ariaLabel: [
      translate("{0}: {1}", translate(nodeLabel(wb)), wb.title || (wb.kind === "media" ? wb.alt : "") || translate("untitled")),
      wb.docType === "whiteboard" ? translate("holds a whiteboard") : wb.docId ? translate("holds a document") : "",
    ]
      .filter(Boolean)
      .join(", "),
    data: { wb },
  }
}

export function toFlowEdge(
  wb: WbEdge,
  existing: FlowEdge | undefined,
  titleOf: (nodeId: string) => string,
  translate: Translator
): FlowEdge {
  // Default edges are graphite, quieter than the nodes they join.
  const stroke = wb.color === "default" ? "var(--graphite)" : COLORS[wb.color].stroke
  const marker = { type: MarkerType.ArrowClosed, color: stroke, width: wb.arrowSize ?? 14, height: wb.arrowSize ?? 14 }
  return {
    ...existing,
    id: wb.id,
    type: "wb",
    source: wb.source,
    target: wb.target,
    sourceHandle: wb.sourceHandle,
    targetHandle: wb.targetHandle,
    markerEnd: wb.direction === "forward" || wb.direction === "both" ? marker : undefined,
    markerStart: wb.direction === "reverse" || wb.direction === "both" ? marker : undefined,
    // Named by what it joins, not by internal ids.
    ariaLabel: [
      translate("Arrow from {0} to {1}", titleOf(wb.source), titleOf(wb.target)),
      wb.label ? translate("labelled {0}", wb.label) : "",
      wb.docId ? translate("holds a document") : "",
    ]
      .filter(Boolean)
      .join(", "),
    data: { wb },
  }
}

// Binds a whiteboard Y.Doc to React Flow's controlled nodes and edges.
// Yjs owns the content. React Flow owns what is local to this screen:
// selection, measured sizes, and in-flight drags.
export function useWhiteboard(doc: Y.Doc, editable: boolean, onObjects?: (change: ObjectsChange) => void) {
  const translate = useTranslations()
  const yNodes = useMemo(() => nodesMap(doc), [doc])
  const yEdges = useMemo(() => edgesMap(doc), [doc])
  const options = useMemo(() => canvasOptions(doc), [doc])
  const [layers, setLayers] = useState(() => readLayers(doc))
  const [activeLayer, setActiveLayer] = useState<string | null>(null)
  const layer = activeLayer === baseLayer || layers.some((row) => row.id === activeLayer && !row.hidden && !row.locked)
    ? activeLayer ?? baseLayer : layers.filter((row) => !row.hidden && !row.locked).at(-1)?.id ?? baseLayer
  useEffect(() => {
    const refresh = () => setLayers(readLayers(doc))
    refresh()
    options.observe(refresh)
    return () => options.unobserve(refresh)
  }, [doc, options])
  const objectsListener = useRef(onObjects)
  useEffect(() => {
    objectsListener.current = onObjects
  })

  const [nodes, setNodes] = useState<FlowNode[]>([])
  const [edges, setEdges] = useState<FlowEdge[]>([])
  const lastDragWrite = useRef(0)

  // Created in an effect, not useMemo: an effect's cleanup destroys it, and
  // React may run cleanup and setup again on the same memoized value.
  const undoManager = useRef<Y.UndoManager | null>(null)
  useEffect(() => {
    const manager = new Y.UndoManager([yNodes, yEdges, options], {
      trackedOrigins: new Set([LOCAL_ORIGIN]),
    })
    undoManager.current = manager
    return () => {
      manager.destroy()
      undoManager.current = null
    }
  }, [yNodes, yEdges, options])

  useEffect(() => {
    const syncNodes = () =>
      setNodes((current) => {
        const existing = new Map(current.map((node) => [node.id, node]))
        const all = [...yNodes.entries()].map(([id, map]) => readNode(id, map))
        const known = new Set(all.map((node) => node.id))
        return [
          ...parentsFirst(all).map(({ wb, depth }) => toFlowNode(wb, depth, existing.get(wb.id), known, translate)),
          // Uploads in progress are not in the document, and stay on screen.
          ...current.filter((node) => node.data.upload && !known.has(node.id)),
        ]
      })
    const titleOf = (nodeId: string) => (yNodes.get(nodeId)?.get("title") as string) || translate("untitled")
    const syncEdges = () =>
      setEdges((current) => {
        const existing = new Map(current.map((edge) => [edge.id, edge]))
        return [...yEdges.entries()]
          .map(([id, map]) => readEdge(id, map))
          // An edge whose end was deleted by someone else is not drawn.
          .filter((wb) => yNodes.has(wb.source) && yNodes.has(wb.target))
          .map((wb) => toFlowEdge(wb, existing.get(wb.id), titleOf, translate))
      })
    const syncAll = () => {
      syncNodes()
      syncEdges()
    }

    syncAll()
    yNodes.observeDeep(syncAll)
    yEdges.observeDeep(syncEdges)
    return () => {
      yNodes.unobserveDeep(syncAll)
      yEdges.unobserveDeep(syncEdges)
    }
  }, [yNodes, yEdges, translate])

  const transact = useCallback(
    (fn: () => void) => {
      if (editable) doc.transact(fn, LOCAL_ORIGIN)
    },
    [doc, editable]
  )

  // Something done in one stroke (a paste, a cut, an arrangement) is one step
  // to undo, never merged with whatever was done just before or after it.
  const transactAsOneStep = useCallback(
    (fn: () => void) => {
      undoManager.current?.stopCapturing()
      transact(fn)
      undoManager.current?.stopCapturing()
    },
    [transact]
  )

  // Runs a step and tells the listener which objects it took away or
  // brought back.
  const followObjects = useCallback(
    (step: () => void) => {
      const owned = new Map<string,RecoveryCard>()
      for (const [id,node] of yNodes) if (node.get("docId"))
        owned.set(id,{ node: node.toJSON(), edges: [] })
      if (owned.size) for (const [id,edge] of yEdges) {
        for (const end of ["source","target"]) owned.get(String(edge.get(end)))?.edges.push([id,edge.toJSON()])
      }
      const before = objectsOf(yNodes, yEdges)
      step()
      const after = objectsOf(yNodes, yEdges)
      const left = (from: Map<string, string | null>, to: Map<string, string | null>) =>
        [...from].filter(([id]) => !to.has(id)).map(([id, mediaPath]) => ({ id, mediaPath }))
      const change = { removed: left(before, after).map(item=>({...item,recovery:owned.get(item.id)})), returned: left(after, before) }
      if (change.removed.length || change.returned.length) objectsListener.current?.(change)
    },
    [yNodes, yEdges]
  )

  // Removing a node also removes what is inside it and its edges.
  const removeObjects = useCallback(
    (nodeIds: string[], edgeIds: string[] = []) => {
      const doomed = new Set(nodeIds)
      let grew = true
      while (grew) {
        grew = false
        for (const [id, map] of yNodes)
          if (!doomed.has(id) && doomed.has(map.get("parentId") as string)) {
            doomed.add(id)
            grew = true
          }
      }
      followObjects(() =>
        transactAsOneStep(() => {
          for (const id of doomed) yNodes.delete(id)
          for (const id of edgeIds) yEdges.delete(id)
          for (const [id, map] of yEdges)
            if (doomed.has(map.get("source") as string) || doomed.has(map.get("target") as string))
              yEdges.delete(id)
        })
      )
    },
    [followObjects, transactAsOneStep, yNodes, yEdges]
  )

  const onNodesChange = useCallback(
    (changes: NodeChange<FlowNode>[]) => {
      // Local-only state (selection, measurements, the drag in progress).
      setNodes((current) =>
        applyNodeChanges(
          changes.filter((change) => change.type !== "remove"),
          current
        )
      )
      if (!editable) return

      const removed = changes.flatMap((change) => (change.type === "remove" ? [change.id] : []))
      if (removed.length) removeObjects(removed)

      const now = Date.now()
      const dragging = changes.some((change) => change.type === "position" && change.dragging)
      const writeDrag = !dragging || now - lastDragWrite.current >= DRAG_WRITE_INTERVAL_MS
      if (dragging && writeDrag) lastDragWrite.current = now

      transact(() => {
        for (const change of changes) {
          const map = "id" in change ? yNodes.get(change.id) : undefined
          if (!map) continue
          if (change.type === "position" && change.position && writeDrag)
            patchYMap(map, { x: change.position.x, y: change.position.y })
          // Only a resize by the user is content. Measurements are not.
          if (change.type === "dimensions" && change.resizing !== undefined && change.dimensions)
            patchYMap(map, {
              width: change.dimensions.width,
              height: readNode(change.id, map).kind === "text" ? null : change.dimensions.height,
            })
        }
      })
    },
    [editable, removeObjects, transact, yNodes]
  )

  const onEdgesChange = useCallback(
    (changes: EdgeChange<FlowEdge>[]) => {
      setEdges((current) =>
        applyEdgeChanges(
          changes.filter((change) => change.type !== "remove"),
          current
        )
      )
      const removed = changes.flatMap((change) => (change.type === "remove" ? [change.id] : []))
      if (removed.length) transact(() => removed.forEach((id) => yEdges.delete(id)))
    },
    [transact, yEdges]
  )

  const onConnect = useCallback(
    (connection: Connection, ports: { id: string; x: number; y: number; title: string }[] = [], shape: WbEdge["shape"] = "spline", pin?: { id: string; x: number; y: number }) => {
      if (connection.source === connection.target) return
      transactAsOneStep(() => {
        for (const { id, ...fields } of ports) if (!yNodes.has(id))
          yNodes.set(id, toYMap({ ...fields, kind: "plain", width: 124, height: 26, color: "blue" }))
        if (pin) yNodes.set(pin.id, toYMap({ kind: "plain", shape: "ellipse", title: "", ...pin, width: 16, height: 16, color: "blue", layer: layer === baseLayer ? null : layer }))
        yEdges.set(
          crypto.randomUUID(),
          toYMap({
            source: connection.source,
            target: connection.target,
            layer: layer === baseLayer ? null : layer,
            sourceHandle: connection.sourceHandle,
            targetHandle: connection.targetHandle,
            fixedSides: Boolean(connection.sourceHandle || connection.targetHandle),
            shape,
            stroke: "solid",
            direction: "forward", startStyle: "open", endStyle: "open",
            color: "default",
            ...(readPreferences().rememberPaint?readPreferences().edgePaint:undefined),
          })
        )
      })
    },
    [layer, transactAsOneStep, yEdges, yNodes]
  )

  const addNode = useCallback(
    (kind: NodeKind, center: { x: number; y: number }, options?: { width?: number; height?: number; title?: string; fontSize?: number; shape?: WbNode["shape"] }) => {
      const id = crypto.randomUUID()
      const size = { ...DEFAULT_SIZE[kind], ...(options?.width && { width: options.width }), ...(options?.height && { height: options.height }) }
      transact(() =>
        yNodes.set(
          id,
          toYMap({
            kind,
            layer: layer === baseLayer ? null : layer,
            x: center.x - (size.width ?? 0) / 2,
            y: center.y - (size.height ?? 40) / 2,
            width: size.width,
            height: size.height,
            title: options?.title || (kind === "group" ? "Group" : kind === "text" ? "Heading" : "Box"),
            ...(options?.shape && { shape: options.shape }),
            ...(options?.fontSize && { fontSize: options.fontSize }),
            description: "",
            color: "default",
            ...(kind==="plain" && readPreferences().rememberPaint?readPreferences().nodePaint:undefined),
          })
        )
      )
      return id
    },
    [layer, transact, yNodes]
  )

  // A box drawn from the keyboard (lib/whiteboard/keyboard-drawing.ts): one
  // like `like` in look, with arrows to it from each of `from`, in one step
  // to undo. Its name is typed next, so it starts with none.
  const addLinkedNode = useCallback(
    (
      box: { x: number; y: number; width: number; height: number; parentId: string | null },
      like: Pick<WbNode, "color" | "shape" | "note" | "fillHex" | "strokeHex" | "fillOpacity" | "textAlign" | "fontSize">,
      from: ({ id: string } & Box)[]
    ) => {
      const id = crypto.randomUUID()
      transactAsOneStep(() => {
        yNodes.set(
          id,
          toYMap({ kind: "plain", ...box, title: "", description: "", ...like })
        )
        for (const source of from)
          yEdges.set(
            crypto.randomUUID(),
            toYMap({
              source: source.id,
              target: id,
              ...edgeSides(source, box),
              shape: "spline",
              stroke: "solid",
              direction: "forward", startStyle: "open", endStyle: "open",
              color: "default",
            })
          )
      })
      return id
    },
    [transactAsOneStep, yNodes, yEdges]
  )

  // A link card (lib/links) for `url`, named after its site until the page
  // has been read.
  const addLinkNode = useCallback(
    (box: { x: number; y: number; width: number; height: number }, url: string, site: string) => {
      const id = crypto.randomUUID()
      transact(() =>
        yNodes.set(
          id,
          toYMap({ kind: "link", ...box, title: site, description: "", color: "default", linkUrl: url, linkSite: site })
        )
      )
      return id
    },
    [transact, yNodes]
  )

  // What a link card says once its page has been read. Not a step of its
  // own to undo: undoing the paste takes the card away, contents and all.
  const fillLinkNode = useCallback(
    (id: string, patch: Partial<Omit<WbNode, "id">>) => {
      const map = yNodes.get(id)
      if (map && editable) doc.transact(() => patchYMap(map, patch), "link-preview")
    },
    [doc, editable, yNodes]
  )

  const updateNode = useCallback(
    (id: string, patch: Partial<Omit<WbNode, "id">>) => {
      const map = yNodes.get(id)
      if (map) (Object.hasOwn(patch, "expanded") ? transactAsOneStep : transact)(() => patchNodeAndTopics(doc, id, patch))
    },
    [doc, transact, transactAsOneStep, yNodes]
  )

  // Several nodes changed as one step: one transaction, so one undo.
  const updateNodes = useCallback(
    (patches: { id: string; patch: Partial<Omit<WbNode, "id">> }[]) =>
      transact(() => {
        for (const { id, patch } of patches) {
          const map = yNodes.get(id)
          if (map) patchYMap(map, patch)
        }
      }),
    [transact, yNodes]
  )

  const updateEdge = useCallback(
    (id: string, patch: Partial<Omit<WbEdge, "id">>) => {
      const map = yEdges.get(id)
      if (map) transact(() => patchYMap(map, patch))
    },
    [transact, yEdges]
  )

  // Inserts copies with fresh ids, placed where the caller put them. Parents
  // and edge ends inside the copied set are remapped. A parent outside it is
  // kept if it is on this whiteboard, so a copy can stay in its group.
  const insertCopies = useCallback(
    (copiedNodes: WbNode[], copiedEdges: WbEdge[]) => {
      const ids = new Map(copiedNodes.map((node) => [node.id, crypto.randomUUID()]))
      transactAsOneStep(() => {
        for (const node of copiedNodes) {
          const { id, ...fields } = node
          const parentId =
            node.parentId === null
              ? null
              : (ids.get(node.parentId) ?? (yNodes.has(node.parentId) ? node.parentId : null))
          yNodes.set(
            ids.get(id)!,
            // Links are not duplicated: a document has one home (R1.4). A
            // copied picture shows the same stored file as the original.
            toYMap({ ...fields, topic:fields.topic?(ids.get(fields.topic)??"@"):undefined, mediaType: null, docId: fields.block?.kind==="sync"?node.docId:null, docType: fields.block?.kind==="sync"?"text":null, parentId })
          )
        }
        for (const edge of copiedEdges) {
          const source = ids.get(edge.source)
          const target = ids.get(edge.target)
          if (!source || !target) continue
          yEdges.set(
            crypto.randomUUID(),
            toYMap({ ...edge, id: null, docId: null, docType: null, source, target })
          )
        }
      })
      return [...ids.values()]
    },
    [transactAsOneStep, yNodes, yEdges]
  )

  // Nodes and arrows made elsewhere (a Mermaid diagram), added as they are,
  // ids and what they hold included, in one step to undo.
  const insertDrawn = useCallback(
    (newNodes: WbNode[], newEdges: WbEdge[]) => {
      transactAsOneStep(() => {
        for (const { id, ...fields } of newNodes) yNodes.set(id, toYMap(fields))
        for (const { id, ...fields } of newEdges) yEdges.set(id, toYMap(fields))
      })
      return newNodes.map((node) => node.id)
    },
    [transactAsOneStep, yNodes, yEdges]
  )

  // A media node as it looks while its file uploads: on this screen only,
  // and not to be moved, selected or connected until it is real.
  const showUpload = useCallback((wb: WbNode, upload: Upload) => {
    const node: FlowNode = {
      ...toFlowNode(wb, 0, undefined, new Set(), translate),
      draggable: false,
      selectable: false,
      connectable: false,
      data: { wb, upload },
    }
    setNodes((current) => [...current, node])
  }, [translate])

  const updateUpload = useCallback(
    (id: string, progress: number) =>
      setNodes((current) =>
        current.map((node) =>
          node.id === id && node.data.upload ? { ...node, data: { ...node.data, upload: { ...node.data.upload, progress } } } : node
        )
      ),
    []
  )

  const dropUpload = useCallback(
    (id: string) => setNodes((current) => current.filter((node) => node.id !== id || !node.data.upload)),
    []
  )

  // The file has arrived: the node joins the document, as one step to undo.
  // Not through `transact`, which does nothing on a locked whiteboard: a
  // file on its way when the lock came on was still asked for.
  const addMedia = useCallback(
    (wb: WbNode) => {
      dropUpload(wb.id)
      const { id, ...fields } = wb
      undoManager.current?.stopCapturing()
      doc.transact(() => yNodes.set(id, toYMap({ ...fields, mediaType: null })), LOCAL_ORIGIN)
      undoManager.current?.stopCapturing()
    },
    [doc, dropUpload, yNodes]
  )

  // Arrow keys. Repeated presses merge into one step to undo, like typing.
  const moveNodes = useCallback(
    (ids: string[], dx: number, dy: number) =>
      transact(() => {
        for (const id of ids) {
          const map = yNodes.get(id)
          if (map) patchYMap(map, { x: readNode(id, map).x + dx, y: readNode(id, map).y + dy })
        }
      }),
    [transact, yNodes]
  )

  const applyArrangement = useCallback(
    (arrangement: Arrangement) =>
      transactAsOneStep(() => {
        for (const [id, patch] of arrangement.nodes) {
          const map = yNodes.get(id)
          if (map) patchYMap(map, patch)
        }
        for (const [id, patch] of arrangement.edges) {
          const map = yEdges.get(id)
          if (map) patchYMap(map, patch)
        }
      }),
    [transactAsOneStep, yNodes, yEdges]
  )

  const updateLayers = (next: Layer[]) => transactAsOneStep(() => options.set("layers", next))
  const moveToLayer = (nodeIds: string[], edgeIds: string[], layerId: string) => transactAsOneStep(() => {
    const patch = { layer: layerId === baseLayer ? null : layerId }
    for (const id of nodeIds) {
      const node = yNodes.get(id)
      if (node) patchYMap(node, patch)
    }
    for (const id of edgeIds) {
      const edge = yEdges.get(id)
      if (edge) patchYMap(edge, patch)
    }
  })
  const removeLayer = (id: string, destination: string | null) => followObjects(() => transactAsOneStep(() => {
    const affected = new Set([...yNodes].filter(([, node]) => node.get("layer") === id).map(([key]) => key))
    if (destination === null) {
      // Deleting a layer also removes any edges attached to its nodes.
      for (const [key, edge] of yEdges)
        if (edge.get("layer") === id || affected.has(String(edge.get("source"))) || affected.has(String(edge.get("target")))) yEdges.delete(key)
      for (const [key, node] of yNodes)
        if (affected.has(String(node.get("parentId"))) && !affected.has(key)) {
          const parent = yNodes.get(String(node.get("parentId")))
          patchYMap(node, { parentId: parent?.get("parentId") ?? null,
            x: Number(node.get("x") ?? 0) + Number(parent?.get("x") ?? 0),
            y: Number(node.get("y") ?? 0) + Number(parent?.get("y") ?? 0) })
        }
      for (const key of affected) yNodes.delete(key)
    } else {
      const patch = { layer: destination === baseLayer ? null : destination }
      for (const key of affected) patchYMap(yNodes.get(key)!, patch)
      for (const edge of yEdges.values()) if (edge.get("layer") === id) patchYMap(edge, patch)
    }
    options.set("layers", layers.filter((row) => row.id !== id))
  }))
  const addInk = (points: { x: number; y: number }[], color: WbNode["color"], penWidth: number) => {
    const x = Math.min(...points.map((point) => point.x)) - penWidth
    const y = Math.min(...points.map((point) => point.y)) - penWidth
    const width = Math.max(...points.map((point) => point.x)) - x + penWidth
    const height = Math.max(...points.map((point) => point.y)) - y + penWidth
    const ink = points.flatMap((point) => [point.x - x, point.y - y])
    transactAsOneStep(() => yNodes.set(crypto.randomUUID(), toYMap({
      kind: "plain", x, y, width, height, ink, penWidth, color, layer: layer === baseLayer ? null : layer,
    })))
  }
  const reconnect = (edgeId: string, connection: Connection) => {
    const edge = yEdges.get(edgeId)
    if (!edge) return
    transactAsOneStep(() => patchYMap(edge, { ...connection, fixedSides: true }))
  }

  return {
    nodes,
    edges,
    undoManager,
    layers, layer, setActiveLayer, updateLayers, moveToLayer, removeLayer, addInk, reconnect,
    setNodes,
    setEdges,
    onNodesChange,
    onEdgesChange,
    onConnect,
    addNode,
    addLinkedNode,
    addLinkNode,
    fillLinkNode,
    updateNode,
    updateNodes,
    updateEdge,
    removeObjects,
    insertCopies,
    insertDrawn,
    showUpload,
    updateUpload,
    addMedia,
    dropUpload,
    moveNodes,
    applyArrangement,
    // Not while looking only: undo would change the whiteboard too.
    undo: () => editable && followObjects(() => undoManager.current?.undo()),
    redo: () => editable && followObjects(() => undoManager.current?.redo()),
  }
}
