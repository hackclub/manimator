import { test } from "node:test"
import assert from "node:assert/strict"
import {
  InspectorBand,
  SLIDE_MS,
  SWAP_MS,
  SWITCH_CASCADE,
  PILL_HEIGHT,
  PILL_PIP_H,
  PILL_GAP,
  PILL_PIP_INSET,
  PILL_OPEN_MS,
  PILL_CLOSE_MS,
  PILL_MORPH_MS,
  PILL_SWAP_MS,
  MAX_SHADOW_X,
  BASE_SHADOW_Y,
  RANGE_SHADOW_Y,
  isPillAnchor,
  pillLayout,
  pillShadow,
  bandPlace,
  easeSlide,
  easeOutPill,
  overEnterFrames,
  overLeaveFrames,
  sameAnchor,
  underSlideFrames,
  PROPERTY_ITEM_SELECTOR,
  staggerDelays,
  menuPropertyItems,
  staggerFadeItems,
} from "editor/inspector_band"

const view = { top: 700, bottom: 890 }, bar = 695, height = 26
const at = (anchor, row) => bandPlace(anchor, { row, view, bar, height })

test("isPillAnchor matches under and top only", () => {
  assert.equal(isPillAnchor({ at: "under", name: "circle" }), true)
  assert.equal(isPillAnchor({ at: "top" }), true)
  assert.equal(isPillAnchor({ at: "over", name: "circle" }), false)
  assert.equal(isPillAnchor(null), false)
  assert.equal(isPillAnchor(undefined), false)
})

test("over a row: on it", () => {
  assert.equal(at({ at: "over", name: "circle" }, { top: 742, bottom: 768 }).top, 742)
})

test("under a row: pill sits past PILL_GAP + PILL_PIP_H beneath it", () => {
  assert.equal(at({ at: "under", name: "circle" }, { top: 742, bottom: 768 }).top, 768 + PILL_GAP + PILL_PIP_H)
})

test("a play's sits under the plays bar with pip clearance; missing over row falls back to bar", () => {
  assert.equal(at({ at: "top" }, null).top, bar + 1 + PILL_PIP_H)
  assert.equal(at({ at: "over", name: "gone" }, null).top, bar)
})

test("a row scrolled past an edge takes the band with it, cut off there as the row is", () => {
  assert.deepEqual(at({ at: "over", name: "circle" }, { top: 742, bottom: 768 }), { top: 742, above: 0, below: 0 })
  assert.deepEqual(at({ at: "over", name: "circle" }, { top: 690, bottom: 716 }), { top: 690, above: 10, below: 0 })
  assert.deepEqual(at({ at: "over", name: "circle" }, { top: 600, bottom: 626 }), { top: 600, above: 26, below: 0 })
  assert.deepEqual(at({ at: "under", name: "circle" }, { top: 846, bottom: 872 }), { top: 879, above: 0, below: 15 })
  assert.deepEqual(at({ at: "under", name: "circle" }, { top: 950, bottom: 976 }), { top: 983, above: 0, below: 31 })
  // Top of pip peeking above view.top counts in above; bodyBottom can extend past view.bottom
  assert.deepEqual(bandPlace({ at: "under", name: "circle" }, { row: { top: 670, bottom: 696 }, view, bar, height: PILL_HEIGHT, bodyBottom: 900 }), { top: 703, above: 2, below: 0 })
  assert.deepEqual(bandPlace({ at: "under", name: "circle" }, { row: { top: 830, bottom: 856 }, view, bar, height: PILL_HEIGHT, bodyBottom: 900 }), { top: 863, above: 0, below: 0 })
})

test("pillLayout hugs full natural width, rides 1:1 with scrolled, and clamps only at the timeline start wall", () => {
  // Centered with plenty of room (scrollLeft = 0)
  const c = pillLayout({ contentWidth: 220, targetCenter: 500, scrolled: 0, frameLeft: 64, frameWidth: 1200 })
  assert.equal(c.width, 220)
  assert.equal(c.left, 390)
  assert.equal(c.relLeft, 326)
  assert.equal(c.pipX, 110)
  assert.equal(c.pipHidden, false)

  // Near 0s start wall (scrolled = 0): clamps against left edge of timeline, pip slides to PILL_PIP_INSET (19px)
  const l0 = pillLayout({ contentWidth: 220, targetCenter: 70, scrolled: 0, frameLeft: 64, frameWidth: 1200 })
  assert.equal(l0.left, 80) // 64 + 16
  assert.equal(l0.relLeft, 16)
  assert.equal(l0.pipX, PILL_PIP_INSET)
  assert.equal(l0.pipHidden, false)

  // Scrolling right by 200px moves targetCenter left by 200px -> pill moves 1:1 past frameLeft (no viewport clamp!)
  const sc1 = pillLayout({ contentWidth: 220, targetCenter: 300, scrolled: 200, frameLeft: 64, frameWidth: 1200 })
  assert.equal(sc1.left, 190) // 390 - 200
  assert.equal(sc1.pipX, 110)
  const sc2 = pillLayout({ contentWidth: 220, targetCenter: 10, scrolled: 490, frameLeft: 64, frameWidth: 1200 })
  assert.equal(sc2.left, -100) // 390 - 490 (travels cleanly off left edge, clipped by .tl__band-clip)
  assert.equal(sc2.pipX, 110)

  // Scrolling left moves pill freely past right edge of frame (no viewport clamp!)
  const r = pillLayout({ contentWidth: 220, targetCenter: 1260, scrolled: 0, frameLeft: 64, frameWidth: 1200 })
  assert.equal(r.left, 1150) // 1260 - 110 (extends past frameRight = 1264)
  assert.equal(r.pipX, 110)
  assert.equal(r.pipHidden, false)

  // Narrow mobile viewport keeps FULL natural width (never capped to 370) and opens left-aligned near the start
  const m = pillLayout({ contentWidth: 500, targetCenter: 195, scrolled: 0, frameLeft: 0, frameWidth: 390 })
  assert.equal(m.width, 500)
  assert.equal(m.left, 10)
  assert.equal(m.pipX, 185)
  // Scrolling right 130px brings the pill's rightmost controls into view 1:1 with the timeline
  const mScrolled = pillLayout({ contentWidth: 500, targetCenter: 65, scrolled: 130, frameLeft: 0, frameWidth: 390 })
  assert.equal(mScrolled.left, -120) // 10 - 130 -> right edge = 380 <= 390
  assert.equal(mScrolled.pipX, 185)

  // Missing target hides pip; any present target keeps pip visible (even off-screen)
  const noTarget = pillLayout({ contentWidth: 200, targetCenter: NaN, frameLeft: 64, frameWidth: 1200 })
  assert.equal(noTarget.pipHidden, true)
  const off = pillLayout({ contentWidth: 200, targetCenter: 10, targetSpan: { left: -40, right: 20 }, scrolled: 400, frameLeft: 64, frameWidth: 1200 })
  assert.equal(off.pipHidden, false)
})

test("pillShadow produces symmetric subtle 3D parallax offsets relative to viewport center", () => {
  const center = pillShadow({ pillCenterX: 720, pillCenterY: 700, viewportWidth: 1440, viewportHeight: 900 })
  assert.equal(center.dx, 0)
  assert.ok(center.dy > BASE_SHADOW_Y && center.dy <= BASE_SHADOW_Y + RANGE_SHADOW_Y)

  const left = pillShadow({ pillCenterX: 180, pillCenterY: 700, viewportWidth: 1440, viewportHeight: 900 })
  const right = pillShadow({ pillCenterX: 1260, pillCenterY: 700, viewportWidth: 1440, viewportHeight: 900 })
  assert.ok(left.dx < 0)
  assert.ok(right.dx > 0)
  assert.equal(left.dx, -right.dx)
  assert.equal(left.dy, right.dy)

  const extremeL = pillShadow({ pillCenterX: -500, pillCenterY: 0, viewportWidth: 1440, viewportHeight: 900 })
  const extremeR = pillShadow({ pillCenterX: 3000, pillCenterY: 2000, viewportWidth: 1440, viewportHeight: 900 })
  assert.equal(extremeL.dx, -MAX_SHADOW_X)
  assert.equal(extremeL.dy, BASE_SHADOW_Y)
  assert.equal(extremeR.dx, MAX_SHADOW_X)
  assert.equal(extremeR.dy, BASE_SHADOW_Y + RANGE_SHADOW_Y)
})

test("easeOutPill matches cubic-bezier(0.22, 0.61, 0.36, 1) endpoints and monotonicity", () => {
  assert.equal(easeOutPill(0), 0)
  assert.equal(easeOutPill(1), 1)
  let prev = 0
  for (let i = 1; i <= 20; i++) {
    const v = easeOutPill(i / 20)
    assert.ok(v >= prev)
    prev = v
  }
  assert.ok(easeOutPill(0.5) > 0.7)
})

