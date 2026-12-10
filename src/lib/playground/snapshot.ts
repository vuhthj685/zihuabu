import { Awareness } from "y-protocols/awareness"
import * as Y from "yjs"

import type { DocumentStore } from "@/lib/documents/store"
import type { DocProvider } from "@/lib/sync/doc-provider"
import { fromBase64 } from "@/lib/sync/encoding"

import type { PlaygroundSeed } from "./seed"

class SnapshotDocument implements DocProvider {
  readonly doc = new Y.Doc()
  readonly awareness = new Awareness(this.doc)
  readonly status = "connected"
  readonly saveStatus = "saved"
  readonly loaded = true
  readonly peers = []
  readonly viewers = 0

  constructor(content: string | undefined) {
    if (content) Y.applyUpdate(this.doc, fromBase64(content))
  }

  subscribe() { return () => {} }
  setUser() {}
  destroy() { this.doc.destroy() }
}

const deny = async () => ({ error: "This example is read-only." })

export function snapshotStore(seed: PlaygroundSeed): DocumentStore {
  const documents = new Map(seed.documents.map((document) => [document.id, document]))
  return {
    openDocument: (id) => new SnapshotDocument(seed.contents[id]),
    async readMeta(id) {
      const document = documents.get(id)
      return document ? { ...document, trashed: false, source: null, icon: null } : null
    },
    createDescription: deny,
    createChildWhiteboard: deny,
    createInside: deny,
    trashHeld: deny,
    restoreHeld: deny,
    releaseHeld: deny,
    reconcileLinks: async () => {},
    rename: deny,
    setIcon: deny,
    can: { media: false, linkCards: false, linkExisting: false, detach: false, mermaidDocuments: false },
  }
}
