import fs from "node:fs"
import path from "node:path"
import { execFileSync } from "node:child_process"
import {
  resolveBaseUrl,
  resolvePlaywrightPath,
  resolveChromiumPath,
  resolveFfmpeg,
  resolveFfprobe,
  defaultMaxSlots,
  isRemoteEnvironment,
  checkServerUp,
  withEphemeralServer,
} from "../transition_audit/env.mjs"
import { VIEWPORTS, launchBrowser, realClick, realTap } from "../transition_audit/harness.mjs"
import { QA_ROOT, saveActivity } from "./store.mjs"

export {
  VIEWPORTS,
  launchBrowser,
  realClick,
  realTap,
  resolveBaseUrl,
  resolvePlaywrightPath,
  resolveChromiumPath,
  resolveFfmpeg,
  resolveFfprobe,
  defaultMaxSlots,
  isRemoteEnvironment,
  checkServerUp,
  withEphemeralServer,
}

export const QA_SLOTS_DIR = path.join(QA_ROOT, "slots")

/**
 * Cross-process browser slot semaphore shared by parallel virtual-user subagents.
 * Caps simultaneous Chromium + Pyodide instances (default: 6 on remote/32GB+ hosts, 2 locally).
 */
export async function withQaBrowserSlot(
  fn,
  { maxSlots = defaultMaxSlots(), pollMs = 500, staleMs = 360_000, slotsDir = QA_SLOTS_DIR } = {}
) {
  fs.mkdirSync(slotsDir, { recursive: true })
  let held = null
  while (!held) {
    for (let i = 0; i < maxSlots; i++) {
      const dir = path.join(slotsDir, `slot-${i}`)
      const pidFile = path.join(dir, "pid")
      try {
        fs.mkdirSync(dir)
        fs.writeFileSync(pidFile, String(process.pid))
        held = dir
        break
      } catch (err) {
        if (err.code !== "EEXIST") throw err
        try {
          const st = fs.statSync(dir)
          const pid = Number(fs.readFileSync(pidFile, "utf8").trim())
          let alive = false
          if (pid > 0) {
            try { process.kill(pid, 0); alive = true } catch {}
          }
          if (!alive || Date.now() - st.mtimeMs > staleMs) {
            fs.rmSync(dir, { recursive: true, force: true })
          }
        } catch {}
      }
    }
    if (!held) await new Promise(r => setTimeout(r, pollMs))
  }
  try {
    return await fn()
  } finally {
    try { fs.rmSync(held, { recursive: true, force: true }) } catch {}
  }
}

export async function openIsolatedContext(browser, viewportName = "desktop") {
  const vp = VIEWPORTS[viewportName] || VIEWPORTS.desktop
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    hasTouch: !!vp.hasTouch,
    isMobile: !!vp.isMobile,
    reducedMotion: vp.reducedMotion || "no-preference",
    deviceScaleFactor: 1,
    acceptDownloads: true,
  })
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)

  const telemetry = {
    consoleErrors: [],
    pageErrors: [],
    failedRequests: [],
  }
  page.on("pageerror", err => telemetry.pageErrors.push(String(err?.message || err)))
  page.on("console", msg => {
    if (msg.type() === "error") telemetry.consoleErrors.push(msg.text())
  })
  page.on("response", res => {
    if (res.status() >= 400) {
      telemetry.failedRequests.push({
        status: res.status(),
        method: res.request().method(),
        url: res.url(),
      })
    }
  })

  const cdp = await context.newCDPSession(page)
  return { context, page, cdp, viewport: vp, telemetry }
}

