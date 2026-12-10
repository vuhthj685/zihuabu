"use client"

import { useTranslations } from "@/lib/i18n/client"
import { useRouter } from "next/navigation"
import { useTransition } from "react"
import { toast } from "sonner"

import { useShowRefusal } from "@/components/limit-refusal"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { TableCell } from "@/components/ui/table"
import { ROLE_LABELS, ROLES, type Role } from "@/lib/roles"
import { WORKSPACE_HOME } from "@/lib/home"

import {
  changeRole,
  removeMember,
  resendInvite,
  revokeInvite,
  type ActionResult,
} from "./actions"
import { announceInvite } from "./invite-form"

function useAction() {
  const [pending, startTransition] = useTransition()
  const showRefusal = useShowRefusal()

  function run(action: () => Promise<ActionResult>, onOk?: () => void) {
    startTransition(async () => {
      const result = await action()
      if ("error" in result) showRefusal(result)
      else onOk?.()
    })
  }

  return { pending, run }
}

// `isSelf` is the person's own row, which offers Leave instead of Remove,
// except to the only owner (`canLeave` false): a workspace must keep an
// owner, and the page says what to do instead.
export function MemberActions({
  slug,
  orgId,
  orgName,
  userId,
  name,
  role,
  canManage,
  canGrantOwner,
  isSelf,
  canLeave,
}: {
  slug: string
  orgId: string
  orgName: string
  userId: string
  name: string
  role: Role
  canManage: boolean
  canGrantOwner: boolean
  isSelf: boolean
  canLeave: boolean
}) {
  const translate = useTranslations()

  const router = useRouter()
  const { pending, run } = useAction()

  const options = ROLES.filter((r) => r !== "owner" || canGrantOwner).map((r) => ({
    value: r,
    label: ROLE_LABELS[r],
  }))

  return (
    <>
      <TableCell>
        {canManage ? (
          <Select
            items={options.map((option) => ({ ...option, label: translate(option.label) }))}
            value={role}
            disabled={pending}
            onValueChange={(next) => {
              if (next && next !== role)
                run(() => changeRole(slug, orgId, userId, next))
            }}
          >
            <SelectTrigger size="sm" aria-label={translate("Role")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {translate(option.label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <Badge variant="secondary">{translate(ROLE_LABELS[role])}</Badge>
        )}
      </TableCell>
      <TableCell className="text-right">
        {(isSelf ? canLeave : canManage) && (
          <Dialog>
            <DialogTrigger
              render={
                <Button variant="ghost" size="sm" disabled={pending}>
                  {isSelf ? translate("Leave") : translate("Remove")}
                </Button>
              }
            />
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{isSelf ? translate("Leave {0}?", orgName) : translate("Remove {0} from {1}?", name, orgName)}</DialogTitle>
                <DialogDescription>
                  {isSelf
                    ? translate("You lose access to its projects right away. To come back, an admin has to invite you again.")
                    : translate("They lose access to its projects right away. What they made stays in the workspace. To come back, they need a new invite.")}
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <DialogClose render={<Button variant="outline">{translate("Cancel")}</Button>} />
                <Button
                  variant="destructive"
                  disabled={pending}
                  onClick={() =>
                    run(
                      () => removeMember(slug, orgId, userId),
                      isSelf ? () => router.push(WORKSPACE_HOME) : undefined
                    )
                  }
                >
                  {isSelf ? (pending ? translate("Leaving…") : translate("Leave the workspace")) : pending ? translate("Removing…") : translate("Remove")}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        )}
      </TableCell>
    </>
  )
}

// An open invite offers its link. An expired one offers nothing that leads
// to a dead link: it can be sent again, for 7 more days, or revoked.
export function InviteActions({
  slug,
  inviteId,
  token,
  expired,
}: {
  slug: string
  inviteId: string
  token: string
  expired: boolean
}) {
  const translate = useTranslations()

  const { pending, run } = useAction()
  const [sending, startSending] = useTransition()
  const showRefusal = useShowRefusal()

  // Sending again can meet the editor limit, which is said as everywhere else.
  function sendAgain() {
    startSending(async () => {
      const result = await resendInvite(slug, inviteId)
      if ("error" in result) showRefusal(result)
      else announceInvite(result, translate)
    })
  }

  async function copyLink() {
    await navigator.clipboard.writeText(`${window.location.origin}/invite/${token}`)
    toast.success(translate("Invite link copied."))
  }

  return (
    <TableCell className="text-right">
      {expired ? (
        <Button
          variant="outline"
          size="sm"
          disabled={sending}
          onClick={sendAgain}
        >
          {sending ? translate("Sending…") : translate("Send again")}
        </Button>
      ) : (
        <Button variant="outline" size="sm" onClick={copyLink}>
          {translate("Copy link")}
        </Button>
      )}
      <Button
        variant="ghost"
        size="sm"
        className="ml-1"
        disabled={pending || sending}
        onClick={() => run(() => revokeInvite(slug, inviteId))}
      >
        {translate("Revoke")}
      </Button>
    </TableCell>
  )
}
