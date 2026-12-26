"use client"

import { Handle, Position, NodeResizer, type NodeProps, type NodeChange, type Connection, type EdgeChange } from "@xyflow/react"
import { ArrowUpRight, ChevronUp } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"

import { useDocumentStore } from "@/lib/documents/store"
import { readWhiteboard, type WhiteboardContents } from "@/lib/export/whiteboard"
import { useTranslations } from "@/lib/i18n/client"
import { boundaryIdentity, boundaryPositions, externalPorts, type BoundaryPort } from "@/lib/whiteboard/nested"
import { composeScene, expandedIds, type Frame } from "@/lib/whiteboard/scene"
import { retainDocument } from "@/lib/sync/use-document-sync"
import { patchNodeAndTopics } from "@/lib/whiteboard/topics"
import { readPreferences } from "@/lib/whiteboard/preferences"
import { isLocked } from "@/lib/whiteboard/lock"
import { UndoManager, type Doc } from "yjs"
import { toast } from "sonner"
import { parentsFirst, toFlowNode, toFlowEdge, type useWhiteboard } from "@/lib/whiteboard/use-whiteboard"

import { nodesMap, edgesMap, LOCAL_ORIGIN, patchYMap, toYMap, type WbEdge, type WbNode } from "@/lib/whiteboard/schema"
import type { FlowEdge, FlowNode } from "@/lib/whiteboard/use-whiteboard"

import { useWhiteboardActions } from "./actions-context"
import { NameField } from "./nodes"

export type NestedPreview = Frame

export function BoundaryNode({ data }: NodeProps<FlowNode>) {
  const translate = useTranslations()
  const port = data.port!
  const label = translate(port.side === "in" ? "Input port" : "Output port")
  return (
    <div
      title={port.detached ? translate("The connection on the parent canvas was removed.") : label}
      className={`relative flex size-full items-center gap-1 rounded-md border bg-sheet px-2 text-xs shadow-xs ${port.detached ? "border-dashed border-muted-foreground text-muted-foreground" : "border-blueline text-cobalt"}`}
    >
      <span className="shrink-0 font-medium">{label}</span>
      <span className="truncate text-ink">{port.title}</span>
      <Handle id="left" type="source" position={Position.Left} className="!size-2.5 !bg-cobalt" />
      <Handle id="right" type="source" position={Position.Right} className="!size-2.5 !bg-cobalt" />
      <Handle id="top" type="source" position={Position.Top} className="!invisible" />
      <Handle id="bottom" type="source" position={Position.Bottom} className="!invisible" />
    </div>
  )
}

export function ExpandedCanvasNode({ id, data, selected }: NodeProps<FlowNode>) {
  const translate = useTranslations()
  const { naming, openObject, toggleExpansion } = useWhiteboardActions()
  const shot = data.nested!
  const button = "nodrag nopan rounded p-1 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
  return (
    <div className="flex size-full flex-col overflow-hidden rounded-lg border-2 border-blueline bg-sheet text-ink shadow-sm">
      <div className="frame-handle cursor-grab active:cursor-grabbing flex h-8 shrink-0 items-center gap-1 border-b border-rule px-2">
        <NodeResizer isVisible={selected} minWidth={320} minHeight={168} maxWidth={16000} maxHeight={16000} />
        <button type="button" className={button} aria-label={translate("Fold this section")} onClick={() => toggleExpansion?.(id)}>
          <ChevronUp size={15} />
        </button>
        <div className="min-w-0 flex-1 truncate text-xs font-semibold">
          {naming === id ? <NameField id={id} title={data.wb.title} className="text-left" /> :
            <span data-name="">{data.wb.title || translate("Whiteboard")}</span>}
        </div>
        <span className="text-xs text-graphite">{shot.count}</span>
        <button type="button" className={button} aria-label={translate("Open the whiteboard inside")} onClick={() => openObject(id)}>
          <ArrowUpRight size={15} />
        </button>
        <button type="button" className={button} aria-label={translate("Collapse child canvas")} onClick={() => toggleExpansion?.(id)}>
          <ChevronUp size={15} />
        </button>
      </div>
      <div className="nodrag flex-1 bg-cobalt/[.025]" aria-label={translate("Expanded child canvas")} />
      {[Position.Left, Position.Right, Position.Top, Position.Bottom].map((side) => (
        <Handle key={side} id={side} type="source" position={side} className="canvas-port !size-2 !bg-cobalt" />
      ))}
    </div>
  )
}

