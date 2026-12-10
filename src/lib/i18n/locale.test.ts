import { describe, expect, it } from "vitest"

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
    expect(translate("zh-CN", "Open the whiteboard inside")).toBe("打开子白板")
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
})
