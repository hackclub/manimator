import fs from "node:fs"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { pathToFileURL } from "node:url"
import {
  AUDIT_DIR,
  SHEETS_DIR,
  SLOTS_DIR,
  resolveSlotsDir,
  defaultMaxSlots,
  ensureAuditDirs,
  resolveBaseUrl,
  resolvePlaywrightPath,
  resolveChromiumPath,
  resolveFfmpeg,
  resetSceneDb,
} from "./env.mjs"
import { analyzeTelemetry } from "./analyze.mjs"

export { analyzeTelemetry }

export const VIEWPORTS = {
  desktop: { width: 1440, height: 900, hasTouch: false, reducedMotion: "no-preference" },
  laptop: { width: 1280, height: 800, hasTouch: false, reducedMotion: "no-preference" },
  mobile: { width: 390, height: 844, hasTouch: true, isMobile: true, reducedMotion: "no-preference" },
  reduced: { width: 1440, height: 900, hasTouch: false, reducedMotion: "reduce" },
}

let cachedPlaywright = null
async function loadPlaywright() {
  if (cachedPlaywright) return cachedPlaywright
  const modPath = resolvePlaywrightPath()
  const mod = await import(pathToFileURL(modPath).href)
  cachedPlaywright = mod.chromium ? mod : mod.default
  return cachedPlaywright
}

let waiterSeq = 0

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return err?.code === "EPERM"
  }
}

function hasLiveHighWaiters(highWaitersDir, staleMs) {
  let entries
  try {
    entries = fs.readdirSync(highWaitersDir)
  } catch (err) {
    if (err?.code === "ENOENT") return false
    return false
  }
  let live = false
  for (const name of entries) {
    const full = path.join(highWaitersDir, name)
    let fd = null
    try {
      fd = fs.openSync(full, "r")
      const st = fs.fstatSync(fd)
      const m = /^(\d+)/.exec(name)
      const pid = m ? Number(m[1]) : Number(fs.readFileSync(fd, "utf8").trim())
      if (!isPidAlive(pid) || Date.now() - st.mtimeMs > staleMs) {
        fs.rmSync(full, { force: true })
      } else {
        live = true
      }
    } catch {} finally {
      if (fd !== null) { try { fs.closeSync(fd) } catch {} }
    }
  }
  return live
}

function registerHighWaiter(highWaitersDir) {
  fs.mkdirSync(highWaitersDir, { recursive: true, mode: 0o700 })
  let target = path.join(highWaitersDir, String(process.pid))
  for (;;) {
    try {
      fs.writeFileSync(target, String(process.pid), { flag: "wx", mode: 0o600 })
      return target
    } catch (err) {
      if (err?.code !== "EEXIST") throw err
      waiterSeq += 1
      target = path.join(highWaitersDir, `${process.pid}-${waiterSeq}`)
    }
  }
}

// Cross-process browser semaphore shared across transition-audit (priority: "high")
// and virtual-user-qa (priority: "normal"). Normal callers yield 250ms whenever a live
// high-priority waiter exists so 60fps transition shards never starve behind heavy Pyodide runs.
export async function withBrowserSlot(
  fn,
  {
    maxSlots = defaultMaxSlots(),
    pollMs = 250,
    yieldMs = 250,
    staleMs = 240_000,
    priority = "high",
    slotsDir = null,
  } = {}
) {
  const dirRoot = resolveSlotsDir(slotsDir)
  const highWaitersDir = path.join(dirRoot, "high-waiters")
  fs.mkdirSync(dirRoot, { recursive: true, mode: 0o700 })
  fs.mkdirSync(highWaitersDir, { recursive: true, mode: 0o700 })

  const tryAcquire = () => {
    for (let i = 0; i < maxSlots; i++) {
      const dir = path.join(dirRoot, `slot-${i}`)
      const pidFile = path.join(dir, "pid")
      try {
        fs.mkdirSync(dir, { mode: 0o700 })
        fs.writeFileSync(pidFile, String(process.pid), { flag: "wx", mode: 0o600 })
        return dir
      } catch (err) {
        if (err.code !== "EEXIST") throw err
        let fd = null
        try {
          fd = fs.openSync(pidFile, "r")
          const st = fs.fstatSync(fd)
          const pid = Number(fs.readFileSync(fd, "utf8").trim())
          if (!isPidAlive(pid) || Date.now() - st.mtimeMs > staleMs) {
            fs.rmSync(dir, { recursive: true, force: true })
          }
        } catch {} finally {
          if (fd !== null) { try { fs.closeSync(fd) } catch {} }
        }
      }
    }
    return null
  }

  let held = null
  let waiterFile = null
  try {
    if (priority === "high") {
      held = tryAcquire()
      if (!held) {
        waiterFile = registerHighWaiter(highWaitersDir)
        while (!held) {
          await new Promise(r => setTimeout(r, pollMs))
          held = tryAcquire()
        }
      }
    } else {
      while (!held) {
        if (hasLiveHighWaiters(highWaitersDir, staleMs)) {
          await new Promise(r => setTimeout(r, yieldMs))
          continue
        }
        held = tryAcquire()
        if (!held) await new Promise(r => setTimeout(r, pollMs))
      }
    }
  } finally {
    if (waiterFile) {
      try { fs.rmSync(waiterFile, { force: true }) } catch {}
    }
  }

  try {
    return await fn()
  } finally {
    try { fs.rmSync(held, { recursive: true, force: true }) } catch {}
  }
}

