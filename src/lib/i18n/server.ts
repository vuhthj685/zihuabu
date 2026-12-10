import "server-only"

import { cookies, headers } from "next/headers"
import { cache } from "react"

import { LOCALE_COOKIE, selectLocale } from "./locale"
import { translator } from "./messages"

export const getLocale = cache(async () => {
  const [cookieStore, requestHeaders] = await Promise.all([cookies(), headers()])
  return selectLocale(cookieStore.get(LOCALE_COOKIE)?.value, requestHeaders.get("accept-language"))
})

export const getTranslations = cache(async () => translator(await getLocale()))
