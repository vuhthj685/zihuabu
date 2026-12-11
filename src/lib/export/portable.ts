import { z } from "zod"

import { parseMediaPath } from "@/lib/whiteboard/media"

// Stored beside the human-readable files. UUIDs identify relationships in
// the archive; a restore always allocates new project and document IDs.
export const PORTABLE_MANIFEST = ".zihuabu/project.json"
export const portableState = (id: string) => `.zihuabu/documents/${id}.yjs`
export const MAX_PORTABLE_STATE = 2_000_000
export const MAX_PORTABLE_MANIFEST = 5_000_000
export const MAX_PORTABLE_DOCUMENTS = 2_000

const id = z.uuid()
const position = z.number().finite()
const icon = z.union([
  z.object({ emoji: z.string().max(32) }),
  z.object({ icon: z.string().max(100), color: z.string().max(24).optional() }),
]).nullable()

export const portableManifest = z.object({
  format: z.literal("zihuabu-project"),
  version: z.literal(1),
  origin: z.url({ protocol: /^https?$/ }),
  name: z.string().min(1).max(120),
  icon,
  folders: z.array(z.object({ id, name: z.string().min(1).max(120), parent_folder_id: id.nullable(), position })).max(MAX_PORTABLE_DOCUMENTS),
  documents: z.array(z.object({
    id,
    title: z.string().max(200),
    type: z.enum(["text", "whiteboard"]),
    kind: z.enum(["description", "standard"]),
    folder_id: id.nullable(),
    parent_document_id: id.nullable(),
    parent_object_id: z.string().max(2000).nullable(),
    position,
    icon,
  })).max(MAX_PORTABLE_DOCUMENTS),
  media: z.array(z.object({
    path: z.string().refine((path) => parseMediaPath(path) !== null),
    file: z.string().min(1).max(32_000),
    documentId: id,
  })).max(5_000),
})

export type PortableManifest = z.infer<typeof portableManifest>
export type PortableRows = Pick<PortableManifest, "folders" | "documents" | "icon">
