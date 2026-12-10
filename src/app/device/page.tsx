import Link from "next/link"
import { notFound } from "next/navigation"

import { LanguageSwitcher } from "@/components/language-switcher"
import { Wordmark } from "@/components/logo"
import { personalEdition } from "@/lib/edition"
import { getTranslations } from "@/lib/i18n/server"
import { createClient } from "@/lib/supabase/server"

import { DeviceActions } from "./device-actions"

export const metadata = { referrer: "no-referrer", robots: { index: false } }

export default async function DevicePage() {
  if (!personalEdition) notFound()
  const t = await getTranslations()
  const { data } = process.env.SUBCANVAS_OWNER_ID
    ? await (await createClient()).auth.getUser()
    : { data: { user: null } }
  const authorized = Boolean(data.user && data.user.id === process.env.SUBCANVAS_OWNER_ID)
  return (
    <main id="main" className="mx-auto my-auto grid w-full max-w-lg gap-5 p-6">
      <div className="flex items-center justify-between gap-3"><Wordmark /><LanguageSwitcher /></div>
      <h1 className="font-heading text-2xl font-semibold">{t("Authorize a device")}</h1>
      <p className="text-sm text-graphite">{t(authorized
        ? "The link works once and expires in 10 minutes. A new link replaces the previous one."
        : "Open a link from an authorized device, then confirm access here.")}</p>
      <DeviceActions authorized={authorized} />
      <Link className="text-sm text-cobalt underline" href={authorized ? "/auth/home" : "/try"}>
        {authorized ? t("Open my workspace") : t("View examples")}
      </Link>
    </main>
  )
}
