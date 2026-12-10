"use client"

import type { Translator } from "@/lib/i18n/messages"
import { useTranslations } from "@/lib/i18n/client"
import { useState, useTransition } from "react"
import { toast } from "sonner"

import { useShowRefusal } from "@/components/limit-refusal"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { ROLE_LABELS, type Role } from "@/lib/roles"

import { createInvite, type InviteResult } from "./actions"

// create_invite in the database lets each person email this many a day.
const INVITE_EMAILS_A_DAY = 50

const INVITE_ROLES = (["viewer", "editor", "admin"] as const).map((r) => ({
  value: r,
  label: ROLE_LABELS[r],
}))

// Says what became of an invite, and of its email. When the email did not
// go, the invite is there all the same, and its row has the link to copy.
export function announceInvite(result: InviteResult, translate: Translator) {
  if ("error" in result) return void toast.error(translate(result.error))
  const { email, renewed, delivery } = result
  const made = translate(renewed ? "renewed for 7 days" : "created")
  if (delivery === "sent")
    toast.success(renewed ? translate("Invite sent again to {0}, for 7 more days.", email) : translate("Invite emailed to {0}.", email))
  else if (delivery === "off") toast.success(translate("Invite {0}. Copy its link and send it to {1}.", made, email))
  else if (delivery === "failed")
    toast.warning(translate("Invite {0}, but the email to {1} did not go. Copy its link and send it yourself.", made, email), {
      duration: 10_000,
    })
  else
    toast.warning(
      translate("Invite {0}. You have emailed {1} invites in the last 24 hours, the most allowed, so copy its link and send it yourself.", made, INVITE_EMAILS_A_DAY),
      { duration: 10_000 }
    )
}

export function InviteForm({ slug, orgId }: { slug: string; orgId: string }) {
  const translate = useTranslations()

  const [email, setEmail] = useState("")
  const [role, setRole] = useState<Role>("editor")
  const [pending, startTransition] = useTransition()
  const showRefusal = useShowRefusal()

  function submit(event: React.FormEvent) {
    event.preventDefault()
    startTransition(async () => {
      const result = await createInvite(slug, orgId, email, role)
      if ("error" in result) showRefusal(result)
      else {
        setEmail("")
        announceInvite(result, translate)
      }
    })
  }

  return (
    <form onSubmit={submit} className="flex items-center gap-2">
      <Input
        type="email"
        required
        aria-label={translate("Email")}
        placeholder="teammate@example.com"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <Select
        items={INVITE_ROLES.map((option) => ({ ...option, label: translate(option.label) }))}
        value={role}
        onValueChange={(next) => next && setRole(next)}
      >
        <SelectTrigger aria-label={translate("Role")}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {INVITE_ROLES.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {translate(option.label)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button type="submit" disabled={pending}>
        {pending ? translate("Inviting…") : translate("Invite")}
      </Button>
    </form>
  )
}
