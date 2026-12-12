// Create one offline preview from the same entry, aliases and source archive
// as Pages. No server, extension, installation or network access is required.
import { build } from "vite"
import { readFile, writeFile } from "node:fs/promises"
import { resolve } from "node:path"

const built = await build({
  configFile: resolve("browser/vite.config.mjs"),
  build: {
    write: false,
    cssCodeSplit: false,
    modulePreload: false,
    rolldownOptions: { output: { codeSplitting: false } },
  },
})
const files = (Array.isArray(built) ? built : [built]).flatMap((bundle) => bundle.output)
const chunks = files.filter((f) => f.type === "chunk")
const css = files
  .filter((f) => f.fileName.endsWith(".css"))
  .map((f) => f.source)
  .join("\n")
if (chunks.length !== 1 || !css) throw Error("Preview requires exactly one script and a style sheet")
const html = await readFile("browser/index.html", "utf8")
const source = await readFile("out-browser/source/zihuabu.zip")
const script = chunks[0].code.replace(/<\/script/gi, "<\\/script")
const preview = html.replace(
  /<script type="module"[^>]+><\/script>/,
  () => `<style>${css}</style>
<script type="module">${script}</script>
<script type="application/octet-stream" id="preview-source">${source.toString("base64")}</script>`
)
if (!preview.includes("preview-source")) throw Error("Missing browser entry")
await writeFile(process.argv[2] ?? "out-browser/preview.html", preview)
