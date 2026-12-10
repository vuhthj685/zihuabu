"use client"

import { Languages } from "lucide-react"
import { useTransition } from "react"
import { toast } from "sonner"

import { DropdownMenuGroup, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem } from "@/components/ui/dropdown-menu"
import { useLocale, useTranslations } from "@/lib/i18n/client"
import { isLocale } from "@/lib/i18n/locale"
import { setLanguage } from "@/lib/i18n/preference"

function useLanguageChange() {
  const locale = useLocale()
  const t = useTranslations()
  const [pending, startTransition] = useTransition()

  function change(next: string) {
    if (!isLocale(next) || next === locale || pending) return
    startTransition(async () => {
      try {
        await setLanguage(next)
      } catch {
        toast.error(t("Could not change language. Try again."))
      }
    })
  }

  return { locale, t, pending, change }
}

export function LanguageSwitcher() {
  const { locale, t, pending, change } = useLanguageChange()

  return (
    <label className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-input px-2 text-sm text-foreground">
      <Languages className="size-4 shrink-0" aria-hidden />
      <select
        aria-label={t("Language")}
        className="min-w-0 bg-background py-0.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        value={locale}
        disabled={pending}
        onChange={(event) => change(event.target.value)}
      >
        <option value="zh-CN" lang="zh-CN">简体中文</option>
        <option value="en" lang={locale}>{t("English")}</option>
      </select>
    </label>
  )
}

export function LanguageMenu() {
  const { locale, t, pending, change } = useLanguageChange()

  return (
    <DropdownMenuGroup>
      <DropdownMenuLabel>{t("Language")}</DropdownMenuLabel>
      <DropdownMenuRadioGroup value={locale} onValueChange={change} aria-label={t("Language")}>
        <DropdownMenuRadioItem value="zh-CN" disabled={pending} lang="zh-CN">简体中文</DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="en" disabled={pending} lang={locale}>{t("English")}</DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
    </DropdownMenuGroup>
  )
}