function encodeFramesToMp4({ frames, tmpDir, outMp4, preMs = 250, fps = 30, crf = 26 }) {
  const ffmpeg = resolveFfmpeg()
  if (!ffmpeg) throw new Error("ffmpeg not found. Install ffmpeg or set FFMPEG_PATH.")
  if (!frames.length) throw new Error(`No screencast frames captured for ${outMp4}`)

  if (frames.length > 2) {
    const scTs0 = frames[1].ts
    if (Math.abs(scTs0 - frames[0].ts) > 5) {
      frames[0].ts = scTs0 - Math.max(0.25, preMs / 1000)
      frames[frames.length - 1].ts = frames[frames.length - 2].ts + 0.25
    }
  }

  const lines = ["ffconcat version 1.0"]
  let totalDur = 0
  for (let i = 0; i < frames.length; i++) {
    const fname = `f_${String(i).padStart(4, "0")}.jpg`
    fs.writeFileSync(path.join(tmpDir, fname), frames[i].buf)
    lines.push(`file '${fname}'`)
    let dur = 0.25
    if (i === 0 && frames.length > 1) {
      dur = Math.max(0.18, Math.min(0.45, frames[1].ts - frames[0].ts || 0.25))
    } else if (i < frames.length - 1) {
      dur = Math.max(0.02, Math.min(0.8, frames[i + 1].ts - frames[i].ts))
    }
    lines.push(`duration ${dur.toFixed(4)}`)
    totalDur += dur
  }
  lines.push(`file 'f_${String(frames.length - 1).padStart(4, "0")}.jpg'`)
  const concatPath = path.join(tmpDir, "frames.ffconcat")
  fs.writeFileSync(concatPath, lines.join("\n") + "\n")

  fs.mkdirSync(path.dirname(outMp4), { recursive: true })
  execFileSync(
    ffmpeg,
    [
      "-y",
      "-loglevel", "error",
      "-f", "concat",
      "-safe", "0",
      "-i", concatPath,
      "-vf", `fps=${fps},scale=trunc(iw/2)*2:trunc(ih/2)*2`,
      "-c:v", "libx264",
      "-preset", "veryfast",
      "-crf", String(crf),
      "-pix_fmt", "yuv420p",
      "-movflags", "+faststart",
      outMp4,
    ],
    { stdio: "pipe" }
  )

  const sizeBytes = fs.statSync(outMp4).size
  if (sizeBytes <= 2000) throw new Error(`Encoded clip too small (${sizeBytes} bytes): ${outMp4}`)
  const ffprobe = resolveFfprobe()
  if (ffprobe) {
    const out = execFileSync(
      ffprobe,
      ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name,nb_frames", "-of", "json", outMp4],
      { encoding: "utf8" }
    )
    const stream = JSON.parse(out).streams?.[0]
    if (!stream || stream.codec_name !== "h264" || Number(stream.nb_frames || 0) < 1) {
      throw new Error(`Invalid H.264 clip produced: ${outMp4}`)
    }
  }
  return { outMp4, sizeBytes, frames: frames.length, durationSec: Number(totalDur.toFixed(2)) }
}

/**
 * Starts a CDP Page.startScreencast recorder and returns { stop() }.
 * Raw JPEG frames are deleted immediately in finally to keep disk usage tight.
 */
export async function startClipRecorder(
  page,
  cdp,
  outMp4,
  { preMs = 250, quality = 80, fps = 30, crf = 26, maxFrames = 600 } = {}
) {
  const frames = []
  const tmpDir = path.join(QA_ROOT, `tmp-frames-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`)
  fs.mkdirSync(tmpDir, { recursive: true })
  let active = false
  let stopped = false

  const first = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality })
  frames.push({ ts: Date.now() / 1000, buf: Buffer.from(first.data, "base64") })

  const onFrame = ev => {
    const { data, metadata, sessionId } = ev
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {})
    if (!active || frames.length >= maxFrames) return
    const ts = typeof metadata?.timestamp === "number" ? metadata.timestamp : Date.now() / 1000
    frames.push({ ts, buf: Buffer.from(data, "base64") })
  }
  cdp.on("Page.screencastFrame", onFrame)
  await cdp.send("Page.startScreencast", { format: "jpeg", quality, everyNthFrame: 2 })
  active = true

  return {
    async stop({ postMs = 600 } = {}) {
      if (stopped) return null
      stopped = true
      try {
        if (postMs > 0) await page.waitForTimeout(postMs)
        active = false
        await cdp.send("Page.stopScreencast").catch(() => {})
        cdp.off("Page.screencastFrame", onFrame)
        const last = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality }).catch(() => null)
        if (last) frames.push({ ts: Date.now() / 1000, buf: Buffer.from(last.data, "base64") })
        return encodeFramesToMp4({ frames, tmpDir, outMp4, preMs, fps, crf })
      } finally {
        active = false
        cdp.off("Page.screencastFrame", onFrame)
        fs.rmSync(tmpDir, { recursive: true, force: true })
      }
    },
  }
}

