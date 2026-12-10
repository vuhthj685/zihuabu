export const LOCALES = ["en", "zh-CN"] as const
export type Locale = (typeof LOCALES)[number]
export const LOCALE_COOKIE = "subcanvas-language"

export function isLocale(value: unknown): value is Locale {
  return value === "en" || value === "zh-CN"
}

// The language switch takes precedence over the browser's preferences.
export function selectLocale(preference: string | undefined, acceptLanguage: string | null): Locale {
  if (isLocale(preference)) return preference

  const languages = (acceptLanguage ?? "")
    .split(",")
    .map((entry) => {
      const [tag, ...parameters] = entry.trim().toLowerCase().split(";")
      const quality = parameters.find((parameter) => parameter.trim().startsWith("q="))
      return { language: tag.split("-")[0], weight: quality ? Number(quality.trim().slice(2)) : 1 }
    })
    .filter(({ weight }) => weight > 0)
    .sort((a, b) => b.weight - a.weight)

  for (const { language } of languages) {
    if (language === "zh") return "zh-CN"
    if (language === "en") return "en"
  }
  return "en"
}
