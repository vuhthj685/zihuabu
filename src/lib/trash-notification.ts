import { toast } from "sonner"

// Sonner pauses its own clock on hover and while the tab is hidden. Trash
// remains recoverable from the directory even after the shortcut expires.
let trashTimer: ReturnType<typeof setTimeout> | undefined
export function notifyTrash(message: string, label: string, undo: () => void) {
  clearTimeout(trashTimer)
  toast(message, { id: "trash", duration: Infinity, action: { label, onClick: undo } })
  trashTimer = setTimeout(() => toast.dismiss("trash"), 3000)
}
