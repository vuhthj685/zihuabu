import { useCallback, useEffect, useState } from "react"

import { mediaPath, type MediaHome } from "@/lib/whiteboard/media"
import { measureImage, measureVideo } from "../src/lib/whiteboard/media-upload"
import { readFile, saveFile } from "./database"

export { measureImage, measureVideo }

const urls = new Map<string, string>()

export async function uploadMedia(file: File, path: string, { onProgress, signal }: { onProgress: (fraction: number) => void; signal: AbortSignal }) {
  signal.throwIfAborted()
  try { await saveFile(path, file) }
  catch (error) { throw new Error("This browser could not save your file.", { cause: error }) }
  onProgress(1)
  signal.throwIfAborted()
}

export async function copyMediaTo(home: MediaHome, path: string) {
  const file = await readFile(path)
  if (!file) return null
  const copy = mediaPath(home, crypto.randomUUID(), path.split(".").pop()!)
  await saveFile(copy, file)
  return copy
}

export function rememberLocalMedia(path: string, url: string) {
  const previous = urls.get(path)
  if (previous) URL.revokeObjectURL(previous)
  urls.set(path, url)
}

export async function signedMediaUrl(path: string) {
  const cached = urls.get(path)
  if (cached) return cached
  const file = await readFile(path)
  if (!file) return null
  const url = urls.get(path) ?? URL.createObjectURL(file)
  urls.set(path, url)
  return url
}

export function useMediaUrl(path: string | null) {
  const [state, setState] = useState<{ path: string; url: string | null } | null>(null)
  const [attempt, retryCount] = useState(0)
  const retry = useCallback(() => retryCount((n) => n + 1), [])
  useEffect(() => {
    if (!path) return
    let active = true
    void signedMediaUrl(path).then(
      (url) => active && setState({ path, url }),
      () => active && setState({ path, url: null }),
    )
    return () => { active = false }
  }, [path, attempt])
  const resolved = state?.path === path ? state : null
  return { url: resolved?.url ?? null, failed: resolved?.url === null, retry }
}
