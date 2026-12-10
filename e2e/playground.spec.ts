import { expect, test, type Page } from "@playwright/test"

import { breadcrumb, clickNode, closePanel, inspector, nodeLabelled, whiteboardTools } from "./support/app"

// The public examples use the real canvas and page viewers without writing
// anything to the visitor's browser or the owner's database.
async function openInside(page: Page, title: string) {
  await page.locator(".react-flow__node").filter({ has: page.getByText(title, { exact: true }) }).dblclick()
  await expect(breadcrumb(page)).toContainText(title)
}

test.beforeEach(async ({ context, baseURL }) => {
  await context.addCookies([{ name: "subcanvas-language", value: "en", url: baseURL! }])
})

// Every request the browser makes to Supabase. The playground makes none.
function watchSupabase(page: Page) {
  const calls: string[] = []
  const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321"
  page.on("request", (request) => {
    if (request.url().startsWith(supabase)) calls.push(request.url())
  })
  return calls
}

test("a visitor tries it from the landing page: goes inside a box and reads what another holds", async ({ page }) => {
  const supabase = watchSupabase(page)
  await page.goto("/")
  await page.getByRole("link", { name: /^(Try it without an account|View examples)$/ }).click()
  await page.waitForURL("/try")

  await expect(nodeLabelled(page, "Payments")).toBeVisible()
  await expect(nodeLabelled(page, "Ledger")).toBeVisible()
  await expect(whiteboardTools(page).getByRole("button", { name: "Add", exact: true })).toHaveCount(0)
  await expect(page.getByText("View only", { exact: true })).toBeVisible()

  await openInside(page, "Web app")
  await expect(breadcrumb(page)).toContainText("Web app")
  await expect(nodeLabelled(page, "Checkout")).toBeVisible()

  // A box's README is readable in the side panel.
  await clickNode(page, "Storefront")
  await expect(inspector(page)).toContainText("Product pages and search.")
  await expect(inspector(page).getByRole("button", { name: "Detach" })).toHaveCount(0)

  // Two levels down, and back out along the trail.
  await openInside(page, "Checkout")
  await expect(nodeLabelled(page, "Pay button")).toBeVisible()
  await breadcrumb(page).getByRole("link", { name: "acme/shop" }).click()
  await expect(nodeLabelled(page, "Web app")).toBeVisible()

  expect(supabase).toEqual([])
})

test("switching languages translates the open example and retains its address after reload", async ({ page }) => {
  await page.goto("/try")
  await openInside(page, "Web app")
  await openInside(page, "Checkout")
  const address = page.url()

  await page.getByRole("combobox", { name: "Language", exact: true }).selectOption("zh-CN")
  await expect(nodeLabelled(page, "收货地址")).toBeVisible()
  await expect(page).toHaveURL(address)

  await page.reload()
  await expect(nodeLabelled(page, "收货地址")).toBeVisible()
  await page.getByRole("combobox", { name: "语言", exact: true }).selectOption("en")
  await expect(nodeLabelled(page, "Shipping address")).toBeVisible()
  await expect(page).toHaveURL(address)
})

// The note-taking example (lib/playground/example-course.ts), a project of
// its own beside the software one.
test("a visitor opens the course example: notes in the panel, a box set to pop-up, and a box with a whiteboard inside", async ({ page }) => {
  const supabase = watchSupabase(page)
  await page.goto("/try/productivity")

  await expect(nodeLabelled(page, "The brain")).toBeVisible()
  await expect(nodeLabelled(page, "Exam prep")).toBeVisible()

  // The brain's notes open beside the whiteboard.
  await clickNode(page, "The brain")
  await expect(inspector(page)).toContainText("The four lobes")

  // Exam prep is set to open in a pop-up: the panel shows a card for it.
  // (It sits under the open panel, so the panel is closed first.)
  await closePanel(page)
  await clickNode(page, "Exam prep")
  await inspector(page).getByText("A page. Click to open it in a pop-up.").click()
  await expect(page.getByRole("dialog", { name: "Exam prep" })).toContainText("Practice test on Sunday")
  await page.keyboard.press("Escape")

  // Memory is a whiteboard of its own.
  await openInside(page, "Memory")
  await expect(nodeLabelled(page, "Forgetting curve")).toBeVisible()
  await breadcrumb(page).getByRole("link", { name: "Fall semester" }).click()
  await expect(nodeLabelled(page, "The brain")).toBeVisible()

  // The other example is a link away, and kept apart from this one.
  await page.getByRole("link", { name: "See an example system design" }).click()
  await page.waitForURL("/try")
  await expect(nodeLabelled(page, "Web app")).toBeVisible()
  await expect(nodeLabelled(page, "The brain")).toHaveCount(0)

  expect(supabase).toEqual([])
})
