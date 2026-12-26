import { readFile } from "node:fs/promises"
import { expect } from "@playwright/test"

export async function testCanvasText(browser, url, errors) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
  page.on("pageerror", (error) => errors.push(error.message))
  try {
    const button = (name, scope = page) => scope.getByRole("button", { name, exact: true })
    const click = (name, scope) => button(name, scope).click()
    const node = page.locator(".react-flow__node")
    const tools = page.locator("[data-selection-tools]")
    const popup = page.locator("[data-selection-popup]")
    const menu = page.getByRole("dialog", { name: "插入内容" })
    const directory = page.getByRole("navigation", { name: "目录" })
    const sidebar = page.locator("aside").filter({ has: directory })
    const saved = page.getByText("已保存到本机", { exact: true })
    const field = (name, scope = page) => scope.getByRole("textbox", { name, exact: true })
    const content = "正面图\n请核对外框尺寸\n背板用银色\n等待确认\n附件见下"

    async function board() {
      await click("新建", sidebar)
      await page.getByRole("menuitem", { name: "空白画布", exact: true }).click()
      await expect(node).toHaveCount(0)
      await expect(page.locator(".react-flow__pane")).toBeVisible()
    }
    async function insert(name) {
      await click("插入内容")
      await expect(menu).toBeVisible()
      await menu.getByRole("textbox").fill(name)
      await click(name, menu)
      await expect(node).toHaveCount(1)
    }
    async function downloadSvg() {
      await click("快捷操作")
      await page.getByRole("dialog").getByRole("button", { name: /^更多导出格式/ }).click()
      const download = page.waitForEvent("download")
      await click("下载")
      const filename = await (await download).path()
      const svg = await readFile(filename, "utf8")
      await page.keyboard.press("Escape")
      return svg
    }

    await page.goto(url)
    await click("试用示例")
    await expect(directory.getByText("订单处理流程", { exact: true })).toBeVisible()
    await board()
    await insert("高亮块")
    const highlight = field("高亮块")
    await highlight.click()
    if (browser.browserType().name() === "chromium") {
      const session = await page.context().newCDPSession(page)
      try {
        // Blink starts and updates the composition as an input method does.
        for (const text of ["z", "zh", "zheng", "zhengmian"]) {
          await session.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length })
        }
        await session.send("Input.insertText", { text: "正面图" })
      } finally {
        await session.detach()
      }
    } else await page.keyboard.insertText("正面图")
    await expect(highlight).toHaveValue("正面图")
    await highlight.press("Enter")
    await page.keyboard.insertText("请核对外框尺寸")
    await expect(saved).toBeVisible()
    await page.reload()
    await expect(highlight).toHaveValue("正面图\n请核对外框尺寸")
    for (const shape of ["六边形", "菱形", "椭圆", "云端"]) {
      await node.locator("[data-name]").click()
      await click("切换形状", tools)
      await click(shape, popup)
      await expect.poll(() => highlight.evaluate(editor => {
        const path = editor.closest(".react-flow__node").querySelector("path[data-shape]")
        const rect = editor.getBoundingClientRect()
        const fromScreen = path.getScreenCTM().inverse()
        return [rect.left + 1, rect.right - 1].every(x =>
          [rect.top + 1, rect.bottom - 1].every(y => path.isPointInFill(new DOMPoint(x, y).matrixTransform(fromScreen)))
        )
      })).toBe(true)
      await expect(highlight).toHaveValue("正面图\n请核对外框尺寸")
    }

    await board()
    await insert("节点")
    const title = node.getByRole("textbox")
    await title.fill("正面图")
    for (const line of content.split("\n").slice(1)) {
      await title.press("Enter")
      await page.keyboard.insertText(line)
    }
    await expect(title).toHaveValue(content)
    await title.press("Control+Enter")
    const label = node.locator("[data-name]")
    await expect(label).toHaveText(content)
    await expect.poll(() => label.evaluate(e => e.getBoundingClientRect().bottom <= e.closest(".react-flow__node").getBoundingClientRect().bottom - 2)).toBe(true)
    await click("属性设置", tools)
    await expect(page.locator("#wb-title")).toHaveValue(content)
    const svg = await downloadSvg()
    for (const line of content.split("\n")) expect(svg).toContain(line)

    await board()
    await insert("普通表格")
    const first = field("第 1 行第 1 列")
    await first.fill("外框宽度")
    await first.press("Shift+Enter")
    await page.keyboard.insertText("200 毫米")
    await first.press("Enter")
    await expect(field("第 2 行第 1 列")).toBeFocused()
    await expect(saved).toBeVisible()
    await page.reload()
    await expect(first).toHaveValue("外框宽度\n200 毫米")

    await click("搜索")
    const search=page.getByRole("dialog")
    for(const phrase of ["请核对外框尺寸","外框宽度"]){
      await search.getByRole("searchbox").fill(phrase)
      await expect(search.getByRole("listitem").filter({hasText:phrase}).first()).toBeVisible()
    }
    await page.keyboard.press("Escape")
    await board()
    await insert("多维表格")
    page.once("dialog", dialog => dialog.accept("规格说明"))
    await page.getByRole("button", { name: /添加字段/ }).click()
    await page.getByRole("button", { name: /添加记录/ }).click()
    await field("规格说明").fill("银色背板\n透光外框")
    await click("完成", node)
    await click("看板", node)
    await expect(node.getByText("银色背板 透光外框")).toBeVisible()
    await node.getByText("新记录", { exact: true }).click()
    await expect(field("规格说明")).toHaveValue("银色背板\n透光外框")
    console.log("PASS: composition, multiline labels, shape containment, cell editing, records and SVG")
  } finally {
    await page.close()
  }
}