test("what's in it is carried along, never out of reach of the timeline's own start", () => {
  const style = { setProperty() {} }, menu = { style: {} }
  let scrolled = 400
  const band = new InspectorBand({ calm: () => true, slot() {}, rect: () => ({ row: { top: 742, bottom: 768 }, view, bar, left: 0, scrolled }) })
  band.now = { el: { style, offsetHeight: height }, menu, anchor: { at: "over", name: "circle" }, waiting: null, shift: 0 }
  band.carry(-300); band.place()
  assert.equal(menu.style.left, "-300px")
  scrolled = 100; band.place() // (the timeline gone back by itself)
  assert.equal(menu.style.left, "-100px")
  band.carry(150); band.place()
  assert.equal(menu.style.left, "50px")
  band.rewind(); band.place()
  assert.equal(menu.style.left, "")
})

test("in among the rows, your scroll leaves what's in it where it is; the timeline going by itself doesn't take it", () => {
  const style = { setProperty() {} }, menu = { style: {} }, body = {}
  let scrolled = 40.5
  const band = new InspectorBand({ calm: () => true, slot() {}, inside: () => body, rect: () => ({ row: { top: 742, bottom: 768 }, within: { top: 42, bottom: 68 }, view, bar, left: 0, scrolled }) })
  const el = { style, offsetHeight: height, parentElement: body, inside: true }
  band.now = { el, menu, anchor: { at: "over", name: "circle" }, waiting: null, shift: 0 }
  band.place()
  assert.equal(style.top, "42px")
  assert.equal(menu.style.left, "40.5px") // (at the view's left)
  scrolled = 140.5; band.carry(-100); band.place()
  assert.equal(menu.style.left, "40.5px")
  scrolled = 240.5; band.place()
  assert.equal(menu.style.left, "140.5px")
  band.now.anchor = { at: "over", name: "circle" }; band.place()
  assert.equal(style.top, "42px")
})

test("two anchors are one place only when both where and which row match", () => {
  assert.ok(sameAnchor({ at: "top" }, { at: "top" }))
  assert.ok(sameAnchor({ at: "under", name: "a" }, { at: "under", name: "a" }))
  assert.ok(!sameAnchor({ at: "over", name: "a" }, { at: "under", name: "a" }))
  assert.ok(!sameAnchor({ at: "under", name: "a" }, { at: "under", name: "b" }))
  assert.ok(!sameAnchor(null, { at: "top" }))
})

// Minimal fake DOM helper for animated InspectorBand transition tests
function withFakeDom(fn) {
  const prevDoc = globalThis.document, prevIW = globalThis.innerWidth, prevCS = globalThis.getComputedStyle
  globalThis.innerWidth = 1000
  const makeClassList = node => ({
    _set: () => new Set((node.className || "").split(/\s+/).filter(Boolean)),
    add(...cs) { const s = this._set(); cs.forEach(c => s.add(c)); node.className = [...s].join(" ") },
    remove(...cs) { const s = this._set(); cs.forEach(c => s.delete(c)); node.className = [...s].join(" ") },
    contains(c) { return this._set().has(c) },
    toggle(c, force) {
      const s = this._set()
      const on = force === undefined ? !s.has(c) : !!force
      if (on) s.add(c); else s.delete(c)
      node.className = [...s].join(" ")
      return on
    },
  })
  const makeNode = (tag, cls = "") => {
    const anims = []
    const attrs = {}
    const node = {
      tagName: tag.toUpperCase(),
      className: cls,
      children: [],
      parentElement: null,
      inert: false,
      offsetHeight: 26,
      offsetWidth: cls.includes("menu") ? 200 : 1000,
      get isConnected() { return !!this.parentElement },
      style: { setProperty(k, v) { this[k] = v } },
      setAttribute(k, v) { attrs[k] = String(v); if (k === "class") this.className = String(v) },
      getAttribute(k) { return attrs[k] ?? null },
      append(...kids) {
        for (const child of kids) {
          if (child.parentElement) child.parentElement.children = child.parentElement.children.filter(c => c !== child)
          child.parentElement = this
          this.children.push(child)
        }
      },
      remove() {
        if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(c => c !== this)
        this.parentElement = null
      },
      contains(target) {
        if (target === this) return true
        return this.children.some(c => c.contains?.(target))
      },
      getBoundingClientRect() {
        return { left: parseFloat(this.style.left) || 0, top: parseFloat(this.style.top) || 0, width: this.offsetWidth, height: this.offsetHeight, right: (parseFloat(this.style.left) || 0) + this.offsetWidth, bottom: (parseFloat(this.style.top) || 0) + this.offsetHeight }
      },
      getAnimations() { return anims },
      animate(kf, opts) {
        const a = { kf, opts, playState: "running", onfinish: null, cancel() { this.playState = "idle" }, finish() { this.playState = "finished"; this.onfinish?.() } }
        anims.push(a)
        return a
      },
      _anims: anims,
    }
    node.classList = makeClassList(node)
    Object.defineProperty(node, "offsetHeight", {
      configurable: true,
      get() { return this._h ?? (this.className.includes("tl__inspector--pill") ? PILL_HEIGHT : 26) },
      set(v) { this._h = v },
    })
    return node
  }
  globalThis.document = {
    createElement: tag => makeNode(tag),
    createElementNS: (_ns, tag) => makeNode(tag),
    activeElement: null,
  }
  globalThis.getComputedStyle = node => ({ width: `${node?.offsetWidth ?? 0}px` })
  const makeBand = ({ calm = false, rect = null, clock = null } = {}) => {
    const host = makeNode("div", "host")
    const slots = []
    let now = 0
    let nextTimerId = 1
    const timers = []
    const band = new InspectorBand({
      host,
      calm: () => calm,
      slot: (a, h) => slots.push({ a, h }),
      rect: rect ?? (() => ({ row: { top: 742, bottom: 768 }, view, bar, left: 64, frameWidth: 936, vw: 1000, vh: 800, scrolled: 0, target: { left: 450, right: 550, center: 500 } })),
      clock: clock ?? (() => now),
      schedule: (fn, ms) => {
        const id = nextTimerId++
        timers.push({ id, fn, ms, at: now + ms })
        return id
      },
      clearSchedule: id => {
        const i = timers.findIndex(t => t.id === id)
        if (i >= 0) timers.splice(i, 1)
      },
    })
    const runNextTimer = () => {
      timers.sort((a, b) => a.at - b.at)
      const next = timers.shift()
      if (!next) return null
      now = Math.max(now, next.at)
      next.fn()
      return next
    }
    return { host, slots, band, timers, runNextTimer, setNow: t => { now = t }, makeMenu: (id, width = 200) => Object.assign(makeNode("div", `menu-${id}`), { offsetWidth: width }) }
  }
  try { fn(makeBand) } finally {
    globalThis.document = prevDoc
    globalThis.innerWidth = prevIW
    globalThis.getComputedStyle = prevCS
  }
}

const pillBodyOf = bandEl => bandEl.children[0].children[1]
const pillPipOf = bandEl => bandEl.children[0].children[0]

test("switching anchor A -> B staggers B at 50% of A's close while A finishes leaving, and never reserves a slot for pill B", () => {
  withFakeDom(makeBand => {
    const { host, slots, band, timers, runNextTimer, makeMenu } = makeBand()
    const A = makeMenu("A"), B = makeMenu("B")
    let openedB = 0
    band.show(A, { at: "over", name: "a" })
    host.children[0]._anims.at(-1).finish()
    assert.equal(host.children.length, 1)
    slots.length = 0
    band.show(B, { at: "under", name: "b" }, { onOpen: () => openedB++ })
    assert.equal(host.children.length, 1)
    assert.equal(host.children[0].children[0], A)
    assert.equal(openedB, 0)
    assert.equal(band.open, true)
    assert.equal(band.anchor, null)
    assert.equal(band.holds(B), true)
    assert.deepEqual(slots, [{ a: null, h: 0 }])
    assert.equal(timers.length, 1)
    assert.equal(timers[0].ms, Math.round(SLIDE_MS * SWITCH_CASCADE))

    const closeAnim = host.children[0]._anims.at(-1)
    runNextTimer()
    assert.equal(openedB, 1)
    assert.equal(host.children.length, 2) // A still finishing its close while B opens
    assert.equal(host.children[1].className, "tl__inspector tl__inspector--pill")
    assert.equal(pillBodyOf(host.children[1]).children[0], B)
    assert.deepEqual(band.anchor, { at: "under", name: "b" })
    assert.deepEqual(slots.at(-1), { a: null, h: 0 })

    closeAnim.finish()
    assert.equal(host.children.length, 1)
    assert.equal(pillBodyOf(host.children[0]).children[0], B)
  })
})