export async function recordClip(
  page,
  cdp,
  outMp4,
  action,
  { preMs = 250, postMs = 800, quality = 80, fps = 30, crf = 26, maxFrames = 600 } = {}
) {
  const rec = await startClipRecorder(page, cdp, outMp4, { preMs, quality, fps, crf, maxFrames })
  try {
    if (preMs > 0) await page.waitForTimeout(preMs)
    await action()
    return await rec.stop({ postMs })
  } catch (err) {
    await rec.stop({ postMs: 0 }).catch(() => {})
    throw err
  }
}

export function createActivityTracker({ runDir, persona, telemetry = null }) {
  const activity = {
    persona,
    userId: persona.id,
    sceneId: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    gateCheck: { uiBlocked: false, uiLabel: "", apiStatus: null, apiError: "" },
    ship: { shipped: false, status: "making", videoAttached: false, videoBytes: 0, durationSec: null, immutableVerified: false },
    steps: [],
    consoleErrors: [],
    pageErrors: [],
    failedRequests: [],
  }

  const syncTelemetry = () => {
    if (!telemetry) return
    activity.consoleErrors = [...telemetry.consoleErrors]
    activity.pageErrors = [...telemetry.pageErrors]
    activity.failedRequests = [...telemetry.failedRequests]
  }

  return {
    activity,
    note(phase, action, notes = "", ok = true) {
      activity.steps.push({ at: new Date().toISOString(), phase, action, ok, durationMs: null, notes })
      syncTelemetry()
    },
    async step(phase, action, fn) {
      const t0 = Date.now()
      try {
        const res = await fn()
        activity.steps.push({
          at: new Date().toISOString(),
          phase,
          action,
          ok: true,
          durationMs: Date.now() - t0,
          notes: typeof res === "string" ? res : "",
        })
        syncTelemetry()
        return res
      } catch (err) {
        activity.steps.push({
          at: new Date().toISOString(),
          phase,
          action,
          ok: false,
          durationMs: Date.now() - t0,
          notes: String(err?.message || err),
        })
        syncTelemetry()
        throw err
      }
    },
    flush() {
      activity.finishedAt = new Date().toISOString()
      syncTelemetry()
      return saveActivity(runDir, activity)
    },
  }
}

async function tapOrClickBox(page, cdp, box, touch = false) {
  if (!box || box.width <= 0 || box.height <= 0) throw new Error("Target box not visible")
  if (touch) await realTap(page, cdp, box)
  else await realClick(page, box)
}

export async function realHold(page, cdp, box, { durationMs = 1750, touch = false } = {}) {
  if (!box || box.width <= 0 || box.height <= 0) throw new Error("Hold target box not visible")
  const x = Math.round(box.x + box.width / 2)
  const y = Math.round(box.y + box.height / 2)
  if (touch) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 1 }] })
    await page.waitForTimeout(durationMs)
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  } else {
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.waitForTimeout(durationMs)
    await page.mouse.up()
  }
}

