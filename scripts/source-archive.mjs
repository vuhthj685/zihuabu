// In personal builds, ship the exact source of the web app even when its GitHub repository is private.
import { readdir, readFile, mkdir, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { zipSync } from "fflate"

if (process.env.NEXT_PUBLIC_SUBCANVAS_EDITION === "personal") {
  const destination = process.env.SUBCANVAS_SOURCE_DESTINATION ?? "public/source/zihuabu.zip"
  const roots = [
    "AGENTS.md", "CLAUDE.md", "LICENSE", "README.md", "REQUIREMENTS.md", "CONTRIBUTING.md", "SECURITY.md",
    ".env.example", ".gitignore", ".dockerignore", ".claude-plugin", ".subcanvas", ".github", ".vercelignore",
    "Dockerfile", "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "components.json",
    "next.config.ts", "eslint.config.mjs", "postcss.config.mjs", "tsconfig.json",
    "vercel.json", "vitest.config.ts", "playwright.config.ts",
    "src", "docs", "scripts", "public", "plugins", "e2e", "supabase", "browser",
  ]
  const omitted = new Set([".DS_Store", ".auth", ".temp", ".branches", "out", "public/source"])
  const files = {}
  async function add(path, entry) {
    const name = path.split("/").at(-1)
    if (omitted.has(name) || omitted.has(path) || name.endsWith(".pem") || (name.startsWith(".env") && path !== ".env.example")) return
    if (entry?.isSymbolicLink()) return
    let contents
    try {
      contents = entry?.isFile() ? null : await readdir(path, { withFileTypes: true })
    } catch (error) {
      if (error.code === "ENOENT" && !entry) return
      if (error.code !== "ENOTDIR") throw error
    }
    if (contents) {
      for (const child of contents) await add(join(path, child.name), child)
    } else files[path] = new Uint8Array(await readFile(path))
  }
  for (const root of roots) await add(root)
  await mkdir(dirname(destination), { recursive: true })
  await writeFile(destination, zipSync(files))
}