test("cross-row pill switch under(a) -> under(b) staggers incoming pill at 50% of PILL_CLOSE_MS", () => {
  withFakeDom(makeBand => {
    const { host, band, timers, runNextTimer, makeMenu } = makeBand()
    const A = makeMenu("A", 200), B = makeMenu("B", 260)
    let openedB = 0
    band.show(A, { at: "under", name: "a" })
    const pillA = host.children[0]
    const closeAnim = pillBodyOf(pillA)._anims.at(-1)
    closeAnim.finish()
    band.show(B, { at: "under", name: "b" }, { onOpen: () => openedB++ })
    assert.equal(openedB, 0)
    assert.equal(timers.length, 1)
    assert.equal(timers[0].ms, Math.round(PILL_CLOSE_MS * SWITCH_CASCADE))
    const leaveAnim = pillBodyOf(pillA)._anims.at(-1)
    runNextTimer()
    assert.equal(openedB, 1)
    assert.equal(host.children.length, 2)
    assert.equal(band.leaving.size, 1)
    leaveAnim.finish()
    assert.equal(host.children.length, 1)
    assert.equal(pillBodyOf(host.children[0]).children[0], B)
  })
})

test("switching selection 1 -> 2 at the same pill anchor slides horizontally, morphs width, and glides target", () => {
  withFakeDom(makeBand => {
    let target = { left: 260, right: 340, center: 300 }
    const { host, slots, band, setNow, makeMenu } = makeBand({
      rect: () => ({ row: { top: 742, bottom: 768 }, view, bar, left: 64, frameWidth: 936, vw: 1000, vh: 800, scrolled: 0, target }),
    })
    const m1 = makeMenu("1", 180), m2 = makeMenu("2", 300)
    let opened2 = 0
    band.show(m1, { at: "under", name: "ball" }, { pos: 10 })
    const bandEl = host.children[0]
    const bodyEl = pillBodyOf(bandEl)
    slots.length = 0
    target = { left: 560, right: 640, center: 600 }
    setNow(100)
    band.show(m2, { at: "under", name: "ball" }, { pos: 40, onOpen: () => opened2++ })
    assert.equal(host.children.length, 1)
    assert.equal(host.children[0], bandEl)
    assert.equal(opened2, 1)
    assert.equal(slots.every(s => s.a === null && s.h === 0), true)
    assert.equal(m1.inert, true)
    assert.equal(m1.style.position, "absolute")
    assert.equal(m1._anims.at(-1).opts.duration, PILL_SWAP_MS)
    assert.ok(parseFloat(m1._anims.at(-1).kf.at(-1).transform.slice(11)) < 0)
    assert.ok(parseFloat(m2._anims.at(-1).kf[0].transform.slice(11)) > 0)
    // Mid-swap morph width sits strictly between 180 and 300
    band.place(100 + PILL_SWAP_MS / 2)
    const midW = parseFloat(bandEl.style.width)
    assert.ok(midW > 180 && midW < 300, `expected mid-swap width between 180 and 300, got ${midW}`)
    // End-of-swap settles at 300
    band.place(100 + PILL_SWAP_MS + 10)
    assert.equal(parseFloat(bandEl.style.width), 300)
    m1._anims.at(-1).finish()
    assert.deepEqual(bodyEl.children, [m2])

    // Reverse: pos3 (5) < pos2 (40) -> slide RIGHT (old goes positive, new enters from negative)
    const m3 = makeMenu("3", 200)
    band.show(m3, { at: "under", name: "ball" }, { pos: 5 })
    assert.equal(host.children[0], bandEl)
    assert.ok(parseFloat(m2._anims.at(-1).kf.at(-1).transform.slice(11)) > 0)
    assert.ok(parseFloat(m3._anims.at(-1).kf[0].transform.slice(11)) < 0)
    m2._anims.at(-1).finish()
    assert.deepEqual(bodyEl.children, [m3])

    // Equal / null pos -> crossfade (no horizontal transform)
    const m4 = makeMenu("4", 200)
    band.show(m4, { at: "under", name: "ball" }, { pos: 5 })
    assert.equal(m3._anims.at(-1).kf[0].transform, undefined)
    assert.equal(m4._anims.at(-1).kf[0].transform, undefined)
    m3._anims.at(-1).finish()
    assert.deepEqual(bodyEl.children, [m4])
  })
})

test("rapid same-anchor swaps m1 -> m2 -> m3 flush m1 immediately and leave only m3", () => {
  withFakeDom(makeBand => {
    const { host, band, makeMenu } = makeBand()
    const m1 = makeMenu("1"), m2 = makeMenu("2"), m3 = makeMenu("3")
    band.show(m1, { at: "top" }, { pos: 10 })
    const bodyEl = pillBodyOf(host.children[0])
    band.show(m2, { at: "top" }, { pos: 20 })
    band.show(m3, { at: "top" }, { pos: 30 })
    assert.equal(bodyEl.children.includes(m1), false)
    assert.equal(bodyEl.children.includes(m2), true)
    assert.equal(bodyEl.children.includes(m3), true)
    m2._anims.at(-1).finish()
    assert.deepEqual(bodyEl.children, [m3])
  })
})

test("switching between over and under on the same row staggers the second band at 50% of the first's close", () => {
  withFakeDom(makeBand => {
    const { host, band, timers, runNextTimer, makeMenu } = makeBand()
    const rowMenu = makeMenu("row"), clipMenu = makeMenu("clip")
    let openedClip = 0
    band.show(rowMenu, { at: "over", name: "ball" })
    const firstBand = host.children[0]
    firstBand._anims.at(-1).finish()
    band.show(clipMenu, { at: "under", name: "ball" }, { pos: 10, onOpen: () => openedClip++ })
    assert.equal(openedClip, 0)
    assert.equal(host.children[0], firstBand)
    assert.equal(timers.length, 1)
    assert.equal(timers[0].ms, Math.round(SLIDE_MS * SWITCH_CASCADE))
    runNextTimer()
    assert.equal(openedClip, 1)
    assert.equal(host.children.length, 2)
    assert.equal(pillBodyOf(host.children[1]).children[0], clipMenu)
    firstBand._anims.at(-1).finish()
    assert.equal(host.children.length, 1)
    assert.notEqual(host.children[0], firstBand)
    assert.equal(pillBodyOf(host.children[0]).children[0], clipMenu)
  })
})

test("rapid A -> B -> C while A is closing drops B and opens C at the remaining stagger delay", () => {
  withFakeDom(makeBand => {
    const { host, band, timers, runNextTimer, setNow, makeMenu } = makeBand()
    const A = makeMenu("A"), B = makeMenu("B"), C = makeMenu("C")
    let openedB = 0, openedC = 0
    band.show(A, { at: "over", name: "a" })
    host.children[0]._anims.at(-1).finish()
    const fullStagger = Math.round(SLIDE_MS * SWITCH_CASCADE)
    band.show(B, { at: "over", name: "b" }, { onOpen: () => openedB++ })
    assert.equal(timers[0].ms, fullStagger)
    setNow(100)
    band.show(C, { at: "under", name: "c" }, { onOpen: () => openedC++ })
    assert.equal(timers.length, 1)
    assert.equal(timers[0].ms, fullStagger - 100)
    runNextTimer()
    assert.equal(openedB, 0)
    assert.equal(openedC, 1)
    assert.equal(host.children.length, 2)
    host.children[0]._anims.at(-1).finish()
    assert.equal(host.children.length, 1)
    assert.equal(pillBodyOf(host.children[0]).children[0], C)
  })
})

test("hide(B) while A is closing cancels the queued open and its stagger timer", () => {
  withFakeDom(makeBand => {
    const { host, band, timers, makeMenu } = makeBand()
    const A = makeMenu("A"), B = makeMenu("B")
    let openedB = 0
    band.show(A, { at: "over", name: "a" })
    band.show(B, { at: "under", name: "b" }, { onOpen: () => openedB++ })
    assert.equal(timers.length, 1)
    band.hide(B)
    assert.equal(timers.length, 0)
    host.children[0]._anims.at(-1).finish()
    assert.equal(openedB, 0)
    assert.equal(host.children.length, 0)
    assert.equal(band.open, false)
  })
})

test("enter: 'none' replaces immediately on the same anchor without closing", () => {
  withFakeDom(makeBand => {
    const { host, band, makeMenu } = makeBand()
    const m1 = makeMenu("1"), m2 = makeMenu("2")
    let opened2 = 0
    band.show(m1, { at: "over", name: "ball" })
    const el0 = host.children[0]
    band.show(m2, { at: "over", name: "ball" }, { enter: "none", onOpen: () => opened2++ })
    assert.equal(host.children.length, 1)
    assert.equal(host.children[0], el0)
    assert.equal(el0.children[0], m2)
    assert.equal(opened2, 1)
  })
})

test("reduced motion (calm) switches immediately without waiting", () => {
  withFakeDom(makeBand => {
    const { host, band, makeMenu } = makeBand({ calm: true })
    const A = makeMenu("A"), B = makeMenu("B")
    let openedB = 0
    band.show(A, { at: "over", name: "a" })
    band.show(B, { at: "under", name: "b" }, { onOpen: () => openedB++ })
    assert.equal(host.children.length, 1)
    assert.equal(pillBodyOf(host.children[0]).children[0], B)
    assert.equal(openedB, 1)
  })
})