export async function launchBrowser() {
  const pw = await loadPlaywright()
  const executablePath = resolveChromiumPath(pw)
  return pw.chromium.launch({
    executablePath,
    headless: true,
    args: ["--disable-gpu-sandbox", "--no-sandbox"],
  })
}

export async function openEditorPage(browser, viewportName = "desktop", { baseUrl, userId, sceneId } = {}) {
  const url = resolveBaseUrl(baseUrl)
  const vp = VIEWPORTS[viewportName] || VIEWPORTS.desktop
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    hasTouch: vp.hasTouch,
    isMobile: !!vp.isMobile,
    reducedMotion: vp.reducedMotion,
    deviceScaleFactor: 1,
  })
  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  const consoleErrors = []
  page.on("pageerror", err => consoleErrors.push(String(err)))
  page.on("console", msg => {
    if (msg.type() === "error") consoleErrors.push(msg.text())
  })

  await page.goto(`${url}/dev/sign_in/${userId}`, { waitUntil: "domcontentloaded" })
  await page.goto(`${url}/editor?scene=${sceneId}&view=code`, { waitUntil: "domcontentloaded" })
  await waitForEditorReady(page)
  await installProbe(page)
  return { context, page, consoleErrors, viewport: vp }
}

export async function waitForEditorReady(page, timeoutMs = 60000) {
  await page.waitForFunction(() => {
    const app = document.querySelector(".app")
    const ctl = window.tlRecord?.rec?.ctl
    return (
      app &&
      !app.classList.contains("app--loading") &&
      !app.classList.contains("app--revealing") &&
      !document.querySelector(".app-intro") &&
      document.querySelectorAll(".tl__playblock").length >= 20 &&
      document.querySelectorAll(".tl__name").length >= 10 &&
      ctl &&
      !ctl.busy &&
      ctl.bakeIsCurrent?.()
    )
  }, null, { timeout: timeoutMs })
  await page.waitForTimeout(350)
}

export async function waitForBakeIdle(page, timeoutMs = 30000) {
  await page.waitForFunction(() => {
    const ctl = window.tlRecord?.rec?.ctl
    return ctl && !ctl.busy && ctl.pendingCode == null && !ctl.timelineDirty && ctl.bakeIsCurrent?.()
  }, null, { timeout: timeoutMs })
  await page.waitForTimeout(120)
}

export async function resetEditorClean(page, { baseUrl, userId, sceneId } = {}) {
  const url = resolveBaseUrl(baseUrl)
  const changed = await page.evaluate(() => {
    const ctl = window.tlRecord?.rec?.ctl
    return !!ctl && ctl.editor?.code !== ctl._origDemoCode
  })
  if (changed) {
    resetSceneDb({ userId, sceneId })
    await page.goto(`${url}/editor?scene=${sceneId}&view=code`, { waitUntil: "domcontentloaded" })
    await waitForEditorReady(page)
    await installProbe(page)
  }
  await page.evaluate(() => {
    const ctl = window.tlRecord?.rec?.ctl
    if (!ctl) return
    ctl._origDemoCode ??= ctl.editor?.code
    if (ctl.playing) ctl.setPlaying(false)
    ctl.deselect?.()
    ctl.dropPicking?.()
    ctl.closeMenuDrawer?.(true)
    ctl.dropUndo?.()
    ctl.hideBlockedWhy?.()
    if (ctl.renaming) ctl.renaming.finish(false)
    if (ctl.band?.clearAll) ctl.band.clearAll()
    else {
      ctl.closeEditMenu?.(true)
      ctl.closeMakeMenu?.(true)
      ctl.closeAddMenu?.(true)
    }
    const body = ctl.tlBodyTarget
    body.scrollTop = 0
    body.scrollLeft = 0
    ctl.ownScrolled()
    ctl.setFrame(0)
    ctl.placeBand()
  })
  await page.waitForTimeout(250)
}

// Real pointer / touch / timeline query helpers
export async function realClick(page, box) {
  if (!box) throw new Error("missing click target")
  const x = box.x + (box.width ? box.width / 2 : 0)
  const y = box.y + (box.height ? box.height / 2 : 0)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.waitForTimeout(20)
  await page.mouse.up()
}

export async function realTap(page, cdp, box) {
  if (!box) throw new Error("missing tap target")
  const x = Math.round(box.x + (box.width ? box.width / 2 : 0))
  const y = Math.round(box.y + (box.height ? box.height / 2 : 0))
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 1 }] })
  await page.waitForTimeout(25)
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
}

