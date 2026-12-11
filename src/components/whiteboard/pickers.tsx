"use client"

import { useTranslations } from "@/lib/i18n/client"
import type { Translator } from "@/lib/i18n/messages"
import { ChevronDown, X } from "lucide-react"
import { useId, useMemo, useState } from "react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { EMOJI_CATEGORIES } from "@/lib/whiteboard/emoji"
import { ICON_CATEGORIES, iconLabel, iconNode } from "@/lib/whiteboard/icons"
import { singleEmoji } from "@/lib/whiteboard/schema"
import { NODE_SHAPES, SHAPE_LABELS, shapeGeometry, type NodeShape } from "@/lib/whiteboard/shapes"
import { cn } from "@/lib/utils"

import { WhiteboardIcon } from "./icon"

// The pickers of the object panel: a node's shape, and the icon and emoji a
// node or an edge wears. The icon and emoji grids are also how a project or a
// document gets the icon in front of its name (components/item-icon-picker).

const SWATCH = { x: 1, y: 1, width: 30, height: 20 }

export function ShapeField({ value, onChange }: { value: NodeShape; onChange: (shape: NodeShape) => void }) {
  const translate = useTranslations()

  return (
    <div className="flex flex-col gap-1.5">
      <Label className="text-xs text-graphite">
        {translate("Shape") + " "}<span className="text-ink">{translate(SHAPE_LABELS[value])}</span>
      </Label>
      <div role="radiogroup" aria-label={translate("Shape")} className="flex flex-wrap gap-1.5">
        {NODE_SHAPES.map((shape) => {
          const geometry = shapeGeometry(shape, SWATCH)
          return (
            <button
              key={shape}
              type="button"
              role="radio"
              aria-checked={value === shape}
              aria-label={translate(SHAPE_LABELS[shape])}
              title={translate(SHAPE_LABELS[shape])}
              onClick={() => onChange(shape)}
              className={cn(
                "flex h-8 w-10 items-center justify-center rounded-md border border-rule text-graphite outline-none transition-colors hover:border-cobalt hover:text-cobalt focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                value === shape && "border-cobalt bg-accent text-ink"
              )}
            >
              <svg aria-hidden width={32} height={22} fill="none" stroke="currentColor" strokeLinejoin="round">
                <path d={geometry.outline} />
                {geometry.detail && <path d={geometry.detail} />}
              </svg>
            </button>
          )
        })}
      </div>
    </div>
  )
}

const matches = (query: string, ...haystack: string[]) => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const text = haystack.join(" ").toLowerCase()
  return words.every((word) => text.includes(word))
}

const CELL =
  "flex size-8 items-center justify-center rounded-md outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-accent aria-pressed:ring-1 aria-pressed:ring-cobalt"

// The closed state of a picker: what is chosen, a way to open the list, and
// a way to take the choice off again.
function PickerRow({
  label,
  chosen,
  preview,
  open,
  panelId,
  onToggle,
  onRemove,
}: {
  label: string
  chosen: string | null
  preview: React.ReactNode
  open: boolean
  panelId: string
  onToggle: () => void
  onRemove: () => void
}) {
  const translate = useTranslations()

  return (
    <div className="flex items-center gap-1.5">
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={onToggle}
        className="min-w-0 flex-1 justify-start gap-2 font-normal"
      >
        <span className="flex size-4 shrink-0 items-center justify-center text-ink">{preview}</span>
        <span className={cn("min-w-0 flex-1 truncate text-left", !chosen && "text-graphite")}>
          {chosen ?? translate("Choose {0}", translate(label.toLowerCase()))}
        </span>
        <ChevronDown aria-hidden className={cn("text-graphite transition-transform", open && "rotate-180")} />
      </Button>
      {chosen && (
        <Button type="button" variant="ghost" size="icon-sm" aria-label={translate("Remove {0}", translate(label.toLowerCase()))} onClick={onRemove}>
          <X />
        </Button>
      )}
    </div>
  )
}

// The icons to choose from, searchable, in their groups. Shared by a box's
// panel (IconField) and the icon of a project or a document (item-icon-picker).
export function IconGrid({
  value,
  onPick,
  color,
}: {
  value: string | null
  onPick: (icon: string) => void
  // The color the icons are drawn in, when one is being chosen with them.
  color?: string
}) {
  const translate = useTranslations()

  const [query, setQuery] = useState("")
  const categories = useMemo(
    () =>
      ICON_CATEGORIES.map((category) => ({
        ...category,
        icons: category.icons.filter((choice) => matches(query, choice.name, choice.label, choice.keywords, translate(choice.label))),
      })).filter((category) => category.icons.length),
    [query, translate]
  )
  return (
    <>
      <Input
        type="search"
        aria-label={translate("Search icons")}
        placeholder={translate("Search icons")}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className="flex max-h-56 flex-col gap-2 overflow-y-auto p-0.5">
        {categories.map((category) => (
          <div key={translate(category.label)} role="group" aria-label={translate(category.label)} className="flex flex-col gap-1">
            <span className="text-[11px] text-graphite">{translate(category.label)}</span>
            <div className="flex flex-wrap gap-0.5">
              {category.icons.map((choice) => (
                <button
                  key={choice.name}
                  type="button"
                  aria-label={translate(choice.label)}
                  aria-pressed={value === choice.name}
                  title={translate(choice.label)}
                  onClick={() => onPick(choice.name)}
                  className={cn(CELL, "text-ink")}
                  style={color ? { color } : undefined}
                >
                  <WhiteboardIcon name={choice.name} className="size-4" />
                </button>
              ))}
            </div>
          </div>
        ))}
        {!categories.length && <p className="px-1 py-2 text-xs text-graphite">{translate("No icon matches that.")}</p>}
      </div>
    </>
  )
}

