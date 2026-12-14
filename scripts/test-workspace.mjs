import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { expect } from "@playwright/test"

export async function testWorkspace(browser, url, errors) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
  page.on("pageerror", (e) => errors.push(e.message))
  page.setDefaultTimeout(7500)
  const button = (name, scope = page) => scope.getByRole("button", { name, exact: true })
  const click = (name, scope) => button(name, scope).click()
  const field = (name, scope = page) => scope.getByLabel(name, { exact: true })
  const node = (name, scope = page) => scope.locator(".react-flow__node").filter({ hasText: name })
  const dir = (scope = page) => scope.getByRole("navigation", { name: "目录" })
  const tools = page.locator("[data-selection-tools]")
  const fit = async () => {
    await click("适应窗口")
    await page.waitForTimeout(500)
  }
  await page.goto(url)
  await click("试用示例")
  await node("制作报价").waitFor()
  await fit()
  const pane = page.locator(".react-flow__pane")
  const zoom = () =>
    page
      .locator(".react-flow__viewport")
      .first()
      .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a)
  const base = await zoom()
  const wheel = (deltaY) =>
    pane.dispatchEvent("wheel", { bubbles: true, cancelable: true, ctrlKey: true, deltaY, clientX: 650, clientY: 300 })
  await wheel(-1200)
  await expect.poll(zoom).toBeCloseTo(base * 1.15, 4)
  await wheel(1200)
  await expect.poll(zoom).toBeCloseTo(base, 4)
  if (process.env.STRESS) {
    const delta = await pane.evaluate(async (pane) => {
      const sample = () => new DOMMatrix(getComputedStyle(document.querySelector(".react-flow__viewport")).transform).a
      const frame = () => new Promise((r) => requestAnimationFrame(r))
      let max = 1
      for (let i = 0; i < 100; i++) {
        const before = sample()
        pane.dispatchEvent(
          new WheelEvent("wheel", {
            bubbles: true,
            cancelable: true,
            ctrlKey: true,
            deltaY: i % 2 ? 100 : -100,
            clientX: 710,
            clientY: 280,
          })
        )
        await frame()
        const after = sample()
        max = Math.max(max, after / before, before / after)
      }
      return max
    })
    assert.ok(delta < 1.081)
    await expect.poll(zoom).toBeCloseTo(base, 3)
    console.log("PASS: 100 wheel changes, max per frame", delta)
  }
  for (let i = 0; i < (process.env.STRESS ? 100 : 4); i++) {
    await node(i % 2 ? "制作报价" : "收到询价").click()
    await expect(page.locator("[data-object-settings]")).toHaveCount(0)
    if (i % 10 === 1) {
      await click("属性设置", tools)
      await expect(page.locator("#node-notes")).toHaveCount(1)
      await click("关闭面板")
    }
  }
  await dir().getByText("报价流程", { exact: true }).dblclick()
  await field("修改名称").fill("客户报价")
  await field("修改名称").press("Enter")
  await expect(node("客户报价")).toBeVisible()
  await page.reload()
  await expect(node("客户报价")).toBeVisible()
  await node("客户报价").getByText("客户报价", { exact: true }).dblclick()
  const input = page.locator(".react-flow__node textarea")
  await input.fill("订单报价")
  await input.press("Enter")
  await expect(dir().getByText("订单报价")).toBeVisible()
  await page.mouse.click(680, 310, { button: "right" })
  const ring = page.getByRole("group", { name: "环形工具菜单" })
  await expect(ring).toBeVisible()
  await click("矩形", ring)
  await page.mouse.move(490, 530)
  const ghost = page.locator("[data-tool-preview=rectangle]")
  await expect(ghost).toBeVisible()
  const box = await ghost.boundingBox()
  assert.ok(Math.abs(box.x + box.width / 2 - 490) < 2)
  await page.mouse.move(550, 565)
  await expect.poll(async () => (await ghost.boundingBox()).x - box.x).toBeCloseTo(60, 0)
  await page.keyboard.press("Escape")
  await expect(ghost).toHaveCount(0)
  await page.mouse.click(680, 310, { button: "right" })
  await click("矩形", ring)
  await page.mouse.move(490, 530)
  await page.mouse.down()
  await page.mouse.move(650, 610, { steps: 8 })
  await page.mouse.up()
  await input.fill("内部")
  await input.press("Enter")
  const rect = await node("内部").boundingBox()
  const center = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
  await page.mouse.dblclick(center.x, center.y)
  await page.mouse.click(center.x + 22, center.y)
  await page.keyboard.insertText("审核")
  await expect(input).toHaveValue("内部审核")
  await input.press("Shift+Enter")
  await page.keyboard.insertText("补充资料")
  await expect(input).toHaveValue("内部审核\n补充资料")
  await input.press("Enter")
  await expect(node("补充资料")).toBeVisible()
  await page.mouse.dblclick(center.x + 40, center.y)
  await expect(input).toBeFocused()
  await page.keyboard.insertText("附注")
  await expect(input).toHaveValue("内部审核\n补充资料附注")
  await input.press("Escape")
  await expect(node("附注")).toHaveCount(0)
  await page.mouse.move(680, 310)
  await page.mouse.down()
  await expect(ring).toBeVisible()
  await page.mouse.move(702, 390, { steps: 6 })
  await page.mouse.up()
  await expect(button("画笔")).toHaveAttribute("aria-pressed", "true")
  await page.mouse.move(600, 380)
  await expect(page.locator("[data-tool-preview=pen]")).toBeVisible()
  await page.mouse.down()
  await page.mouse.move(725, 455, { steps: 12 })
  await page.mouse.up()
  const ink = page.locator("[data-ink-node]")
  await expect(ink).toHaveCount(1)
  await click("橡皮擦")
  await page.mouse.move(700, 380)
  await expect(page.locator("[data-tool-preview=eraser]")).toBeVisible()
  await page.mouse.click(700, 390)
  await expect(ink).toHaveCount(1)
  await page.mouse.down()
  await page.mouse.move(627, 465, { steps: 12 })
  await page.mouse.up()
  await expect(ink).toHaveCount(0)
  await page.keyboard.press("Escape")
  console.log("PASS: bounded zoom, selection, two-way rename, click and hold tool ring")

  // A manual bottom-to-right connection must not be rerouted to the left
  // just because its destination is horizontally closer.
  await click("画布")
  await dir().getByText("画布", { exact: true }).first().waitFor()
  await expect(page.locator(".react-flow__node")).toHaveCount(0)
  const percent = field("缩放百分比")
  await percent.click()
  await percent.fill("155")
  await percent.press("Enter")
  await expect.poll(zoom).toBeCloseTo(1.55, 3)
  await percent.dblclick()
  await expect.poll(zoom).toBeCloseTo(1, 3)
  async function boxAt(title, x, y) {
    await page.mouse.click(x, y, { button: "right" })
    await click("矩形", ring)
    await page.mouse.move(x, y)
    await expect(ghost).toBeVisible()
    await page.mouse.click(x, y)
    await input.fill(title)
    await input.press("Enter")
    await expect(node(title)).toBeVisible()
    const pos = await node(title).boundingBox()
    assert.ok(
      Math.abs(pos.x + pos.width / 2 - x) < 2 && Math.abs(pos.y + pos.height / 2 - y) < 2,
      "placed shape must match its preview"
    )
  }
  await boxAt("外部观测", 940, 430)
  await boxAt("其他个体", 490, 284)
  const from = node("外部观测"),
    to = node("其他个体")
  const port = from.locator("[data-handleid=bottom]")
  const centerOf = async (locator) => {
    const b = await locator.boundingBox()
    return [b.x + b.width / 2, b.y + b.height / 2]
  }
  await from.hover()
  await expect(port).toHaveCSS("opacity", "1")
  await expect(port).toHaveCSS("background-color", "rgba(0, 0, 0, 0)")
  const [x, y] = await centerOf(port)
  // The small circular icon has a larger square target, including its corners.
  for (const dx of [-11, 11]) {
    await page.mouse.move(x + dx, y + 24, { steps: 8 })
    assert.ok(await port.evaluate((el) => el.matches(":hover")))
  }
  await page.mouse.move(x, y + 13, { steps: 8 })
  await page.mouse.down()
  await page.mouse.move(...(await centerOf(to.locator("[data-handleid=right]"))), { steps: 18 })
  await page.mouse.up()
  const edge = page.locator(".react-flow__edge-path").first()
  await edge.waitFor()
  await expect(port).toHaveCSS("opacity", "0")
  const pointAt = (frac) =>
    edge.evaluate((el, frac) => {
      const pt = el.getPointAtLength(el.getTotalLength() * frac).matrixTransform(el.getScreenCTM())
      return [pt.x, pt.y]
    }, frac)
  const offset = async () => {
    await edge.waitFor()
    const [a, b] = await pointAt(0),
      [cx, cy] = await centerOf(port)
    return Math.hypot(a - cx, b - cy)
  }
  await expect.poll(offset).toBeLessThan(8)
  // The destination is above and to the left. The returning curve must
  // clear the bottom-left corner instead of cutting through the source.
  const sourceBox = await from.boundingBox()
  for (let i = 1; i <= 30; i++) {
    const [px, py] = await pointAt(i / 100)
    if (px >= sourceBox.x) assert.ok(py >= sourceBox.y + sourceBox.height, "curve crossed the source")
  }
  await page.mouse.click(...(await pointAt(0.4)))
  const popup = tools.locator("[data-selection-popup]")
  const checkPopup = async (trigger) => {
    await expect(popup).toBeVisible()
    const hit = await button(trigger, tools).boundingBox()
    const rect = await popup.boundingBox()
    assert.ok(rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= 1440 && rect.y + rect.height <= 900)
    const dx = Math.max(0, rect.x - hit.x - hit.width, hit.x - rect.x - rect.width)
    const dy = Math.max(0, rect.y - hit.y - hit.height, hit.y - rect.y - rect.height)
    assert.ok(Math.hypot(dx, dy) < 110, trigger + " popup must stay near the trigger")
    for (let i = 0; i <= 20; i++) {
      const [px, py] = await pointAt(i / 20)
      assert.ok(
        px < rect.x || px > rect.x + rect.width || py < rect.y || py > rect.y + rect.height,
        trigger + " obscures selected line"
      )
    }
  }
  await click("起点样式", tools)
  await checkPopup("起点样式")
  await click("实心圆点", popup)
  await click("终点样式", tools)
  await checkPopup("终点样式")
  await click("开放箭头", popup)
  await click("交换起点和终点", tools)
  await click("起点样式", tools)
  await expect(button("开放箭头", popup)).toHaveAttribute("aria-pressed", "true")
  await page.keyboard.press("Escape")
  await click("交换起点和终点", tools)
  await click("更多操作", tools)
  await expect(button("双向箭头", popup)).toHaveAttribute("aria-pressed", "true")
  await click("双向箭头", popup)
  await click("连线样式", tools)
  await checkPopup("连线样式")
  await click("双线", popup)
  await expect(button("双线", popup)).toHaveAttribute("aria-pressed", "true")
  await page.keyboard.press("Escape")
  await click("连线说明", tools)
  await field("连线说明", popup).fill("观察结果")
  await field("连线说明", popup).press("Enter")
  await expect(page.getByText("观察结果", { exact: true })).toBeVisible()
  await to.click()
  for (const name of ["切换颜色", "切换形状", "彩色标签", "更多操作"]) {
    await click(name, tools)
    await checkPopup(name)
    await page.keyboard.press("Escape")
    await expect(popup).toHaveCount(0)
  }
  await page.mouse.click(1200, 400)
  await page.mouse.move(...(await centerOf(from)))
  await page.mouse.down()
  await page.mouse.move(x + 70, y - 76, { steps: 8 })
  await page.mouse.up()
  await expect.poll(offset).toBeLessThan(8)
  await expect(page.getByText("已保存", { exact: true })).toBeVisible()
  await page.reload()
  await expect.poll(offset).toBeLessThan(8)
  await expect(page.locator(".react-flow__edge mask")).toHaveCount(1)
  await expect(page.locator(".react-flow__edge [marker-start][marker-end]")).toHaveCount(1)
  await click("命令面板")
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^更多导出格式/ })
    .click()
  const downloadSvg = page.waitForEvent("download")
  await click("下载")
  const svg = await readFile(await (await downloadSvg).path(), "utf8")
  assert.ok(svg.includes("url(#rail") && svg.includes("M0 0A4") && svg.includes("M-8 -5L0 0L-8 5"))
  await page.keyboard.press("Escape")
  console.log("PASS: placement, zoom entry, bottom port, double line and custom endpoints after move, reload and SVG")

  await click("思维导图")
  await input.fill("生产计划")
  await input.press("Tab")
  await input.fill("核价")
  await input.press("Tab")
  await input.fill("材料")
  await input.press("Enter")
  await fit()
  const root = await node("生产计划").boundingBox()
  const leaf = await node("材料").boundingBox()
  await page.mouse.move(root.x + 16, root.y + 24)
  await page.mouse.down()
  await page.mouse.move(root.x + 44, root.y + 92, { steps: 12 })
  await page.mouse.up()
  await expect.poll(async () => (await node("材料").boundingBox()).y - leaf.y).toBeGreaterThan(40)
  const delta = (await node("生产计划").boundingBox()).y - root.y
  expect(Math.abs((await node("材料").boundingBox()).y - leaf.y - delta)).toBeLessThan(2)
  await node("核价").click()
  await click("展开或折叠分支", tools)
  await expect(node("材料")).toBeHidden()
  await click("展开或折叠分支", tools)
  await expect(node("材料")).toBeVisible()
  await click("更多操作", tools)
  await click("仅隐藏当前主题")
  await expect(node("核价")).toBeHidden()
  await expect(node("材料")).toBeVisible()
  await node("生产计划").click()
  await click("更多操作", tools)
  await click("显示隐藏主题")
  await expect(node("核价")).toBeVisible()
  await page.mouse.dblclick(560, 290)
  const insert = page.getByRole("dialog", { name: "插入内容" })
  await click("任务", insert)
  await field("任务详情").fill("需要打样")
  await page.locator(".block-body input[type=checkbox]").check()
  await click("插入内容")
  await click("普通表格", insert)
  await field("第 1 行第 1 列").fill("规格")
  await page.reload()
  await expect(field("第 1 行第 1 列")).toHaveValue("规格")
  await expect(field("任务详情")).toHaveValue("需要打样")
  await expect(page.getByText("已保存", { exact: true })).toBeVisible()
  // Force a failed write in this disposable tab only. A reload discards the
  // injected fault, so recovery must persist the last edit and clear its copy.
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === "states") {
        this.transaction.abort()
        return
      }
      return put.apply(this, args)
    }
  })
  await field("第 1 行第 1 列").fill("复核尺寸")
  await expect(button("重新保存")).toBeVisible()
  await page.reload()
  await expect(field("第 1 行第 1 列")).toHaveValue("复核尺寸")
  await expect(page.getByText("已保存", { exact: true })).toBeVisible()
  assert.equal(await page.evaluate(() => Object.keys(sessionStorage).some((key) => key.startsWith("zihuabu:pending:"))), false)
  console.log("PASS: native topics, folding, hide-only, restore, task, table and recovery after failed write")

  await click("多维表格")
  const body = page.locator(".block-body")
  await click("＋添加记录", body)
  await field("记录名称", body).fill("备料")
  await field("负责人", body).fill("设计组")
  await click("完成", body)
  await click("看板", body)
  const card = body.locator("section button").filter({ hasText: "备料" })
  const progress = body.locator("section").filter({ hasText: "进行中" })
  await card.dragTo(progress)
  await expect(progress).toContainText("备料")
  await click("甘特图", body)
  await expect(body).toContainText("备料")
  await click("画册", body)
  await expect(body).toContainText("备料")
  await click("日历", body)
  await expect(body).toContainText("备料")
  await click("多维表格", body)
  await expect(field("状态", body)).toHaveValue("1")
  await expect(page.getByText("已保存", { exact: true })).toBeVisible()
  const download = page.waitForEvent("download")
  await click("导出项目")
  const file = await readFile(await (await download).path())
  const other = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  other.on("pageerror", (e) => errors.push(e.message))
  other.setDefaultTimeout(7500)
  await other.goto(url)
  await other.locator('input[accept*=".zip"]').setInputFiles({ name: "项目.zip", mimeType: "application/zip", buffer: file })
  await dir(other).getByText("多维表格", { exact: true }).click()
  await expect(field("状态", other)).toHaveValue("1")
  await expect(field("负责人", other)).toHaveValue("设计组")
  await dir(other).getByText("思维导图", { exact: true }).click()
  await expect(node("核价", other)).toBeVisible()
  await expect(field("任务详情", other)).toHaveValue("需要打样")
  await expect(field("第 1 行第 1 列", other)).toHaveValue("复核尺寸")
  await click("订单报价的操作", other)
  await other.getByRole("menuitem", { name: "移到回收站" }).click()
  await other.locator("[data-sonner-toast]").hover()
  await expect(other.locator("[data-sonner-toast]")).toContainText("回收站")
  await expect(other.locator("[data-sonner-toast]")).toHaveCount(0, { timeout: 4700 })
  await other.close()
  await page.close()
  console.log("PASS: kanban drag, five views, ZIP restore in separate browser profile and trash timeout")
}
