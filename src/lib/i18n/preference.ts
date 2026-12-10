"use server"

import { cookies } from "next/headers"
import { isLocale, LOCALE_COOKIE, type Locale } from "./locale"

export async function setLanguage(locale: Locale) {
  if (!isLocale(locale)) return
  const cookieStore = await cookies()
  cookieStore.set(LOCALE_COOKIE, locale, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  })
}
