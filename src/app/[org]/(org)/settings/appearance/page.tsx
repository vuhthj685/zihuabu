import { LanguageSwitcher } from "@/components/language-switcher"
import { getTranslations } from "@/lib/i18n/server"
import { PageHeader } from "@/components/page-header"

import { SettingsSection } from "../settings-section"
import { ThemePicker } from "./theme-picker"

export async function generateMetadata() {
  const translate = await getTranslations()
  return { title: translate("Appearance") }
}

export default async function AppearancePage() {
  const translate = await getTranslations()

  return (
    <main id="main" className="flex w-full max-w-3xl flex-col gap-8">
      <PageHeader
        eyebrow="Your account"
        title={translate("Appearance")}
        description={translate("How Subcanvas looks on this device. It is remembered in this browser, not in your account.")}
      />

      <SettingsSection
        id="appearance-theme"
        title={translate("Theme")}
        description={translate("The account menu at the bottom of the sidebar switches between the same three.")}
      >
        <ThemePicker />
        <div className="flex flex-wrap items-center gap-3 border-t pt-4">
          <span className="text-sm font-medium">{translate("Language")}</span>
          <LanguageSwitcher />
        </div>
      </SettingsSection>
    </main>
  )
}
