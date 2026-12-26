import {testOutline} from "./test-outline.mjs"
import {testSafety} from "./test-safety.mjs"
import {testCanvasText} from "./test-canvas-text.mjs"
import { testChildOutline } from "./test-child-outline.mjs"
import {testWorkspace} from "./test-workspace.mjs"
import assert from "node:assert/strict"
import { strToU8, zipSync } from "fflate"
import { createServer } from "node:http"
import { readFile } from "node:fs/promises"
import { resolve, sep } from "node:path"
import { chromium, firefox, webkit, expect } from "@playwright/test"

const root = resolve("out-browser")
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, "http://localhost").pathname
    if (!path.startsWith("/zihuabu/")) throw Error()
    const file = resolve(root, path.slice(9) || "index.html")
    if (!file.startsWith(root + sep)) throw Error()
    const mime = { js: "text/javascript", css: "text/css", html: "text/html" }
    res.setHeader("Content-Type", mime[file.split(".").pop()] ?? "application/octet-stream")
    res.end(await readFile(file))
  } catch {
    res.writeHead(404)
    res.end()
  }
})
await new Promise((done) => server.listen(0, "127.0.0.1", done))
const url = process.env.BROWSER_TEST_URL || "http://127.0.0.1:" + server.address().port + "/zihuabu/"
const engine = { chromium, webkit, firefox }[process.env.ENGINE || "chromium"]
const browser = await engine.launch({
  executablePath: process.env.BROWSER_BIN,
  ...(engine === firefox ? { firefoxUserPrefs: { "network.proxy.type": 0 } } : {}),
})
try {
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 }, acceptDownloads: true })
  const errors = []
  page.on("pageerror", (error) => {
    console.error(error.message)
    errors.push(error.message)
  })
  const button = (name, scope = page) => scope.getByRole("button", { name, exact: true })
  const node = (title) => page.locator(".react-flow__node").filter({ hasText: title })
  const frame = page.locator(".react-flow__node-wb-expanded")
  const xy = (locator) => locator.evaluate((n) => [...new DOMMatrix(getComputedStyle(n).transform).toFloat64Array()].slice(12, 14))
  async function drag(target, dx, dy) {
    const { x, y, width, height } = await target.boundingBox()
    const px = x + width * 0.4,
      py = y + height * 0.48
    await page.mouse.move(px, py)
    await page.mouse.down()
    await page.mouse.move(px + dx, py + dy, { steps: 16 })
    await page.mouse.up()
  }
  async function fit() {
    await button("显示全部内容").click()
    await page.waitForTimeout(500)
  }
  page.setDefaultTimeout(6500)
  await page.goto(url)
  if (!process.env.ONLY_BENCH) {
    await button("试用示例").click()
    const quote = node("制作报价"),
      inner = node("确认需求")
    await button("展开子画布", quote).click()
    await expect(inner).toBeVisible()
    await fit()
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
    const relative = async () => {
      const f = await xy(frame)
      return (await xy(inner)).map((n, i) => n - f[i])
    }
    const a = await xy(frame),
      b = await relative()
    await drag(frame.locator(".frame-handle"), 60, 75)
    await expect.poll(() => xy(frame)).not.toEqual(a)
    const moved = await xy(frame)
    assert.deepEqual(await relative(), b)
    await fit()
    await drag(inner, 24, 60)
    await expect.poll(relative).not.toEqual(b)
    const local = await relative()
    assert.deepEqual(await xy(frame), moved)
    console.log("Frame and child positions", a, moved, b, local)
    await page.keyboard.press("ControlOrMeta+z")
    await expect.poll(relative).toEqual(b)
    await page.keyboard.press("ControlOrMeta+Shift+z")
    await expect.poll(relative).toEqual(local)
    await expect(page.getByText("已保存到本机", { exact: true })).toBeVisible()
    await page.reload()
    await expect(inner).toBeVisible()
    assert.deepEqual(await relative(), local)
    assert.deepEqual(await xy(frame), moved)
    await fit()
    await inner.dblclick()
    const field = inner.locator("input,textarea")
    await field.fill("需求核对完毕")
    await page.keyboard.press("Control+Enter")
    await expect(node("需求核对完毕")).toBeVisible()
    await button("快捷操作").click()
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^更多导出格式/ })
      .click()
    const download = page.waitForEvent("download")
    await button("下载").click()
    const svg = await readFile(await (await download).path(), "utf8")
    for (const text of ["需求核对完毕", "发送报价单", "制作报价", "核算成本", "确认收款"]) assert.ok(svg.includes(text), text)
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog")).toHaveCount(0)
    await fit()
    await button("收起子画布").click()
    await expect(frame).toHaveCount(0)
    await button("打开子画布", quote).click()
    await expect(node("需求核对完毕")).toBeVisible()
    await expect(page.locator(".react-flow__node-wb-boundary")).toHaveCount(2)
    await button("排版").click()
    await button("单列").click()
    await expect.poll(async () => (await xy(node("需求核对完毕")))[0] === (await xy(node("核算成本")))[0]).toBe(true)
    await fit()
    await node("核算成本").click()
    await expect(page.locator("[data-object-settings]")).toHaveCount(0)
    await button("属性设置").click()
    const attachment = page.getByLabel("添加附件", { exact: true })
    await attachment.setInputFiles([
      { name: "工时.txt", mimeType: "text/plain", buffer: Buffer.from("生产工时") },
      { name: "样板.xyz", mimeType: "application/octet-stream", buffer: Buffer.from([11, 28, 31]) },
    ])
    await expect(page.locator("[data-attachments]").getByText("样板.xyz", { exact: true })).toBeVisible()
    await expect(page.getByText("已保存到本机", { exact: true })).toBeVisible()
    // Abort one actual IndexedDB transaction in this disposable test profile.
    // Both the new branch and the staged changes to the source must roll back.
    await page.evaluate(() => {
      const original = IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put = function (value, ...args) {
        if (this.name === "projects" && value.documents.some((d) => d.title === "失败演练")) {
          IDBObjectStore.prototype.put = original
          this.transaction.abort()
          return
        }
        return original.call(this, value, ...args)
      }
    })
    page.once("dialog", (d) => d.accept("失败演练"))
    await button("排版").click()
    await button("收进新子画布").click()
    await expect(page.getByText(/移动失败，原内容已保留/)).toBeVisible()
    await page.reload()
    await expect(node("失败演练")).toHaveCount(0)
    await expect(node("核算成本")).toBeVisible()
    await fit()
    await node("核算成本").click()
    await expect(page.locator("[data-object-settings]")).toHaveCount(0)
    await button("属性设置").click()
    await expect(page.locator("[data-attachments]").getByText("样板.xyz", { exact: true })).toBeVisible()
    console.log("PASS: failed transfer rolled back")
    page.once("dialog", (d) => d.accept("成本明细"))
    await button("排版").click()
    await button("收进新子画布").click()
    await expect(frame).toHaveCount(1)
    await expect(node("核算成本")).toBeVisible()
    await fit()
    await node("核算成本").click()
    await expect(page.locator("[data-object-settings]")).toHaveCount(0)
    await button("属性设置").click()
    await expect(page.locator("[data-attachments]").getByText("样板.xyz", { exact: true })).toBeVisible()
    await button("排版").click()
    await button("移到上一级").click()
    await expect.poll(() => node("核算成本").getAttribute("data-id")).not.toContain("/")
    await page.reload()
    await expect(node("核算成本")).toBeVisible()
    await fit()
    console.log("PASS: linked shape pack, promote, reload")
    await button("快捷操作").click()
    const zip = page.waitForEvent("download")
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^备份整个项目/ })
      .click()
    const file = await zip
    const other = await browser.newPage({ viewport: { width: 1500, height: 900 } })
    other.setDefaultTimeout(6500)
    await other.goto(url)
    await other
      .locator('input[accept*=".zip"]')
      .setInputFiles({ name: "备份.zip", mimeType: "application/zip", buffer: await readFile(await file.path()) })
    await expect(other.getByText("制作报价", { exact: true }).first()).toBeVisible()
    await button("打开子画布", other.locator(".react-flow__node").filter({ hasText: "制作报价" })).click()
    await other.locator(".react-flow__node").filter({ hasText: "核算成本" }).click()
    await button("属性设置",other).click()
    const restored = other.waitForEvent("download")
    await other.getByRole("link", { name: "样板.xyz" }).click()
    assert.deepEqual(await readFile(await (await restored).path()), Buffer.from([11, 28, 31]))
    await other.close()
    console.log("PASS: layout, attachments, ZIP restore in isolated context")
    await page.goto(url)
    await button("收藏项目").click()
    await button("移到回收站").click()
    await page.getByLabel("筛选项目").selectOption("Trash")
    await button("恢复").click()
    await page.getByLabel("筛选项目").selectOption("Favorites")
    await expect(button("取消收藏")).toBeVisible()
    await button("英文").click()
    await expect(button("Import a diagram")).toBeVisible()
    await button("简体中文").click()
    await button("导入图表").click()
    await page.getByRole("dialog").locator("select").selectOption("drillflow")
    await page
      .getByRole("dialog")
      .locator("textarea")
      .fill(
        JSON.stringify({
          rootDiagramId: "r",
          diagrams: {
            r: {
              nodes: [
                { id: "s", label: "立项" },
                { id: "d", label: "生产", childDiagramId: "sub", expanded: {} },
              ],
              edges: [{ id: "flow", from: { nodeId: "s" }, to: { nodeId: "d" } }],
            },
            sub: {
              nodes: [
                { id: "p", portOf: "flow" },
                { id: "t", label: "质检" },
              ],
              edges: [{ from: { nodeId: "p" }, to: { nodeId: "t" } }],
            },
          },
        })
      )
    await button("导入为新项目").click()
    await expect(node("质检")).toBeVisible()
    await expect(page.locator(".react-flow__edge")).toHaveCount(1)
    await fit()
    await node("质检").click()
    await page.keyboard.down("ControlOrMeta")
    await page.keyboard.down("ArrowRight")
    await expect(page.locator("svg[data-proposal]")).toHaveCount(1)
    await page.keyboard.up("ArrowRight")
    await page.keyboard.up("ControlOrMeta")
    const typing = page.locator(".react-flow__node textarea, .react-flow__node input")
    await typing.fill("复核")
    await page.keyboard.press("Control+Enter")
    await expect(node("复核")).toBeVisible()
    await fit()
    await node("立项").click()
    await button("图层").click()
    page.once("dialog", (d) => d.accept("采购"))
    await button("新建图层").click()
    await button("移动选中项到当前图层").click()
    await button("锁定图层").click()
    await expect(node("立项")).not.toHaveClass(/draggable/)
    await button("解锁图层").click()
    await expect(node("立项")).toHaveClass(/draggable/)
    await button("图层").click()
    await button("演示").first().click()
    await button("激光笔").click()
    await page.getByLabel("自动播放").selectOption("3")
    await page.keyboard.press("Escape")
    console.log("PASS: trash, favorites, language, nested import, keyboard creation, layer lock, presentation")
    await page.goto(url)
    await button("导入图表").click()
    const mapFile = zipSync({
      "content.json": strToU8(
        JSON.stringify([{ rootTopic: { title: "生产计划", children: { attached: [{ title: "原料采购" }, { title: "包装交付" }] } } }])
      ),
    })
    await page
      .getByRole("dialog")
      .locator('input[type="file"]')
      .setInputFiles({ name: "周计划.xmind", mimeType: "application/zip", buffer: Buffer.from(mapFile) })
    await button("导入为新项目").click()
    await expect(node("原料采购")).toBeVisible()
    await expect(node("包装交付")).toBeVisible()
    await expect(page.locator(".react-flow__edge")).toHaveCount(2)
    console.log("PASS: compressed mind map file")

    // Start from a completely empty profile. Use the visible controls, not
    // a seeded database, to verify the first-run experience.
    const profile = await browser.newContext({ viewport: { width: 1120, height: 704 }, acceptDownloads: true })
    const fresh = await profile.newPage()
    fresh.setDefaultTimeout(7000)
    fresh.on("pageerror", error => errors.push(error.message))
    const click = (name) => button(name, fresh).click()
    await fresh.goto(url)
    await click("新建项目")
    await expect(button("未命名项目", fresh)).toBeVisible()
    await click("添加第一个节点")
    const fieldOnCanvas = fresh.locator(".react-flow__node textarea")
    await expect(fieldOnCanvas).toBeFocused()
    await fieldOnCanvas.fill("询价")
    await fieldOnCanvas.press("Tab")
    await expect(fresh.locator(".react-flow__node")).toHaveCount(2)
    await fieldOnCanvas.fill("报价")
    await fieldOnCanvas.press("Control+Enter")
    await click("添加下一个节点")
    await fieldOnCanvas.fill("发货")
    await fieldOnCanvas.press("Control+Enter")
    await expect(fresh.locator(".react-flow__edge")).toHaveCount(2)
    await expect(fresh.locator("[data-object-settings]")).toHaveCount(0)
    await click("属性设置")
    const last = fresh.locator(".react-flow__node").filter({ hasText: "发货" })
    await expect.poll(async () => {
      const box = await last.boundingBox()
      const panel = await fresh.locator("[data-object-settings]").boundingBox()
      const canvas = await fresh.locator(".react-flow").boundingBox()
      return box && panel && canvas && box.x >= canvas.x && box.x + box.width < panel.x
    }).toBe(true)
    await click("快捷操作")
    const command = fresh.getByRole("dialog").locator("input")
    await command.fill("新建画布")
    await command.dispatchEvent("keydown", { key: "Enter", isComposing: true })
    await expect(command).toBeVisible()
    await fresh.keyboard.press("Escape")
    await expect(fresh.getByRole("dialog")).toHaveCount(0)
    await expect(fresh.getByText("已保存到本机", { exact: true })).toBeVisible()
    console.log("PASS: blank project, connected nodes, unobstructed selection, composition guard")

    // A write failure must not turn into a successful download of stale data.
    await fresh.evaluate(() => {
      const put = IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put = function (...args) {
        if (this.name === "states") {
          this.transaction.abort()
          return
        }
        return put.apply(this, args)
      }
      window.restoreWrites = () => { IDBObjectStore.prototype.put = put }
    })
    const downloads = []
    fresh.on("download", item => downloads.push(item))
    await last.dblclick()
    await fieldOnCanvas.fill("验收交付")
    await fieldOnCanvas.press("Control+Enter")
    await expect(button("重新保存", fresh)).toBeVisible()
    await click("导出")
    await fresh.getByRole("menuitem",{name:"备份整个项目"}).click()
    await expect(fresh.getByText(/最新修改还没保存/)).toBeVisible()
    assert.equal(downloads.length, 0)
    await fresh.evaluate(() => window.restoreWrites())
    await click("重新保存")
    await expect(fresh.getByText("已保存到本机", { exact: true })).toBeVisible()
    await fresh.reload()
    await expect(fresh.locator(".react-flow__node").filter({ hasText: "验收交付" })).toBeVisible()
    const raw = Buffer.from([0, 128, 32, 255])
    await fresh.locator(".react-flow input[type=file]").setInputFiles({
      name: "配套图纸.xyz", mimeType: "application/octet-stream", buffer: raw,
    })
    const attachmentLink = fresh.getByRole("link", { name: "下载 配套图纸.xyz" })
    const original = fresh.waitForEvent("download")
    await attachmentLink.click()
    assert.deepEqual(await readFile(await (await original).path()), raw)
    const backup = fresh.waitForEvent("download")
    await click("导出")
    await fresh.getByRole("menuitem",{name:"备份整个项目"}).click()
    const payload = await readFile(await (await backup).path())
    console.log("PASS: failed write, export guard, retry, reload, generic file download")

    const phone = await browser.newPage({ viewport: { width: 360, height: 700 }, hasTouch: true })
    phone.setDefaultTimeout(7000)
    phone.on("pageerror", error => errors.push(error.message))
    await phone.goto(url)
    const picker = phone.locator('input[accept*=".zip"]')
    await picker.setInputFiles({ name: "错误文件.zip", mimeType: "application/zip", buffer: raw })
    await expect(phone.getByRole("alert")).toBeVisible()
    await picker.setInputFiles({ name: "备份.zip", mimeType: "application/zip", buffer: payload })
    await expect(phone.locator(".react-flow__node").getByText("验收交付", { exact: true })).toBeVisible()
    await expect(phone.locator(".react-flow__node").getByText("配套图纸.xyz", { exact: true })).toBeVisible()
    await button("画笔", phone).tap()
    const fitBounds = await button("显示全部内容", phone).boundingBox()
    const tools = await phone.locator(".canvas-tools").boundingBox()
    assert.ok(fitBounds.x + fitBounds.width < tools.x && tools.x + tools.width <= 360)
    await button("画笔", phone).tap()
    await button("移到回收站", phone).tap()
    await button("撤销", phone.locator("[data-sonner-toast]")).tap()
    await expect(phone.locator(".react-flow__node").getByText("验收交付", { exact: true })).toBeVisible()
    await phone.goto(url)
    await button("移到回收站", phone).tap()
    await button("撤销", phone.locator("[data-sonner-toast]")).tap()
    await expect(button("收藏项目", phone)).toBeVisible()
    await phone.close()
    const currentCanvas = await fresh.locator('nav a[aria-current="page"]').getAttribute("href")
    const direct = new URL(currentCanvas, fresh.url()).href
    await fresh.goto(url)
    await click("移到回收站")
    await fresh.getByLabel("筛选项目").selectOption("Trash")
    await expect(button("彻底删除", fresh)).toBeVisible()
    const secondTab = await profile.newPage()
    secondTab.setDefaultTimeout(7000)
    await secondTab.goto(url)
    await secondTab.getByLabel("筛选项目").selectOption("Trash")
    await button("恢复", secondTab).click()
    await expect(button("恢复", secondTab)).toHaveCount(0)
    fresh.once("dialog", dialog => dialog.accept())
    await click("彻底删除")
    await expect(fresh.getByRole("alert")).toContainText("删除失败")
    await secondTab.close()
    const segment = new URL(direct).hash.split("?")[0].split("/").at(-1)
    const activeCode = /^[a-f0-9]{8}-[a-f0-9-]{27}$/.test(segment) ? segment.replaceAll("-", "").slice(0, 16) : segment.slice(-16)
    await fresh.addInitScript((expectedCode) => {
      Object.defineProperty(window, "localStorage", { get() { throw Error("preferences disabled") } })
      const get = IDBObjectStore.prototype.get
      IDBObjectStore.prototype.get = function (...args) {
        if (this.name === "states" && String(args[0]).replaceAll("-", "").slice(0,16) === expectedCode) {
          IDBObjectStore.prototype.get = get
          throw Error("temporary read failure")
        }
        return get.apply(this, args)
      }
    }, activeCode)
    // Load a direct workspace link with preferences blocked. The first read
    // fails, then a deliberate retry must recover the real saved content.
    await fresh.goto("about:blank")
    await fresh.goto(direct)
    await click("重新读取")
    await expect(fresh.locator(".react-flow__node").filter({ hasText: "验收交付" })).toBeVisible()
    await profile.close()
    console.log("PASS: stale delete protection, unavailable preferences, read retry")
    console.log("PASS: invalid ZIP recovery, new device, narrow toolbar, undo canvas and project trash")
  }
  if (process.env.TEXT_ONLY) await testCanvasText(browser, url, errors)
  else if (!process.env.ONLY_BENCH || process.env.WORKSPACE_ONLY) {
    await testWorkspace(browser, url, errors)
    await testCanvasText(browser, url, errors)
    await testChildOutline(browser, url, errors)
    await testSafety(browser, url, errors)
    await testOutline(browser,url,errors)
  }
  if (process.env.BENCH) {
    const count = Number(process.env.BENCH)
    page.setDefaultTimeout(30000)
    await page.goto(url)
    await button("导入图表").click()
    const dialog = page.getByRole("dialog")
    await dialog.locator("select").selectOption("drillflow")
    const nodes = Array.from({ length: count }, (_, i) => ({
      id: "n" + i,
      label: "任务" + i,
      x: (i % 32) * 200,
      y: Math.floor(i / 32) * 100,
    }))
    const edges = nodes.slice(1).map((n, i) => ({ from: { nodeId: nodes[i].id }, to: { nodeId: n.id } }))
    await dialog.locator("textarea").fill(
      JSON.stringify({
        rootDiagramId: "root",
        diagrams: {
          root: {
            nodes: [{ id: "group", label: "生产计划", expanded: {}, childDiagramId: "child" }],
            edges: [],
          },
          child: { nodes, edges },
        },
      })
    )
    const start = Date.now()
    await button("导入为新项目").click()
    await expect(frame).toHaveCount(1, { timeout: 30000 })
    await fit()
    const loaded = Date.now() - start
    const visible = await page.locator(".react-flow__node").count()
    const target = page
      .locator(".react-flow__node")
      .filter({ hasText: /^任务0$/ })
      .first()
    const bounds = await target.boundingBox()
    const px = bounds.x + bounds.width / 2,
      py = bounds.y + bounds.height / 2
    await page.mouse.move(px, py)
    const before = await xy(target)
    await page.mouse.down()
    await page.evaluate(() => {
      window.times = []
      const record = (t) => {
        window.times.push(t)
        if (window.times.length < 240) requestAnimationFrame(record)
      }
      requestAnimationFrame(record)
    })
    await page.mouse.move(px + 58, py + 30, { steps: 42 })
    await page.mouse.up()
    const times = await page.evaluate(() => window.times)
    const gaps = times
      .slice(1)
      .map((t, i) => t - times[i])
      .sort((a, b) => a - b)
    console.log({
      count,
      visible,
      loaded,
      frames: times.length,
      p95: gaps[Math.floor(gaps.length * 0.95)],
      max: gaps.at(-1),
      before,
      after: await xy(target),
    })
    assert.notDeepEqual(await xy(target), before)
  }
  assert.deepEqual(errors, [])
  console.log(process.env.WORKSPACE_ONLY?"PASS: workspace tests":process.env.ONLY_BENCH ? "PASS: large canvas drag" : "PASS: drag, undo, redo, reload, rename, SVG, drill in")
} finally {
  await browser.close()
  server.close()
}