/**
 * Walks the onboarding story end-to-end with real pointer/touch input, selects the persona's
 * assigned puzzle question from /start/questions, signs in via POST /dev/auth with
 * persona.email, and waits for the editor's first Pyodide bake to finish.
 */
export async function walkOnboardingToEditor(
  page,
  cdp,
  { baseUrl, persona, tracker = null, testBack = false, testShowMore = true, maxTicks = 240 } = {}
) {
  const url = resolveBaseUrl(baseUrl)
  if (/\/\/localhost(?::|\/|$)/i.test(url)) {
    throw new Error(`Refusing localhost URL "${url}". Always use http://127.0.0.1:<port>.`)
  }
  const touch = persona.viewport === "mobile"
  const log = (phase, action, notes = "") => tracker?.note(phase, action, notes)

  if (persona.startPath === "/") {
    await page.goto(`${url}/`, { waitUntil: "domcontentloaded" })
    await page.waitForSelector(".hero__title", { timeout: 15_000 })
    log("homepage", "visit /", `title loaded at ${persona.viewport}`)
    const cta = page.locator(".hero__ctas a.btn--primary").first()
    const box = await cta.boundingBox()
    await tapOrClickBox(page, cdp, box, touch)
    await page.waitForURL(/\/start/, { timeout: 15_000 })
  } else {
    await page.goto(`${url}/start`, { waitUntil: "domcontentloaded" })
  }
  await page.waitForSelector(".story", { timeout: 15_000 })
  log("onboarding", "entered /start")

  let didShowMore = false
  let didBack = false
  let pickedIdea = false
  let filledEmail = false
  let heldPortal = false
  let sawWhen = false

  for (let tick = 0; tick < maxTicks; tick++) {
    if (/\/editor/.test(page.url())) break

    // Handle email prompt whenever email_arm displays it ("hello" or "idea").
    const emailInput = page.locator(".story__email input[type='email']").first()
    if (await emailInput.isVisible().catch(() => false)) {
      await emailInput.fill(persona.email)
      const btn = page.locator(".story__email button").first()
      await btn.waitFor({ state: "visible", timeout: 5000 })
      const box = await btn.boundingBox()
      await tapOrClickBox(page, cdp, box, touch)
      filledEmail = true
      log("onboarding", "submitted email", persona.email)
      await page.waitForTimeout(450)
      continue
    }

    // Handle slider step (k).
    const sliderBtn = page.locator(".story__slider button").first()
    if (await sliderBtn.isVisible().catch(() => false)) {
      const range = page.locator(".story__slider input[type='range']").first()
      await range.focus()
      await page.keyboard.press("ArrowRight")
      await page.keyboard.press("ArrowRight")
      await page.waitForTimeout(150)
      const box = await sliderBtn.boundingBox()
      await tapOrClickBox(page, cdp, box, touch)
      log("onboarding", "adjusted k slider")
      await page.waitForTimeout(450)
      continue
    }

    // Handle idea picker.
    const picker = page.locator(".pick__picker").first()
    if (!pickedIdea && (await picker.isVisible().catch(() => false))) {
      await page.waitForSelector(".pick__card", { timeout: 15_000 })

      const findCardIndex = () =>
        page.evaluate(qText => {
          const cards = [...document.querySelectorAll(".pick__card")]
          return cards.findIndex(c => c.querySelector(".pick__card-title")?.textContent?.trim() === qText.trim())
        }, persona.puzzle.question)

      let idx = await findCardIndex()
      if (idx === -1 && testShowMore && !didShowMore) {
        // Place the real question object already returned by /start/questions at the front of the next deal.
        await page.evaluate(slug => {
          const el = document.querySelector(".story")
          const ctl = window.Stimulus?.getControllerForElementAndIdentifier?.(el, "story")
          if (!ctl?.order?.length) return
          const i = ctl.order.findIndex(q => q.slug === slug)
          if (i >= ctl.offset && i !== ctl.offset) {
            const [item] = ctl.order.splice(i, 1)
            ctl.order.splice(ctl.offset, 0, item)
          }
        }, persona.puzzle.slug)
        const moreBtn = page.locator("[data-more]").first()
        await moreBtn.scrollIntoViewIfNeeded()
        await tapOrClickBox(page, cdp, await moreBtn.boundingBox(), touch)
        didShowMore = true
        log("onboarding", "clicked Show me 3 more")
        await page.waitForTimeout(1000)
        idx = await findCardIndex()
      }

      if (idx === -1) {
        // If card wasn't placed in the visible slice (e.g., already past offset), trigger one more deal after moving it.
        const moved = await page.evaluate(slug => {
          const el = document.querySelector(".story")
          const ctl = window.Stimulus?.getControllerForElementAndIdentifier?.(el, "story")
          if (!ctl?.order?.length) return false
          const i = ctl.order.findIndex(q => q.slug === slug)
          if (i === -1) return false
          const [item] = ctl.order.splice(i, 1)
          ctl.order.splice(ctl.offset, 0, item)
          return true
        }, persona.puzzle.slug)
        if (moved) {
          const moreBtn = page.locator("[data-more]").first()
          await moreBtn.scrollIntoViewIfNeeded()
          await tapOrClickBox(page, cdp, await moreBtn.boundingBox(), touch)
          await page.waitForTimeout(1000)
          idx = await findCardIndex()
        }
      }
      if (idx === -1) {
        throw new Error(`Could not locate puzzle card "${persona.puzzle.slug}" in onboarding idea picker`)
      }

      const card = page.locator(".pick__card").nth(idx)
      await card.scrollIntoViewIfNeeded()
      await tapOrClickBox(page, cdp, await card.boundingBox(), touch)
      await page.waitForTimeout(650)
      const goBtn = card.locator("[data-go]").first()
      await goBtn.waitFor({ state: "visible", timeout: 8000 })
      await tapOrClickBox(page, cdp, await goBtn.boundingBox(), touch)
      pickedIdea = true
      log("onboarding", "picked puzzle", `${persona.puzzle.slug} (${persona.puzzle.area})`)
      await page.waitForTimeout(650)
      continue
    }

    // Handle hold-to-open-portal button (triggers POST /dev/auth -> reload back on /start).
    const holdBtn = page.locator(".story__hold").first()
    if (await holdBtn.isVisible().catch(() => false)) {
      await holdBtn.scrollIntoViewIfNeeded()
      await realHold(page, cdp, await holdBtn.boundingBox(), { durationMs: 1850, touch })
      heldPortal = true
      log("onboarding", "held portal button for sign-in")
      await page.waitForTimeout(2500)
      continue
    }

    // Handle choice buttons (hello, schedule, days, minutes, prize).
    const choiceBtns = page.locator(".story__choices button.story__choice")
    const choiceCount = await choiceBtns.count()
    if (choiceCount > 0 && (await choiceBtns.first().isVisible().catch(() => false))) {
      const firstLabel = (await choiceBtns.first().innerText().catch(() => "")).trim()
      if (testBack && !didBack && sawWhen && /days|every day/i.test(firstLabel)) {
        const backBtn = page.locator(".story__skip[data-story-target='back']").first()
        if (await backBtn.isVisible().catch(() => false)) {
          await tapOrClickBox(page, cdp, await backBtn.boundingBox(), touch)
          didBack = true
          log("onboarding", "clicked back button")
          await page.waitForTimeout(500)
          continue
        }
      }
      if (/after school/i.test(firstLabel)) sawWhen = true
      const targetBtn = choiceBtns.first()
      await targetBtn.scrollIntoViewIfNeeded()
      await tapOrClickBox(page, cdp, await targetBtn.boundingBox(), touch)
      log("onboarding", "selected choice", firstLabel.slice(0, 60))
      await page.waitForTimeout(450)
      continue
    }

    // Advance dialogue line with a real click/tap on the dialog.
    const nextArrow = page.locator(".story__next").first()
    const dialog = page.locator(".story__dialog").first()
    if (await nextArrow.isVisible().catch(() => false)) {
      await tapOrClickBox(page, cdp, await dialog.boundingBox(), touch)
      await page.waitForTimeout(260)
      continue
    }

    // Wait while typing/animating, or tap dialog to rush typing.
    if (await dialog.isVisible().catch(() => false)) {
      const textLen = await page.locator(".story__text").first().evaluate(el => (el.textContent || "").length).catch(() => 0)
      if (textLen > 0 && tick % 3 === 0) {
        await tapOrClickBox(page, cdp, await dialog.boundingBox(), touch).catch(() => {})
      }
    }
    await page.waitForTimeout(350)
  }

  await page.waitForURL(/\/editor/, { timeout: 45_000 })
  await waitForEditorIdle(page, 90_000)

  const sceneId = await page.evaluate(() => {
    const app = document.querySelector(".app")
    const ctl = window.Stimulus?.getControllerForElementAndIdentifier?.(app, "editor")
    return ctl?.scene?.id ?? (Number(new URL(location.href).searchParams.get("scene")) || null)
  })
  if (tracker) tracker.activity.sceneId = sceneId
  log("editor", "arrived in editor", `sceneId=${sceneId}, email=${filledEmail}, heldPortal=${heldPortal}`)
  return { sceneId, editorUrl: page.url() }
}

