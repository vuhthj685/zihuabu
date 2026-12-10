"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { createContext, use, useEffect, useMemo, useState } from "react"

import { LanguageSwitcher } from "@/components/language-switcher"
import { Wordmark } from "@/components/logo"
import { ProjectAddresses } from "@/components/project-addresses"
import { buttonVariants } from "@/components/ui/button"
import { DocumentStoreProvider } from "@/lib/documents/store"
import { useLocale, useTranslations } from "@/lib/i18n/client"
import { EXAMPLES, exampleAt, type PlaygroundExample } from "@/lib/playground/examples"
import { codeOf } from "@/lib/playground/local-store"
import type { PlaygroundSeed } from "@/lib/playground/seed"
import { snapshotStore } from "@/lib/playground/snapshot"
import { SOURCE_URL } from "@/lib/source"

export const playgroundProject = (example: PlaygroundExample) => ({
  slug: "try",
  project: example.project,
  orgId: "playground",
  projectId: "playground",
})

const ExampleContext = createContext<{ seed: PlaygroundSeed; example: PlaygroundExample } | null>(null)

export function usePlayground() {
  const value = use(ExampleContext)
  if (!value) throw new Error("Missing example snapshot.")
  return value
}

export function Playground({ children }: { children: React.ReactNode }) {
  const example = exampleAt(usePathname())
  const locale = useLocale()
  return <Example key={`${example.key}:${locale}`} example={example}>{children}</Example>
}

function Example({ example, children }: { example: PlaygroundExample; children: React.ReactNode }) {
  const t = useTranslations()
  const locale = useLocale()
  const [seed, setSeed] = useState<PlaygroundSeed>()
  const [failed, setFailed] = useState(false)
  const other = example.key === "shop" ? EXAMPLES.productivity : EXAMPLES.shop

  useEffect(() => {
    const controller = new AbortController()
    const path = locale === "zh-CN" ? `${example.seed}/zh` : example.seed
    fetch(path, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load the example.")
        return response.json() as Promise<PlaygroundSeed>
      })
      .then(setSeed, () => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => controller.abort()
  }, [example.seed, locale])

  const store = useMemo(() => seed && snapshotStore(seed), [seed])
  return (
    <div className="flex h-svh flex-col">
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-rule bg-sheet px-3 py-2 sm:gap-3 sm:px-4">
        <Link href="/" aria-label={t("Home")}><Wordmark className="text-base text-ink" /></Link>
        <p className="min-w-0 truncate text-sm text-graphite max-sm:hidden">{t("Read-only example")}</p>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
          <LanguageSwitcher />
          <Link href={other.home} className={buttonVariants({ variant: "ghost", size: "sm" })}>
            {t("See {0}", t(other.about))}
          </Link>
          <a href={SOURCE_URL} className={buttonVariants({ variant: "ghost", size: "sm" })}>{t("Source code")}</a>
        </div>
      </header>
      {failed ? (
        <main id="main" className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <p>{t("The example could not be loaded.")}</p>
          <button className="text-cobalt underline" onClick={() => window.location.reload()}>{t("Try again")}</button>
        </main>
      ) : seed && store ? (
        <ExampleContext value={{ seed, example }}>
          <DocumentStoreProvider value={store}>
            <ProjectAddresses project={playgroundProject(example)} documents={seed.documents.map(({ id, title }) => [id, codeOf(id), title])}>
              {children}
            </ProjectAddresses>
          </DocumentStoreProvider>
        </ExampleContext>
      ) : <p role="status" className="sr-only">{t("Loading…")}</p>}
    </div>
  )
}
