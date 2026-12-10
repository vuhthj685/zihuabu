import "server-only"

import { cookies, headers } from "next/headers"
import { cache } from "react"

import { personalEdition } from "@/lib/edition"

import { isLocale, LOCALE_COOKIE, selectLocale } from "./locale"
import { translator } from "./messages"

export const getLocale = cache(async () => {
  const [cookieStore, requestHeaders] = await Promise.all([cookies(), headers()])
  const saved = cookieStore.get(LOCALE_COOKIE)?.value
  if (personalEdition) return isLocale(saved) ? saved : "zh-CN"
  return selectLocale(saved, requestHeaders.get("accept-language"))
})

export const getTranslations = cache(async () => translator(await getLocale()))
