import { defineConfig } from "vite"
import { fileURLToPath } from "node:url"

const path = (name) => fileURLToPath(new URL(name, import.meta.url))

export default defineConfig({
  root: path("./"),
  base: "./",
  publicDir: false,
  define: {
    "process.env.NEXT_PUBLIC_SUBCANVAS_EDITION": JSON.stringify("personal"),
    "process.env.NEXT_PUBLIC_SUBCANVAS_BROWSER": JSON.stringify("1"),
  },
  resolve: {
    alias: [
      { find: /^next\/(link|navigation)$/, replacement: path("./routing.tsx") },
      { find: "next/dynamic", replacement: path("./dynamic.tsx") },
      { find: /^@\/app\/\[org\]\/\[project\]\/(tree|import|link)-actions$/, replacement: path("./local-actions.ts") },
      { find: "@/lib/supabase/client", replacement: path("./no-cloud.ts") },
      { find: "@/lib/whiteboard/media-upload", replacement: path("./local-media.ts") },
      { find: "@/lib/whiteboard/media-urls", replacement: path("./local-media.ts") },
      { find: "@", replacement: path("../src") },
    ],
  },
  css: { postcss: path("../") },
  build: { outDir: path("../out-browser"), emptyOutDir: true },
})