export async function expandAll(page) {
  await page.evaluate(() => {
    const ctl = window.tlRecord?.rec?.ctl
    if (ctl?.folding) {
      ctl.toggleFold()
      ctl.foldKey = null
      ctl.foldLanes()
    }
  })
  await page.waitForTimeout(280)
}

export async function enableFold(page) {
  await page.evaluate(() => {
    const ctl = window.tlRecord?.rec?.ctl
    if (ctl && !ctl.folding) {
      ctl.toggleFold()
      ctl.foldKey = null
      ctl.foldLanes()
    }
  })
  await page.waitForTimeout(300)
}

export async function rowLabelBox(page, name, { scrollTop = null, center = true } = {}) {
  const box = await page.evaluate(({ name, scrollTop, center }) => {
    const ctl = window.tlRecord?.rec?.ctl
    const el = [...document.querySelectorAll(".tl__name")].find(n => n.dataset.editorNameParam === name)
    if (!el || !ctl) return null
    const body = ctl.tlBodyTarget
    if (scrollTop != null) body.scrollTop = scrollTop
    else if (center) body.scrollTop = Math.max(0, el.offsetTop - body.clientHeight / 2 + 13)
    ctl.placeBand()
    const r = el.getBoundingClientRect()
    return { x: r.left, y: r.top, width: r.width, height: r.height }
  }, { name, scrollTop, center })
  await page.waitForTimeout(60)
  return box
}

export async function clipBox(page, { lane = null, line = null, fnMatch = null, scroll = true } = {}) {
  const box = await page.evaluate(({ lane, line, fnMatch, scroll }) => {
    const ctl = window.tlRecord?.rec?.ctl
    const c = (ctl?.clipEls || []).find(x => {
      if (x.add) return false
      if (lane != null && x.lane !== lane) return false
      if (line != null && x.line !== line) return false
      if (fnMatch && !String(x.name || "").includes(fnMatch)) return false
      return true
    })
    if (!c) return null
    if (scroll) {
      const body = ctl.tlBodyTarget
      const label = ctl.labelOf(c.lane)
      if (label) body.scrollTop = Math.max(0, label.offsetTop - body.clientHeight / 2 + 13)
      const xMid = ctl.px((c.start + c.end) / 2)
      ctl.scrollTimelineTo(Math.max(0, xMid - ctl.viewWidth / 2))
      ctl.headHeld = ctl.frame
      ctl.timelineScrolled()
      ctl.placeBand()
    }
    const r = c.el.getBoundingClientRect()
    return { x: r.left, y: r.top, width: r.width, height: r.height, line: c.line, lane: c.lane, section: c.section }
  }, { lane, line, fnMatch, scroll })
  await page.waitForTimeout(180)
  return box
}

export async function playBox(page, { nth = 0, kind = "play", minClips = 0, scroll = true } = {}) {
  const box = await page.evaluate(({ nth, kind, minClips, scroll }) => {
    const ctl = window.tlRecord?.rec?.ctl
    if (!ctl?.store) return null
    const list = (ctl.playEls || []).filter(p => {
      const isWait = p.el.classList.contains("tl__playblock--wait")
      if (kind === "wait" && !isWait) return false
      if (kind === "play" && isWait) return false
      const sec = ctl.store.sections[p.section]
      if (minClips && (sec?.clips?.length ?? 0) < minClips) return false
      return true
    })
    const p = list[nth] || list[0]
    if (!p) return null
    if (scroll) {
      const xMid = ctl.px((p.start + p.end) / 2)
      ctl.scrollTimelineTo(Math.max(0, xMid - ctl.viewWidth / 2))
      ctl.headHeld = ctl.frame
      ctl.timelineScrolled()
    }
    const r = p.el.getBoundingClientRect()
    return { x: r.left, y: r.top, width: r.width, height: r.height, line: p.line, section: p.section }
  }, { nth, kind, minClips, scroll })
  await page.waitForTimeout(60)
  return box
}

export const liveRect = (page, sel, textMatch = null) =>
  page.evaluate(({ sel, textMatch }) => {
    const els = [...document.querySelectorAll(sel)].filter(el => {
      const r = el.getBoundingClientRect()
      if (r.width <= 0 || r.height <= 0) return false
      if (textMatch && !(el.textContent || "").includes(textMatch)) return false
      return true
    })
    const el = els[0]
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { x: r.left, y: r.top, width: r.width, height: r.height }
  }, { sel, textMatch })

export async function waitFor(page, fn, arg = null, ms = 4000) {
  await page.waitForFunction(fn, arg, { timeout: ms }).catch(() => {})
}

