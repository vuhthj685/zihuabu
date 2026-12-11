import { describe, expect, it } from "vitest"

import { COLORS } from "@/lib/whiteboard/colors"
import { EMOJI_CATEGORIES } from "@/lib/whiteboard/emoji"
import { ICON_CATEGORIES } from "@/lib/whiteboard/icons"
import { SHAPE_LABELS } from "@/lib/whiteboard/shapes"

import { selectLocale } from "./locale"
import { translate } from "./messages"
import chinese from "./zh-CN.json"

describe("interface language", () => {
  it("uses the saved choice before browser preferences", () => {
    expect(selectLocale("en", "zh-CN,zh;q=0.9")).toBe("en")
    expect(selectLocale("zh-CN", "en-US,en;q=0.9")).toBe("zh-CN")
  })

  it("uses supported browser languages in priority order and rejects invalid choices", () => {
    expect(selectLocale(undefined, "en;q=0.5,zh-Hans;q=0.9")).toBe("zh-CN")
    expect(selectLocale("fr", "fr-CA,zh;q=0,en;q=0.2")).toBe("en")
    expect(selectLocale(undefined, null)).toBe("en")
  })

  it("keeps inserted document names and the English fallback intact", () => {
    expect(translate("zh-CN", "Open the whiteboard inside")).toBe("打开子画布")
    expect(translate("zh-CN", "Arrow from {0} to {1}", "My board", "验收")).toBe("从 My board 到 验收 的连线")
    expect(translate("en", "Arrow from {0} to {1}", "My board", "验收")).toBe("Arrow from My board to 验收")
    expect(translate("zh-CN", "Quarterly review")).toBe("Quarterly review")
    expect(translate("zh-CN", "constructor")).toBe("constructor")
  })

  it("keeps all interpolation parameters in the Chinese catalog", () => {
    for (const [english, simplified] of Object.entries(chinese)) {
      expect(simplified.match(/\{\d+\}/g)?.sort(), english).toEqual(english.match(/\{\d+\}/g)?.sort())
    }
  })

  it("localizes the names used for canvas shapes, colors, icons, and emoji", () => {
    const labels = [
      ...Object.values(SHAPE_LABELS),
      ...Object.values(COLORS).map(({ label }) => label),
      ...ICON_CATEGORIES.flatMap(({ label, icons }) => [label, ...icons.map((icon) => icon.label)]),
      ...EMOJI_CATEGORIES.flatMap(({ label, emoji }) => [label, ...emoji.map((choice) => choice.words)]),
    ]
    for (const label of labels) {
      expect(translate("zh-CN", label), label).toMatch(/\p{Script=Han}/u)
      expect(translate("en", label), label).toBe(label)
    }
  })
})