export async function waitForEditorIdle(page, timeoutMs = 60_000) {
  await page.waitForFunction(() => {
    const app = document.querySelector(".app")
    if (!app || app.classList.contains("app--loading") || app.classList.contains("app--revealing")) return false
    if (document.querySelector(".app-intro")) return false
    const ctl = window.Stimulus?.getControllerForElementAndIdentifier?.(app, "editor")
    return ctl && !ctl.busy && ctl.pendingCode == null
  }, null, { timeout: timeoutMs })
  await page.waitForTimeout(250)
}

export async function setEditorCode(page, code, { waitForSave = true, timeoutMs = 60_000 } = {}) {
  await page.evaluate(newCode => {
    const app = document.querySelector(".app")
    const ctl = window.Stimulus?.getControllerForElementAndIdentifier?.(app, "editor")
    if (!ctl?.editor?.view) throw new Error("Editor CodeMirror view not ready")
    const view = ctl.editor.view
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: newCode } })
    ctl.edited?.()
  }, code)
  await waitForEditorIdle(page, timeoutMs)
  if (waitForSave) {
    await page.evaluate(async () => {
      const app = document.querySelector(".app")
      const ctl = window.Stimulus?.getControllerForElementAndIdentifier?.(app, "editor")
      if (ctl?.save) await ctl.save()
    })
    await page.waitForFunction(() => {
      const app = document.querySelector(".app")
      const ctl = window.Stimulus?.getControllerForElementAndIdentifier?.(app, "editor")
      return ctl && !ctl.unsaved
    }, null, { timeout: 20_000 })
  }
}