export async function installProbe(page) {
  await page.evaluate(() => {
    const ctl = window.tlRecord?.rec?.ctl
    if (ctl && !ctl._origDemoCode) ctl._origDemoCode = ctl.editor?.code

    const ids = new WeakMap()
    let nextId = 1
    const idOf = el => {
      if (!el) return null
      let id = ids.get(el)
      if (!id) ids.set(el, (id = nextId++))
      return id
    }
    const r1 = n => (Number.isFinite(n) ? Math.round(n * 100) / 100 : null)
    const parseInset = cp => {
      if (!cp || !cp.startsWith("inset(")) return null
      const inner = cp.slice(6, cp.indexOf(")")).split(/\s+round\s+/)[0].trim().split(/\s+/).map(parseFloat)
      if (inner.some(Number.isNaN)) return null
      if (inner.length === 1) return [inner[0], inner[0], inner[0], inner[0]]
      if (inner.length === 2) return [inner[0], inner[1], inner[0], inner[1]]
      if (inner.length === 3) return [inner[0], inner[1], inner[2], inner[1]]
      return inner.slice(0, 4)
    }
    const visRect = (rect, cs) => {
      const ins = parseInset(cs.clipPath)
      if (!ins) return { l: r1(rect.left), t: r1(rect.top), r: r1(rect.right), b: r1(rect.bottom) }
      return {
        l: r1(rect.left + Math.max(0, ins[3])),
        t: r1(rect.top + Math.max(0, ins[0])),
        r: r1(rect.right - Math.max(0, ins[1])),
        b: r1(rect.bottom - Math.max(0, ins[2])),
      }
    }

    let rebuilds = 0
    let lastRebuildAt = -1
    const lanes = document.querySelector(".tl__lanes")
    if (window.__probeMO) window.__probeMO.disconnect()
    if (lanes) {
      window.__probeMO = new MutationObserver(muts => {
        for (const m of muts) {
          if (m.type === "childList" && (m.addedNodes.length > 2 || m.removedNodes.length > 2)) {
            rebuilds++
            lastRebuildAt = performance.now()
            break
          }
        }
      })
      window.__probeMO.observe(lanes, { childList: true })
    }

    const sample = t0 => {
      const now = performance.now()
      const t = r1(now - t0)
      const c = window.tlRecord?.rec?.ctl
      const bodyEl = document.querySelector(".tl__body")
      const rulerEl = document.querySelector(".tl__rulerbox")
      const frameEl = document.querySelector(".tl__frame")
      const railEl = document.querySelector(".app__rail")
      const bandClipEl = document.querySelector(".tl__band-clip")
      const cmEl = document.querySelector(".cm-scroller")
      const headEl = document.querySelector(".tl__body .tl__head")
      const rheadEl = document.querySelector(".tl__rulerbox .tl__head--ruler")
      const appEl = document.querySelector(".app")

      const br = bodyEl?.getBoundingClientRect()
      const fr = frameEl?.getBoundingClientRect()
      const rr = railEl?.getBoundingClientRect()
      const bcr = bandClipEl?.getBoundingClientRect()
      const hr = headEl?.getBoundingClientRect()
      const rhr = rheadEl?.getBoundingClientRect()
      const fcs = frameEl ? getComputedStyle(frameEl) : null

      const inspectors = [...document.querySelectorAll(".tl__inspector")].map(ins => {
        const cs = getComputedStyle(ins)
        const rect = ins.getBoundingClientRect()
        const menuEl = ins.querySelector(".tl__menu:not([inert])") ?? ins.querySelector(".tl__menu")
        const exiting = [...ins.querySelectorAll(".tl__menu")].filter(m => m !== menuEl).length
        let menu = null
        if (menuEl) {
          const mcs = getComputedStyle(menuEl)
          const mr = menuEl.getBoundingClientRect()
          const pills = [...menuEl.querySelectorAll(
            ".tl__ins-type, .tl__ins-name, .tl__name-input, .tl__drawer-btn, .tl__menu-chip, .tl__arg, .tl__menu-item, .tl__menu-delete, .tl__menu-ungroup, .tl__menu-confirm, .segswitch--tl"
          )]
            .filter(p => !p.hidden && p.getClientRects().length)
            .map(p => {
              const pr = p.getBoundingClientRect()
              const pcs = getComputedStyle(p)
              return {
                cls: p.className.split(" ")[0],
                txt: (p.textContent || "").trim().slice(0, 20),
                l: r1(pr.left),
                r: r1(pr.right),
                t: r1(pr.top),
                w: r1(pr.width),
                h: r1(pr.height),
                op: r1(parseFloat(pcs.opacity)),
                vis: pcs.visibility,
              }
            })
          menu = {
            id: idOf(menuEl),
            l: r1(mr.left),
            r: r1(mr.right),
            t: r1(mr.top),
            w: r1(mr.width),
            h: r1(mr.height),
            op: r1(parseFloat(mcs.opacity)),
            tf: mcs.transform,
            sl: menuEl.style.left,
            vis: mcs.visibility,
            exiting,
            pills,
          }
        }
        const isPill = ins.classList.contains("tl__inspector--pill")
        const shellEl = isPill ? ins.querySelector(".tl__pill-shell") : null
        const bodyPillEl = isPill ? ins.querySelector(".tl__pill-body") : null
        const shellCs = shellEl ? getComputedStyle(shellEl) : null
        const bodyPillCs = bodyPillEl ? getComputedStyle(bodyPillEl) : null
        return {
          id: idOf(ins),
          isOver: ins.classList.contains("tl__inspector--over"),
          isPill,
          inside: !!ins.inside,
          inert: !!ins.inert,
          anchorAt: c?.band?.now?.el === ins ? c.band.now.anchor?.at : null,
          anchorName: c?.band?.now?.el === ins ? c.band.now.anchor?.name ?? null : null,
          l: r1(rect.left),
          t: r1(rect.top),
          r: r1(rect.right),
          b: r1(rect.bottom),
          w: r1(rect.width),
          h: r1(rect.height),
          vr: visRect(rect, cs),
          stop: ins.style.top,
          sw: ins.style.width,
          op: r1(parseFloat(cs.opacity)),
          tf: cs.transform,
          cp: cs.clipPath,
          shellOp: shellCs ? r1(parseFloat(shellCs.opacity)) : null,
          shellTf: shellCs ? shellCs.transform : null,
          bodyCp: bodyPillCs ? bodyPillCs.clipPath : null,
          vis: cs.visibility,
          z: cs.zIndex,
          menu,
        }
      })

      const catsels = [...document.querySelectorAll(".tl__catsel")].map(el => {
        const cs = getComputedStyle(el)
        const rect = el.getBoundingClientRect()
        const pills = [...el.querySelectorAll(".tl__catsel-cat")].map(p => {
          const pr = p.getBoundingClientRect()
          const pcs = getComputedStyle(p)
          const innerPill = p.querySelector(".tl__pill")
          return {
            cat: p.dataset.category,
            l: r1(pr.left),
            r: r1(pr.right),
            t: r1(pr.top),
            w: r1(pr.width),
            h: r1(pr.height),
            op: r1(parseFloat(pcs.opacity)),
            open: p.classList.contains("tl__catsel-cat--open"),
            pillW: innerPill ? r1(innerPill.getBoundingClientRect().width) : null,
          }
        })
        const dEl = el.querySelector(".tl__typesel-body")
        let drawer = null
        if (dEl) {
          const dr = dEl.getBoundingClientRect()
          const dcs = getComputedStyle(dEl)
          drawer = {
            l: r1(dr.left),
            t: r1(dr.top),
            r: r1(dr.right),
            b: r1(dr.bottom),
            w: r1(dr.width),
            h: r1(dr.height),
            op: r1(parseFloat(dcs.opacity)),
            cp: dcs.clipPath,
            calm: dEl.classList.contains("tl__typesel-body--calm"),
          }
        }
        return {
          id: idOf(el),
          l: r1(rect.left),
          t: r1(rect.top),
          r: r1(rect.right),
          b: r1(rect.bottom),
          w: r1(rect.width),
          h: r1(rect.height),
          op: r1(parseFloat(cs.opacity)),
          tf: cs.transform,
          cp: cs.clipPath,
          vis: cs.visibility,
          pills,
          drawer,
        }
      })

      const portals = [...document.querySelectorAll(".tl__drawer-portal")].map(el => {
        const cs = getComputedStyle(el)
        const rect = el.getBoundingClientRect()
        const body = el.querySelector(".tl__typesel-body")
        const bRect = body?.getBoundingClientRect()
        return {
          id: idOf(el),
          l: r1(rect.left),
          t: r1(rect.top),
          r: r1(rect.right),
          b: r1(rect.bottom),
          w: r1(rect.width),
          h: r1(rect.height),
          op: r1(parseFloat(cs.opacity)),
          bodyH: bRect ? r1(bRect.height) : 0,
          bodyT: bRect ? r1(bRect.top) : 0,
          calm: body?.classList.contains("tl__typesel-body--calm") ?? false,
        }
      })

      const laneEls = [...document.querySelectorAll(".tl__lanes > .tl__lane:not(.tl__lane--newrow)")]
      const nameEls = [...document.querySelectorAll(".tl__names > .tl__name")]
      const rows = []
      const count = Math.min(laneEls.length, nameEls.length)
      for (let i = 0; i < count; i++) {
        const lEl = laneEls[i], nEl = nameEls[i]
        const lr = lEl.getBoundingClientRect(), nr = nEl.getBoundingClientRect()
        if (br && lr.bottom < br.top - 40 && !lEl.classList.contains("tl__row--under") && !lEl.classList.contains("tl__row--room")) continue
        if (br && lr.top > br.bottom + 40 && !lEl.classList.contains("tl__row--under") && !lEl.classList.contains("tl__row--room")) continue
        const lcs = getComputedStyle(lEl), ncs = getComputedStyle(nEl)
        rows.push({
          i,
          name: nEl.dataset.editorNameParam || "",
          lt: r1(lr.top),
          lb: r1(lr.bottom),
          lh: r1(lr.height),
          lmb: r1(parseFloat(lcs.marginBottom)),
          lop: r1(parseFloat(lcs.opacity)),
          lfold: lEl.classList.contains("tl__lane--fold"),
          lfolded: lEl.classList.contains("tl__lane--folded"),
          lunder: lEl.classList.contains("tl__row--under"),
          lroom: lEl.classList.contains("tl__row--room"),
          nt: r1(nr.top),
          nb: r1(nr.bottom),
          nh: r1(nr.height),
          nop: r1(parseFloat(ncs.opacity)),
          nunder: nEl.classList.contains("tl__row--under"),
          nroom: nEl.classList.contains("tl__row--room"),
        })
      }

      const gapEls = [...document.querySelectorAll(".tl__names > .tl__gap")]
      const gapsMoving = !!document.querySelector(".tl__names--moving")
      const gapsVis = gapEls.filter(g => !g.hidden && getComputedStyle(g).display !== "none" && getComputedStyle(g).visibility !== "hidden").length

      const pipEls = [...document.querySelectorAll(".tl__pip")]
      const pipNear = pipEls.filter(p => p.classList.contains("tl__pip--near"))
      const pipNearScale = pipNear.length ? getComputedStyle(pipNear[0], "::after").transform : null

      const clips = []
      if (br) {
        for (const el of document.querySelectorAll(".tl__lanes .clip")) {
          const r = el.getBoundingClientRect()
          if (r.right < br.left - 20 || r.left > br.right + 20 || r.bottom < br.top - 20 || r.top > br.bottom + 20) continue
          const cs = getComputedStyle(el)
          clips.push({
            line: Number(el.dataset.editorLineParam) || 0,
            l: r1(r.left),
            w: r1(r.width),
            t: r1(r.top),
            op: r1(parseFloat(cs.opacity)),
            on: el.classList.contains("clip--on"),
            past: el.classList.contains("clip--past"),
            done: el.classList.contains("clip--done"),
            moving: el.classList.contains("clip--moving"),
          })
        }
      }

      const plays = []
      if (br) {
        for (const el of document.querySelectorAll(".tl__playblock")) {
          const r = el.getBoundingClientRect()
          if (r.right < br.left - 20 || r.left > br.right + 20) continue
          plays.push({
            line: Number(el.dataset.editorLineParam) || 0,
            l: r1(r.left),
            w: r1(r.width),
            op: r1(parseFloat(getComputedStyle(el).opacity)),
            on: el.classList.contains("tl__playblock--on"),
            past: el.classList.contains("tl__playblock--past"),
            picked: el.classList.contains("tl__playblock--picked"),
          })
        }
      }

      const groups = [...document.querySelectorAll(".tl__group")].map(g => {
        const r = g.getBoundingClientRect()
        const tab = g.querySelector(".tl__group-tab")
        return {
          line: Number(tab?.dataset.editorLineParam) || 0,
          idx: Number(tab?.dataset.editorIndexParam) || 0,
          t: r1(r.top),
          b: r1(r.bottom),
          l: r1(r.left),
          w: r1(r.width),
          h: r1(r.height),
        }
      })

      const rectOf = sel => {
        const el = document.querySelector(sel)
        if (!el || el.hidden) return null
        const cs = getComputedStyle(el)
        if (cs.display === "none" || cs.visibility === "hidden") return null
        const r = el.getBoundingClientRect()
        return { l: r1(r.left), t: r1(r.top), r: r1(r.right), b: r1(r.bottom), w: r1(r.width), h: r1(r.height), op: r1(parseFloat(cs.opacity)) }
      }

      return {
        t,
        rebuilds,
        rebuiltNow: lastRebuildAt >= 0 && now - lastRebuildAt < 34,
        view: appEl?.dataset.view,
        headJump: !!appEl?.classList.contains("app--head-jump"),
        gliding: !!ctl?.tlGlide,
        picking: c?.picking?.mode ?? null,
        retiming: c?.retiming ? (c.retiming.dragging ? "drag" : "hold") : null,
        playing: !!c?.playing,
        busy: !!c?.busy,
        bakeCurrent: !!c?.bakeIsCurrent?.(),
        tlDirty: !!c?.timelineDirty,
        frameIdx: c?.frame ?? 0,
        body: bodyEl ? { sl: r1(bodyEl.scrollLeft), st: r1(bodyEl.scrollTop), sw: bodyEl.scrollWidth, sh: bodyEl.scrollHeight, cw: bodyEl.clientWidth, ch: bodyEl.clientHeight, l: r1(br.left), t: r1(br.top), r: r1(br.right), b: r1(br.bottom) } : null,
        ruler: rulerEl ? { sl: r1(rulerEl.scrollLeft), sw: rulerEl.scrollWidth, cw: rulerEl.clientWidth } : null,
        frame: fr ? { l: r1(fr.left), t: r1(fr.top), r: r1(fr.right), b: r1(fr.bottom), rowGap: r1(parseFloat(fcs.rowGap) || 0) } : null,
        rail: rr ? { r: r1(rr.right), b: r1(rr.bottom) } : null,
        bandClip: bcr ? { l: r1(bcr.left), r: r1(bcr.right) } : null,
        cm: cmEl ? { st: r1(cmEl.scrollTop) } : null,
        head: hr ? { l: r1(hr.left), op: r1(parseFloat(getComputedStyle(headEl).opacity)) } : null,
        rhead: rhr ? { l: r1(rhr.left), op: r1(parseFloat(getComputedStyle(rheadEl).opacity)) } : null,
        inspectors,
        catsels,
        portals,
        rows,
        gaps: { total: gapEls.length, vis: gapsVis, moving: gapsMoving },
        pips: { total: pipEls.length, near: pipNear.length, nearTf: pipNearScale },
        clips,
        plays,
        groups,
        overlays: {
          ghosts: document.querySelectorAll(".tl__ghost").length,
          why: rectOf(".tl__why"),
          nameWhy: rectOf(".tl__name-why"),
          undo: rectOf(".tl__undo"),
          tooltip: rectOf(".app__tooltip"),
          dialog: !!document.querySelector("dialog[open]"),
        },
        anims: document.getAnimations({ subtree: true }).length,
        activeInsTop: c?.band?.now?.el ? r1(c.band.now.el.getBoundingClientRect().top) : null,
        leavingCount: c?.band?.leaving?.size ?? 0,
        queued: !!c?.band?.queued,
        screens: [...document.querySelectorAll(".app__screen")].map(s => ({ l: r1(s.getBoundingClientRect().left) })),
      }
    }

    window.__transitionProbe = {
      running: false,
      frames: [],
      t0: 0,
      start() {
        this.frames = []
        this.running = true
        this.t0 = performance.now()
        this.frames.push(sample(this.t0))
        const loop = () => {
          if (!this.running) return
          this.frames.push(sample(this.t0))
          requestAnimationFrame(loop)
        }
        requestAnimationFrame(loop)
      },
      stop() {
        this.running = false
        this.frames.push(sample(this.t0))
        return this.frames
      },
      snap() {
        return sample(performance.now())
      },
    }
  })
}