test("easeSlide matches cubic-bezier(0.4, 0, 0.2, 1) endpoints and monotonicity", () => {
  assert.equal(easeSlide(0), 0)
  assert.equal(easeSlide(1), 1)
  let prev = 0
  for (let i = 1; i <= 20; i++) {
    const v = easeSlide(i / 20)
    assert.ok(v >= prev, `expected monotonic at ${i / 20}: ${v} >= ${prev}`)
    prev = v
  }
  assert.ok(Math.abs(easeSlide(0.35) - 0.5) < 0.08, `easeSlide(0.35) = ${easeSlide(0.35)}`)
})

test("overEnterFrames mirrors overLeaveFrames: pills ride flush behind cap until catchX, then park while cap sweeps out", () => {
  for (const contentRight of [520, 370]) {
    const plan = overEnterFrames({ vw: 1280, cap: 13, contentRight })
    assert.equal(plan.startRight, 1293)
    assert.equal(plan.duration, SLIDE_MS)
    assert.equal(plan.catchX, contentRight + 6)
    assert.ok(plan.uCatch > 0 && plan.uCatch < 1)
    assert.equal(plan.frames[0].edge, 0)
    assert.equal(plan.frames.at(-1).edge, 1293)
    assert.equal(plan.frames.at(-1).menuWorldDx, 0)
    assert.equal(plan.frames.at(-1).menuLocalDx, 0)
    for (const f of plan.frames) {
      if (f.edge <= plan.catchX + 1e-6) {
        assert.ok(Math.abs((contentRight + f.menuWorldDx) - (f.edge - 6)) < 1e-6, `expected flush ride before catch at edge=${f.edge}`)
      }
      if (f.edge >= plan.catchX - 1e-6) {
        assert.ok(Math.abs(f.menuWorldDx) < 1e-6, `expected parked menu after catch at edge=${f.edge}`)
        assert.ok(Math.abs(f.bandDx + f.menuLocalDx) < 1e-6)
      }
    }
  }
  // Wider than viewport: caps duration at 1.35x and starts with cap at 0, pills flush behind
  const wide = overEnterFrames({ vw: 390, cap: 13, contentRight: 650 })
  assert.equal(wide.startRight, 656)
  assert.equal(wide.uCatch, 1)
  assert.equal(wide.duration, Math.round(SLIDE_MS * 1.35))
  assert.equal(wide.frames[0].menuWorldDx, -656)
  assert.equal(wide.frames.at(-1).menuWorldDx, 0)
  // Scrolled off-screen left: pills stay at 0
  const leftOff = overEnterFrames({ vw: 390, cap: 13, contentRight: -20 })
  assert.equal(leftOff.catchX, 0)
  assert.equal(leftOff.uCatch, 0)
  for (const f of leftOff.frames) assert.equal(f.menuWorldDx, 0)
})

test("overLeaveFrames holds pills still until cap contacts them, then pushes them flush (desktop unscrolled & scrolled)", () => {
  for (const contentRight of [520, 370]) {
    const plan = overLeaveFrames({ vw: 1280, cap: 13, contentRight })
    assert.equal(plan.startRight, 1293)
    assert.equal(plan.duration, SLIDE_MS)
    assert.equal(plan.catchX, contentRight + 6)
    assert.ok(plan.uCatch > 0 && plan.uCatch < 1)
    for (const f of plan.frames) {
      if (f.edge >= plan.catchX - 1e-6) {
        assert.ok(Math.abs(f.menuWorldDx) < 1e-6, `expected still menu before catch at edge=${f.edge}`)
        assert.ok(Math.abs(f.bandDx + f.menuLocalDx) < 1e-6)
      }
      if (f.edge <= plan.catchX + 1e-6) {
        assert.ok(Math.abs((contentRight + f.menuWorldDx) - (f.edge - 6)) < 1e-6, `expected flush push at edge=${f.edge}`)
      }
    }
    assert.equal(plan.frames.at(-1).edge, 0)
  }
})

test("overLeaveFrames starts pushing immediately when content extends off-screen right, capping duration at 1.35x", () => {
  const plan = overLeaveFrames({ vw: 390, cap: 13, contentRight: 650 })
  assert.equal(plan.startRight, 656)
  assert.equal(plan.uCatch, 0)
  assert.equal(plan.duration, Math.round(SLIDE_MS * 1.35))
  for (const f of plan.frames) {
    if (f.offset > 0) assert.ok(f.menuWorldDx < 0)
    assert.ok(Math.abs((650 + f.menuWorldDx) - (f.edge - 6)) < 1e-6)
  }
})

test("overLeaveFrames leaves menuWorldDx at 0 when all pills are scrolled off-screen left", () => {
  const plan = overLeaveFrames({ vw: 390, cap: 13, contentRight: -20 })
  assert.equal(plan.catchX, 0)
  assert.equal(plan.startRight, 403)
  assert.equal(plan.uCatch, 1)
  for (const f of plan.frames) assert.equal(f.menuWorldDx, 0)
})

test("InspectorBand adds tl__inspector--over on over and tl__inspector--pill on under/top", () => {
  withFakeDom(makeBand => {
    const { host, band, makeMenu } = makeBand()
    band.show(makeMenu("row"), { at: "over", name: "title" })
    assert.equal(host.children[0].className, "tl__inspector tl__inspector--over")
    band.show(makeMenu("clip"), { at: "under", name: "title" }, { enter: "none" })
    assert.equal(host.children[0].className, "tl__inspector tl__inspector--pill")
    band.show(makeMenu("play"), { at: "top" }, { enter: "none" })
    assert.equal(host.children[0].className, "tl__inspector tl__inspector--pill")
  })
})

test("band.align preserves positive and negative offsets, carries with scroll, and resets on rewind (over band)", () => {
  const style = { setProperty() {} }, menu = { style: {} }, body = {}
  let scrolled = 0
  const band = new InspectorBand({ calm: () => true, slot() {}, rect: () => ({ row: { top: 742, bottom: 768 }, view, bar, left: 64, scrolled }) })
  band.now = { el: { style, offsetHeight: height }, menu, anchor: { at: "over", name: "title" }, waiting: null, shift: 0, origin: 0 }
  band.align(180)
  assert.equal(menu.style.left, "180px")
  band.align(-40)
  assert.equal(menu.style.left, "-40px")
  scrolled = 100; band.carry(-100); band.place()
  assert.equal(menu.style.left, "-140px")
  scrolled = 0; band.carry(100); band.place()
  assert.equal(menu.style.left, "-40px")
  band.rewind(); band.place()
  assert.equal(menu.style.left, "")

  // Mobile inside mode (over band only)
  scrolled = 0
  const mBand = new InspectorBand({ calm: () => true, slot() {}, inside: () => body, rect: () => ({ row: { top: 742, bottom: 768 }, within: { top: 42, bottom: 68 }, view, bar, left: 0, scrolled }) })
  mBand.now = { el: { style, offsetHeight: height, parentElement: body, inside: true }, menu, anchor: { at: "over", name: "ball" }, waiting: null, shift: 0, origin: 0 }
  mBand.align(120)
  assert.equal(menu.style.left, "120px")
  scrolled = 80; mBand.carry(-80); mBand.place()
  assert.equal(menu.style.left, "120px")
  mBand.align(-25)
  assert.equal(menu.style.left, "55px")
  mBand.rewind(); mBand.place()
  assert.equal(menu.style.left, "80px")
})

test("floating pill animates 2D clip-path expand on open and reverse collapse on close (skipped when calm)", () => {
  withFakeDom(makeBand => {
    const { host, slots, band, makeMenu } = makeBand()
    const menu = makeMenu("clip", 240)
    band.show(menu, { at: "under", name: "ball" })
    const bandEl = host.children[0]
    const bodyEl = pillBodyOf(bandEl)
    const pipEl = pillPipOf(bandEl)
    assert.equal(slots.every(s => s.a === null && s.h === 0), true)
    assert.equal(bandEl.style.width, "240px")
    assert.equal(bodyEl._anims.length, 1)
    assert.equal(bodyEl._anims[0].opts.duration, PILL_OPEN_MS)
    assert.match(bodyEl._anims[0].kf[0].clipPath, /^inset\(0px .+ 24px .+ round 14px\)$/)
    assert.equal(bodyEl._anims[0].kf.at(-1).clipPath, "inset(0px 0px 0px 0px round 14px)")
    assert.ok(pipEl._anims.length >= 1)

    bodyEl._anims[0].finish()
    band.hide(menu)
    const closeAnim = bodyEl._anims.at(-1)
    assert.equal(closeAnim.opts.duration, PILL_CLOSE_MS)
    assert.equal(closeAnim.kf[0].clipPath, "inset(0px 0px 0px 0px round 14px)")
    assert.match(closeAnim.kf.at(-1).clipPath, /^inset\(0px .+ 24px .+ round 14px\)$/)
    closeAnim.finish()
    assert.equal(band.open, false)
  })

  withFakeDom(makeBand => {
    const { host, band, makeMenu } = makeBand({ calm: true })
    const menu = makeMenu("clip", 240)
    band.show(menu, { at: "under", name: "ball" })
    assert.equal(pillBodyOf(host.children[0])._anims.length, 0)
    band.hide(menu)
    assert.equal(host.children.length, 0)
  })
})