export function useNestedCanvas(
  boardId: string,
  nodes: FlowNode[],
  wb: ReturnType<typeof useWhiteboard>,
  root: Doc,
  editable: boolean,
  showUnusedPorts = true,
  liveWhiteboards?: ReadonlySet<string>
) {
  const store = useDocumentStore()
  const translate = useTranslations()
  const [contents, setContents] = useState(new Map<string, WhiteboardContents>())
  const [selection, setSelection] = useState(new Set<string>())
  const [sizes, setSizes] = useState(new Map<string, { width: number; height: number }>())
  const measureQueue = useRef(new Map<string, { width: number; height: number }>())
  const outerMeasures = useRef(new Map<string, NodeChange<FlowNode>>())
  const measureFrame = useRef(0)
  useEffect(() => () => cancelAnimationFrame(measureFrame.current), [])
  const [draft, setDraft] = useState(new Map<string, { x: number; y: number }>())
  const [pool] = useState(() => new Map<string, { doc: Doc; manager: UndoManager; close: () => void }>())
  type Step = string | { childId:string; run: (redo:boolean)=>Promise<boolean> }
  const [history] = useState(() => ({ past: [] as Step[], future: [] as Step[] }))
  const pendingHistory=useRef(false)
  const [, refreshHistory] = useState(0)
  function record(step:Step) {
    wb.undoManager.current?.stopCapturing()
    history.past.push(step)
    history.future.splice(0)
    refreshHistory(n=>n+1)
  }
  useEffect(() => {
    const manager = wb.undoManager.current
    const track = ({ origin }: { origin: unknown }) => {
      if (origin === LOCAL_ORIGIN) {
        history.past.push(boardId)
        history.future.splice(0)
        refreshHistory(n=>n+1)
      }
    }
    manager?.on("stack-item-added", track)
    return () => {
      manager?.off("stack-item-added", track)
      for (const item of pool.values()) item.close()
      pool.clear()
      history.past.length = history.future.length = 0
    }
  }, [boardId, pool, history, wb.undoManager])
  function undo(redo = false, requested?:Exclude<Step,string>) {
    if (!editable || pendingHistory.current) return
    const from=redo ? history.future : history.past
    const to=redo ? history.past : history.future
    // A notification can outlive the next edit. Only undo the deletion
    // named by that notification, never whichever step happens to be last.
    if(requested && !from.includes(requested))return
    const step=requested ? from.splice(from.indexOf(requested),1)[0] : from.pop()
    if(step && typeof step!=="string"){
      pendingHistory.current=true
      void step.run(redo).then(ok=>{
        if(ok) to.push(step)
        else from.push(step)
      }).catch(()=>{from.push(step);toast.error(translate("This browser could not save the changes."))})
        .finally(()=>{pendingHistory.current=false;refreshHistory(n=>n+1)})
      return
    }
    if(step) to.push(step)
    refreshHistory(n=>n+1)
    if (!step || step === boardId) return redo ? wb.redo() : wb.undo()
    const child = pool.get(step)
    if (child && !isLocked(child.doc)) {
      if (redo) child.manager.redo()
      else child.manager.undo()
    }
  }
  useEffect(()=>{
    const listener=(e:Event)=>{
      const {board,step}=(e as CustomEvent<{board:string;step:Exclude<Step,string>}>).detail
      if(board!==boardId)return
      history.past.push(step)
      history.future.splice(0)
      refreshHistory(n=>n+1)
    }
    const restored=(e:Event)=>{
      for(const stack of [history.past,history.future]){
        const i=stack.findIndex(step=>typeof step!=="string"&&step.childId===(e as CustomEvent).detail)
        if(i>=0)stack.splice(i,1)
      }
      refreshHistory(n=>n+1)
    }
    window.addEventListener("zihuabu-restored",restored)
    window.addEventListener("zihuabu-history",listener)
    return ()=>{
      window.removeEventListener("zihuabu-restored",restored)
      window.removeEventListener("zihuabu-history",listener)
    }
  },[boardId,history])
  const [inherited, setInherited] = useState<BoundaryPort[]>([])
  const parents = store.parentsOf?.(boardId) ?? []
  const parentKey = JSON.stringify(parents)
  const wanted = new Set(expandedIds(nodes.map((n) => n.data.wb)))
  for (const id of wanted) {
    const data = contents.get(id)
    if (data) for (const key of expandedIds(data.nodes)) wanted.add(key)
  }
  wanted.delete(boardId)
  if (liveWhiteboards) for (const key of wanted) if (!liveWhiteboards.has(key)) wanted.delete(key)
  const expandedKey = JSON.stringify([...wanted].sort())
  useEffect(() => {
    if (!store.readWhiteboard) return
    const valid = new Set(
      store
        .listDocuments?.()
        .filter((d) => d.type === "whiteboard")
        .map((d) => d.id)
    )
    const ids = new Set<string>(JSON.parse(expandedKey))
    for (const [key, entry] of pool) {
      if (ids.has(key) || history.past.includes(key) || history.future.includes(key)) continue
      entry.close()
      pool.delete(key)
      queueMicrotask(() => {
        if (!pool.has(key))
          setContents((prev) => {
            const next = new Map(prev)
            next.delete(key)
            return next
          })
      })
    }
    for (const key of ids) {
      if (pool.has(key) || !valid.has(key)) continue
      const { provider, release } = retainDocument(store, key)
      const doc = provider.doc
      const manager = new UndoManager([nodesMap(doc), edgesMap(doc)], { trackedOrigins: new Set([LOCAL_ORIGIN]) })
      manager.on("stack-item-added", ({ origin }) => {
        if (origin === LOCAL_ORIGIN) {
          history.past.push(key)
          history.future.splice(0)
        refreshHistory(n=>n+1)
        }
      })
      // Deleting an inner shape must also trash its owned documents. Keep
      // that work in order when the user immediately undoes the deletion.
      let queue = Promise.resolve()
      const trash = new Map<string, string[]>()
      let previous: WhiteboardContents | undefined
      const follow: Parameters<ReturnType<typeof nodesMap>["observe"]>[0] = (event, tx) => {
        if (tx.origin !== LOCAL_ORIGIN && tx.origin !== manager) return
        const removed: string[] = [],
          returned: string[] = []
        for (const [id, change] of event.changes.keys) {
          if (change.action === "delete") removed.push(id)
          if (change.action === "add") returned.push(id)
        }
        if (!removed.length && !returned.length) return
        const before = previous
        queue = queue
          .then(async () => {
            if (removed.length) {
              const result = await store.trashHeld(key, removed, before?.nodes.filter(n=>removed.includes(n.id) && n.docId).map(({id,...node})=>({
                id,mediaPath:null,recovery:{node,edges:before.edges.filter(e=>e.source===id||e.target===id).map(({id,...edge})=>[id,edge])}
              })))
              if ("error" in result) throw Error(result.error)
              for (const child of result.documents)
                if (child.parent_object_id) {
                  const id = child.parent_object_id
                  trash.set(id, [...(trash.get(id) ?? []), child.id])
                }
            }
            const restore = returned.flatMap((id) => trash.get(id) ?? [])
            if (restore.length) {
              const result = await store.restoreHeld(restore)
              if ("error" in result) throw Error(result.error)
              for (const id of returned) trash.delete(id)
            }
          })
          .catch(() => {
            toast.error(translate("This browser could not save the changes."))
          })
      }
      nodesMap(doc).observe(follow)
      edgesMap(doc).observe(follow)
      const refresh = () => {
        const data = readWhiteboard(doc)
        previous = data
        setContents((prev) => new Map(prev).set(key, data))
      }
      let ready = provider.loaded
      const unsubscribe = provider.subscribe(() => {
        if (!ready && provider.loaded) {
          ready = true
          refresh()
        }
      })
      pool.set(key, {
        doc,
        manager,
        close: () => {
          doc.off("update", refresh)
          nodesMap(doc).unobserve(follow)
          edgesMap(doc).unobserve(follow)
          manager.destroy()
          unsubscribe()
          release()
        },
      })
      doc.on("update", refresh)
      if (ready)
        queueMicrotask(() => {
          if (pool.has(key)) refresh()
        })
    }
  }, [expandedKey, pool, history, store, translate])
  const lastTitles = useRef(new Map<string, { title: string; child: string | null }>())
  useEffect(() => {
    const next = new Map(nodes.map(({ id, data: { wb } }) => [id, { title: wb.title, child: wb.docId }]))
    for (const [id, { title, child }] of next) {
      const previous = lastTitles.current.get(id)
      if (child && previous?.child === child && previous.title !== title)
        void store.renameChild?.(boardId, id, previous.title, title, child).catch(() => {})
    }
    lastTitles.current = next
  }, [boardId, nodes, store])

  useEffect(() => {
    const read = store.readWhiteboard
    if (!read) return
    let active = true
    async function load() {
      const ports = await Promise.all(
        (JSON.parse(parentKey) as { boardId: string; nodeId: string }[]).map(async ({ boardId, nodeId }) => {
          const board = await read!(boardId)
          return board ? externalPorts(board, nodeId) : []
        })
      )
      if (!active) return

      setInherited(ports.flat())
    }
    void load().catch(() => {})
    return () => {
      active = false
    }
  }, [parentKey, store])

  const ports = useMemo(() => {
    const original = nodes.filter(({ id }) => !boundaryIdentity(id))
    const anchored = new Map(
      inherited.filter((port) => showUnusedPorts || nodes.some(({ id }) => id === port.id)).map((port) => [port.id, port])
    )
    for (const node of nodes) {
      const port = boundaryIdentity(node.id)
      if (port && !anchored.has(node.id)) anchored.set(node.id, { ...port, id: node.id, detached: true, title: node.data.wb.title })
    }
    const seeds = new Map<string, { id: string; x: number; y: number; title: string }>()
    const saved = new Map(nodes.map((node) => [node.id, node]))
    const portNodes: FlowNode[] = boundaryPositions(
      original.map(({ data }) => data.wb),
      [...anchored.values()]
    ).map((port) => {
      const existing = saved.get(port.id)
      const seed = { id: port.id, x: port.x, y: port.y, title: port.title, kind: "plain" as const, width: 124, height: 26 }
      seeds.set(port.id, seed)
      const wb: WbNode = {
        ...seed,
        parentId: null,
        description: "",
        color: "blue",
        docId: null,
        docType: null,
        openMode: "panel",
        path: null,
        codeUrl: null,
        shape: "rectangle",
        icon: null,
        emoji: null,
        mediaPath: null,
        mediaType: null,
        mediaWidth: null,
        mediaHeight: null,
        alt: "",
        linkUrl: null,
        linkSite: "",
      }
      return {
        ...existing,
        id: port.id,
        type: "wb-boundary",
        position: { x: port.x, y: port.y },
        width: 124,
        height: 26,
        draggable: false,
        selectable: false,
        deletable: false,
        data: { wb, port },
        measured: { width: 124, height: 26 },
        handles: [
          { id: "left", type: "source", position: Position.Left, x: -5, y: 8, width: 10, height: 10 },
          { id: "right", type: "source", position: Position.Right, x: 119, y: 8, width: 10, height: 10 },
        ],
        ariaLabel: `${translate(port.side === "in" ? "Input port" : "Output port")} ${port.title}`,
      }
    })

    return { portNodes, seeds }
  }, [nodes, inherited, showUnusedPorts, translate])
  const scene = useMemo(() => {
    if (!expandedKey || expandedKey === "[]") return null
    const data = {
      nodes: nodes.map((n) => ({ ...n.data.wb, ...n.position })),
      edges: wb.edges.flatMap((e) => (e.data ? [e.data.wb] : [])),
      layers: wb.layers,
    }
    try {
      return composeScene(boardId, data, liveWhiteboards ? new Map([...contents].filter(([id]) => liveWhiteboards.has(id))) : contents)
    } catch {
      return null
    }
  }, [boardId, contents, expandedKey, liveWhiteboards, nodes, wb.edges, wb.layers])
  const child = (id: string) => {
    const owner = scene?.owners.get(id)
    return owner && owner.board !== boardId ? owner : undefined
  }
  const documentFor = (id: string) => (id === boardId ? root : pool.get(id)?.doc)
  const layout = useMemo(() => {
    if (!scene) return { nodes: [...nodes.filter((n) => !boundaryIdentity(n.id)), ...ports.portNodes], edges: wb.edges }
    const originals = new Map(nodes.map((n) => [n.id, n]))
    const data = new Map<string, WbNode>()
    for (const [board, content] of contents) for (const n of content.nodes) data.set(board + "/" + n.id, n)
    const known = new Set(scene.nodes.map((n) => n.id))
    const projected = parentsFirst(scene.nodes.filter((n) => !boundaryIdentity(n.id))).map(({ wb: n, depth }) => {
      const frame = scene.frames.get(n.id)
      const owner = scene.owners.get(n.id)!
      const original = originals.get(n.id)
      const local = data.get(owner.board + "/" + owner.original)
      const node = original ?? toFlowNode(n, depth, undefined, known, translate)
      const childLayer = local && contents.get(owner.board)?.layers?.find((l) => l.id === local.layer)
      const locked = !!childLayer?.locked || !!(pool.get(owner.board) && isLocked(pool.get(owner.board)!.doc))
      const actual = original?.data.wb ?? (local ? { ...local, id: n.id } : n)
      return {
        ...node,
        position: { x: n.x, y: n.y },
        // Projected nodes are rebuilt together. Seed fixed sizes so a sibling
        // measuring itself cannot clear already measured connection handles.
        ...(node.width && node.height ? { measured: { width: node.width, height: node.height } } : {}),
        selected: original?.selected ?? false,
        ...(childLayer ? { style: { ...node.style, opacity: childLayer.opacity } } : {}),
        data: { ...node.data, wb: actual, nested: frame },
        ...(frame
          ? {
              type: "wb-expanded",
              width: frame.width,
              height: frame.height,
              zIndex: depth - 3000,
              dragHandle: ".frame-handle",
              measured: { width: frame.width, height: frame.height },
            }
          : {}),
        ...(locked && !original ? { draggable: false, connectable: false, selectable: false, selected: false } : {}),
      }
    })
    const names = new Map(scene.nodes.map((n) => [n.id, n.title]))
    const originalEdges = new Map(wb.edges.map((e) => [e.id, e]))
    const edges = scene.edges.map((e) => {
      const original = originalEdges.get(e.id)
      const projected = toFlowEdge(e, original, (id) => names.get(id) ?? "", translate)
      if (original && (original.source !== e.source || original.target !== e.target)) projected.reconnectable = false
      projected.selected = original?.selected ?? false
      const owner = scene.owners.get(e.id)
      const layer =
        owner &&
        contents.get(owner.board)?.layers?.find((l) => e.layer === e.id.slice(0, e.id.lastIndexOf("/") + 1) + encodeURIComponent(l.id))
      if (layer) {
        projected.style = { ...projected.style, opacity: layer.opacity }
        if (layer.locked) {
          projected.selectable = false
          projected.reconnectable = false
        }
      }
      if (!scene.owners.has(e.id)) {
        projected.selectable = false
        projected.reconnectable = false
      }
      return projected
    })
    return { nodes: [...projected, ...ports.portNodes], edges }
  }, [scene, nodes, wb.edges, ports, contents, translate, pool])
  const measuredNodes = useMemo(
    () =>
      sizes.size
        ? layout.nodes.map((node) => {
            const measured = sizes.get(node.id)
            return measured && !node.data.nested ? { ...node, measured } : node
          })
        : layout.nodes,
    [layout.nodes, sizes]
  )
  const activeNodes = useMemo(
    () =>
      selection.size
        ? measuredNodes.map((n) => (selection.has(n.id) && n.selectable !== false ? { ...n, selected: true } : n))
        : measuredNodes,
    [measuredNodes, selection]
  )
  const activeEdges = useMemo(
    () =>
      selection.size
        ? layout.edges.map((e) => (selection.has(e.id) && e.selectable !== false ? { ...e, selected: true } : e))
        : layout.edges,
    [layout.edges, selection]
  )
  // Keep unchanged siblings stable while the pointer is down.
  const liveNodes = useMemo(
    () =>
      draft.size
        ? activeNodes.map((n) => {
            const position = draft.get(n.id)
            return position ? { ...n, position, dragging: true } : n
          })
        : activeNodes,
    [draft, activeNodes]
  )

  function modify(board: string, fn: (doc: Doc) => void, discrete = true) {
    const doc = documentFor(board)
    if (!editable || !doc || isLocked(doc)) return
    const manager = board === boardId ? wb.undoManager.current : pool.get(board)?.manager
    if (discrete) manager?.stopCapturing()
    doc.transact(() => fn(doc), LOCAL_ORIGIN)
    if (discrete) manager?.stopCapturing()
  }
  function patchNode(id: string, fields: Partial<WbNode>) {
    const owner = child(id)
    if (!owner) return wb.updateNode(id, fields)
    if (typeof fields.title === "string") {
      const current = documentFor(owner.board)
      const previous = current && nodesMap(current).get(owner.original)?.get("title")
      if (typeof previous === "string" && previous !== fields.title) {
        const childId = current && nodesMap(current).get(owner.original)?.get("docId")
        if (typeof childId === "string") void store.renameChild?.(owner.board, owner.original, previous, fields.title, childId).catch(() => {})
      }
    }
    modify(
      owner.board,
      (doc) => patchNodeAndTopics(doc, owner.original, fields),
      "expanded" in fields
    )
  }
  function patchEdge(id: string, fields: Partial<WbEdge>) {
    const owner = child(id)
    if (!owner) return wb.updateEdge(id, fields)
    modify(owner.board, (doc) => {
      const target = edgesMap(doc).get(owner.original)
      if (target)
        patchYMap(
          target,
          fields.points
            ? { ...fields, points: fields.points.map((p) => ({ x: p.x - owner.origin.x, y: p.y - owner.origin.y })) }
            : fields
        )
    })
  }
  function choose(id: string, selected: boolean) {
    setSelection((old) => {
      if (selected === old.has(id)) return old
      const next = new Set(old)
      if (selected) next.add(id)
      else next.delete(id)
      return next
    })
  }
  function nodeChanges(changes: NodeChange<FlowNode>[]) {
    const outer: NodeChange<FlowNode>[] = []
    const moves = new Map<string, Map<string, { x: number; y: number }>>()
    const pending = new Map<string, { x: number; y: number } | undefined>()
    for (const change of changes) {
      if (!("id" in change) || boundaryIdentity(change.id)) continue
      const id = change.id,
        owner = child(id),
        frame = scene?.frames.get(id)
      if (change.type === "select" && owner) {
        choose(id, change.selected)
        continue
      }
      if (change.type === "dimensions" && frame) {
        if (editable && change.resizing !== undefined && change.dimensions)
          patchNode(id, { expandedWidth: change.dimensions.width, expandedHeight: change.dimensions.height })
        continue
      }
      // A ResizeObserver may deliver measurements while a selection opens
      // the inspector. Never synchronously reflow the graph from that callback.
      if (scene && !owner && change.type === "dimensions" && change.resizing === undefined && change.dimensions) {
        outerMeasures.current.set(id, change)
        continue
      }
      if (owner && change.type === "dimensions" && change.resizing === undefined && change.dimensions) {
        const { width, height } = change.dimensions
        const known = sizes.get(id)
        if (known?.width !== width || known.height !== height) measureQueue.current.set(id, { width, height })
        continue
      }
      if (change.type === "position" && change.position) {
        const delta = scene?.owners.get(id)?.delta
        const position = { x: change.position.x - (delta?.x ?? 0), y: change.position.y - (delta?.y ?? 0) }
        if (owner || frame || (delta && (delta.x || delta.y)) || (scene && change.dragging !== undefined)) {
          const at = change.position
          pending.set(id, change.dragging ? at : undefined)
          if (!change.dragging) {
            const key = owner?.board ?? boardId
            if (!moves.has(key)) moves.set(key, new Map())
            moves.get(key)!.set(owner?.original ?? id, position)
          }
          continue
        }
      }
      if (!owner) outer.push(change)
      else if (change.type === "dimensions" && change.resizing !== undefined && change.dimensions) patchNode(id, change.dimensions)
    }
    if ((measureQueue.current.size || outerMeasures.current.size) && !measureFrame.current) {
      measureFrame.current = requestAnimationFrame(() => {
        measureFrame.current = 0
        const entries = measureQueue.current
        measureQueue.current = new Map()
        if (entries.size) setSizes((prev) => new Map([...prev, ...entries]))
        if (outerMeasures.current.size) {
          const changes = Array.from(outerMeasures.current.values())
          outerMeasures.current.clear()
          wb.onNodesChange(changes)
        }
      })
    }
    if (pending.size)
      setDraft((prev) => {
        const next = new Map(prev)
        for (const [id, at] of pending)
          if (at) next.set(id, at)
          else next.delete(id)
        return next
      })
    for (const [key, changes] of moves)
      modify(key, (doc) => {
        for (const [id, position] of changes) {
          const target = nodesMap(doc).get(id)
          if (target) patchYMap(target, position)
        }
      })
    if (outer.length) wb.onNodesChange(outer)
  }
  function edgeChanges(changes: EdgeChange<FlowEdge>[]) {
    const outer = changes.filter((c) => {
      if (!("id" in c) || !child(c.id)) return true
      if (c.type === "select") choose(c.id, c.selected)
      return false
    })
    if (outer.length) wb.onEdgesChange(outer)
  }
  function connect(c: Connection, shape: WbEdge["shape"], replace?: string) {
    const a = child(c.source),
      b = child(c.target)
    if (!a && !b) return false
    if (!a || !b || a.board !== b.board || (replace && child(replace)?.board !== a.board)) return true
    modify(a.board, (doc) => {
      const fields = { ...c, source: a.original, target: b.original, fixedSides: Boolean(c.sourceHandle || c.targetHandle) }
      const e = replace && edgesMap(doc).get(child(replace)!.original)
      if (e) patchYMap(e, fields)
      else edgesMap(doc).set(crypto.randomUUID(), toYMap({ ...fields, shape, direction: "forward", startStyle: "open", endStyle: "open", ...(readPreferences().rememberPaint?readPreferences().edgePaint:undefined) }))
    })
    return true
  }
  function remove(ids: string[]) {
    const grouped = new Map<string, Set<string>>()
    for (const id of ids) {
      const o = child(id)
      if (!o) continue
      if (!grouped.has(o.board)) grouped.set(o.board, new Set())
      grouped.get(o.board)!.add(o.original)
    }
    for (const [board, set] of grouped)
      modify(board, (doc) => {
        let more = true
        while (more) {
          more = false
          for (const [id, n] of nodesMap(doc))
            if (!set.has(id) && set.has(String(n.get("parentId")))) {
              set.add(id)
              more = true
            }
        }
        for (const [id, e] of edgesMap(doc))
          if (set.has(id) || set.has(String(e.get("source"))) || set.has(String(e.get("target")))) edgesMap(doc).delete(id)
        for (const id of set) nodesMap(doc).delete(id)
      })
    setSelection(new Set())
  }
  return {
    edges: activeEdges,
    nodes: liveNodes, stableNodes:activeNodes, draft,
    scene,
    child,
    documentFor,
    modify,
    patchNode,
    patchEdge,
    remove,
    connect,
    nodeChanges,
    edgeChanges,
    seeds: ports.seeds,
    undo, record, canUndo:!!history.past.length, canRedo:!!history.future.length,
    clear: () => setSelection(new Set()),
    select: (id: string) => setSelection(new Set([id])),
  }
}

export function connectionBelongsOnCanvas(source: string, target: string) {
  return (
    source !== target &&
    boundaryIdentity(source)?.side !== "out" &&
    boundaryIdentity(target)?.side !== "in" &&
    !(boundaryIdentity(source) && boundaryIdentity(target))
  )
}
