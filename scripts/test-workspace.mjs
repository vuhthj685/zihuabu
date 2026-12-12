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
  await expect.poll(zoom).toBeCloseTo(base * 1.08, 4)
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
  await page.mouse.down()
  await page.mouse.move(650, 610, { steps: 8 })
  await page.mouse.up()
  await input.fill("补充资料")
  await input.press("Enter")
  await expect(node("补充资料")).toBeVisible()
  await page.mouse.move(680, 310)
  await page.mouse.down()
  await expect(ring).toBeVisible()
  await page.mouse.move(702, 390, { steps: 6 })
  await page.mouse.up()
  await expect(button("画笔")).toHaveAttribute("aria-pressed", "true")
  await page.keyboard.press("Escape")
  console.log("PASS: bounded zoom, selection, two-way rename, click and hold tool ring")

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
  assert.equal(await page.evaluate(() => Object.keys(sessionStorage).some(key => key.startsWith("zihuabu:pending:"))), false)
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
  await click("移到回收站", other)
  await expect(other.locator("[data-sonner-toast]")).toContainText("回收站")
  await expect(other.locator("[data-sonner-toast]")).toHaveCount(0, { timeout: 4700 })
  await other.close()
  await page.close()
  console.log("PASS: kanban drag, five views, ZIP restore in separate browser profile and trash timeout")
}
