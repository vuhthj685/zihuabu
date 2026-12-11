import { writeFile } from "node:fs/promises"

process.env.NEXT_PUBLIC_SUBCANVAS_EDITION = "personal"
process.env.SUBCANVAS_SOURCE_DESTINATION = "out-browser/source/zihuabu.zip"
await import("./source-archive.mjs")
await writeFile("out-browser/.nojekyll", "")