test("floating pill morphs width smoothly on discrete content changes and snaps when calm or child-animated", () => {
  withFakeDom(makeBand => {
    const { host, band, setNow, makeMenu } = makeBand()
    const menu = makeMenu("clip", 200)
    band.show(menu, { at: "under", name: "ball" })
    const bandEl = host.children[0]
    assert.equal(bandEl.style.width, "200px")

    // Discrete expand 200 -> 320
    menu.offsetWidth = 320
    setNow(10)
    band.place(10)
    assert.equal(bandEl.style.width, "200px") // tween started
    band.place(10 + PILL_MORPH_MS / 2)
    const midExpand = parseFloat(bandEl.style.width)
    assert.ok(midExpand > 200 && midExpand < 320, `expected mid expand, got ${midExpand}`)
    band.place(10 + PILL_MORPH_MS + 5)
    assert.equal(bandEl.style.width, "320px")

    // Discrete contract 320 -> 180
    menu.offsetWidth = 180
    setNow(500)
    band.place(500)
    band.place(500 + PILL_MORPH_MS / 2)
    const midContract = parseFloat(bandEl.style.width)
    assert.ok(midContract < 320 && midContract > 180, `expected mid contract, got ${midContract}`)
    band.place(500 + PILL_MORPH_MS + 5)
    assert.equal(bandEl.style.width, "180px")

    // Running child width transition tracks 1:1 with no double-easing
    menu.offsetWidth = 250
    menu.getAnimations = () => [{ playState: "running", transitionProperty: "grid-template-columns" }]
    band.place(900)
    assert.equal(bandEl.style.width, "250px")
  })
})

test("floating pill keeps full natural width, tracks timeline scroll 1:1 with pip locked, and shifts parallax shadow", () => {
  withFakeDom(makeBand => {
    let scrolled = 0
    const targetTrackCenter = 400
    const { host, band, makeMenu } = makeBand({
      calm: true,
      rect: () => ({
        row: { top: 742, bottom: 768 }, view, bar,
        left: 0, frameWidth: 390, vw: 390, vh: 844, scrolled,
        target: { left: targetTrackCenter - 45 - scrolled, right: targetTrackCenter + 45 - scrolled, center: targetTrackCenter - scrolled },
      }),
    })
    const menu = makeMenu("wide", 500)
    band.show(menu, { at: "under", name: "ball" })
    const bandEl = host.children[0]
    assert.equal(bandEl.style.width, "500px")
    assert.equal(menu.style.left, "")
    const left0 = parseFloat(bandEl.style.left)
    const pip0 = parseFloat(bandEl.style["--pip-x"])
    const sx0 = parseFloat(bandEl.style["--pill-shadow-x"])

    scrolled = 180
    band.place()
    assert.equal(parseFloat(bandEl.style.left), left0 - 180)
    assert.equal(parseFloat(bandEl.style["--pip-x"]), pip0)
    assert.ok(parseFloat(bandEl.style["--pill-shadow-x"]) < sx0)

    scrolled = 350
    band.place()
    assert.equal(parseFloat(bandEl.style.left), left0 - 350)
    assert.equal(parseFloat(bandEl.style["--pip-x"]), pip0)
  })
})

test("floating pill parallax shadow shifts opposite left/right edge positions", () => {
  withFakeDom(makeBand => {
    let target = { left: 90, right: 130, center: 110 }
    const { host, band, makeMenu } = makeBand({
      calm: true,
      rect: () => ({ row: { top: 742, bottom: 768 }, view, bar, left: 64, frameWidth: 1376, vw: 1440, vh: 900, scrolled: 0, target }),
    })
    band.show(makeMenu("clip", 200), { at: "under", name: "ball" })
    const bandEl = host.children[0]
    const sxLeft = parseFloat(bandEl.style["--pill-shadow-x"])
    target = { left: 1300, right: 1340, center: 1320 }
    band.place()
    const sxRight = parseFloat(bandEl.style["--pill-shadow-x"])
    assert.ok(sxLeft < 0, `expected negative shadow x on left, got ${sxLeft}`)
    assert.ok(sxRight > 0, `expected positive shadow x on right, got ${sxRight}`)
  })
})

test("underSlideFrames clips against viewport edges and fades out on leave", () => {
  const enter = underSlideFrames({ height: 26, above: 0, below: 10, leave: false })
  assert.equal(enter[0].transform, "translateY(-26px)")
  assert.equal(enter.at(-1).transform, "translateY(0px)")
  assert.equal(enter.at(-1).clipPath, "inset(0px 0 10px 0)")
  assert.ok(enter.every(f => f.opacity === 1))

  const leave = underSlideFrames({ height: 26, above: 8, below: 6, leave: true })
  assert.equal(leave[0].transform, "translateY(0px)")
  assert.equal(leave[0].clipPath, "inset(8px 0 6px 0)")
  assert.equal(leave.at(-1).transform, "translateY(-26px)")
  assert.equal(leave.at(-1).opacity, 0)
  assert.ok(leave.slice(0, 10).every(f => f.opacity === 1))
})

test("inside over-band animates clipPath and menu transform on a single rAF clock and cleans up", () => {
  const prevDoc = globalThis.document, prevIW = globalThis.innerWidth
  const prevRaf = globalThis.requestAnimationFrame, prevCancel = globalThis.cancelAnimationFrame
  const prevPerf = globalThis.performance
  globalThis.innerWidth = 390
  let now = 1000
  const rafs = new Map()
  let nextId = 1
  globalThis.performance = { now: () => now }
  globalThis.requestAnimationFrame = cb => { const id = nextId++; rafs.set(id, cb); return id }
  globalThis.cancelAnimationFrame = id => rafs.delete(id)
  const makeNode = (tag, cls = "") => ({
    tagName: tag.toUpperCase(),
    className: cls,
    children: [],
    parentElement: null,
    scrollLeft: 0,
    inert: false,
    offsetHeight: 26,
    offsetWidth: 1000,
    style: { setProperty(k, v) { this[k] = v } },
    append(child) { child.parentElement = this; this.children.push(child) },
    remove() { this.parentElement = null },
    getBoundingClientRect() { return { left: 0, right: 200, width: 200, top: 0, bottom: 26 } },
    animate() { throw new Error("should use single rAF loop, not WAAPI") },
  })
  const body = makeNode("div", "tl__body")
  globalThis.document = { createElement: tag => makeNode(tag), activeElement: null }
  try {
    const band = new InspectorBand({
      host: makeNode("div", "host"),
      calm: () => false,
      inside: () => body,
      slot() {},
      rect: () => ({ row: { top: 742, bottom: 768 }, within: { top: 42, bottom: 68 }, view, bar, left: 0, scrolled: body.scrollLeft }),
    })
    const menu = makeNode("div", "menu")
    menu.children.push(makeNode("button", "pill"))
    band.show(menu, { at: "over", name: "title" })
    const el = band.el
    // Frame 0 applied synchronously
    assert.equal(el.style.clipPath, "inset(0 1000px 0 0 round 0 13px 13px 0)")
    assert.equal(menu.style.transform, "translateX(-206px)")
    // place() must not clobber active rAF clipPath
    band.place()
    assert.equal(el.style.clipPath, "inset(0 1000px 0 0 round 0 13px 13px 0)")
    // Mid-flight with scrollLeft changed
    body.scrollLeft = 100
    now = 1000 + SLIDE_MS / 2
    const [id, cb] = [...rafs.entries()][0]
    rafs.delete(id)
    cb(now)
    assert.ok(el.style.clipPath.includes("round 0 13px 13px 0"))
    assert.notEqual(el.style.clipPath, "inset(0 1000px 0 0 round 0 13px 13px 0)")
    // Finish clears inline clipPath and transform on enter
    now = 1000 + SLIDE_MS
    const [id2, cb2] = [...rafs.entries()][0]
    rafs.delete(id2)
    cb2(now)
    assert.equal(el.style.clipPath, "")
    assert.equal(menu.style.transform, "")
    // Cancel mid-flight on leave runs smoothly
    band.hide(menu)
    assert.ok(el.style.clipPath.includes("round 0 13px 13px 0"))
    assert.equal(rafs.size, 1)
    band.clearAll()
    assert.equal(rafs.size, 0)
  } finally {
    globalThis.document = prevDoc
    globalThis.innerWidth = prevIW
    globalThis.requestAnimationFrame = prevRaf
    globalThis.cancelAnimationFrame = prevCancel
    globalThis.performance = prevPerf
  }
})