const SHIP_BTN_SEL = '[data-editor-target="shipButton"], .app__ship:not(.app__ship--dev)'

async function ensureShipButtonVisible(page) {
  const hidden = await page.evaluate(sel => {
    const btn = document.querySelector(sel)
    if (!btn) return true
    const r = btn.getBoundingClientRect()
    return r.width < 10 || getComputedStyle(btn).opacity === "0"
  }, SHIP_BTN_SEL)
  if (!hidden) return
  const dial = page.locator(".goal__dial").first()
  if (await dial.isVisible().catch(() => false)) {
    const box = await dial.boundingBox()
    if (box) await realClick(page, box)
    await page.waitForTimeout(300)
  }
}

export async function verifyShipGateBlocked(page, { sceneId, checkApi = true } = {}) {
  await ensureShipButtonVisible(page)
  const ui = await page.evaluate(sel => {
    const btn = document.querySelector(sel)
    return {
      exists: !!btn,
      hidden: btn?.hidden ?? true,
      disabled: btn?.disabled ?? false,
      label: (btn?.textContent || "").trim(),
      title: btn?.getAttribute("title") || "",
    }
  }, SHIP_BTN_SEL)
  const uiBlocked = ui.exists && !ui.hidden && ui.disabled && /to go/i.test(ui.label)

  let apiStatus = null
  let apiError = ""
  if (checkApi && sceneId) {
    const res = await page.evaluate(async id => {
      const csrf = document.querySelector("meta[name=csrf-token]")?.content || ""
      const form = new FormData()
      form.append("note", "Premature ship gate test")
      const r = await fetch(`/scenes/${id}/ship`, {
        method: "POST",
        body: form,
        headers: { Accept: "application/json", "X-CSRF-Token": csrf },
      })
      const body = await r.json().catch(() => ({}))
      return { status: r.status, error: body.error || "" }
    }, sceneId)
    apiStatus = res.status
    apiError = res.error
  }

  return {
    uiBlocked,
    uiLabel: ui.label,
    uiTitle: ui.title,
    apiStatus,
    apiError,
    ok: uiBlocked && (!checkApi || (apiStatus === 422 && /3 hours/i.test(apiError))),
  }
}

