// Where the source is: the AGPL asks that people who use the server can
// find it, and the docs a self-hosted server links to live there too.
import { personalEdition } from "@/lib/edition"

const UPSTREAM = "https://github.com/subcanvas/subcanvas"
export const SOURCE_URL = personalEdition ? "/source/zihuabu.zip" : UPSTREAM

export const docsUrl = (file: string, section?: string) =>
  `${UPSTREAM}/blob/main/docs/${file}${section ? `#${section}` : ""}`