export async function makeContactSheet(stitchPage, shots, outPath, { cols = 2, labelHeight = 20 } = {}) {
  if (!shots.length) return null
  fs.mkdirSync(path.dirname(outPath), { recursive: true })
  const dataUrl = await stitchPage.evaluate(async ({ shots, cols, labelHeight }) => {
    const imgs = await Promise.all(
      shots.map(
        s =>
          new Promise((resolve, reject) => {
            const img = new Image()
            img.onload = () => resolve({ img, label: s.label })
            img.onerror = reject
            img.src = `data:image/jpeg;base64,${s.b64}`
          })
      )
    )
    const maxW = Math.min(720, imgs[0].img.width)
    const scale = maxW / imgs[0].img.width
    const tileW = Math.round(imgs[0].img.width * scale)
    const tileH = Math.round(imgs[0].img.height * scale)
    const rows = Math.ceil(imgs.length / cols)
    const canvas = document.createElement("canvas")
    canvas.width = cols * tileW + (cols - 1) * 4
    canvas.height = rows * (tileH + labelHeight) + (rows - 1) * 4
    const ctx = canvas.getContext("2d")
    ctx.fillStyle = "#111317"
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.font = "12px monospace"
    imgs.forEach(({ img, label }, idx) => {
      const c = idx % cols
      const r = Math.floor(idx / cols)
      const x = c * (tileW + 4)
      const y = r * (tileH + labelHeight + 4)
      ctx.fillStyle = "#1c2026"
      ctx.fillRect(x, y, tileW, labelHeight)
      ctx.fillStyle = "#7dd3fc"
      ctx.fillText(label, x + 6, y + 14)
      ctx.drawImage(img, x, y + labelHeight, tileW, tileH)
    })
    return canvas.toDataURL("image/jpeg", 0.82)
  }, { shots, cols, labelHeight })

  const b64 = dataUrl.split(",")[1]
  fs.writeFileSync(outPath, Buffer.from(b64, "base64"))
  return outPath
}