test("InspectorBand respects non-zero host left for --ins-left and over slide distance", () => {
  const prevDoc = globalThis.document, prevIW = globalThis.innerWidth
  globalThis.innerWidth = 1000
  const makeNode = (tag, cls = "") => {
    const anims = []
    return {
      tagName: tag.toUpperCase(),
      className: cls,
      children: [],
      parentElement: null,
      inert: false,
      offsetHeight: 26,
      offsetWidth: 936,
      style: { setProperty(k, v) { this[k] = v } },
      append(...children) { for (const child of children) { child.parentElement = this; this.children.push(child) } },
      remove() { this.parentElement = null },
      animate(kf, opts) { const a = { kf, opts, onfinish: null, cancel() {}, finish() { this.onfinish?.() } }; anims.push(a); return a },
      _anims: anims,
    }
  }
  globalThis.document = { createElement: tag => makeNode(tag), activeElement: null }
  try {
    const host = makeNode("div", "tl__band-clip")
    const band = new InspectorBand({
      host,
      calm: () => false,
      slot() {},
      rect: () => ({ row: { top: 742, bottom: 768 }, view, bar, left: 64, scrolled: 0 }),
    })
    band.show(makeNode("div", "menu"), { at: "over", name: "title" })
    assert.equal(host.style["--ins-left"], "64px")
    const enterAnim = host.children[0]._anims[0]
    assert.equal(enterAnim.kf[0].transform, "translateX(-949px)") // (1000 - 64) + 13
    assert.equal(enterAnim.kf.at(-1).transform, "translateX(0px)")
    assert.equal(band.away({ at: "over", name: "title" })[1].transform, "translateX(-949px)")
  } finally {
    globalThis.document = prevDoc
    globalThis.innerWidth = prevIW
  }
})

test("overLeaveFrames and underSlideFrames preserve live position when interrupted mid-open", () => {
  const vw = 1000, cap = 13, contentRight = 500
  const enter = overEnterFrames({ vw, cap, contentRight })
  const midU = easeSlide(0.4)
  const leave = overLeaveFrames({ vw, cap, contentRight, fromU: midU })
  assert.ok(Math.abs(leave.frames[0].edge - enter.startRight * midU) < 0.01)
  assert.ok(Math.abs(leave.frames[0].bandDx - -(enter.startRight - enter.startRight * midU)) < 0.01)
  assert.ok(leave.duration < SLIDE_MS)
  assert.equal(leave.frames.at(-1).edge, 0)

  const uLeave = underSlideFrames({ height: 26, above: 0, below: 0, leave: true, fromU: 0.45 })
  assert.equal(uLeave[0].transform, "translateY(-14px)") // -14.3 rounded by px() at dpr=1
  assert.equal(uLeave.at(-1).transform, "translateY(-26px)")
  assert.equal(uLeave.at(-1).opacity, 0)
})

test("swapInBand keeps exiting menu aligned on inside scroll and separates opacity", () => {
  const prevDoc = globalThis.document, prevIW = globalThis.innerWidth
  globalThis.innerWidth = 390
  const body = { scrollLeft: 100 }
  const makeNode = (tag, cls = "") => {
    const anims = []
    return {
      tagName: tag.toUpperCase(),
      className: cls,
      children: [],
      parentElement: null,
      inert: false,
      offsetHeight: 26,
      offsetWidth: 390,
      style: { setProperty(k, v) { this[k] = v } },
      append(...children) { for (const child of children) { child.parentElement = this; this.children.push(child) } },
      remove() { this.parentElement = null },
      getAnimations() { return anims },
      animate(kf, opts) { const a = { kf, opts, onfinish: null, cancel() {}, finish() { this.onfinish?.() } }; anims.push(a); return a },
      _anims: anims,
    }
  }
  body.append = child => { child.parentElement = body }
  globalThis.document = { createElement: tag => makeNode(tag), activeElement: null }
  try {
    const band = new InspectorBand({
      host: makeNode("div", "host"),
      calm: () => false,
      inside: () => body,
      slot() {},
      rect: () => ({ row: { top: 742, bottom: 768 }, within: { top: 42, bottom: 68 }, view, bar, left: 0, scrolled: body.scrollLeft }),
    })
    const m1 = makeNode("div", "m1"), m2 = makeNode("div", "m2")
    band.show(m1, { at: "over", name: "ball" }, { pos: 10 })
    band.carry(-40)
    band.place()
    band.show(m2, { at: "over", name: "ball" }, { pos: 60 })
    const oldOut = m1._anims.at(-1), newIn = m2._anims.at(-1)
    assert.equal(oldOut.kf[1].opacity, 0)
    assert.equal(oldOut.kf[1].offset, 0.42)
    assert.equal(newIn.kf[1].opacity, 0)
    assert.equal(newIn.kf[1].offset, 0.22)
    assert.equal(newIn.kf[2].opacity, 1)
    assert.equal(newIn.kf[2].offset, 0.58)
    body.scrollLeft = 180
    band.place()
    assert.equal(m1.style.left, "140px") // old shift (-40) + scrolled (180)
  } finally {
    globalThis.document = prevDoc
    globalThis.innerWidth = prevIW
  }
})

test("floating pill swapInBand separates opacity offsets", () => {
  withFakeDom(makeBand => {
    const { band, makeMenu } = makeBand()
    const m1 = makeMenu("A", 200), m2 = makeMenu("B", 260)
    band.show(m1, { at: "under", name: "ball" }, { pos: 10 })
    band.show(m2, { at: "under", name: "ball" }, { pos: 60 })
    const oldOut = m1._anims.at(-1), newIn = m2._anims.at(-1)
    assert.equal(oldOut.kf[1].opacity, 0)
    assert.equal(oldOut.kf[1].offset, 0.42)
    assert.equal(newIn.kf[1].opacity, 0)
    assert.equal(newIn.kf[1].offset, 0.22)
    assert.equal(newIn.kf[2].opacity, 1)
    assert.equal(newIn.kf[2].offset, 0.58)
  })
})

test("mid-open leave scales duration and avoids full-open snap", () => {
  withFakeDom(makeBand => {
    const { host, band, setNow, makeMenu } = makeBand()
    const m = makeMenu("A", 240)
    band.show(m, { at: "under", name: "a" })
    setNow(Math.round(PILL_OPEN_MS * 0.3))
    band.hide(m)
    const bodyEl = pillBodyOf(host.children[0])
    const leaveAnim = bodyEl._anims.at(-1)
    assert.ok(leaveAnim.opts.duration < PILL_CLOSE_MS, `expected scaled duration < ${PILL_CLOSE_MS}, got ${leaveAnim.opts.duration}`)
    assert.notEqual(leaveAnim.kf[0].clipPath, "inset(0px 0px 0px 0px round 14px)")
  })
})

test("clearAll drops active, leaving, and queued bands and cancels the stagger timer without firing queued onOpen", () => {
  withFakeDom(makeBand => {
    const { host, slots, band, timers, makeMenu } = makeBand()
    const A = makeMenu("A"), B = makeMenu("B")
    let openedB = 0
    band.show(A, { at: "over", name: "a" })
    band.show(B, { at: "under", name: "b" }, { onOpen: () => openedB++ })
    assert.equal(timers.length, 1)
    const leavingAnim = host.children[0]._anims.at(-1)
    slots.length = 0
    band.clearAll()
    assert.equal(timers.length, 0)
    leavingAnim.finish()
    assert.equal(host.children.length, 0)
    assert.equal(band.open, false)
    assert.equal(band.leaving.size, 0)
    assert.equal(band.queued, null)
    assert.equal(openedB, 0)
    assert.deepEqual(slots, [{ a: null, h: 0 }])
  })
})

test("InspectorBand resets host --ins-left to 0px when switching to inside mode", () => {
  const prevDoc = globalThis.document, prevIW = globalThis.innerWidth
  globalThis.innerWidth = 1000
  const makeNode = (tag, cls = "") => ({
    tagName: tag.toUpperCase(),
    className: cls,
    children: [],
    parentElement: null,
    inert: false,
    offsetHeight: 26,
    offsetWidth: 936,
    style: { setProperty(k, v) { this[k] = v } },
    append(child) { child.parentElement = this; this.children.push(child) },
    remove() { this.parentElement = null },
    contains() { return false },
    animate() { return { onfinish: null, cancel() {} } },
  })
  globalThis.document = { createElement: tag => makeNode(tag), activeElement: null }
  try {
    const host = makeNode("div", "tl__band-clip")
    const body = makeNode("div", "tl__body")
    let stacked = false
    const band = new InspectorBand({
      host,
      calm: () => true,
      slot() {},
      inside: () => stacked ? body : null,
      rect: () => stacked
        ? { row: { top: 742, bottom: 768 }, within: { top: 42, bottom: 68 }, view, bar, left: 0, scrolled: 0 }
        : { row: { top: 742, bottom: 768 }, view, bar, left: 64, scrolled: 0 },
    })
    band.show(makeNode("div", "menu"), { at: "over", name: "title" })
    assert.equal(host.style["--ins-left"], "64px")
    stacked = true
    band.place()
    assert.equal(host.style["--ins-left"], "0px")
  } finally {
    globalThis.document = prevDoc
    globalThis.innerWidth = prevIW
  }
})

