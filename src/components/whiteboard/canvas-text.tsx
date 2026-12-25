"use client"

import { useRef, useState, type ComponentProps } from "react"

export const multilineTextClass = "whitespace-pre-wrap [overflow-wrap:anywhere]"

type Props = Omit<ComponentProps<"textarea">, "value" | "onChange" | "onCompositionStart" | "onCompositionEnd"> & {
  value: string
  onValue: (value: string) => void
}

// Keep marked text in the browser until the input method commits it. Sending
// every intermediate syllable through the board store can cancel composition.
export function CanvasText({ value, onValue, onKeyDown, ...props }: Props) {
  const composing = useRef(false)
  const [draft, setDraft] = useState<string | null>(null)

  return (
    <textarea
      {...props}
      value={draft ?? value}
      onCompositionStart={(event) => {
        composing.current = true
        setDraft(event.currentTarget.value)
      }}
      onChange={(event) => {
        const next = event.currentTarget.value
        if (composing.current || (event.nativeEvent as InputEvent).isComposing) setDraft(next)
        else onValue(next)
      }}
      onCompositionEnd={(event) => {
        composing.current = false
        onValue(event.currentTarget.value)
        setDraft(null)
      }}
      onKeyDown={(event) => {
        if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return
        onKeyDown?.(event)
      }}
    />
  )
}