export async function captureBurst(page, cdp, action, { offsets = [0, 32, 80, 160, 280, 420, 620, 900], clip = null } = {}) {
  const shots = []
  const grab = async label => {
    const params = { format: "jpeg", quality: 75 }
    if (clip) params.clip = { ...clip, scale: 1 }
    const { data } = await cdp.send("Page.captureScreenshot", params)
    shots.push({ label, b64: data })
  }
  await grab("before")
  const t0 = performance.now()
  let actionDone = false
  const actionP = Promise.resolve(action()).finally(() => { actionDone = true })
  for (const off of offsets) {
    const wait = off - (performance.now() - t0)
    if (wait > 0) await page.waitForTimeout(wait)
    if (shots.length >= 12) break
    await grab(`t+${Math.round(performance.now() - t0)}ms`).catch(() => {})
  }
  await actionP
  if (!actionDone || shots.length < 12) {
    await page.waitForTimeout(120)
    await grab(`end+${Math.round(performance.now() - t0)}ms`).catch(() => {})
  }
  return shots
}

export async function runProbedScenario(page, cdp, scenario, { baseUrl, userId, sceneId, bursts = false, sheetsDir = SHEETS_DIR, consoleErrors = [] } = {}) {
  const errorsBefore = consoleErrors.length
  await resetEditorClean(page, { baseUrl, userId, sceneId })
  const view = await page.evaluate(() => document.querySelector(".app")?.dataset?.view)
  if (view !== "code") {
    await page.evaluate(() => document.querySelector('.app__rail-item[data-view="code"]')?.click())
    await page.waitForTimeout(450)
  }
  if (scenario.setup) await scenario.setup(page, cdp)
  await page.evaluate(() => window.__transitionProbe.start())
  let shots = []
  if (bursts) {
    shots = await captureBurst(page, cdp, () => scenario.action(page, cdp))
  } else {
    await scenario.action(page, cdp)
  }
  await page.waitForTimeout(scenario.postMs ?? 700)
  const frames = await page.evaluate(() => window.__transitionProbe.stop())
  const probeOpts = {
    reducedMotion: scenario.vp === "reduced",
    ...(scenario.probeOpts || {}),
  }
  const findings = analyzeTelemetry(frames, probeOpts)
  const newErrors = consoleErrors.slice(errorsBefore)
  let sheetPath = null
  if (bursts && shots.length && (findings.length > 0 || newErrors.length > 0)) {
    const outPath = path.join(sheetsDir, `${scenario.id}.jpg`)
    sheetPath = await makeContactSheet(page, shots, outPath)
  }
  return {
    id: scenario.id,
    title: scenario.title || scenario.id,
    group: scenario.group,
    vp: scenario.vp,
    frames: frames.length,
    findings,
    consoleErrors: newErrors,
    sheetPath,
  }
}

