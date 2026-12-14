"use client"

import { createContext, useContext } from "react"

import type { WbNode, WbEdge } from "@/lib/whiteboard/schema"
import type { ProjectSource } from "@/lib/github/source"

// How typing a box's name on the canvas ends: kept as it is, or kept and
// then the next box drawn from it (Tab to the right, Shift+Tab below), or
// given up, which takes away a box that was made a moment ago to be named.
export type NameEnd = "keep" | "right" | "below" | "cancel"

// What node and edge components can ask the canvas to do.
export type WhiteboardActions = {
  // Opens the object's document the way its open mode says (R4.7, R4.8).
  openObject: (objectId: string) => void
  toggleExpansion?: (objectId: string) => void
  noteHome?:(id:string)=>import("@/lib/whiteboard/media").MediaHome
  editNote?:(id:string)=>void
  patchNode?: (id:string,patch:Partial<WbNode>)=>void
  addTopic?:(id:string)=>void
  findTag?:(tag:string)=>void
  newPage?:(id:string,title:string,type:"text"|"whiteboard")=>Promise<string|undefined>
  patchEdge?: (id: string, patch: Partial<WbEdge>) => void
  // The repository the project was imported from, which a box drawn for one
  // of its folders links to (code-link.ts).
  repository: ProjectSource | null
  // The node whose name is being typed on the canvas, if any.
  naming: string | null
  notePoint?:{left:number;top:number}
  caret?: number
  rename: (nodeId: string, title: string) => void
  // Link cards whose page is still being read (lib/links).
  pendingLinks: ReadonlySet<string>
  finishNaming: (nodeId: string, end: NameEnd) => void
}

export const WhiteboardActionsContext = createContext<WhiteboardActions>({
  openObject: () => {},
  repository: null,
  naming: null,
  rename: () => {},
  pendingLinks: new Set(),
  finishNaming: () => {},
})

export const useWhiteboardActions = () => useContext(WhiteboardActionsContext)
