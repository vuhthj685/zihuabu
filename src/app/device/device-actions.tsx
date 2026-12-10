"use client"

import { useState } from "react"

import { Button } from "@/components/ui/button"
import { useTranslations } from "@/lib/i18n/client"

export function DeviceActions({ authorized }: { authorized: boolean }) {
  const t = useTranslations()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const [link, setLink] = useState("")

  async function submit() {
    setBusy(true)
    setMessage("")
    setLink("")
    try {
      const token = window.location.hash.slice(1)
      if (!authorized && !token) {
        setMessage(t("Open an authorization link generated from an authorized device."))
        return
      }
      const response = await fetch("/api/device", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(authorized ? {} : { token }),
      })
      if (response.status === 410) {
        setMessage(t("This link expired or was already used. Generate a new link."))
        return
      }
      if (!response.ok) throw new Error()
      if (!authorized) {
        window.location.replace("/auth/home")
        return
      }
      const { url } = await response.json()
      setLink(url)
    } catch {
      setMessage(t("Device authorization is temporarily unavailable. Try again."))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid gap-3">
      <Button type="button" onClick={submit} disabled={busy}>
        {authorized ? t("Generate device link") : t("Authorize this device")}
      </Button>
      {link && (
        <div className="grid gap-2">
          <input aria-label={t("One-time device link")} className="w-full rounded-md border border-rule p-2 text-sm" value={link} readOnly onFocus={(event) => event.currentTarget.select()} />
          <Button type="button" variant="outline" onClick={async () => {
            try {
              await navigator.clipboard.writeText(link)
              setMessage(t("Link copied. Open it on your other device."))
            } catch {
              setMessage(t("Select and copy the link above."))
            }
          }}>{t("Copy link")}</Button>
        </div>
      )}
      <p aria-live="polite" className="text-sm text-graphite">{message}</p>
    </div>
  )
}
