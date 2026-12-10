import { getTranslations } from "@/lib/i18n/server"
import Link from "next/link"

import { AuthShell } from "@/components/auth-shell"
import { buttonVariants } from "@/components/ui/button"
import { WORKSPACE_HOME } from "@/lib/home"

export default async function NotFound() {
  const translate = await getTranslations()

  return (
    <AuthShell>
      <div className="flex flex-col items-start gap-3 rounded-xl border border-rule bg-sheet p-6">
        <p className="font-mono text-xs tracking-wide text-graphite uppercase">{translate("Not found")}</p>
        <h1 className="text-2xl font-semibold">{translate("There is nothing here")}</h1>
        <p className="text-sm leading-relaxed text-graphite">
          {translate("It may have been moved to the trash, deleted, or made private, or the link may be wrong. If someone shared it with you, ask them to check that you have access.")}
        </p>
        <Link href={WORKSPACE_HOME} className={buttonVariants()}>
          {translate("Go to your projects")}
        </Link>
      </div>
    </AuthShell>
  )
}
