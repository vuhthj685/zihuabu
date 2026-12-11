"use client"

import { FileArchive, Loader2 } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { useTranslations } from "@/lib/i18n/client"

export function RestoreProject({ org }: { org: { id: string; slug: string } }) {
  const translate = useTranslations()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [pending, setPending] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState("")

  async function restore(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!file || pending) return
    setPending(true)
    setError("")
    setProgress(null)
    try {
      const [{ openPortableProject }, { restoreProject }] = await Promise.all([
        import("@/lib/import/portable-project"), import("@/lib/import/restore-project"),
      ])
      const archive = await openPortableProject(file)
      const href = await restoreProject(archive, org, (done, total) => setProgress({ done, total }))
      setOpen(false)
      router.push(href)
      router.refresh()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The project could not be restored.")
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => {
      if (pending) return
      setOpen(next)
      if (!next) { setFile(null); setError(""); setProgress(null) }
    }}>
      <DialogTrigger render={<Button variant="outline"><FileArchive />{translate("Restore project ZIP")}</Button>} />
      <DialogContent showCloseButton={!pending}>
        <form onSubmit={(event) => void restore(event)} className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{translate("Restore project ZIP")}</DialogTitle>
            <DialogDescription>{translate("Choose a project ZIP to restore its editable whiteboards, nested pages and files into a new private project.")}</DialogDescription>
          </DialogHeader>
          <Input type="file" accept=".zip,application/zip" required disabled={pending}
            aria-label={translate("Project ZIP")}
            onChange={(event) => { setFile(event.currentTarget.files?.[0] ?? null); setError("") }} />
          {error && <p role="alert" className="text-sm text-destructive">{translate(error)}</p>}
          <DialogFooter>
            {pending && <p role="status" className="mr-auto text-sm text-graphite">
              {progress ? translate("Restoring items ({0}/{1})", progress.done, progress.total) : translate("Checking the project ZIP…")}
            </p>}
            <Button type="submit" disabled={pending || !file}>
              {pending && <Loader2 className="animate-spin" />}{translate("Create restored project")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
