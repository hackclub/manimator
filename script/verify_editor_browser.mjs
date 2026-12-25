// Real-pointer Playwright smoke suite for the editor timeline, inspector, and Style tab (ADR-0039, ADR-0070).
// Usage: node script/verify_editor_browser.mjs [http://127.0.0.1:3027]
import assert from "node:assert/strict"

const BASE_URL = process.argv[2] || process.env.BASE_URL || "http://127.0.0.1:3027"
const PLAYWRIGHT_PATH = process.env.PLAYWRIGHT_PATH || "/Users/cwalker/.npm/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs"
const CHROMIUM_PATH = process.env.CHROMIUM_PATH || "/Users/cwalker/Library/Caches/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-mac-arm64/chrome-headless-shell"

const { chromium } = await import(PLAYWRIGHT_PATH)

async function realClick(page, locator, { timeout = 8000 } = {}) {
  await locator.waitFor({ state: "visible", timeout })
  const box = await locator.boundingBox()
  assert.ok(box && box.width > 0 && box.height > 0, `Element has no bounding box`)
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.up()
}

const browser = await chromium.launch({ headless: true, executablePath: CHROMIUM_PATH })
const pageErrors = []
const consoleErrors = []

try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await ctx.newPage()
  page.on("pageerror", err => { console.error("PAGEERROR:", err.message); pageErrors.push(err.message) })
  page.on("console", msg => { if (msg.type() === "error") { console.error("CONSOLE ERROR:", msg.text()); consoleErrors.push(msg.text()) } })

  console.log(`→ Signing in at ${BASE_URL}/dev/sign_in`)
  await page.goto(`${BASE_URL}/dev/sign_in`, { waitUntil: "domcontentloaded" })
  await page.waitForSelector("[data-controller~=editor]", { timeout: 25000 })
  await page.goto(`${BASE_URL}/editor?view=code`, { waitUntil: "domcontentloaded" })
  await page.waitForSelector("[data-controller~=editor]:not(.app--loading):not(.app--revealing)", { timeout: 45000 })
  await page.waitForSelector(".tl__playblock", { timeout: 15000 })
  await page.waitForTimeout(400)

  // 1. Playblock click -> top inspector opens
  console.log("1. Playblock click → top inspector")
  await realClick(page, page.locator(".tl__playblock").first())
  await page.waitForSelector(".tl__inspector .tl__menu", { timeout: 5000 })
  const playMenuOk = await page.evaluate(() => !!document.querySelector(".tl__inspector .tl__menu"))
  assert.ok(playMenuOk, "Top inspector opened for playblock")
  await page.keyboard.press("Escape")
  await page.waitForTimeout(450)

  // 2. Ruler + click -> optimistic empty self.play() inserted immediately with play|wait switch
  console.log("2. Ruler + click → optimistic empty play + play|wait switch toggle")
  const playsBefore = await page.locator(".tl__playblock").count()
  const pip = page.locator(".tl__pip").first()
  const pipBox = await pip.boundingBox()
  if (pipBox) {
    await page.mouse.move(pipBox.x + pipBox.width / 2, pipBox.y + pipBox.height / 2)
    await page.mouse.down()
    await page.mouse.up()
    await page.waitForTimeout(250)
    const playsAfter = await page.locator(".tl__playblock").count()
    assert.ok(playsAfter >= playsBefore + 1, `Expected playblock count to grow (${playsBefore} → ${playsAfter})`)
    const sw = page.locator(".tl__inspector .segswitch--tl")
    const hasSwitch = await sw.isVisible().catch(() => false)
    assert.ok(hasSwitch, "Empty play inspector shows play | wait segswitch")
    const opts = sw.locator(".segswitch-opt")
    assert.ok((await opts.count()) >= 2, "play | wait switch has at least 2 options")
    await realClick(page, opts.nth(1))
    await page.waitForTimeout(150)
    assert.ok(await opts.nth(1).evaluate(n => n.classList.contains("is-on")), "Second segswitch option (wait) toggled on")
    await realClick(page, opts.nth(0))
    await page.waitForTimeout(150)
    assert.ok(await opts.nth(0).evaluate(n => n.classList.contains("is-on")), "First segswitch option (play) toggled back on")
    await page.keyboard.press("Escape")
    await page.waitForTimeout(450)
    // Undo our inserted play so the scene stays clean
    await page.keyboard.press("Meta+z").catch(() => {})
    await page.keyboard.press("Control+z").catch(() => {})
    await page.waitForTimeout(500)
  }

  // 3. Clip click -> under-row inspector opens (no × on chip)
  console.log("3. Clip click → under-row inspector, no × on chip")
  const clip = page.locator(".clip").first()
  await realClick(page, clip)
  await page.waitForSelector(".tl__inspector .tl__menu", { timeout: 5000 })
  const hasChipX = await page.locator(".tl__inspector .tl__menu-chip-x").count()
  assert.equal(hasChipX, 0, "No × button inside animation chips")
  // Try scrubbing a numeric arg if present
  const argNum = page.locator(".tl__inspector .tl__arg-num").first()
  if (await argNum.isVisible().catch(() => false)) {
    const ab = await argNum.boundingBox()
    await page.mouse.move(ab.x + ab.width / 2, ab.y + ab.height / 2)
    await page.mouse.down()
    await page.mouse.move(ab.x + ab.width / 2 + 12, ab.y + ab.height / 2)
    await page.mouse.up()
    await page.waitForTimeout(150)
    const stillScrubbing = await page.evaluate(() => document.documentElement.classList.contains("scrubbing-value"))
    assert.equal(stillScrubbing, false, "Scrubbing class cleared on pointerup")
  }
  await page.keyboard.press("Escape")
  await page.waitForTimeout(450)

  // 3b. Empty cell click -> openAddMenu opens & Escape dismisses cleanly
  console.log("3b. Empty cell click → openAddMenu → Escape")
  const emptySpot = await page.evaluate(() => {
    const body = document.querySelector(".tl__body")
    if (!body) return null
    const br = body.getBoundingClientRect()
    const lanes = [...document.querySelectorAll(".tl__lane:not(.tl__lane--newrow):not(.tl__lane--blocked)")]
    const plays = [...document.querySelectorAll(".tl__playblock")].map(p => p.getBoundingClientRect())
    for (const lane of lanes) {
      const lr = lane.getBoundingClientRect()
      if (lr.height < 10 || lr.bottom <= br.top || lr.top >= br.bottom) continue
      const clips = [...lane.querySelectorAll(".clip")].map(c => c.getBoundingClientRect())
      const y = lr.top + lr.height / 2
      for (const pr of plays) {
        const x = pr.left + pr.width / 2
        if (x < br.left + 8 || x > br.right - 8) continue
        if (clips.some(cr => x >= cr.left - 4 && x <= cr.right + 4)) continue
        return { x, y }
      }
    }
    return null
  })
  if (emptySpot) {
    await page.mouse.move(emptySpot.x, emptySpot.y)
    await page.mouse.down()
    await page.mouse.up()
    await page.waitForTimeout(400)
    const addOpen = await page.evaluate(() =>
      !!document.querySelector(".tl__inspector .tl__menu, .tl__catsel")
    )
    assert.ok(addOpen, "Clicking an empty lane cell inside a play column opens Add menu or category selector")
    await page.keyboard.press("Escape")
    await page.waitForTimeout(450)
  } else {
    console.log("   (no unoccupied play-column cell found in starter scene; skipping 3b click)")
  }

  // Helper: find a .tl__name whose over-row inspector has a non-fixed .tl__ins-type
  async function openEditableTypeSelector() {
    const count = await page.locator(".tl__name").count()
    for (let i = 0; i < count; i++) {
      const name = page.locator(".tl__name").nth(i)
      if (!(await name.isVisible().catch(() => false))) continue
      await realClick(page, name)
      await page.waitForSelector(".tl__inspector--over .tl__ins-type", { timeout: 5000 })
      await page.waitForTimeout(500)
      const typeBtn = page.locator(".tl__inspector--over .tl__ins-type")
      const fixed = await typeBtn.evaluate(n => n.classList.contains("tl__ins-type--fixed"))
      if (!fixed) {
        await realClick(page, typeBtn)
        await page.waitForSelector(".tl__catsel", { timeout: 5000 })
        return i
      }
      await page.keyboard.press("Escape")
      await page.waitForTimeout(450)
    }
    return -1
  }

  // 4. Row label click -> over-row inspector -> type drawer -> Escape (3x: drawer → catsel → inspector)
  console.log("4. Row label click → over-row inspector → type drawer → Escape")
  const editableIdx = await openEditableTypeSelector()
  assert.ok(editableIdx >= 0, "Found at least one row with a changeable (non-fixed) type")
  const catText = await page.locator(".tl__catsel").textContent()
  assert.ok(catText && catText.length > 0, "Category selector rendered")
  await page.keyboard.press("Escape")
  await page.waitForTimeout(550)
  await page.keyboard.press("Escape")
  await page.waitForTimeout(550)
  await page.keyboard.press("Escape")
  await page.waitForSelector(".tl__inspector", { state: "detached", timeout: 2500 })

  // 5. Tab switches (Code → Style → Code) leave no picking/inert state & Space stays isolated
  console.log("5. Tab switches (Code → Style → Code) leave no picking/inert state & Space stays isolated")
  await realClick(page, page.locator(".tl__name").nth(editableIdx))
  await page.waitForSelector(".tl__inspector--over .tl__ins-type:not(.tl__ins-type--fixed)", { timeout: 5000 })
  await page.waitForTimeout(500)
  await realClick(page, page.locator(".tl__inspector--over .tl__ins-type"))
  await page.waitForSelector(".tl__catsel", { timeout: 5000 })
  // First outside press in edit picking mode swallows click and dismisses the chooser back to the inspector
  await realClick(page, page.locator(".app__rail-item[data-view=style]"))
  await page.waitForTimeout(450)
  // Second click actually navigates to Style tab
  await realClick(page, page.locator(".app__rail-item[data-view=style]"))
  await page.waitForSelector(".app[data-view=style]", { timeout: 5000 })
  await page.waitForSelector(".tl__inspector", { state: "detached", timeout: 2500 })
  const afterTab = await page.evaluate(() => ({
    view: document.querySelector(".app")?.dataset.view,
    picking: document.querySelector(".app")?.classList.contains("app--picking"),
    catsel: !!document.querySelector(".tl__catsel"),
    inertIns: !!document.querySelector(".tl__inspector .tl__menu[inert]"),
  }))
  assert.equal(afterTab.view, "style")
  assert.equal(afterTab.picking, false, "app--picking cleared on tab switch")
  assert.equal(afterTab.catsel, false, ".tl__catsel cleared on tab switch")
  assert.equal(afterTab.inertIns, false, "No stuck inert menu on tab switch")

  // Space on Style tab must NOT play hidden editor video
  const timeBefore = await page.locator('[data-editor-target="time"]').textContent().catch(() => null)
  await page.keyboard.press("Space")
  await page.waitForTimeout(250)
  const timeAfter = await page.locator('[data-editor-target="time"]').textContent().catch(() => null)
  assert.equal(timeAfter, timeBefore, "Space on Style tab did not advance editor clock")

  // Style card highlighted and edit button opens editor
  const cardOn = page.locator(".style-card--on").first()
  await cardOn.waitFor({ state: "visible", timeout: 5000 })
  await realClick(page, cardOn.locator(".style-card__edit"))
  await page.waitForSelector(".style__left.is-editing", { timeout: 5000 })
  await realClick(page, page.locator(".style__back"))
  await page.waitForTimeout(250)
  await realClick(page, page.locator(".app__rail-item[data-view=code]"))
  await page.waitForTimeout(350)

  assert.equal(pageErrors.length, 0, `pageerrors: ${pageErrors.join("; ")}`)
  assert.equal(consoleErrors.length, 0, `console.errors: ${consoleErrors.join("; ")}`)
  console.log("✓ All Playwright smoke checks passed (0 pageerror, 0 console.error)")
} finally {
  await browser.close()
}