test("leave prefers animation currentTime over wall clock and blurs focused child before inert", () => {
  const prevDoc = globalThis.document, prevIW = globalThis.innerWidth, prevPerf = globalThis.performance
  globalThis.innerWidth = 1000
  let now = 1000, blurred = 0
  globalThis.performance = { now: () => now }
  const makeNode = (tag, cls = "") => {
    const anims = []
    return {
      tagName: tag.toUpperCase(),
      className: cls,
      children: [],
      parentElement: null,
      inert: false,
      offsetHeight: 26,
      offsetWidth: 1000,
      style: { setProperty(k, v) { this[k] = v } },
      append(...children) { for (const child of children) { child.parentElement = this; this.children.push(child) } },
      remove() { this.parentElement = null },
      contains(target) { return target === this || this.children.some(c => c.contains(target)) },
      blur() { blurred++ },
      animate(kf, opts) { const a = { kf, opts, currentTime: 60, onfinish: null, cancel() {}, finish() { this.onfinish?.() } }; anims.push(a); return a },
      _anims: anims,
    }
  }
  const menu = makeNode("div", "menu")
  globalThis.document = { createElement: tag => makeNode(tag), activeElement: menu }
  try {
    const host = makeNode("div", "host")
    const band = new InspectorBand({
      host,
      calm: () => false,
      slot() {},
      rect: () => ({ row: { top: 742, bottom: 768 }, view, bar, left: 0, scrolled: 0 }),
    })
    band.show(menu, { at: "over", name: "a" })
    now = 1270 // wall clock says 90%, but compositor currentTime is 60ms (~10.7% of SLIDE_MS)
    band.hide(menu)
    const leaveAnim = host.children[0]._anims.at(-1)
    assert.equal(blurred, 1)
    assert.ok(leaveAnim.opts.duration < SLIDE_MS)
    assert.notEqual(leaveAnim.kf[0].transform, "translateX(0px)")

    // Finish the leaving over band, then verify floating pill also blurs focused child before inert
    leaveAnim.finish()
    const pMenu = makeNode("div", "pmenu")
    band.show(pMenu, { at: "under", name: "b" })
    globalThis.document.activeElement = pMenu
    band.hide(pMenu)
    assert.equal(blurred, 2)
    assert.equal(pMenu.parentElement?.parentElement?.parentElement?.inert, true)
  } finally {
    globalThis.document = prevDoc
    globalThis.innerWidth = prevIW
    globalThis.performance = prevPerf
  }
})

test("place skips top and clipPath updates when freezeTop is set", () => {
  const prevDoc = globalThis.document, prevIW = globalThis.innerWidth
  globalThis.innerWidth = 1000
  let rowTop = 742
  const makeNode = (tag, cls = "") => ({
    tagName: tag.toUpperCase(),
    className: cls,
    children: [],
    parentElement: null,
    inert: false,
    offsetHeight: 26,
    offsetWidth: 1000,
    style: { top: "", setProperty(k, v) { this[k] = v } },
    append(child) { child.parentElement = this; this.children.push(child) },
    remove() { this.parentElement = null },
    contains() { return false },
    animate() { return { onfinish: null, cancel() {} } },
  })
  globalThis.document = { createElement: tag => makeNode(tag), activeElement: null }
  try {
    const band = new InspectorBand({
      host: makeNode("div", "host"),
      calm: () => true,
      slot() {},
      rect: () => ({ row: { top: rowTop, bottom: rowTop + 26 }, view, bar, left: 0, scrolled: 0 }),
    })
    band.show(makeNode("div", "menu"), { at: "over", name: "club" })
    assert.equal(band.now.el.style.top, "742px")
    band.now.freezeTop = true
    rowTop = 860
    band.place()
    assert.equal(band.now.el.style.top, "742px")
  } finally {
    globalThis.document = prevDoc
    globalThis.innerWidth = prevIW
  }
})

test("a leaving inside band does not overwrite host --ins-left when a top band is active", () => {
  const prevDoc = globalThis.document, prevIW = globalThis.innerWidth
  globalThis.innerWidth = 700
  const makeNode = (tag, cls = "") => ({
    tagName: tag.toUpperCase(),
    className: cls,
    children: [],
    parentElement: null,
    inert: false,
    offsetHeight: 26,
    offsetWidth: 700,
    style: { setProperty(k, v) { this[k] = v } },
    append(child) { child.parentElement = this; this.children.push(child) },
    remove() { this.parentElement = null },
    contains() { return false },
    animate() { return { onfinish: null, cancel() {} } },
  })
  globalThis.document = { createElement: tag => makeNode(tag), activeElement: null }
  try {
    const host = makeNode("div", "tl__band-clip")
    const body = makeNode("div", "tl__body")
    const band = new InspectorBand({
      host,
      calm: () => false,
      slot() {},
      inside: anchor => anchor.at === "over" ? body : null,
      rect: anchor => anchor.at === "top"
        ? { row: null, view, bar, left: 64, scrolled: 0 }
        : { row: { top: 742, bottom: 768 }, within: { top: 42, bottom: 68 }, view, bar, left: 0, scrolled: 0 },
    })
    const m1 = makeNode("div", "menu1"), m2 = makeNode("div", "menu2")
    band.show(m1, { at: "over", name: "a" })
    band.show(m2, { at: "top" })
    // Force finish of m1's leave transition, check m2 opens with 64px while simulating a leaving inside band
    const leavingEl = makeNode("div", "tl__inspector tl__inspector--over")
    leavingEl.inside = true
    leavingEl.parentElement = body
    band.leaving.add({ el: leavingEl, menu: m1, anchor: { at: "over", name: "a" } })
    band.queued = null
    const nowEl = makeNode("div", "tl__inspector tl__inspector--pill")
    nowEl.inside = false
    nowEl.parentElement = host
    band.now = { el: nowEl, shell: makeNode("div", "tl__pill-shell"), pip: makeNode("div", "tl__pill-pip"), body: makeNode("div", "tl__pill-body"), menu: m2, anchor: { at: "top" }, origin: 0, shift: 0, displayW: 200 }
    band.place()
    assert.equal(host.style["--ins-left"], "64px")
    assert.equal(leavingEl.parentElement, body)
  } finally {
    globalThis.document = prevDoc
    globalThis.innerWidth = prevIW
  }
})

test("staggerDelays handles ltr, rtl, from-origin, to-origin, and spread/step caps", () => {
  assert.deepEqual(staggerDelays(0), [])
  assert.deepEqual(staggerDelays(1, { delayOffset: 20 }), [20])
  assert.deepEqual(staggerDelays(4, { order: "ltr", maxSpread: 75, maxStep: 25, delayOffset: 10 }), [10, 35, 60, 85])
  assert.deepEqual(staggerDelays(4, { order: "rtl", maxSpread: 75, maxStep: 25, delayOffset: 10 }), [85, 60, 35, 10])
  // Capped by maxSpread when count is high
  assert.deepEqual(staggerDelays(5, { order: "ltr", maxSpread: 80, maxStep: 40 }), [0, 20, 40, 60, 80])
  // Capped by maxStep when count is small
  assert.deepEqual(staggerDelays(3, { order: "ltr", maxSpread: 200, maxStep: 24 }), [0, 24, 48])
  // Radiate outward from origin (center index 1 closest, index 2 next, index 0 farthest)
  const positions = [100, 200, 240]
  assert.deepEqual(staggerDelays(3, { order: "from-origin", origin: 205, positions, maxSpread: 80, maxStep: 25 }), [50, 0, 25])
  // Collapse inward toward origin (outer index 0 fades first, center index 1 last)
  assert.deepEqual(staggerDelays(3, { order: "to-origin", origin: 205, positions, maxSpread: 80, maxStep: 25 }), [0, 50, 25])
})

