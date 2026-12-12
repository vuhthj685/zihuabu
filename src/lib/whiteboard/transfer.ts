import type { Doc } from "yjs"
import { boundaryIdentity, portId } from "./nested"
import { edgesMap, nodesMap, patchYMap, toYMap } from "./schema"
import { isLocked } from "./lock"
import { readLayers } from "./layers"

export type TransferRequest = {
  parent: string
  child?: string
  frame: string
  create?: { title: string; x: number; y: number }
  into: boolean
  positions: Map<string, { x: number; y: number }>
}

// Operate on staging documents only. The caller commits the two snapshots,
// branch references and attachment copies in a single IndexedDB transaction.
export function transferObjects(parent: Doc, child: Doc, request: TransferRequest, copy: (path: string) => string) {
  const { frame, positions, into } = request
  const from = into ? parent : child,
    to = into ? child : parent
  const source = nodesMap(from),
    target = nodesMap(to)
  const fail = () => {
    throw Error("Cannot move these objects between canvases.")
  }
  if (!positions.size || isLocked(from) || isLocked(to) || !nodesMap(parent).has(frame)) fail()
  const locked = new Set(
    readLayers(from)
      .filter((l) => l.locked)
      .map((l) => l.id)
  )
  const moved = new Set(positions.keys())
  for (const [id, n] of source) if (moved.has(String(n.get("parentId"))) && !moved.has(id)) fail()
  for (const [id, p] of positions) {
    const original = source.get(id)
    if (!original || id === frame || target.has(id) || boundaryIdentity(id) || locked.has(String(original.get("layer")))) return fail()
    const fields = original.toJSON()
    if (fields.parentId || !Number.isFinite(p.x) || !Number.isFinite(p.y)) fail()
    if(fields.topic && fields.topic!=="@"&&!moved.has(fields.topic)){
      if(request.create&&!target.has(fields.topic)){
        const container=source.get(frame)
        if(container)patchYMap(container,{topic:fields.topic,color:fields.color})
      }
      fields.topic="@"
      fields.skipped=fields.concealed=false
    }
    if (fields.mediaPath) fields.mediaPath = copy(fields.mediaPath)
    if (Array.isArray(fields.attachments)) fields.attachments = fields.attachments.map((file) => ({ ...file, path: copy(file.path) }))
    target.set(id, toYMap({ ...fields, ...p, layer: null }))
    source.delete(id)
  }
  for (const [id, e] of [...edgesMap(from)]) {
    const a = String(e.get("source")),
      b = String(e.get("target"))
    if (!moved.has(a) && !moved.has(b)) continue
    if (locked.has(String(e.get("layer")))) fail()
    const fields = e.toJSON()
    if (moved.has(a) && moved.has(b)) {
      if (edgesMap(to).has(id)) fail()
      edgesMap(to).set(id, toYMap({ ...fields, points: null, layer: null }))
      moved.add(id)
      edgesMap(from).delete(id)
      continue
    }
    const first = moved.has(a)
    const end = first ? "source" : "target",
      other = first ? "target" : "source"
    const inside = first ? a : b,
      outside = first ? b : a
    const boundary = boundaryIdentity(outside)
    if (!into && boundary) {
      const outer = edgesMap(parent).get(boundary.edgeId)
      if (
        !outer ||
        outer.get(end) !== frame ||
        e.has("docId") ||
        [...edgesMap(child).values()].some((w) => w !== e && [w.get("source"), w.get("target")].includes(outside))
      )
        return fail()
      patchYMap(outer, { [end]: inside, points: null })
      edgesMap(child).delete(id)
      source.delete(outside)
      continue
    }
    if (into && outside === frame) {
      const ports = [portId(id, "in"), portId(id, "out")]
      const candidates = [...edgesMap(child).values()].filter((w) => ports.includes(String(w.get(end))))
      if (candidates.length !== 1 || candidates[0].has("docId") || e.has("docId")) fail()
      const wire = candidates[0]
      const port = String(wire.get(end))
      if ([...edgesMap(child).values()].some((w) => w !== wire && [w.get("source"), w.get("target")].includes(port))) fail()
      patchYMap(wire, { [end]: inside, label: fields.label ?? wire.get("label"), points: null })
      target.delete(port)
      edgesMap(parent).delete(id)
      continue
    }
    const outerId = into ? id : crypto.randomUUID()
    const side = (first === into) !== (fields.direction === "reverse") ? "out" : "in"
    const port = portId(outerId, side)
    const innerId = into ? crypto.randomUUID() : id
    nodesMap(child).set(
      port,
      toYMap({
        kind: "plain",
        title: (into ? source : target).get(into ? outside : inside)?.get("title") ?? "",
        x: side === "in" ? -154 : 500,
        y: 0,
        width: 124,
        height: 26,
      })
    )
    const style = { direction: fields.direction, stroke: fields.stroke, color: fields.color, shape: fields.shape }
    if (into) {
      patchYMap(e, { [end]: frame, points: null })
      edgesMap(child).set(innerId, toYMap({ ...style, [end]: inside, [other]: port }))
    } else {
      patchYMap(e, { [end]: port, points: null })
      edgesMap(parent).set(outerId, toYMap({ ...style, [end]: inside, [other]: frame }))
    }
  }
  return moved
}
