import {
  realClick,
  realTap,
  expandAll,
  enableFold,
  rowLabelBox,
  clipBox,
  playBox,
  liveRect,
  waitFor,
} from "./harness.mjs"

export const GROUPS = [
  "over-row",
  "under-clip",
  "play-group",
  "chooser-drawer",
  "args-edits",
  "scroll-drag-shell",
]

// 55 curated FeatureDemo transition scenarios partitioned across 6 balanced groups
// (for up to 6 parallel audit shards without overlap).
export const SCENARIOS = [
  // --- chooser-drawer ---
  {
    id: "F01",
    title: "Type chooser fan-out & reverse collapse",
    group: "chooser-drawer",
    vp: "desktop",
    setup: async page => {
      await expandAll(page)
      const lb = await rowLabelBox(page, "circle")
      await realClick(page, lb)
      await waitFor(page, () => !!document.querySelector(".tl__ins-type"))
      await page.waitForTimeout(650)
    },
    action: async page => {
      const btn = await liveRect(page, ".tl__ins-type")
      await realClick(page, btn)
      await page.waitForTimeout(650)
      await page.keyboard.press("Escape")
    },
    postMs: 650,
  },
  {
    id: "F26",
    title: "Escape with Group menuDrawer open",
    group: "chooser-drawer",
    vp: "desktop",
    setup: async page => {
      await expandAll(page)
      const pb = await playBox(page, { minClips: 2 })
      await realClick(page, pb)
      await waitFor(page, () => !!document.querySelector(".tl__drawer-btn"))
      await page.waitForTimeout(450)
      const btn = await liveRect(page, ".tl__drawer-btn")
      if (btn) await realClick(page, btn)
      await page.waitForTimeout(400)
    },
    action: async page => {
      await page.keyboard.press("Escape")
      await page.waitForTimeout(450)
      await page.keyboard.press("Escape")
    },
    postMs: 450,
  },
  {
    id: "F32",
    title: "AxisReveal slab & hairline on category switch",
    group: "chooser-drawer",
    vp: "desktop",
    setup: async page => {
      await expandAll(page)
      const lb = await rowLabelBox(page, "circle")
      await realClick(page, lb)
      await waitFor(page, () => !!document.querySelector(".tl__ins-type"))
      await page.waitForTimeout(650)
    },
    action: async page => {
      const btn = await liveRect(page, ".tl__ins-type")
      await realClick(page, btn)
      await page.waitForTimeout(600)
      const lines = await liveRect(page, ".tl__catsel-cat", "Lines")
      if (lines) await realClick(page, lines)
    },
    postMs: 700,
  },
  {
    id: "F40",
    title: "openCategorySelector immediate close from open inspector",
    group: "chooser-drawer",
    vp: "desktop",
    setup: async page => {
      await expandAll(page)
      const lb = await rowLabelBox(page, "circle")
      await realClick(page, lb)
      await waitFor(page, () => !!document.querySelector(".tl__inspector"))
      await page.waitForTimeout(650)
    },
    action: async page => {
      const gap = await page.evaluate(() => {
        const gs = [...document.querySelectorAll(".tl__gap")].filter(g => getComputedStyle(g).display !== "none")
        const g = gs[1] || gs[0]
        if (!g) return null
        const r = g.getBoundingClientRect()
        return { x: r.left, y: r.top, width: r.width, height: r.height }
      })
      if (gap) await realClick(page, gap)
    },
    postMs: 700,
  },
  {
    id: "F43",
    title: "Mobile Escape mid-fan-out while parked",
    group: "chooser-drawer",
    vp: "mobile",
    probeOpts: { allowInterruptReversal: true },
    setup: async (page, cdp) => {
      await expandAll(page)
      const lb = await rowLabelBox(page, "circle")
      await realTap(page, cdp, lb)
      await waitFor(page, () => !!document.querySelector(".tl__ins-type"))
      await page.waitForTimeout(650)
    },
    action: async (page, cdp) => {
      const btn = await liveRect(page, ".tl__ins-type")
      if (!btn) throw new Error(".tl__ins-type missing")
      await realTap(page, cdp, btn)
      await page.waitForTimeout(120)
      await page.keyboard.press("Escape")
    },
    postMs: 650,
  },
  {
    id: "F45",
    title: "Mobile single tap on empty cell synthetic click guard",
    group: "chooser-drawer",
    vp: "mobile",
    setup: async page => {
      await expandAll(page)
      await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        const body = ctl.tlBodyTarget
        const rowIdx = ctl.laneData.findIndex(l => l.name === "title")
        const row = rowIdx >= 0 ? [...ctl.lanesTarget.children][rowIdx] : null
        if (row) body.scrollTop = Math.max(0, row.offsetTop - body.clientHeight / 2 + 13)
        ctl.scrollTimelineTo(0)
        ctl.timelineScrolled()
        ctl.placeBand()
      })
      await page.waitForTimeout(200)
    },
    action: async (page, cdp) => {
      const pt = await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        const rowIdx = ctl.laneData.findIndex(l => l.name === "title")
        const row = rowIdx >= 0 ? [...ctl.lanesTarget.children][rowIdx] : null
        if (!row) return null
        const rect = row.getBoundingClientRect()
        for (let x = Math.round(rect.left + 30); x < Math.min(rect.right - 20, 360); x += 20) {
          const hit = document.elementFromPoint(x, rect.top + 13)
          if (hit && !hit.closest(".clip") && ctl.spotAllowed?.(ctl.spotFrom?.(hit, row, x))) {
            return { x, y: rect.top + 13, width: 1, height: 1 }
          }
        }
        return null
      })
      if (!pt) throw new Error("on-screen empty cell in title row not found")
      await realTap(page, cdp, pt)
    },
    postMs: 700,
  },

  // --- over-row ---
  {
    id: "F05",
    title: "Gap + buttons steady on over-row inspector open/close",
    group: "over-row",
    vp: "desktop",
    setup: async page => {
      await expandAll(page)
      await rowLabelBox(page, "circle")
    },
    action: async page => {
      const lb = await rowLabelBox(page, "circle")
      await realClick(page, lb)
      await page.waitForTimeout(700)
      await page.keyboard.press("Escape")
    },
    postMs: 700,
  },
  {
    id: "F09",
    title: "Invalid rename warning fade in/out",
    group: "over-row",
    vp: "desktop",
    setup: async page => {
      await expandAll(page)
      const lb = await rowLabelBox(page, "circle")
      await realClick(page, lb)
      await waitFor(page, () => !!document.querySelector(".tl__ins-name"))
      await page.waitForTimeout(650)
    },
    action: async page => {
      const nameBtn = await liveRect(page, ".tl__ins-name")
      await realClick(page, nameBtn)
      await waitFor(page, () => !!document.querySelector(".tl__name-input"))
      await page.keyboard.type("123bad")
      await page.waitForTimeout(450)
      await page.keyboard.press("Escape")
    },
    postMs: 450,
  },
  {
    id: "F22",
    title: "Mobile inside over-band rounded cap lock",
    group: "over-row",
    vp: "mobile",
    setup: async page => {
      await expandAll(page)
      await rowLabelBox(page, "circle")
    },
    action: async (page, cdp) => {
      const lb = await rowLabelBox(page, "circle")
      await realTap(page, cdp, lb)
      await page.waitForTimeout(750)
      await page.keyboard.press("Escape")
    },
    postMs: 750,
  },
  {
    id: "F23",
    title: "Far-right over-band open/close during glide",
    group: "over-row",
    vp: "desktop",
    setup: async page => {
      await expandAll(page)
      await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        const body = ctl.tlBodyTarget
        ctl.scrollTimelineTo(Math.max(0, body.scrollWidth - body.clientWidth))
        ctl.headHeld = ctl.frame
        ctl.timelineScrolled()
      })
      await page.waitForTimeout(180)
      await rowLabelBox(page, "title")
    },
    action: async page => {
      const lb = await rowLabelBox(page, "title")
      await realClick(page, lb)
      await page.waitForTimeout(700)
      await page.keyboard.press("Escape")
    },
    postMs: 700,
  },
  {
    id: "F30",
    title: "Mid-open leave interrupt (Escape halfway through over enter)",
    group: "over-row",
    vp: "desktop",
    probeOpts: { allowInterruptReversal: true },
    setup: async page => {
      await expandAll(page)
      await rowLabelBox(page, "circle")
    },
    action: async page => {
      const lb = await rowLabelBox(page, "circle")
      await realClick(page, lb)
      await page.waitForTimeout(210)
      await page.keyboard.press("Escape")
    },
    postMs: 650,
  },
  {
    id: "F37",
    title: "Row delete collapse and warning reveal",
    group: "over-row",
    vp: "desktop",
    mutate: true,
    setup: async page => {
      await expandAll(page)
      const lb = await rowLabelBox(page, "circle")
      await realClick(page, lb)
      await waitFor(page, () => !!document.querySelector(".tl__menu-delete"))
      await page.waitForTimeout(650)
    },
    action: async page => {
      const del = await liveRect(page, ".tl__menu-delete")
      await realClick(page, del)
      await page.waitForTimeout(250)
      await realClick(page, del)
    },
    postMs: 650,
  },
  {
    id: "F47",
    title: "Bottom row delete anchors leaving band and undo clears scrollbar",
    group: "over-row",
    vp: "desktop",
    mutate: true,
    setup: async page => {
      await expandAll(page)
      await rowLabelBox(page, "club", { center: false })
      await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        ctl.tlBodyTarget.scrollTop = ctl.tlBodyTarget.scrollHeight
        ctl.placeBand()
      })
      await page.waitForTimeout(150)
      const lb2 = await rowLabelBox(page, "club", { center: false })
      if (!lb2) throw new Error("club label not found")
      await realClick(page, lb2)
      await waitFor(page, () => !!document.querySelector(".tl__menu-delete"))
      await page.waitForTimeout(600)
    },
    action: async page => {
      const del1 = await liveRect(page, ".tl__menu-delete")
      if (!del1) throw new Error("delete button missing")
      await realClick(page, del1)
      await page.waitForTimeout(300)
      const del2 = await liveRect(page, ".tl__menu-delete")
      if (!del2) throw new Error("armed delete button missing")
      await realClick(page, del2)
    },
    postMs: 900,
  },
  {
    id: "F48",
    title: "Brand-new row rename avoids double growIn",
    group: "over-row",
    vp: "desktop",
    mutate: true,
    setup: async page => {
      await expandAll(page)
      await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        ctl.tlBodyTarget.scrollTop = 0
        ctl.placeBand()
      })
      await page.waitForTimeout(150)
    },
    action: async page => {
      const gap = await page.evaluate(() => {
        const gs = [...document.querySelectorAll(".tl__gap")].filter(g => getComputedStyle(g).display !== "none")
        const g = gs[1] || gs[0]
        if (!g) return null
        const r = g.getBoundingClientRect()
        return { x: r.left, y: r.top, width: r.width, height: r.height }
      })
      if (!gap) throw new Error("no visible gap + button")
      await realClick(page, gap)
      await waitFor(page, () => !!document.querySelector(".tl__catsel-cat"))
      await page.waitForTimeout(280)
      const shapes = await liveRect(page, ".tl__catsel-cat", "Shapes")
      if (!shapes) throw new Error("Shapes category missing")
      await realClick(page, shapes)
      await waitFor(page, () => !!document.querySelector(".tl__typesel-opt"))
      await page.waitForTimeout(440)
      const circle = await liveRect(page, ".tl__typesel-opt", "Circle")
      if (!circle) throw new Error("Circle option missing")
      await realClick(page, circle)
      await waitFor(page, () => !!document.querySelector(".tl__name-input, .tl__ins-name"))
      await page.waitForTimeout(250)
      const nameInput = await liveRect(page, ".tl__name-input")
      if (!nameInput) {
        const nameBtn = await liveRect(page, ".tl__ins-name")
        if (nameBtn) await realClick(page, nameBtn)
        await waitFor(page, () => !!document.querySelector(".tl__name-input"))
      }
      await page.keyboard.press("Meta+a")
      await page.keyboard.type("brand_new_dot")
      await page.keyboard.press("Enter")
    },
    postMs: 1600,
  },

  // --- under-clip ---
  {
    id: "F07",
    title: "Bottom-row under inspector vertical reveal without snap",
    group: "under-clip",
    vp: "desktop",
    setup: async page => {
      await expandAll(page)
      await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        const body = ctl.tlBodyTarget
        body.scrollTop = Math.max(0, body.scrollHeight - body.clientHeight - 40)
        ctl.placeBand()
      })
      await page.waitForTimeout(150)
    },
    action: async page => {
      const cb = await clipBox(page, { lane: "club", scroll: false })
      if (cb) await realClick(page, cb)
      else {
        const last = await page.evaluate(() => {
          const all = [...document.querySelectorAll(".clip")]
          const el = all.at(-1)
          if (!el) return null
          const r = el.getBoundingClientRect()
          return { x: r.left, y: r.top, width: r.width, height: r.height }
        })
        await realClick(page, last)
      }
    },
    postMs: 900,
  },
  {
    id: "F08",
    title: "Under inspector bottom scroll-edge clipping & hairline exit",
    group: "under-clip",
    vp: "desktop",
    probeOpts: { allowUserScroll: true },
    setup: async page => {
      await expandAll(page)
      const cb = await clipBox(page, { lane: "circle", line: 31 })
      await realClick(page, cb)
      await page.waitForTimeout(450)
    },
    action: async page => {
      await page.mouse.move(700, 760)
      await page.mouse.wheel(0, 120)
      await page.waitForTimeout(180)
      await page.mouse.wheel(0, 120)
      await page.waitForTimeout(250)
      await page.keyboard.press("Escape")
    },
    postMs: 550,
  },
  {
    id: "F11",
    title: "Blocked cell tooltip fade-out",
    group: "under-clip",
    vp: "desktop",
    setup: async page => {
      await expandAll(page)
      await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        ctl.scrollTimelineTo(0)
        ctl.timelineScrolled()
      })
      await page.waitForTimeout(150)
    },
    action: async page => {
      const pt = await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        if (!ctl?.lanesTarget) return null
        const rows = [...ctl.lanesTarget.children]
        for (let r = 0; r < rows.length; r++) {
          const rect = rows[r].getBoundingClientRect()
          if (rect.top < 650 || rect.bottom > 880) continue
          for (let x = Math.round(rect.left + 80); x < Math.min(rect.right - 20, 1100); x += 40) {
            if (ctl.blockedCell?.(r, x)) return { x, y: rect.top + rect.height / 2 }
          }
        }
        return null
      })
      if (pt) {
        await realClick(page, pt)
        await page.waitForTimeout(160)
        await realClick(page, pt)
        await page.waitForTimeout(500)
        await page.mouse.move(700, 300)
        await page.waitForTimeout(120)
        await realClick(page, { x: 700, y: 300 })
      }
    },
    postMs: 450,
  },
  {
    id: "F12",
    title: "Clip/play progress state steady across rebuild",
    group: "under-clip",
    vp: "desktop",
    setup: async page => {
      await expandAll(page)
      await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        const sec = ctl.store.sections[4]
        ctl.setFrame(Math.round((sec.start + sec.end) / 2))
        ctl.scrollTimelineTo(Math.max(0, ctl.px(sec.start) - 180))
        ctl.timelineScrolled()
      })
      await page.waitForTimeout(180)
    },
    action: async page => {
      await page.evaluate(() => window.tlRecord?.rec?.ctl?.renderTimeline?.())
      await page.waitForTimeout(250)
      await page.evaluate(() => window.tlRecord?.rec?.ctl?.renderTimeline?.())
    },
    postMs: 450,
  },
  {
    id: "F24",
    title: "Same-row spot to clip horizontal swap",
    group: "under-clip",
    vp: "desktop",
    setup: async page => {
      await expandAll(page)
      const pt = await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        const row = [...ctl.lanesTarget.children][ctl.laneData.findIndex(l => l.name === "circle")]
        if (!row) return null
        const body = ctl.tlBodyTarget
        body.scrollTop = Math.max(0, row.offsetTop - body.clientHeight / 2 + 13)
        ctl.scrollTimelineTo(0)
        ctl.timelineScrolled()
        const rect = row.getBoundingClientRect()
        for (let x = rect.left + 30; x < Math.min(rect.right - 20, 1200); x += 25) {
          const hit = document.elementFromPoint(x, rect.top + 13)
          if (hit && !hit.closest(".clip") && ctl.spotAllowed?.(ctl.spotFrom?.(hit, row, x))) {
            return { x, y: rect.top + 13 }
          }
        }
        return null
      })
      if (pt) {
        await realClick(page, pt)
        await waitFor(page, () => !!document.querySelector(".tl__inspector"))
        await page.waitForTimeout(450)
      }
    },
    action: async page => {
      const cb = await clipBox(page, { lane: "circle", line: 31, scroll: false })
      if (cb) await realClick(page, cb)
    },
    postMs: 750,
  },
  {
    id: "F25",
    title: "Rapid swapInBand A -> B -> C on same row",
    group: "under-clip",
    vp: "desktop",
    setup: async page => {
      await expandAll(page)
      const cb = await clipBox(page, { lane: "circle", line: 31 })
      await realClick(page, cb)
      await waitFor(page, () => !!document.querySelector(".tl__inspector"))
      await page.waitForTimeout(450)
    },
    action: async page => {
      const clips = await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        return (ctl.clipEls || [])
          .filter(c => c.lane === "circle" && !c.add)
          .slice(0, 3)
          .map(c => {
            const r = c.el.getBoundingClientRect()
            return { x: r.left, y: r.top, width: r.width, height: r.height }
          })
      })
      if (clips[1]) await realClick(page, clips[1])
      await page.waitForTimeout(160)
      if (clips[2]) await realClick(page, clips[2])
    },
    postMs: 850,
  },
  {
    id: "F27",
    title: "Queued under/top horizontal centering",
    group: "under-clip",
    vp: "desktop",
    setup: async page => {
      await expandAll(page)
      const cb = await clipBox(page, { lane: "title" })
      await realClick(page, cb)
      await waitFor(page, () => !!document.querySelector(".tl__inspector"))
      await page.waitForTimeout(450)
    },
    action: async page => {
      const target = await clipBox(page, { lane: "wave", scroll: false })
      if (target && target.x > 0 && target.x < 1400) await realClick(page, target)
      else {
        const pb = await playBox(page, { nth: 4, scroll: false })
        if (pb) await realClick(page, pb)
      }
    },
    postMs: 900,
  },
  {
    id: "F28",
    title: "Clicking clip line in code keeps/swaps inspector smoothly",
    group: "under-clip",
    vp: "desktop",
    setup: async page => {
      await expandAll(page)
      const cb = await clipBox(page, { lane: "title", fnMatch: "Write" })
      await realClick(page, cb)
      await waitFor(page, () => !!document.querySelector(".tl__inspector"))
      await page.waitForTimeout(450)
    },
    action: async page => {
      const pt = await page.evaluate(() => {
        const lines = [...document.querySelectorAll(".cm-line")]
        const hit = lines.find(l => l.textContent?.includes("FadeIn(subtitle"))
        if (!hit) return null
        const r = hit.getBoundingClientRect()
        return { x: r.left + 80, y: r.top + r.height / 2 }
      })
      if (pt) await realClick(page, pt)
    },
    postMs: 850,
  },
  {
    id: "F39",
    title: "Cross-row switch avoids menuStage bob and premature glide",
    group: "under-clip",
    vp: "desktop",
    setup: async page => {
      await expandAll(page)
      const cb = await clipBox(page, { lane: "circle", line: 31 })
      await realClick(page, cb)
      await page.waitForTimeout(450)
    },
    action: async page => {
      const pb = await playBox(page, { nth: 0, scroll: false })
      if (pb) await realClick(page, pb)
    },
    postMs: 850,
  },
  {
    id: "F46",
    title: "Blocked tooltip dismisses on scroll and zoomed clip stays centered",
    group: "under-clip",
    vp: "desktop",
    probeOpts: { allowUserScroll: true, zoom: true },
    setup: async page => {
      await expandAll(page)
      await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        ctl.scrollTimelineTo(0)
        ctl.timelineScrolled()
      })
      await page.waitForTimeout(150)
    },
    action: async page => {
      const pt = await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        if (!ctl?.lanesTarget) return null
        const rows = [...ctl.lanesTarget.children]
        for (let r = 0; r < rows.length; r++) {
          const rect = rows[r].getBoundingClientRect()
          if (rect.top < 640 || rect.bottom > 880) continue
          for (let x = Math.round(rect.left + 80); x < Math.min(rect.right - 20, 1100); x += 40) {
            if (ctl.blockedCell?.(r, x)) return { x, y: rect.top + rect.height / 2, width: 1, height: 1 }
          }
        }
        return null
      })
      if (pt) {
        await realClick(page, pt)
        await page.waitForTimeout(140)
        await realClick(page, pt)
        await page.waitForTimeout(250)
        await page.mouse.move(700, 760)
        await page.mouse.wheel(0, 140)
        await page.waitForTimeout(250)
      }
      await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        if (ctl?.zoomTarget) {
          ctl.zoomTarget.value = ctl.zoomTarget.min
          ctl.zoom()
        }
      })
      await page.waitForTimeout(180)
      const flash = await clipBox(page, { fnMatch: "Flash" })
      if (flash) await realClick(page, flash)
    },
    postMs: 750,
  },

  // --- play-group ---
  {
    id: "F02",
    title: "Ruler pip --near steady on new play splice rebuild",
    group: "play-group",
    vp: "desktop",
    mutate: true,
    setup: async page => {
      await expandAll(page)
      await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        ctl.scrollTimelineTo(0)
        ctl.timelineScrolled()
      })
      await page.waitForTimeout(150)
    },
    action: async page => {
      const pip = await page.evaluate(() => {
        const p = [...document.querySelectorAll(".tl__pip")][1]
        if (!p) return null
        const r = p.getBoundingClientRect()
        return { x: r.left, y: r.top, width: r.width, height: r.height }
      })
      await page.mouse.move(pip.x + pip.width / 2, pip.y + pip.height / 2)
      await page.waitForTimeout(220)
      await realClick(page, pip)
      await page.waitForTimeout(700)
    },
    postMs: 900,
  },
  {
    id: "F04",
    title: "Rebuild during leaving top band preserves row room",
    group: "play-group",
    vp: "desktop",
    mutate: true,
    setup: async page => {
      await expandAll(page)
      const pb = await playBox(page, { nth: 0 })
      await realClick(page, pb)
      await waitFor(page, () => !!document.querySelector(".tl__inspector"))
      await page.waitForTimeout(450)
    },
    action: async page => {
      await page.keyboard.press("Escape")
      await page.evaluate(() => window.tlRecord?.rec?.ctl?.renderTimeline?.())
    },
    postMs: 750,
  },
  {
    id: "F06",
    title: "Group brackets track rows per frame during room transition",
    group: "play-group",
    vp: "desktop",
    setup: async page => {
      await expandAll(page)
      const gLine = await page.evaluate(() => window.tlRecord?.rec?.ctl?.groupEls?.[0]?.line ?? 43)
      await clipBox(page, { lane: "circle", line: gLine })
    },
    action: async page => {
      const gLine = await page.evaluate(() => window.tlRecord?.rec?.ctl?.groupEls?.[0]?.line ?? 43)
      const cb = await clipBox(page, { lane: "circle", line: gLine, scroll: false })
      await realClick(page, cb)
      await page.waitForTimeout(550)
      await page.keyboard.press("Escape")
    },
    postMs: 550,
  },
  {
    id: "F16",
    title: "Optimistic new-play splice with folding ON",
    group: "play-group",
    vp: "desktop",
    mutate: true,
    setup: async page => {
      await enableFold(page)
      await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        ctl.scrollTimelineTo(0)
        ctl.timelineScrolled()
        ctl.foldLanes()
      })
      await page.waitForTimeout(250)
    },
    action: async page => {
      const pip = await page.evaluate(() => {
        const p = [...document.querySelectorAll(".tl__pip")][1]
        if (!p) return null
        const r = p.getBoundingClientRect()
        return { x: r.left, y: r.top, width: r.width, height: r.height }
      })
      await realClick(page, pip)
    },
    postMs: 1100,
  },
  {
    id: "F17",
    title: "Mobile top inspector height resize does not rebuild",
    group: "play-group",
    vp: "mobile",
    setup: async page => {
      await expandAll(page)
      await playBox(page, { nth: 1 })
    },
    action: async (page, cdp) => {
      const pb = await playBox(page, { nth: 1 })
      await realTap(page, cdp, pb)
      await page.waitForTimeout(550)
      await page.keyboard.press("Escape")
    },
    postMs: 550,
  },
  {
    id: "F19",
    title: "Fold openness preserved across group/ungroup rebuilds",
    group: "play-group",
    vp: "desktop",
    mutate: true,
    setup: async page => {
      await enableFold(page)
      const tab = await liveRect(page, ".tl__group-tab")
      if (tab) {
        await page.evaluate(() => {
          const ctl = window.tlRecord?.rec?.ctl
          const g = ctl.groupEls?.[0]
          if (g) {
            ctl.scrollTimelineTo(Math.max(0, parseFloat(g.el.style.left) - 100))
            ctl.headHeld = ctl.frame
            ctl.timelineScrolled()
            ctl.foldLanes()
          }
        })
        await page.waitForTimeout(250)
      }
    },
    action: async page => {
      const tab = await liveRect(page, ".tl__group-tab")
      if (tab) {
        await realClick(page, tab)
        await waitFor(page, () => !!document.querySelector(".tl__menu-ungroup"))
        await page.waitForTimeout(450)
        const un = await liveRect(page, ".tl__menu-ungroup")
        if (un) await realClick(page, un)
      }
    },
    postMs: 1200,
  },
  {
    id: "F20",
    title: "Playblock border/bg steady on rebuild",
    group: "play-group",
    vp: "desktop",
    setup: async page => {
      await expandAll(page)
      await playBox(page, { nth: 2 })
      const pb = await playBox(page, { nth: 2 })
      await realClick(page, pb)
      await page.waitForTimeout(450)
    },
    action: async page => {
      await page.evaluate(() => window.tlRecord?.rec?.ctl?.renderTimeline?.())
      await page.waitForTimeout(250)
      await page.evaluate(() => window.tlRecord?.rec?.ctl?.renderTimeline?.())
    },
    postMs: 450,
  },
  {
    id: "F21",
    title: "Popping/tiny playblock progress fill stays hidden",
    group: "play-group",
    vp: "desktop",
    mutate: true,
    setup: async page => {
      await expandAll(page)
      await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        const sec = ctl.store.sections.find(s => s.clips?.length >= 2)
        if (sec) {
          ctl.setFrame(Math.round((sec.start + sec.end) / 2))
          ctl.scrollTimelineTo(Math.max(0, ctl.px(sec.start) - 180))
          ctl.timelineScrolled()
        }
      })
      await page.waitForTimeout(180)
    },
    action: async page => {
      await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        const pb = ctl.playEls?.find(p => ctl.store.sections[p.section]?.clips?.length >= 2)
        if (pb) ctl.popHandle?.(pb.line, pb.section)
      })
    },
    postMs: 850,
  },
  {
    id: "F38",
    title: "Group/Ungroup fade and colpick",
    group: "play-group",
    vp: "desktop",
    mutate: true,
    setup: async page => {
      await expandAll(page)
      await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        const g = ctl.groupEls?.[0]
        if (g) {
          ctl.scrollTimelineTo(Math.max(0, parseFloat(g.el.style.left) - 100))
          ctl.headHeld = ctl.frame
          ctl.timelineScrolled()
        }
      })
      await page.waitForTimeout(180)
    },
    action: async page => {
      const tab = await liveRect(page, ".tl__group-tab")
      if (tab) {
        await realClick(page, tab)
        await waitFor(page, () => !!document.querySelector(".tl__menu-ungroup"))
        await page.waitForTimeout(450)
        const un = await liveRect(page, ".tl__menu-ungroup")
        if (un) await realClick(page, un)
      }
    },
    postMs: 900,
  },
  {
    id: "F38-mobile",
    title: "Mobile group-tab overlap reflow at narrow width",
    group: "play-group",
    vp: "mobile",
    probeOpts: { zoom: true },
    setup: async page => {
      await expandAll(page)
      await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        const g = ctl.groupEls?.[0]
        if (g) {
          ctl.scrollTimelineTo(Math.max(0, parseFloat(g.el.style.left) - 20))
          ctl.headHeld = ctl.frame
          ctl.timelineScrolled()
        }
      })
      await page.waitForTimeout(150)
    },
    action: async page => {
      await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        if (ctl?.zoomTarget) {
          ctl.zoomTarget.value = "0.2"
          ctl.zoom()
        }
      })
    },
    postMs: 550,
  },

  // --- args-edits ---
  {
    id: "F10",
    title: "Undo toast fade-out and bottom offset ease",
    group: "args-edits",
    vp: "desktop",
    mutate: true,
    setup: async page => {
      await expandAll(page)
      await clipBox(page, { lane: "circle", line: 36 })
      const hit = await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        const c = (ctl.clipEls || []).find(x => x.lane === "circle" && x.line === 36)
        if (!c) return null
        c.el.scrollIntoView({ block: "center", inline: "center" })
        ctl.placeBand()
        const r = c.el.getBoundingClientRect()
        return { x: r.left, y: r.top, width: r.width, height: r.height }
      })
      if (!hit) throw new Error("circle:36 clip not found")
      await realClick(page, hit)
      const opened = await page.waitForFunction(() => !!document.querySelector(".tl__menu-delete"), null, { timeout: 2500 }).then(() => true).catch(() => false)
      if (!opened) throw new Error("F10 open failed")
      await page.waitForTimeout(500)
      const del1 = await liveRect(page, ".tl__menu-delete")
      if (!del1) throw new Error("delete button not visible")
      await realClick(page, del1)
      await page.waitForTimeout(350)
      const del2 = await liveRect(page, ".tl__menu-delete")
      if (!del2) throw new Error("armed delete button not visible")
      await realClick(page, del2)
      await page.waitForFunction(() => !!document.querySelector(".tl__undo-btn"), null, { timeout: 4000 })
      await page.waitForTimeout(350)
    },
    action: async page => {
      const btn = await liveRect(page, ".tl__undo-btn")
      if (!btn) throw new Error("undo btn not found")
      await realClick(page, btn)
    },
    postMs: 550,
  },
  {
    id: "F14",
    title: "run_time chip FLIP width transition",
    group: "args-edits",
    vp: "desktop",
    mutate: true,
    setup: async page => {
      await expandAll(page)
      const cb = await clipBox(page, { lane: "title", fnMatch: "Write" })
      await realClick(page, cb)
      await waitFor(page, () => !!document.querySelector(".tl__arg-num, .tl__arg-code[tabindex]"))
      await page.waitForTimeout(450)
    },
    action: async page => {
      await page.evaluate(() => {
        const el = document.querySelector(".tl__arg-num, .tl__arg-code[tabindex], .tl__arg-val")
        window.tlRecord?.rec?.ctl?.showInBand?.(el)
      })
      await page.waitForTimeout(120)
      const val = await liveRect(page, ".tl__arg-num, .tl__arg-code[tabindex], .tl__arg-val")
      await realClick(page, val)
      await waitFor(page, () => !!document.querySelector(".tl__arg-input"))
      await page.keyboard.type("2.5")
      await page.keyboard.press("Enter")
    },
    postMs: 650,
  },
  {
    id: "F29",
    title: "Transport total duration steady during streaming re-bake",
    group: "args-edits",
    vp: "desktop",
    mutate: true,
    setup: async page => {
      await expandAll(page)
      const lb = await rowLabelBox(page, "circle")
      await realClick(page, lb)
      await waitFor(page, () => !!document.querySelector(".tl__arg-num"))
      await page.waitForTimeout(650)
    },
    action: async page => {
      const num = await liveRect(page, ".tl__arg-num")
      await page.mouse.move(num.x + num.width / 2, num.y + num.height / 2)
      await page.mouse.down()
      await page.mouse.move(num.x + num.width / 2 + 45, num.y + num.height / 2, { steps: 12 })
      await page.mouse.up()
    },
    postMs: 1400,
  },
  {
    id: "F33",
    title: "segswitch initial mount thumb placement",
    group: "args-edits",
    vp: "desktop",
    setup: async page => {
      await expandAll(page)
      await playBox(page, { kind: "wait", nth: 0 })
    },
    action: async page => {
      const wb = await playBox(page, { kind: "wait", nth: 0 })
      await realClick(page, wb)
    },
    postMs: 700,
  },
  {
    id: "F34",
    title: "Bring-in segswitch Create <-> FadeIn arg FLIP",
    group: "args-edits",
    vp: "desktop",
    mutate: true,
    setup: async page => {
      await expandAll(page)
      await clipBox(page, { lane: "circle", line: 31 })
      const hit = await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        const c = (ctl.clipEls || []).find(x => x.lane === "circle" && x.line === 31)
        if (!c) return null
        c.el.scrollIntoView({ block: "center", inline: "center" })
        ctl.placeBand()
        const r = c.el.getBoundingClientRect()
        return { x: r.left, y: r.top, width: r.width, height: r.height }
      })
      if (!hit) throw new Error("circle:31 clip not found")
      await realClick(page, hit)
      const opened = await page.waitForFunction(() => !!document.querySelector(".segswitch--tl.is-collapsed"), null, { timeout: 2500 }).then(() => true).catch(() => false)
      if (!opened) throw new Error("F34 open failed")
      await page.waitForTimeout(450)
      const trigger = await liveRect(page, ".segswitch--tl.is-collapsed .segswitch-opt.is-on")
      if (!trigger) throw new Error("Create collapsed trigger missing in .segswitch--tl")
      await realClick(page, trigger)
      await waitFor(page, () => !!document.querySelector(".segswitch--tl.is-expanded"))
      await page.waitForTimeout(450)
    },
    action: async page => {
      const opt = await liveRect(page, ".segswitch--tl .segswitch-opt", "FadeIn")
      if (!opt) throw new Error("FadeIn option missing in .segswitch--tl")
      await realClick(page, opt)
    },
    postMs: 750,
  },
  {
    id: "F52",
    title: "Bring-in clickable property expands into slider switch",
    group: "args-edits",
    vp: "desktop",
    setup: async page => {
      await expandAll(page)
      await clipBox(page, { lane: "circle", line: 31 })
      const hit = await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        const c = (ctl.clipEls || []).find(x => x.lane === "circle" && x.line === 31)
        if (!c) return null
        c.el.scrollIntoView({ block: "center", inline: "center" })
        ctl.placeBand()
        const r = c.el.getBoundingClientRect()
        return { x: r.left, y: r.top, width: r.width, height: r.height }
      })
      if (!hit) throw new Error("circle:31 clip not found")
      await realClick(page, hit)
      await waitFor(page, () => !!document.querySelector(".segswitch--tl.is-collapsed"))
      await page.waitForTimeout(450)
    },
    action: async page => {
      const trigger = await liveRect(page, ".segswitch--tl.is-collapsed .segswitch-opt.is-on")
      if (!trigger) throw new Error("Collapsed Bring-in trigger missing")
      await realClick(page, trigger)
    },
    postMs: 550,
  },
  {
    id: "F53",
    title: "Expanded Bring-in slider switch collapses back to clickable property",
    group: "args-edits",
    vp: "desktop",
    setup: async page => {
      await expandAll(page)
      await clipBox(page, { lane: "circle", line: 31 })
      const hit = await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        const c = (ctl.clipEls || []).find(x => x.lane === "circle" && x.line === 31)
        if (!c) return null
        c.el.scrollIntoView({ block: "center", inline: "center" })
        ctl.placeBand()
        const r = c.el.getBoundingClientRect()
        return { x: r.left, y: r.top, width: r.width, height: r.height }
      })
      if (!hit) throw new Error("circle:31 clip not found")
      await realClick(page, hit)
      await waitFor(page, () => !!document.querySelector(".segswitch--tl.is-collapsed"))
      await page.waitForTimeout(450)
      const trigger = await liveRect(page, ".segswitch--tl.is-collapsed .segswitch-opt.is-on")
      if (!trigger) throw new Error("Collapsed Bring-in trigger missing")
      await realClick(page, trigger)
      await waitFor(page, () => !!document.querySelector(".segswitch--tl.is-expanded"))
      await page.waitForTimeout(450)
    },
    action: async page => {
      const active = await liveRect(page, ".segswitch--tl.is-expanded .segswitch-opt.is-on")
      if (!active) throw new Error("Expanded Bring-in active option missing")
      await realClick(page, active)
    },
    postMs: 550,
  },
  {
    id: "F35",
    title: "Numeric arg scrub width stability",
    group: "args-edits",
    vp: "desktop",
    mutate: true,
    setup: async page => {
      await expandAll(page)
      const lb = await rowLabelBox(page, "title")
      await realClick(page, lb)
      await waitFor(page, () => !!document.querySelector(".tl__arg-num"))
      await page.waitForTimeout(650)
    },
    action: async page => {
      const num = await liveRect(page, ".tl__arg-num")
      await page.mouse.move(num.x + num.width / 2, num.y + num.height / 2)
      await page.mouse.down()
      await page.mouse.move(num.x + num.width / 2 + 70, num.y + num.height / 2, { steps: 18 })
      await page.mouse.up()
    },
    postMs: 650,
  },

  // --- scroll-drag-shell ---
  {
    id: "F03",
    title: "Rail view switch clears inspector immediately",
    group: "scroll-drag-shell",
    vp: "desktop",
    probeOpts: { viewSwitch: true },
    setup: async page => {
      await expandAll(page)
      const lb = await rowLabelBox(page, "title")
      await realClick(page, lb)
      await waitFor(page, () => !!document.querySelector(".tl__inspector"))
      await page.waitForTimeout(650)
    },
    action: async page => {
      const tab = await liveRect(page, '.app__rail-item[data-view="style"]')
      await realClick(page, tab)
    },
    postMs: 750,
  },
  {
    id: "F13",
    title: "Zoom with folding ON keeps folded heights",
    group: "scroll-drag-shell",
    vp: "desktop",
    probeOpts: { zoom: true },
    setup: async page => {
      await enableFold(page)
      await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        ctl.scrollTimelineTo(400)
        ctl.headHeld = ctl.frame
        ctl.timelineScrolled()
        ctl.foldLanes()
      })
      await page.waitForTimeout(250)
    },
    action: async page => {
      const z = await liveRect(page, ".tl__zoom")
      if (z) {
        await page.mouse.move(z.x + z.width * 0.4, z.y + z.height / 2)
        await page.mouse.down()
        await page.mouse.move(z.x + z.width * 0.72, z.y + z.height / 2, { steps: 10 })
        await page.mouse.up()
      }
    },
    postMs: 450,
  },
  {
    id: "F18",
    title: "openStrip clears lanes minHeight on scroll",
    group: "scroll-drag-shell",
    vp: "desktop",
    probeOpts: { allowUserScroll: true },
    setup: async page => {
      await enableFold(page)
      await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        ctl.scrollTimelineTo(300)
        ctl.headHeld = ctl.frame
        ctl.timelineScrolled()
        ctl.foldLanes()
      })
      await page.waitForTimeout(300)
    },
    action: async page => {
      const strip = await liveRect(page, ".tl__name--fold-strip")
      if (strip) await realClick(page, strip)
      await page.waitForTimeout(500)
      await page.mouse.move(700, 760)
      await page.mouse.wheel(0, 180)
    },
    postMs: 600,
  },
  {
    id: "F31",
    title: "Gap + buttons avoid overlapping folded strips",
    group: "scroll-drag-shell",
    vp: "desktop",
    setup: async page => {
      await enableFold(page)
      await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        ctl.scrollTimelineTo(300)
        ctl.headHeld = ctl.frame
        ctl.timelineScrolled()
        ctl.foldLanes()
      })
      await page.waitForTimeout(300)
    },
    action: async page => {
      const names = await liveRect(page, ".tl__names")
      await page.mouse.move(names.x + 25, names.y + 80)
      await page.waitForTimeout(300)
      await page.mouse.move(names.x + 25, names.y + 160, { steps: 8 })
    },
    postMs: 450,
  },
  {
    id: "F36",
    title: "Clip drag lift and invalid snap-back",
    group: "scroll-drag-shell",
    vp: "desktop",
    setup: async page => {
      await expandAll(page)
      await clipBox(page, { lane: "circle", line: 31 })
    },
    action: async page => {
      const cb = await clipBox(page, { lane: "circle", line: 31, scroll: false })
      const cx = cb.x + cb.width / 2, cy = cb.y + cb.height / 2
      await page.mouse.move(cx, cy)
      await page.mouse.down()
      await page.mouse.move(cx - 55, cy, { steps: 12 })
      await page.waitForTimeout(120)
      await page.mouse.up()
    },
    postMs: 550,
  },
  {
    id: "F41",
    title: "Custom horizontal scrollbar track click eases smoothly",
    group: "scroll-drag-shell",
    vp: "desktop",
    probeOpts: { allowUserScroll: true },
    setup: async page => {
      await enableFold(page)
      await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        ctl.scrollTimelineTo(0)
        ctl.timelineScrolled()
      })
      await page.waitForTimeout(200)
    },
    action: async page => {
      const track = await liveRect(page, ".tl__scroll--x")
      if (track) await realClick(page, { x: track.x + track.width * 0.55, y: track.y + track.height / 2, width: 1, height: 1 })
    },
    postMs: 650,
  },
  {
    id: "F42",
    title: "Sound dialog open/close transition",
    group: "scroll-drag-shell",
    vp: "desktop",
    setup: async page => {
      await expandAll(page)
    },
    action: async page => {
      const soundBtn = await liveRect(page, ".app__sound")
      if (soundBtn) {
        await realClick(page, soundBtn)
        await page.waitForTimeout(450)
        await page.keyboard.press("Escape")
      }
    },
    postMs: 450,
  },
  {
    id: "F42-mobile",
    title: "Mobile Style -> Home view switch and bottombar reparent",
    group: "scroll-drag-shell",
    vp: "mobile",
    probeOpts: { viewSwitch: true },
    setup: async page => {
      const st = await liveRect(page, '.app__rail-item[data-view="style"]')
      if (st) await realClick(page, st)
      await page.waitForTimeout(550)
    },
    action: async page => {
      const home = await liveRect(page, '.app__rail-item[data-view="home"]')
      if (home) await realClick(page, home)
    },
    postMs: 700,
  },
  {
    id: "F42-reduced",
    title: "Reduced-motion inspector open/close checks",
    group: "scroll-drag-shell",
    vp: "reduced",
    probeOpts: { reducedMotion: true },
    setup: async page => {
      await expandAll(page)
    },
    action: async page => {
      const lb = await rowLabelBox(page, "circle")
      await realClick(page, lb)
      await page.waitForTimeout(250)
      await page.keyboard.press("Escape")
      await page.waitForTimeout(180)
      const cb = await clipBox(page, { lane: "circle", line: 31 })
      await realClick(page, cb)
      await page.waitForTimeout(250)
    },
    postMs: 350,
  },
  {
    id: "F44",
    title: "Reduced-motion far-right wait/play bandScroll sync",
    group: "scroll-drag-shell",
    vp: "reduced",
    probeOpts: { reducedMotion: true },
    setup: async page => {
      await expandAll(page)
      await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        ctl.scrollTimelineTo(0)
        ctl.timelineScrolled()
      })
      await page.waitForTimeout(150)
    },
    action: async page => {
      const wb = await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        const waits = (ctl?.playEls || []).filter(p => p.el.classList.contains("tl__playblock--wait"))
        const target = waits[5] || waits.at(-1) || ctl?.playEls?.at(-1)
        if (!target) return null
        const body = ctl.tlBodyTarget
        ctl.scrollTimelineTo(Math.max(0, body.scrollWidth - body.clientWidth))
        ctl.headHeld = ctl.frame
        ctl.timelineScrolled()
        const r = target.el.getBoundingClientRect()
        return { x: r.left, y: r.top, width: r.width, height: r.height }
      })
      await page.waitForTimeout(120)
      if (!wb) throw new Error("far-right wait/playblock not found")
      await realClick(page, wb)
    },
    postMs: 650,
  },
  {
    id: "F49",
    title: "Valid clip drop glides into destination play",
    group: "scroll-drag-shell",
    vp: "desktop",
    mutate: true,
    setup: async page => {
      await expandAll(page)
      await clipBox(page, { lane: "title", fnMatch: "Write" })
    },
    action: async page => {
      const info = await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        const c = (ctl?.clipEls || []).find(x => !x.add && x.lane === "title" && String(x.name || "").includes("Write"))
        if (!c) return null
        const plays = (ctl.playEls || []).filter(p => !p.el.classList.contains("tl__playblock--wait") && p.section > c.section)
        const dest = plays.find(p => p.el.getBoundingClientRect().left > c.el.getBoundingClientRect().right + 10) || plays[0]
        if (!dest) return null
        const cr = c.el.getBoundingClientRect()
        const dr = dest.el.getBoundingClientRect()
        return {
          cx: cr.left + cr.width / 2,
          cy: cr.top + cr.height / 2,
          dx: Math.min(1300, dr.left + dr.width / 2),
        }
      })
      if (!info) throw new Error("Write clip or destination play not found")
      await page.mouse.move(info.cx, info.cy)
      await page.mouse.down()
      await page.mouse.move(info.dx, info.cy, { steps: 14 })
      await page.waitForTimeout(120)
      await page.mouse.up()
    },
    postMs: 1300,
  },
  {
    id: "F50",
    title: "Floating pill width morph on Delete arm/disarm and chained .animate drawer",
    group: "under-clip",
    vp: "desktop",
    setup: async page => {
      await expandAll(page)
      const cb = await page.evaluate(() => {
        const ctl = window.tlRecord?.rec?.ctl
        const animClip = (ctl?.clipEls || []).find(c => !c.add && String(c.fn || c.name || "").includes("animate"))
          || (ctl?.clipEls || []).find(c => !c.add)
        if (!animClip) return null
        animClip.el.scrollIntoView({ block: "center", inline: "center" })
        ctl.placeBand()
        const r = animClip.el.getBoundingClientRect()
        return { x: r.left, y: r.top, width: r.width, height: r.height }
      })
      if (!cb) throw new Error("animate clip not found")
      await realClick(page, cb)
      await waitFor(page, () => !!document.querySelector(".tl__inspector--pill"))
      await page.waitForTimeout(450)
    },
    action: async page => {
      const del = await liveRect(page, ".tl__inspector--pill .tl__menu-delete")
      if (del) {
        await realClick(page, del)
        await page.waitForTimeout(320)
        // Disarm via Escape
        await page.keyboard.press("Escape")
        await page.waitForTimeout(320)
      }
      const addBtn = await liveRect(page, ".tl__inspector--pill .tl__chain-add")
      if (addBtn) {
        await realClick(page, addBtn)
        await page.waitForTimeout(380)
        await page.keyboard.press("Escape")
        await page.waitForTimeout(260)
      }
    },
    postMs: 500,
  },
  {
    id: "F51",
    title: "Floating pill 1:1 horizontal scroll lockstep with clip & top pip",
    group: "under-clip",
    vp: "desktop",
    probeOpts: { allowUserScroll: true },
    setup: async page => {
      await expandAll(page)
      const cb = await clipBox(page, { lane: "circle", line: 31 })
      await realClick(page, cb)
      await waitFor(page, () => !!document.querySelector(".tl__inspector--pill"))
      await page.waitForTimeout(450)
    },
    action: async page => {
      await page.mouse.move(700, 760)
      await page.mouse.wheel(160, 0)
      await page.waitForTimeout(220)
      await page.mouse.wheel(-120, 0)
      await page.waitForTimeout(220)
      await page.mouse.wheel(90, 0)
    },
    postMs: 400,
  },
]

export function selectScenarios({ ids = null, groups = null, viewports = null, shard = null } = {}) {
  let list = SCENARIOS.slice()
  if (ids?.length) {
    const set = new Set(ids)
    list = list.filter(s => set.has(s.id))
  }
  if (groups?.length) {
    const set = new Set(groups)
    list = list.filter(s => set.has(s.group))
  }
  if (viewports?.length) {
    const set = new Set(viewports)
    list = list.filter(s => set.has(s.vp))
  }
  if (shard) {
    const m = /^(\d+)\/(\d+)$/.exec(String(shard))
    if (!m) throw new Error(`Invalid --shard=${shard} (expected k/n, e.g. 1/6)`)
    const k = Number(m[1]), n = Number(m[2])
    if (k < 1 || k > n || n < 1) throw new Error(`Invalid --shard=${shard}: k must be in 1..n`)
    list = list.filter((_, idx) => idx % n === k - 1)
  }
  return list
}
