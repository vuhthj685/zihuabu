import { translate } from "@/lib/i18n/messages"
import type { Locale } from "@/lib/i18n/locale"

export const localeKey = "zihuabu-browser-language"
export const chosenLocale = (): Locale => {
  try { return localStorage.getItem(localeKey) === "en" ? "en" : "zh-CN" }
  catch { return "zh-CN" }
}

export function translateBrowser(message: string) {
  return translate(chosenLocale(), message)
}