export async function recordVideoClip(page, cdp, outMp4, action, { preMs = 220, postMs = 1000, quality = 86, fps = 60 } = {}) {
  const ffmpeg = resolveFfmpeg()
  if (!ffmpeg) {
    throw new Error("ffmpeg not found. Install ffmpeg or set FFMPEG_PATH=/path/to/ffmpeg.")
  }
  const frames = []
  const tmpDir = path.join(AUDIT_DIR, `tmp-frames-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`)
  fs.mkdirSync(tmpDir, { recursive: true })
  fs.mkdirSync(path.dirname(outMp4), { recursive: true })

  let onFrame = null
  let screencastActive = false
  try {
    const first = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality })
    frames.push({ ts: Date.now() / 1000, buf: Buffer.from(first.data, "base64") })

    onFrame = ev => {
      const { data, metadata, sessionId } = ev
      cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {})
      if (!screencastActive) return
      const ts = typeof metadata?.timestamp === "number" ? metadata.timestamp : Date.now() / 1000
      frames.push({ ts, buf: Buffer.from(data, "base64") })
    }
    cdp.on("Page.screencastFrame", onFrame)
    await cdp.send("Page.startScreencast", { format: "jpeg", quality, everyNthFrame: 1 })
    screencastActive = true

    if (preMs > 0) await page.waitForTimeout(preMs)
    await action()
    if (postMs > 0) await page.waitForTimeout(postMs)

    screencastActive = false
    await cdp.send("Page.stopScreencast").catch(() => {})
    cdp.off("Page.screencastFrame", onFrame)
    onFrame = null

    const last = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality })
    frames.push({ ts: Date.now() / 1000, buf: Buffer.from(last.data, "base64") })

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
        dur = Math.max(0.016, Math.min(0.6, frames[i + 1].ts - frames[i].ts))
      } else {
        dur = 0.25
      }
      lines.push(`duration ${dur.toFixed(4)}`)
      totalDur += dur
    }
    lines.push(`file 'f_${String(frames.length - 1).padStart(4, "0")}.jpg'`)
    const concatPath = path.join(tmpDir, "frames.ffconcat")
    fs.writeFileSync(concatPath, lines.join("\n") + "\n")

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
        "-crf", "23",
        "-pix_fmt", "yuv420p",
        "-movflags", "+faststart",
        outMp4,
      ],
      { stdio: "pipe" }
    )

    const size = fs.statSync(outMp4).size
    if (size <= 2000) throw new Error(`Encoded clip too small (${size} bytes): ${outMp4}`)
    return { outMp4, sizeBytes: size, frames: frames.length, durationSec: Number(totalDur.toFixed(2)) }
  } finally {
    screencastActive = false
    if (onFrame) {
      await cdp.send("Page.stopScreencast").catch(() => {})
      cdp.off("Page.screencastFrame", onFrame)
    }
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
}
