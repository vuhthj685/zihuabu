"use client"

import { createContext, useContext, type ReactNode } from "react"

import type { Locale } from "./locale"
import { translator } from "./messages"

const LanguageContext = createContext<Locale>("en")
const translators = { en: translator("en"), "zh-CN": translator("zh-CN") }

export function LanguageProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <LanguageContext.Provider value={locale}>{children}</LanguageContext.Provider>
}

export function useLocale() {
  return useContext(LanguageContext)
}

export function LocalizedText({ message }: { message: string }) {
  return useTranslations()(message)
}

export function useTranslations() {
  return translators[useLocale()]
}
