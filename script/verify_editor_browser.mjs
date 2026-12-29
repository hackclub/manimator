// Real-pointer Playwright smoke suite for the editor timeline, inspector, and Style tab (ADR-0039, ADR-0070).
// Usage: node script/verify_editor_browser.mjs [http://127.0.0.1:3027]
import assert from "node:assert/strict"

const BASE_URL = process.argv[2] || process.env.BASE_URL || "http://127.0.0.1:3027"
const SIGN_IN_PATH = process.env.DEV_SIGN_IN_PATH || "/dev/sign_in"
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

async function scrollClipIntoView(page, selector) {
  const ok = await page.evaluate(sel => {
    const el = document.querySelector(sel)
    const body = document.querySelector(".tl__body")
    if (!el || !body) return false
    const er = el.getBoundingClientRect()
    const br = body.getBoundingClientRect()
    const names = document.querySelector(".tl__names")?.getBoundingClientRect().width ?? 110
    body.scrollLeft += (er.left + er.width / 2) - (br.left + names + (br.width - names) / 2)
    body.scrollTop += (er.top + er.height / 2) - (br.top + br.height / 2)
    return true
  }, selector)
  assert.ok(ok, `Could not find clip ${selector}`)
  await page.waitForTimeout(200)
}

const UNDO_KEY = process.platform === "darwin" ? "Meta+z" : "Control+z"

const browser = await chromium.launch({ headless: true, executablePath: CHROMIUM_PATH })
const pageErrors = []
const consoleErrors = []