test("menuPropertyItems filters nested composite matches and staggerFadeItems returns totalMs", () => {
  const outer = { hidden: false, parentElement: null, closest: () => null, getClientRects: () => [{}], getBoundingClientRect: () => ({ left: 0, width: 40 }), animate(kf, opts) { return { kf, opts } } }
  const nested = { hidden: false, parentElement: outer, closest: () => null, getClientRects: () => [{}], getBoundingClientRect: () => ({ left: 5, width: 20 }), animate(kf, opts) { return { kf, opts } } }
  const sib = { hidden: false, parentElement: null, closest: () => null, getClientRects: () => [{}], getBoundingClientRect: () => ({ left: 60, width: 40 }), animate(kf, opts) { return { kf, opts } } }
  const root = {
    querySelectorAll(sel) {
      assert.equal(sel, PROPERTY_ITEM_SELECTOR)
      return [outer, nested, sib]
    },
  }
  outer.parentElement = root
  sib.parentElement = root
  const items = menuPropertyItems(root)
  assert.deepEqual(items, [outer, sib])
  const { anims, totalMs } = staggerFadeItems(items, { out: false, order: "ltr", duration: 150, maxStep: 30, delayOffset: 10 })
  assert.equal(anims.length, 2)
  assert.equal(anims[0].opts.delay, 10)
  assert.equal(anims[1].opts.delay, 40)
  assert.equal(totalMs, 190)
})

test("floating pill open, close, and same-anchor swap stagger property items (skipped when calm)", () => {
  const makeItem = (left, width = 40) => {
    const anims = []
    return {
      hidden: false,
      parentElement: null,
      closest: () => null,
      getClientRects: () => [{}],
      getBoundingClientRect: () => ({ left, right: left + width, width }),
      animate(kf, opts) { const a = { kf, opts, onfinish: null, cancel() {}, finish() { this.onfinish?.() } }; anims.push(a); return a },
      _anims: anims,
    }
  }
  const attachItems = (menu, rects) => {
    const items = rects.map(([l, w]) => {
      const it = makeItem(l, w)
      it.parentElement = menu
      return it
    })
    menu.querySelectorAll = () => items
    return items
  }

  withFakeDom(makeBand => {
    // target center 500, menu width 240 -> pillLeft = 380, pipX = 120 -> origin = 500
    const { host, band, makeMenu } = makeBand({
      rect: () => ({ row: { top: 742, bottom: 768 }, view, bar, left: 64, frameWidth: 936, vw: 1000, vh: 800, scrolled: 0, target: { left: 480, right: 520, center: 500 } }),
    })
    const m1 = makeMenu("m1", 240)
    const items1 = attachItems(m1, [[390, 40], [480, 40], [560, 40]]) // centers 410 (d=90), 500 (d=0), 580 (d=80)
    band.show(m1, { at: "under", name: "ball" }, { pos: 10 })

    // Open: bodyAnim stays at enterAnims[0], items radiate outward from pip (center 500 first, 580 next, 410 last)
    const bodyEl = pillBodyOf(host.children[0])
    assert.equal(band.now.enterAnims[0], bodyEl._anims[0])
    const openDelays = items1.map(it => it._anims[0].opts.delay)
    assert.ok(openDelays[1] < openDelays[2] && openDelays[2] < openDelays[0], `expected from-origin delays, got ${openDelays}`)

    // Same-anchor swap dir > 0 (pos 60 > 10): outgoing and incoming stagger ltr
    const m2 = makeMenu("m2", 240)
    const items2 = attachItems(m2, [[390, 40], [480, 40], [560, 40]])
    band.show(m2, { at: "under", name: "ball" }, { pos: 60 })
    const outDelaysFwd = items1.map(it => it._anims.at(-1).opts.delay)
    const inDelaysFwd = items2.map(it => it._anims.at(-1).opts.delay)
    assert.ok(outDelaysFwd[0] < outDelaysFwd[1] && outDelaysFwd[1] < outDelaysFwd[2])
    assert.ok(inDelaysFwd[0] < inDelaysFwd[1] && inDelaysFwd[1] < inDelaysFwd[2])

    // Same-anchor swap dir < 0 (pos 5 < 60): stagger rtl
    const m3 = makeMenu("m3", 240)
    const items3 = attachItems(m3, [[390, 40], [480, 40], [560, 40]])
    band.show(m3, { at: "under", name: "ball" }, { pos: 5 })
    const outDelaysRev = items2.map(it => it._anims.at(-1).opts.delay)
    const inDelaysRev = items3.map(it => it._anims.at(-1).opts.delay)
    assert.ok(outDelaysRev[2] < outDelaysRev[1] && outDelaysRev[1] < outDelaysRev[0])
    assert.ok(inDelaysRev[2] < inDelaysRev[1] && inDelaysRev[1] < inDelaysRev[0])

    // Same-anchor crossfade (dir === 0, equal pos): out rtl, in ltr
    const m4 = makeMenu("m4", 240)
    const items4 = attachItems(m4, [[390, 40], [480, 40], [560, 40]])
    band.show(m4, { at: "under", name: "ball" }, { pos: 5 })
    const outDelaysFade = items3.map(it => it._anims.at(-1).opts.delay)
    const inDelaysFade = items4.map(it => it._anims.at(-1).opts.delay)
    assert.ok(outDelaysFade[2] < outDelaysFade[1] && outDelaysFade[1] < outDelaysFade[0])
    assert.ok(inDelaysFade[0] < inDelaysFade[1] && inDelaysFade[1] < inDelaysFade[2])

    // Close: items collapse inward toward pip (410 farthest -> first, 580 next, 500 center -> last)
    band.hide(m4)
    const closeDelays = items4.map(it => it._anims.at(-1).opts.delay)
    assert.ok(closeDelays[0] < closeDelays[2] && closeDelays[2] < closeDelays[1], `expected to-origin delays, got ${closeDelays}`)
  })

  withFakeDom(makeBand => {
    const { band, makeMenu } = makeBand({ calm: true })
    const m = makeMenu("calm", 240)
    const items = attachItems(m, [[10, 40], [60, 40]])
    band.show(m, { at: "under", name: "ball" })
    band.hide(m)
    assert.ok(items.every(it => it._anims.length === 0))
  })
})

test("floating pill ignores segswitch-thumb width transitions but tracks .segswitch width animations 1:1", () => {
  // 1) Running width transition on .segswitch-thumb does NOT suppress widthTween
  withFakeDom(makeBand => {
    let now = 0
    const { band, makeMenu } = makeBand({
      clock: () => now,
      rect: () => ({ row: { top: 742, bottom: 768 }, view, bar, left: 64, frameWidth: 936, vw: 1000, vh: 800, scrolled: 0, target: { left: 480, right: 520, center: 500 } }),
    })
    const m = makeMenu("m-thumb", 220)
    const thumbTarget = { classList: { contains: c => c === "segswitch-thumb" } }
    m.getAnimations = () => [{ playState: "running", transitionProperty: "width", effect: { target: thumbTarget } }]
    band.show(m, { at: "under", name: "ball" })
    assert.equal(band.now.displayW, 220)

    now = 100
    m.offsetWidth = 340
    band.place(now)
    assert.ok(band.now.widthTween, "expected widthTween when only .segswitch-thumb animates width")
    assert.equal(band.now.widthTween.from, 220)
    assert.equal(band.now.widthTween.to, 340)
  })

  // 2) Running width animation on .segswitch itself IS tracked 1:1 without widthTween
  withFakeDom(makeBand => {
    let now = 0
    const { band, makeMenu } = makeBand({
      clock: () => now,
      rect: () => ({ row: { top: 742, bottom: 768 }, view, bar, left: 64, frameWidth: 936, vw: 1000, vh: 800, scrolled: 0, target: { left: 480, right: 520, center: 500 } }),
    })
    const m = makeMenu("m-sw", 220)
    const swTarget = { classList: { contains: c => c === "segswitch" } }
    m.getAnimations = () => [{ playState: "running", effect: { target: swTarget, getKeyframes: () => [{ width: "80px" }, { width: "360px" }] } }]
    band.show(m, { at: "under", name: "ball" })
    assert.equal(band.now.displayW, 220)

    now = 100
    m.offsetWidth = 340
    band.place(now)
    assert.equal(band.now.widthTween, null, "expected 1:1 tracking when .segswitch animates width")
    assert.equal(band.now.displayW, 340)
  })
})

test("over-band leave animates menu transform even when interrupted before catchX (uCatch === 0)", () => {
  withFakeDom(makeBand => {
    let now = 0
    const { band, makeMenu } = makeBand({
      clock: () => now,
      rect: () => ({ row: { top: 400, bottom: 426 }, view: { top: 0, bottom: 800 }, bar: 40, left: 0, frameWidth: 1000, vw: 1000, vh: 800, scrolled: 0 }),
    })
    const m = makeMenu("m-over-int", 600)
    // Make contentRight exceed startEdge after interrupting early (enterP = 0.1 -> fromU < 0.5)
    m.children = [{ hidden: false, getBoundingClientRect: () => ({ left: 0, width: 900, right: 900 }) }]
    band.show(m, { at: "over", name: "circle" })
    now = 60
    band.now.enterAnims = [{ currentTime: 60, cancel() {} }]
    band.now.enterDuration = 560
    band.hide(m)
    assert.ok(m._anims.length > 0, "expected b.menu.animate to run when catchX > 0 even if uCatch === 0")
    const last = m._anims.at(-1)
    assert.match(last.kf[0].transform, /translateX\(/)
  })
})
