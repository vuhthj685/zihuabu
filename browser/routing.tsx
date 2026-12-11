import { useSyncExternalStore, type ComponentProps } from "react"

// Routes live in the hash so nested canvases survive reload on a static host.
const subscribe = (listener: () => void) => {
  window.addEventListener("hashchange", listener)
  return () => window.removeEventListener("hashchange", listener)
}
const getRoute = () => window.location.hash.slice(1) || "/"
export const useRoute = () => useSyncExternalStore(subscribe, getRoute, () => "/")
export const usePathname = () => useRoute().split("?")[0]

const router = {
  push: (href: string) => { window.location.hash = href },
  refresh: () => {}, // The browser's document index notifies its subscribers.
  replace: (href: string) => { window.location.replace(`#${href}`) },
}
export function useRouter() { return router }

export default function Link({ href, ...props }: Omit<ComponentProps<"a">, "href"> & { href: string }) {
  const local = href.startsWith("/") && !href.startsWith("//")
  return <a {...props} href={local ? `#${href}` : href} />
}