try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await ctx.newPage()
  page.on("pageerror", err => { console.error("PAGEERROR:", err.message); pageErrors.push(err.message) })
  page.on("console", msg => { if (msg.type() === "error") { console.error("CONSOLE ERROR:", msg.text()); consoleErrors.push(msg.text()) } })

  console.log(`→ Signing in at ${BASE_URL}${SIGN_IN_PATH}`)
  await page.goto(`${BASE_URL}${SIGN_IN_PATH}`, { waitUntil: "domcontentloaded" })
  await page.waitForSelector("[data-controller~=editor]", { timeout: 25000 })
  await page.goto(`${BASE_URL}/editor?view=code`, { waitUntil: "domcontentloaded" })
  await page.waitForSelector("[data-controller~=editor]:not(.app--loading):not(.app--revealing)", { timeout: 45000 })
  await page.waitForSelector(".tl__playblock", { timeout: 15000 })
  await page.waitForTimeout(400)

  const rowTops = () => page.evaluate(() => [...document.querySelectorAll(".tl__lane:not(.tl__lane--newrow)")].map(n => Math.round(n.getBoundingClientRect().top)))

  // 1. Playblock click -> floating pill top inspector opens without pushing rows
  console.log("1. Playblock click → floating pill top inspector (no row push)")
  const topsBeforePlay = await rowTops()
  await realClick(page, page.locator(".tl__playblock").first())
  await page.waitForSelector(".tl__inspector--pill .tl__menu", { timeout: 5000 })
  await page.waitForTimeout(420)
  const playCheck = await page.evaluate(() => {
    const ins = document.querySelector(".tl__inspector--pill")
    const frame = document.querySelector(".tl__frame")
    const pip = document.querySelector(".tl__inspector--pill .tl__pill-pip")
    const play = document.querySelector(".tl__playblock")
    const ir = ins?.getBoundingClientRect(), fr = frame?.getBoundingClientRect(), pr = pip?.getBoundingClientRect(), tr = play?.getBoundingClientRect()
    return {
      isPill: !!ins,
      hasFrameTop: frame?.classList.contains("tl__frame--top"),
      pillW: ir?.width ?? 0,
      frameW: fr?.width ?? 0,
      pipVisible: !!pip && !pip.classList.contains("tl__pill-pip--hidden") && (pr?.width ?? 0) > 0,
      pipCenter: pr ? pr.left + pr.width / 2 : 0,
      targetCenter: tr ? tr.left + tr.width / 2 : 0,
      pipOffset: ir && pr ? (pr.left + pr.width / 2) - ir.left : 0,
    }
  })
  assert.ok(playCheck.isPill, "Top inspector renders as .tl__inspector--pill")
  assert.equal(playCheck.hasFrameTop, false, "Play inspector must not add .tl__frame--top")
  assert.ok(playCheck.pillW > 0 && playCheck.pillW < playCheck.frameW - 100, `Play pill should hug contents (${playCheck.pillW} vs ${playCheck.frameW})`)
  assert.ok(playCheck.pipVisible, "Top pip pointer visible on play pill")
  const topsAfterPlay = await rowTops()
  assert.deepEqual(topsAfterPlay, topsBeforePlay, "Opening play pill must not push rows down")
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
    // Undo our inserted play + play/wait toggles so the scene returns cleanly to playsBefore
    for (let u = 0; u < 3; u++) {
      await page.keyboard.press(UNDO_KEY)
      await page.waitForTimeout(250)
    }
    await page.waitForFunction(n => document.querySelectorAll(".tl__playblock").length === n, playsBefore, { timeout: 25000 })
    const playsRestored = await page.locator(".tl__playblock").count()
    assert.equal(playsRestored, playsBefore, `Expected playblock count to restore (${playsBefore} vs ${playsRestored})`)
  }

  // 3. Clip click -> floating pill under-row inspector (no row push, Delete width morph, no × on animation chip)
  console.log("3. Clip click → floating pill under-row inspector, Delete morph, no × on animation chip")
  const clip = page.locator(".clip").first()
  const topsBeforeClip = await rowTops()
  await realClick(page, clip)
  await page.waitForSelector(".tl__inspector--pill .tl__menu", { timeout: 5000 })
  await page.waitForTimeout(420)
  const clipCheck = await page.evaluate(() => {
    const ins = document.querySelector(".tl__inspector--pill")
    const frame = document.querySelector(".tl__frame")
    const pip = document.querySelector(".tl__inspector--pill .tl__pill-pip")
    return {
      isPill: !!ins,
      hasRowUnder: !!document.querySelector(".tl__row--under"),
      pillW: ins?.getBoundingClientRect().width ?? 0,
      frameW: frame?.getBoundingClientRect().width ?? 0,
      pipVisible: !!pip && !pip.classList.contains("tl__pill-pip--hidden"),
    }
  })
  assert.ok(clipCheck.isPill, "Clip inspector renders as .tl__inspector--pill")
  assert.equal(clipCheck.hasRowUnder, false, "Clip pill must not add .tl__row--under")
  assert.ok(clipCheck.pillW > 0 && clipCheck.pillW < clipCheck.frameW - 100, `Clip pill should hug contents (${clipCheck.pillW} vs ${clipCheck.frameW})`)
  assert.ok(clipCheck.pipVisible, "Pip pointer visible on clip pill")
  const topsAfterClip = await rowTops()
  const clipSpacing = await page.evaluate(() => {
    const lanes = [...document.querySelectorAll(".tl__lane:not(.tl__lane--newrow)")]
    const picked = lanes.findIndex(l => l.querySelector(".clip--cursor"))
    if (picked < 0) return { ok: false, reason: "no picked clip" }
    const cur = lanes[picked], next = lanes[picked + 1]
    const mb = parseFloat(getComputedStyle(cur).marginBottom) || 0
    const gap = next ? next.getBoundingClientRect().top - cur.getBoundingClientRect().bottom : 4
    return { ok: mb === 0 && Math.abs(gap - 4) <= 1, picked, mb, gap }
  })
  assert.ok(clipSpacing.ok, `Clip pill must not push next row down: ${JSON.stringify(clipSpacing)}`)
  assert.equal(topsAfterClip[0], topsBeforeClip[0], "First row top unchanged after opening clip pill")

  // Delete arming expands the pill width and disarming contracts it back
  const delBtn = page.locator(".tl__inspector--pill .tl__menu-delete")
  if (await delBtn.isVisible().catch(() => false)) {
    const wRest = await page.locator(".tl__inspector--pill").evaluate(n => n.getBoundingClientRect().width)
    await realClick(page, delBtn)
    await page.waitForTimeout(350)
    const wArmed = await page.locator(".tl__inspector--pill").evaluate(n => n.getBoundingClientRect().width)
    assert.ok(wArmed > wRest + 20, `Expected arming Delete to widen pill (${wRest} → ${wArmed})`)
    await page.evaluate(() => document.querySelector(".tl__inspector--pill .tl__menu")?.focus())
    await page.waitForTimeout(350)
    const wDisarmed = await page.locator(".tl__inspector--pill").evaluate(n => n.getBoundingClientRect().width)
    assert.ok(wDisarmed < wArmed - 15, `Expected disarming Delete to contract pill (${wArmed} → ${wDisarmed})`)
  }

  const hasChipX = await page.locator(".tl__inspector .tl__menu-chip .tl__menu-chip-x").count()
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

  // 3b2. Dead-cell click -> 1st click moves playhead quietly; 2nd click in same dead cell opens .tl__why
  console.log("3b2. Dead-cell two-click tooltip (1st moves playhead, 2nd opens .tl__why)")
  const deadCells = await page.evaluate(() => {
    const body = document.querySelector(".tl__body")
    const names = document.querySelector(".tl__names")
    if (!body) return []
    const br = body.getBoundingClientRect()
    const minX = Math.max(br.left + 8, (names?.getBoundingClientRect().right ?? br.left) + 8)
    const maxX = br.right - 8
    const out = []
    const pushIfClear = (lane, left, right, key) => {
      if (out.some(c => c.key === key)) return
      const lr = lane.getBoundingClientRect()
      if (lr.height < 10 || lr.bottom <= br.top || lr.top >= br.bottom - 10) return
      const x0 = Math.max(left + 4, minX)
      const x1 = Math.min(right - 4, maxX)
      if (x1 - x0 < 12) return
      const clips = [...lane.querySelectorAll(".clip")].map(c => c.getBoundingClientRect())
      const x = (x0 + x1) / 2
      const x2 = x1 - x0 >= 24 ? Math.min(x1 - 2, x + 6) : x
      const y = lr.top + lr.height / 2
      if (clips.some(cr => (x >= cr.left - 3 && x <= cr.right + 3) || (x2 >= cr.left - 3 && x2 <= cr.right + 3))) return
      out.push({ key, x, x2, y })
    }
    const lanes = [...document.querySelectorAll(".tl__lane:not(.tl__lane--newrow)")]
    const plays = [...document.querySelectorAll(".tl__playblock")].map((p, i) => ({ i, r: p.getBoundingClientRect() }))
    lanes.forEach((lane, r) => {
      if (lane.classList.contains("tl__lane--blocked")) {
        for (const p of plays) pushIfClear(lane, p.r.left, p.r.right, `blocked:${r}:${p.i}`)
      }
      lane.querySelectorAll(".tl__no").forEach((no, i) => {
        const nr = no.getBoundingClientRect()
        pushIfClear(lane, nr.left, nr.right, `no:${r}:${i}`)
      })
    })
    return out.slice(0, 2)
  })
  const whyOpen = () => page.evaluate(() => {
    const tip = document.querySelector(".tl__why")
    return !!tip && !tip.hidden && tip.classList.contains("is-open") ? tip.textContent?.trim() || "" : null
  })
  const headX = () => page.evaluate(() => document.querySelector(".tl__head")?.getBoundingClientRect().left ?? null)
  if (deadCells.length) {
    const cellA = deadCells[0]
    // Park playhead away from cell A on a blank part of the ruler so we can verify 1st click moves it
    const rulerPark = await page.evaluate(ax => {
      const strip = document.querySelector(".tl__strip")
      const names = document.querySelector(".tl__names")
      if (!strip) return null
      const sr = strip.getBoundingClientRect()
      const minX = Math.max(sr.left + 8, (names?.getBoundingClientRect().right ?? sr.left) + 8)
      const cand = Math.abs(ax - (minX + 16)) > 40 ? minX + 16 : Math.min(sr.right - 16, minX + 200)
      return { x: cand, y: sr.top + 8 }
    }, cellA.x)
    if (rulerPark) {
      await page.mouse.move(rulerPark.x, rulerPark.y)
      await page.mouse.down()
      await page.mouse.up()
      await page.waitForTimeout(550)
    }
    const headBefore = await headX()
    await page.mouse.move(cellA.x, cellA.y)
    await page.mouse.down()
    await page.mouse.up()
    await page.waitForTimeout(550)
    assert.equal(await whyOpen(), null, "First click in a dead cell must not open .tl__why")
    const headAfter = await headX()
    if (headBefore != null && headAfter != null && Math.abs(cellA.x - headBefore) > 25) {
      assert.ok(Math.abs(headAfter - headBefore) > 5, `First click in a dead cell should move playhead (${headBefore} → ${headAfter})`)
    }
    // Second click in the same dead cell (slightly offset when wide enough) opens .tl__why
    await page.mouse.move(cellA.x2, cellA.y)
    await page.mouse.down()
    await page.mouse.up()
    await page.waitForTimeout(250)
    const tipA = await whyOpen()
    assert.ok(tipA && tipA.length > 0, "Second click in the same dead cell must open .tl__why with text")

    if (deadCells.length > 1) {
      const cellB = deadCells[1]
      await page.mouse.move(cellB.x, cellB.y)
      await page.mouse.down()
      await page.mouse.up()
      await page.waitForTimeout(250)
      assert.equal(await whyOpen(), null, "First click in a different dead cell must dismiss A's tooltip without opening B's")
      await page.mouse.move(cellB.x2, cellB.y)
      await page.mouse.down()
      await page.mouse.up()
      await page.waitForTimeout(250)
      const tipB = await whyOpen()
      assert.ok(tipB && tipB.length > 0, "Second click in dead cell B must open .tl__why")
    }

    // Escape dismisses tooltip and resets arm; clicking ruler disarms an armed cell
    await page.keyboard.press("Escape")
    await page.waitForTimeout(250)
    assert.equal(await whyOpen(), null, "Escape dismisses .tl__why")
    await page.mouse.move(cellA.x, cellA.y)
    await page.mouse.down()
    await page.mouse.up()
    await page.waitForTimeout(160)
    assert.equal(await whyOpen(), null, "First click after dismiss only arms dead cell A again")
    if (rulerPark) {
      await page.mouse.move(rulerPark.x, rulerPark.y)
      await page.mouse.down()
      await page.mouse.up()
      await page.waitForTimeout(160)
    }
    await page.mouse.move(cellA.x, cellA.y)
    await page.mouse.down()
    await page.mouse.up()
    await page.waitForTimeout(200)
    assert.equal(await whyOpen(), null, "Clicking the ruler disarms dead cell A so next click is a 1st click")
    await page.keyboard.press("Escape")
    await page.waitForTimeout(250)
  } else {
    console.log("   (no visible dead cells found in starter scene; skipping 3b2 click)")
  }

  // 3c. Semantic timeline clip & gutter pip colors (ADR-0084)
  console.log("3c. Semantic timeline clip & gutter pip colors")
  const CHAIN_SEL = '.clip[title*="shift + set_color"]'
  const VT_SEL = '.clip[title*="set_value"]'
  const CAM_SEL = '.clip[title*="scale + move_to"]'
  const colorCheck = await page.evaluate(({ chainSel, vtSel, camSel }) => ({
    appear: document.querySelectorAll(".clip--appear").length,
    animate: document.querySelectorAll(".clip--animate").length,
    depart: document.querySelectorAll(".clip--depart").length,
    legacyClip: document.querySelectorAll(".clip--blue, .clip--teal, .clip--purple, .clip--yellow, .clip--muted").length,
    vtIsAnimate: !!document.querySelector(`${vtSel}.clip--animate`),
    camIsAnimate: !!document.querySelector(`${camSel}.clip--animate`),
    hasChain: !!document.querySelector(chainSel),
    pipAppear: document.querySelectorAll(".cm-tl-line--appear").length,
    pipAnimate: document.querySelectorAll(".cm-tl-line--animate").length,
    pipDepart: document.querySelectorAll(".cm-tl-line--depart").length,
    pipMuted: document.querySelectorAll(".cm-tl-line--muted").length,
    pipInk: document.querySelectorAll(".cm-tl-line--ink").length,
    legacyPip: document.querySelectorAll(".cm-tl-line--blue, .cm-tl-line--teal, .cm-tl-line--purple, .cm-tl-line--yellow").length,
  }), { chainSel: CHAIN_SEL, vtSel: VT_SEL, camSel: CAM_SEL })
  assert.ok(colorCheck.appear > 0 && colorCheck.animate > 0 && colorCheck.depart > 0, `Missing semantic clips: ${JSON.stringify(colorCheck)}`)
  assert.equal(colorCheck.legacyClip, 0, "No legacy clip color classes remain")
  assert.ok(colorCheck.hasChain, "Chained shift + set_color clip found")
  assert.ok(colorCheck.vtIsAnimate, "ValueTracker set_value clip is .clip--animate")
  assert.ok(colorCheck.camIsAnimate, "Camera scale + move_to clip is .clip--animate")
  assert.ok(colorCheck.pipAppear + colorCheck.pipAnimate + colorCheck.pipDepart + colorCheck.pipMuted + colorCheck.pipInk > 0, "Gutter pips rendered")
  assert.equal(colorCheck.legacyPip, 0, "No legacy gutter pip color classes remain")

  // 3d. Chained .animate inspector & drawer flows (ADR-0083)
  console.log("3d. Chained .animate inspector, danger hover color, Add change, ValueTracker, and camera filters")
  // Expand all rows if folded so chained/ValueTracker/camera rows are visible.
  // Scroll back to 0 first so .tl__corner / .tl__fold is on screen (it scrolls off-left per ADR-0079).
  await page.evaluate(() => {
    const body = document.querySelector(".tl__body")
    const ruler = document.querySelector(".tl__rulerbox")
    if (body) body.scrollLeft = 0
    if (ruler) ruler.scrollLeft = 0
  })
  await page.waitForTimeout(150)
  const foldBtn = page.locator(".tl__fold")
  if (await foldBtn.isVisible().catch(() => false)) {
    const foldTxt = await foldBtn.textContent()
    if (/Collapsed/i.test(foldTxt || "")) {
      await realClick(page, foldBtn)
      await page.waitForFunction(() => /Expanded/i.test(document.querySelector(".tl__fold")?.textContent || ""), { timeout: 3000 })
      await page.waitForTimeout(350)
    }
  }
  // 1) Read-only ValueTracker & camera checks while FeatureDemo is fully baked and idle
  await scrollClipIntoView(page, VT_SEL)
  await realClick(page, page.locator(VT_SEL).first())
  await page.waitForSelector(".tl__inspector .tl__chain", { timeout: 5000 })
  await page.waitForTimeout(450)
  assert.equal(await page.locator(".tl__inspector .tl__chain-add").count(), 0, "ValueTracker hides + button")
  assert.equal(await page.locator(".tl__inspector .tl__menu-chip--fixed").count(), 1, "ValueTracker chip is fixed")
  await page.keyboard.press("Escape")
  await page.waitForSelector(".tl__inspector", { state: "detached", timeout: 2500 })

  await scrollClipIntoView(page, CAM_SEL)
  await realClick(page, page.locator(CAM_SEL).first())
  await page.waitForSelector(".tl__inspector .tl__chain-add", { timeout: 5000 })
  await page.waitForTimeout(450)
  await realClick(page, page.locator(".tl__inspector .tl__chain-add"))
  await page.waitForSelector(".tl__drawer-portal", { timeout: 5000 })
  await page.waitForTimeout(450)
  const camOpts = await page.locator(".tl__drawer-portal .tl__typesel-opt[role='menuitem']").allTextContents()
  assert.deepEqual(camOpts.map(s => s.trim()), ["Move", "Move to", "Rotate", "Scale"], "Camera Add change filters to 4 options")
  await page.keyboard.press("Escape")
  await page.waitForSelector(".tl__drawer-portal", { state: "detached", timeout: 2500 })
  await page.keyboard.press("Escape")
  await page.waitForSelector(".tl__inspector", { state: "detached", timeout: 2500 })

  // 2) Mutating chained .animate check (shift + set_color)
  await scrollClipIntoView(page, CHAIN_SEL)
  await realClick(page, page.locator(CHAIN_SEL).first())
  await page.waitForSelector(".tl__inspector .tl__chain", { timeout: 5000 })
  await page.waitForTimeout(450)
  assert.equal(await page.locator(".tl__inspector .tl__chain-step").count(), 2, "2 chain steps")
  assert.equal(await page.locator(".tl__inspector .tl__chain-sep").count(), 1, "1 + separator")
  assert.equal(await page.locator(".tl__inspector .tl__chain-add").count(), 1, "+ button shown")
  assert.equal(await page.locator(".tl__inspector .tl__chain-time").count(), 1, "run_time chip shown")
  assert.equal(await page.locator(".tl__inspector .tl__menu-chip .tl__menu-chip-x").count(), 0, "No × inside method chips")

  // Link drawer: header role, chosen highlight, red danger hover (CSS specificity), alignment past rail, two-step Escape
  await realClick(page, page.locator(".tl__inspector .tl__chain-step .tl__menu-chip").first())
  await page.waitForSelector(".tl__drawer-portal", { timeout: 5000 })
  await page.waitForTimeout(450)
  const drawerAlign = await page.evaluate(() => {
    const portal = document.querySelector(".tl__drawer-portal")
    const rail = document.querySelector(".app__rail")
    const pr = portal?.getBoundingClientRect(), rr = rail?.getBoundingClientRect()
    return { pLeft: pr?.left ?? 0, rRight: rr?.right ?? 0, pTop: pr?.top ?? 0 }
  })
  assert.ok(drawerAlign.pLeft >= drawerAlign.rRight - 1, `Drawer should stay clear of rail (${drawerAlign.pLeft} vs ${drawerAlign.rRight})`)
  const headText = (await page.locator(".tl__drawer-portal .tl__typesel-head[role='presentation']").textContent())?.trim()
  assert.equal(headText, "Change It", "Drawer header is Change It with role=presentation")
  const chosenText = (await page.locator(".tl__drawer-portal .tl__typesel-opt--chosen").textContent())?.trim()
  assert.equal(chosenText, "Move", "Current link Move is highlighted as chosen")
  const dangerOpt = page.locator(".tl__drawer-portal .tl__typesel-opt--danger")
  assert.equal((await dangerOpt.textContent())?.trim(), "Remove", "Danger option is Remove")
  const db = await dangerOpt.boundingBox()
  await page.mouse.move(db.x + db.width / 2, db.y + db.height / 2)
  await page.waitForTimeout(200)
  const dangerRgb = await dangerOpt.evaluate(n => getComputedStyle(n).color)
  const m = dangerRgb.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/)
  assert.ok(m && Number(m[1]) > Number(m[3]), `Remove hover color should be red, got ${dangerRgb}`)
  // Clicking non-selectable header keeps drawer open
  await realClick(page, page.locator(".tl__drawer-portal .tl__typesel-head"))
  await page.waitForTimeout(150)
  assert.equal(await page.locator(".tl__drawer-portal").count(), 1, "Clicking drawer header does not close drawer")
  // Escape closes drawer first while inspector stays open
  await page.keyboard.press("Escape")
  await page.waitForSelector(".tl__drawer-portal", { state: "detached", timeout: 2500 })
  assert.equal(await page.locator(".tl__inspector").count(), 1, "Inspector stays open after closing drawer")

  // Add change -> Opacity -> pill widens -> Undo contracts back to 2 steps
  const wBeforeAdd = await page.locator(".tl__inspector--pill").evaluate(n => n.getBoundingClientRect().width)
  await realClick(page, page.locator(".tl__inspector .tl__chain-add"))
  await page.waitForSelector(".tl__drawer-portal", { timeout: 5000 })
  await page.waitForTimeout(450)
  assert.equal((await page.locator(".tl__drawer-portal .tl__typesel-head[role='presentation']").textContent())?.trim(), "Add change")
  assert.equal(await page.locator(".tl__drawer-portal .tl__typesel-opt--danger").count(), 0, "Add change has no Remove row")
  await realClick(page, page.locator(".tl__drawer-portal .tl__typesel-opt[role='menuitem']", { hasText: "Opacity" }))
  await page.waitForFunction(() => document.querySelectorAll(".tl__inspector .tl__chain-step").length === 3, { timeout: 5000 })
  await page.waitForTimeout(450)
  const wAfterAdd = await page.locator(".tl__inspector--pill").evaluate(n => n.getBoundingClientRect().width)
  assert.ok(wAfterAdd > wBeforeAdd + 20, `Expected adding chained method to widen pill (${wBeforeAdd} → ${wAfterAdd})`)
  await page.keyboard.press(UNDO_KEY)
  await page.waitForFunction(() => document.querySelectorAll(".tl__inspector .tl__chain-step").length === 2, { timeout: 5000 })
  await page.waitForTimeout(450)
  const wAfterUndo = await page.locator(".tl__inspector--pill").evaluate(n => n.getBoundingClientRect().width)
  assert.ok(wAfterUndo < wAfterAdd - 15, `Expected Undo to contract pill (${wAfterAdd} → ${wAfterUndo})`)
  await page.keyboard.press("Escape")
  await page.waitForSelector(".tl__inspector", { state: "detached", timeout: 2500 })
  await page.waitForTimeout(1800)
  await page.waitForSelector(CAM_SEL, { state: "attached", timeout: 15000 })

  // 3e. Parallax shadow direction, 1:1 scroll lockstep, bottom-row visibility, and clicking another clip beside the open pill
  console.log("3e. Parallax shadow left/right, 1:1 timeline scroll travel, bottom-row visibility, and sibling clip click")
  await page.evaluate(() => {
    const body = document.querySelector(".tl__body")
    if (body) { body.scrollTop = 0; body.scrollLeft = 0 }
  })
  await page.waitForTimeout(200)
  await realClick(page, page.locator(".clip").first())
  await page.waitForSelector(".tl__inspector--pill", { timeout: 5000 })
  await page.waitForTimeout(450)
  const sxLeft = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector(".tl__inspector--pill")).getPropertyValue("--pill-shadow-x")))
  // Scroll the timeline right and assert the floating pill travels left 1:1 with it (not pinned to the frame)
  const scrollTrackBefore = await page.evaluate(() => {
    const body = document.querySelector(".tl__body")
    const ins = document.querySelector(".tl__inspector--pill")
    return { sl: body.scrollLeft, left: ins.getBoundingClientRect().left }
  })
  await page.evaluate(() => { document.querySelector(".tl__body").scrollLeft += 120 })
  await page.waitForTimeout(200)
  const scrollTrackAfter = await page.evaluate(() => {
    const body = document.querySelector(".tl__body")
    const ins = document.querySelector(".tl__inspector--pill")
    return { sl: body.scrollLeft, left: ins.getBoundingClientRect().left }
  })
  const dScroll = scrollTrackAfter.sl - scrollTrackBefore.sl
  const dPill = scrollTrackBefore.left - scrollTrackAfter.left
  assert.ok(dScroll > 50 && Math.abs(dPill - dScroll) <= 2, `Expected pill to travel 1:1 with scroll (dScroll=${dScroll}, dPill=${dPill})`)
  await page.evaluate(() => { document.querySelector(".tl__body").scrollLeft = 0 })
  await page.waitForTimeout(200)
  // Scroll far left so the clip moves right toward the right side of the viewport (or click a rightmost visible clip)
  const rightClipBox = await page.evaluate(() => {
    const body = document.querySelector(".tl__body")
    const br = body.getBoundingClientRect()
    const pillR = document.querySelector(".tl__inspector--pill")?.getBoundingClientRect()
    const clips = [...document.querySelectorAll(".clip")].map(el => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 12 && r.left > br.left + 120 && r.right < br.right - 20 && r.top > br.top && r.bottom < br.bottom - 10)
      .filter(({ r }) => !pillR || r.bottom < pillR.top - 4 || r.top > pillR.bottom + 4 || r.left > pillR.right + 4)
      .sort((a, b) => b.r.left - a.r.left)
    const c = clips[0]
    return c ? { x: c.r.left + c.r.width / 2, y: c.r.top + c.r.height / 2 } : null
  })
  if (rightClipBox) {
    await page.mouse.move(rightClipBox.x, rightClipBox.y)
    await page.mouse.down()
    await page.mouse.up()
    await page.waitForTimeout(550)
    const sxRight = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector(".tl__inspector--pill")).getPropertyValue("--pill-shadow-x")))
    assert.ok(sxLeft < 0 || sxRight > sxLeft, `Expected parallax shadow to shift rightward (${sxLeft} → ${sxRight})`)
  }
  await page.keyboard.press("Escape")
  await page.waitForSelector(".tl__inspector", { state: "detached", timeout: 2500 })

  // Bottom-most row clip inspector stays completely inside viewport
  const bottomClipSel = await page.evaluate(() => {
    const lanes = [...document.querySelectorAll(".tl__lane:not(.tl__lane--newrow)")]
    const body = document.querySelector(".tl__body")
    for (let i = lanes.length - 1; i >= 0; i--) {
      const c = lanes[i].querySelector(".clip")
      if (c) {
        if (body) body.scrollTop = body.scrollHeight
        return i
      }
    }
    return -1
  })
  if (bottomClipSel >= 0) {
    await page.waitForTimeout(250)
    const bottomClip = page.locator(".tl__lane:not(.tl__lane--newrow)").nth(bottomClipSel).locator(".clip").first()
    await scrollClipIntoView(page, `.tl__lane:not(.tl__lane--newrow):nth-child(${bottomClipSel + 1}) .clip`)
    await realClick(page, bottomClip)
    await page.waitForSelector(".tl__inspector--pill", { timeout: 5000 })
    await page.waitForTimeout(500)
    const bCheck = await page.evaluate(() => {
      const ir = document.querySelector(".tl__inspector--pill")?.getBoundingClientRect()
      return { bottom: ir?.bottom ?? 9999, top: ir?.top ?? -1, vh: window.innerHeight }
    })
    assert.ok(bCheck.top >= 0 && bCheck.bottom <= bCheck.vh - 6, `Bottom-row pill should be visible inside viewport (${JSON.stringify(bCheck)})`)
    await page.keyboard.press("Escape")
    await page.waitForSelector(".tl__inspector", { state: "detached", timeout: 2500 })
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

  // 4. Row label click -> over-row inspector (stays full-width sliding band with no pip) -> type drawer -> Escape
  console.log("4. Row label click → over-row full-width band (no pip) → type drawer → Escape")
  await page.evaluate(() => {
    const body = document.querySelector(".tl__body")
    if (body) { body.scrollTop = 0; body.scrollLeft = 0 }
  })
  await page.waitForTimeout(200)
  const editableIdx = await openEditableTypeSelector()
  assert.ok(editableIdx >= 0, "Found at least one row with a changeable (non-fixed) type")
  const overCheck = await page.evaluate(() => {
    const ins = document.querySelector(".tl__inspector--over")
    const frame = document.querySelector(".tl__frame")
    return {
      isOver: !!ins,
      hasPip: !!ins?.querySelector(".tl__pill-pip"),
      w: ins?.getBoundingClientRect().width ?? 0,
      frameW: frame?.getBoundingClientRect().width ?? 0,
    }
  })
  assert.ok(overCheck.isOver, "Row inspector preserves .tl__inspector--over")
  assert.equal(overCheck.hasPip, false, "Row inspector must not render a pill pip")
  assert.ok(overCheck.w >= overCheck.frameW - 2, `Row inspector stays full width (${overCheck.w} vs ${overCheck.frameW})`)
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

  // Style card highlighted and edit button opens editor (wait for screen slide to settle after immediate band.clearAll())
  const cardOn = page.locator(".style-card--on").first()
  await cardOn.waitFor({ state: "visible", timeout: 5000 })
  await page.waitForTimeout(450)
  await realClick(page, cardOn.locator(".style-card__edit"))
  await page.waitForSelector(".style__left.is-editing", { timeout: 5000 })
  await realClick(page, page.locator(".style__back"))
  await page.waitForTimeout(250)
  await realClick(page, page.locator(".app__rail-item[data-view=code]"))
  await page.waitForTimeout(350)

  // 6. Mobile (390x844) & reduced motion checks
  console.log("6. Mobile (390×844) uncapped pill travels 1:1 with scroll to reveal Done/Delete & prefers-reduced-motion")
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(300)
  await scrollClipIntoView(page, CHAIN_SEL)
  await realClick(page, page.locator(CHAIN_SEL).first())
  await page.waitForSelector(".tl__inspector--pill", { timeout: 5000 })
  await page.waitForTimeout(450)
  const mobBefore = await page.evaluate(() => {
    const body = document.querySelector(".tl__body")
    const ir = document.querySelector(".tl__inspector--pill")?.getBoundingClientRect()
    return { sl: body.scrollLeft, left: ir?.left ?? -1, right: ir?.right ?? -1, width: ir?.width ?? 0, vw: window.innerWidth }
  })
  assert.ok(mobBefore.width > mobBefore.vw, `Wide chained pill keeps full uncapped width on mobile (${mobBefore.width} vs ${mobBefore.vw})`)
  assert.ok(mobBefore.left >= 0 && mobBefore.left < mobBefore.vw, `Mobile pill starts visible at left (${JSON.stringify(mobBefore)})`)
  const scrollBy = Math.ceil(mobBefore.right - mobBefore.vw + 16)
  await page.evaluate(dx => { document.querySelector(".tl__body").scrollLeft += dx }, scrollBy)
  await page.waitForTimeout(250)
  const mobAfter = await page.evaluate(() => {
    const body = document.querySelector(".tl__body")
    const ir = document.querySelector(".tl__inspector--pill")?.getBoundingClientRect()
    const del = document.querySelector(".tl__inspector--pill .tl__menu-delete")?.getBoundingClientRect()
    return { sl: body.scrollLeft, right: ir?.right ?? 9999, delRight: del?.right ?? 9999, vw: window.innerWidth }
  })
  assert.ok(mobAfter.delRight <= mobAfter.vw, `Scrolling timeline brings Delete into view on mobile (${JSON.stringify(mobAfter)})`)
  await page.keyboard.press("Escape")
  await page.waitForSelector(".tl__inspector", { state: "detached", timeout: 2500 })

  const rmCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" })
  const rmPage = await rmCtx.newPage()
  rmPage.on("pageerror", err => { console.error("RM PAGEERROR:", err.message); pageErrors.push(err.message) })
  rmPage.on("console", msg => { if (msg.type() === "error") { console.error("RM CONSOLE ERROR:", msg.text()); consoleErrors.push(msg.text()) } })
  await rmPage.goto(`${BASE_URL}${SIGN_IN_PATH}`, { waitUntil: "domcontentloaded" })
  await rmPage.waitForSelector("[data-controller~=editor]", { timeout: 25000 })
  await rmPage.goto(`${BASE_URL}/editor?view=code`, { waitUntil: "domcontentloaded" })
  await rmPage.waitForSelector("[data-controller~=editor]:not(.app--loading):not(.app--revealing)", { timeout: 45000 })
  await rmPage.waitForSelector(".clip", { timeout: 15000 })
  await realClick(rmPage, rmPage.locator(".clip").first())
  await rmPage.waitForSelector(".tl__inspector--pill", { timeout: 5000 })
  await rmPage.keyboard.press("Escape")
  await rmPage.waitForSelector(".tl__inspector", { state: "detached", timeout: 1000 })
  await rmCtx.close()

  assert.equal(pageErrors.length, 0, `pageerrors: ${pageErrors.join("; ")}`)
  assert.equal(consoleErrors.length, 0, `console.errors: ${consoleErrors.join("; ")}`)
  console.log("✓ All Playwright smoke checks passed (0 pageerror, 0 console.error)")
} finally {
  if (pageErrors.length) console.error("Captured pageErrors:", pageErrors)
  if (consoleErrors.length) console.error("Captured consoleErrors:", consoleErrors)
  await browser.close()
}