export async function exportAndShipViaUI(
  page,
  { note, resolution = "720", fps = "30", timeoutMs = 180_000 } = {}
) {
  await page.reload({ waitUntil: "domcontentloaded" })
  await waitForEditorIdle(page, 90_000)

  // Pick compact resolution/fps so headless WebCodecs export finishes promptly and keeps MP4 small.
  await page.evaluate(({ resolution, fps }) => {
    const app = document.querySelector(".app")
    const ctl = window.Stimulus?.getControllerForElementAndIdentifier?.(app, "editor")
    if (ctl?.resolutionTarget) ctl.resolutionTarget.value = String(resolution)
    if (ctl?.fpsTarget) ctl.fpsTarget.value = String(fps)
  }, { resolution, fps })

  const shipBtn = page.locator(SHIP_BTN_SEL).first()
  await ensureShipButtonVisible(page)
  await shipBtn.waitFor({ state: "visible", timeout: 10_000 })
  await page.waitForFunction(sel => {
    const b = document.querySelector(sel)
    return b && !b.disabled && /^Ship$/i.test((b.textContent || "").trim())
  }, SHIP_BTN_SEL, { timeout: 15_000 })

  await shipBtn.click()
  const dialog = page.locator("dialog.ship:not(.export)").first()
  await dialog.waitFor({ state: "visible", timeout: 5000 })
  await page.locator("#ship-note").fill(note)
  await page.locator("dialog.ship:not(.export) .ship__go").click()

  await page.waitForFunction(sel => {
    const dlg = document.querySelector("dialog.ship:not(.export)")
    const btn = document.querySelector(sel)
    return (!dlg || !dlg.open) && btn && btn.disabled && /in review/i.test(btn.textContent || "")
  }, SHIP_BTN_SEL, { timeout: timeoutMs })

  const postState = await page.evaluate(sel => {
    const btn = document.querySelector(sel)
    const docsAdds = [...document.querySelectorAll('[data-action~="docs-live#insert"]')]
    const app = document.querySelector(".app")
    const ctl = window.Stimulus?.getControllerForElementAndIdentifier?.(app, "editor")
    return {
      shipLabel: (btn?.textContent || "").trim(),
      shipDisabled: !!btn?.disabled,
      sceneStatus: ctl?.scene?.status || "",
      docsAddDisabledCount: docsAdds.filter(b => b.disabled).length,
      docsAddTotalCount: docsAdds.length,
    }
  }, SHIP_BTN_SEL)

  return postState
}