// The emoji to choose from, searchable, and a field for any other one.
export function EmojiGrid({ value, onPick }: { value: string | null; onPick: (emoji: string) => void }) {
  const translate = useTranslations()

  const [query, setQuery] = useState("")
  const [typed, setTyped] = useState("")
  const typedId = useId()
  const categories = useMemo(
    () =>
      EMOJI_CATEGORIES.map((category) => ({
        ...category,
        emoji: category.emoji.filter((choice) => matches(query, choice.words, translate(choice.words))),
      })).filter((category) => category.emoji.length),
    [query, translate]
  )
  const rejected = typed.trim() !== "" && !singleEmoji(typed)
  return (
    <>
      <Input
        type="search"
        aria-label={translate("Search emoji")}
        placeholder={translate("Search emoji")}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className="flex max-h-56 flex-col gap-2 overflow-y-auto p-0.5">
        {categories.map((category) => (
          <div key={translate(category.label)} role="group" aria-label={translate(category.label)} className="flex flex-col gap-1">
            <span className="text-[11px] text-graphite">{translate(category.label)}</span>
            <div className="flex flex-wrap gap-0.5">
              {category.emoji.map((choice) => (
                <button
                  key={choice.emoji}
                  type="button"
                  aria-label={translate(choice.words)}
                  aria-pressed={value === choice.emoji}
                  title={translate(choice.words)}
                  onClick={() => onPick(choice.emoji)}
                  className={cn(CELL, "text-base leading-none")}
                >
                  {choice.emoji}
                </button>
              ))}
            </div>
          </div>
        ))}
        {!categories.length && <p className="px-1 py-2 text-xs text-graphite">{translate("No emoji matches that.")}</p>}
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={typedId} className="text-[11px] text-graphite">
          {translate("Or type or paste any emoji")}
        </Label>
        <Input
          id={typedId}
          value={typed}
          aria-invalid={rejected}
          aria-describedby={rejected ? `${typedId}-error` : undefined}
          placeholder={translate("One emoji")}
          onChange={(event) => {
            setTyped(event.target.value)
            const emoji = singleEmoji(event.target.value)
            if (emoji) onPick(emoji)
          }}
        />
        {rejected && (
          <p id={`${typedId}-error`} role="alert" className="text-xs text-destructive">
            {translate("That is not a single emoji.")}
          </p>
        )}
      </div>
    </>
  )
}

// The word an emoji from the list goes by, or a plain one for any other.
export function emojiWord(emoji: string | null, translate: Translator) {
  if (!emoji) return null
  const known = EMOJI_CATEGORIES.flatMap((category) => category.emoji).find((choice) => choice.emoji === emoji)
  if (!known) return translate("Your own emoji")
  const label = translate(known.words)
  return label === known.words ? label.split(" ")[0] : label
}

export function IconField({ value, onChange }: { value: string | null; onChange: (icon: string | null) => void }) {
  const translate = useTranslations()

  const [open, setOpen] = useState(false)
  const panelId = useId()
  // A name this version cannot draw shows as nothing on the canvas, so it
  // reads as nothing here too.
  const name = iconLabel(value)
  const chosen = name && iconNode(value) ? translate(name) : null

  return (
    <div className="flex flex-col gap-1.5">
      <Label className="text-xs text-graphite">{translate("Icon")}</Label>
      <PickerRow
        label={translate("Icon")}
        chosen={chosen}
        preview={<WhiteboardIcon name={value} />}
        open={open}
        panelId={panelId}
        onToggle={() => setOpen(!open)}
        onRemove={() => onChange(null)}
      />
      {open && (
        <div id={panelId} className="flex flex-col gap-2 rounded-lg border border-rule bg-paper p-2">
          <IconGrid value={value} onPick={onChange} />
        </div>
      )}
    </div>
  )
}

export function EmojiField({ value, onChange }: { value: string | null; onChange: (emoji: string | null) => void }) {
  const translate = useTranslations()

  const [open, setOpen] = useState(false)
  const panelId = useId()

  return (
    <div className="flex flex-col gap-1.5">
      <Label className="text-xs text-graphite">{translate("Emoji")}</Label>
      <PickerRow
        label={translate("Emoji")}
        chosen={emojiWord(value, translate)}
        preview={value}
        open={open}
        panelId={panelId}
        onToggle={() => setOpen(!open)}
        onRemove={() => onChange(null)}
      />
      {open && (
        <div id={panelId} className="flex flex-col gap-2 rounded-lg border border-rule bg-paper p-2">
          <EmojiGrid value={value} onPick={onChange} />
        </div>
      )}
    </div>
  )
}
