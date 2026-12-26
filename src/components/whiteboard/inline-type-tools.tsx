"use client"

import { AlignCenter, AlignLeft, AlignRight, Bold, Italic, Minus, Plus } from "lucide-react"
import type { WbNode } from "@/lib/whiteboard/schema"
import { useTranslations } from "@/lib/i18n/client"

const families = ["sans-serif", "serif", "monospace"] as const
const labels = ["Sans serif", "Serif", "Monospace"]

// Keep the text selection and composition target when the toolbar is pressed.
export function InlineTypeTools({ node, apply }: { node: WbNode; apply: (patch: Partial<WbNode>) => void }) {
  const t = useTranslations()
  const size = node.fontSize ?? (node.kind === "plain" ? 13 : 18)
  const family = families.indexOf(node.fontFamily ?? "sans-serif")
  const align = node.textAlign ?? (node.kind === "plain" ? "center" : "left")
  return <div className="flex max-w-full flex-wrap items-center gap-0.5 text-xs" onMouseDown={e=>e.preventDefault()}>
    <button aria-label={t("Font")} title={t("Cycle font")} style={{fontFamily:families[family],width:"auto",padding:"0 4px"}}
      onClick={()=>apply({fontFamily:families[(family+1)%families.length]})}>{t(labels[family])}</button>
    <button aria-label={t("Decrease font size")} title={t("Decrease font size")} disabled={size<=8}
      onClick={()=>apply({fontSize:Math.max(8,size-2)})}><Minus size={14}/></button>
    <span aria-label={t("Font size")} className="tabular-nums">{size}</span>
    <button aria-label={t("Increase font size")} title={t("Increase font size")} disabled={size>=64}
      onClick={()=>apply({fontSize:Math.min(64,size+2)})}><Plus size={14}/></button>
    {(["bold","italic"] as const).map((key,i)=>{
      const Icon=i?Italic:Bold
      const title=t(i?"Italic":"Bold")
      return <button key={key} aria-label={title} title={title} aria-pressed={node.textStyle===key}
        onClick={()=>apply({textStyle:node.textStyle===key?"normal":key})}><Icon size={15}/></button>
    })}
    {(["left","center","right"] as const).map((key,i)=>{
      const Icon=[AlignLeft,AlignCenter,AlignRight][i]
      const title=t(["Align left","Center text","Align right"][i])
      return <button key={key} aria-label={title} title={title} aria-pressed={align===key}
        onClick={()=>apply({textAlign:key})}><Icon size={15}/></button>
    })}
  </div>
}
