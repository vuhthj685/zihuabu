import type { Locale } from "./locale"
import chinese from "./zh-CN.json"

const catalog: Readonly<Record<string, string>> = chinese
type MessageValue = string | number | bigint | boolean | null | undefined
export type Translator = (message: string, ...values: MessageValue[]) => string

export function hasTranslation(message: string) {
  return Object.hasOwn(catalog, message)
}

// Source text is the English fallback. Interpolation happens after lookup so
// translated sentences can reorder values without modifying the values themselves.
export function translate(locale: Locale, message: string, ...values: MessageValue[]): string {
  const text = locale === "zh-CN" && hasTranslation(message) ? catalog[message] : message
  return values.length ? text.replace(/\{(\d+)\}/g, (token, index: string) =>
    Number(index) < values.length ? String(values[Number(index)]) : token
  ) : text
}

export function translator(locale: Locale): Translator {
  return (message, ...values) => translate(locale, message, ...values)
}
