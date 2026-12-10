import { getTranslations } from "@/lib/i18n/server"

import { Playground } from "@/components/playground/playground"

export async function generateMetadata() {
  const translate = await getTranslations()
  return {
    title: translate("Playground"),
    description: translate("Open the read-only examples to explore nested whiteboards and notes."),
  }
}

// Kept across the playground's pages, so moving between them keeps the
// documents open (components/playground).
export default function PlaygroundLayout({ children }: { children: React.ReactNode }) {
  return <Playground>{children}</Playground>
}
