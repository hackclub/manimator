import { test } from "node:test"
import assert from "node:assert/strict"
import {
  InspectorBand,
  SLIDE_MS,
  SWAP_MS,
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
    const band = new InspectorBand({
      host,
      calm: () => calm,
      slot: (a, h) => slots.push({ a, h }),
      rect: rect ?? (() => ({ row: { top: 742, bottom: 768 }, view, bar, left: 64, frameWidth: 936, vw: 1000, vh: 800, scrolled: 0, target: { left: 450, right: 550, center: 500 } })),
      clock: clock ?? (() => now),
    })
    return { host, slots, band, setNow: t => { now = t }, makeMenu: (id, width = 200) => Object.assign(makeNode("div", `menu-${id}`), { offsetWidth: width }) }
  }
  try { fn(makeBand) } finally {
    globalThis.document = prevDoc
    globalThis.innerWidth = prevIW
    globalThis.getComputedStyle = prevCS
  }
}

const pillBodyOf = bandEl => bandEl.children[0].children[1]
const pillPipOf = bandEl => bandEl.children[0].children[0]

test("switching anchor A -> B completes A's close before mounting B and never reserves a slot for pill B", () => {
  withFakeDom(makeBand => {
    const { host, slots, band, makeMenu } = makeBand()
    const A = makeMenu("A"), B = makeMenu("B")
    let openedB = 0
    band.show(A, { at: "over", name: "a" })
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
    const closeAnim = host.children[0]._anims.at(-1)
    closeAnim.finish()
    assert.equal(host.children.length, 1)
    assert.equal(host.children[0].className, "tl__inspector tl__inspector--pill")
    assert.equal(pillBodyOf(host.children[0]).children[0], B)
    assert.equal(openedB, 1)
    assert.deepEqual(band.anchor, { at: "under", name: "b" })
    assert.deepEqual(slots.at(-1), { a: null, h: 0 })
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

test("switching between over and under on the same row still closes the first band before opening the second", () => {
  withFakeDom(makeBand => {
    const { host, band, makeMenu } = makeBand()
    const rowMenu = makeMenu("row"), clipMenu = makeMenu("clip")
    let openedClip = 0
    band.show(rowMenu, { at: "over", name: "ball" })
    const firstBand = host.children[0]
    band.show(clipMenu, { at: "under", name: "ball" }, { pos: 10, onOpen: () => openedClip++ })
    assert.equal(openedClip, 0)
    assert.equal(host.children[0], firstBand)
    firstBand._anims.at(-1).finish()
    assert.equal(openedClip, 1)
    assert.notEqual(host.children[0], firstBand)
    assert.equal(pillBodyOf(host.children[0]).children[0], clipMenu)
  })
})

test("rapid A -> B -> C while A is closing drops B and opens C", () => {
  withFakeDom(makeBand => {
    const { host, band, makeMenu } = makeBand()
    const A = makeMenu("A"), B = makeMenu("B"), C = makeMenu("C")
    let openedB = 0, openedC = 0
    band.show(A, { at: "over", name: "a" })
    band.show(B, { at: "over", name: "b" }, { onOpen: () => openedB++ })
    band.show(C, { at: "under", name: "c" }, { onOpen: () => openedC++ })
    host.children[0]._anims.at(-1).finish()
    assert.equal(openedB, 0)
    assert.equal(openedC, 1)
    assert.equal(pillBodyOf(host.children[0]).children[0], C)
  })
})

test("hide(B) while A is closing cancels the queued open", () => {
  withFakeDom(makeBand => {
    const { host, band, makeMenu } = makeBand()
    const A = makeMenu("A"), B = makeMenu("B")
    let openedB = 0
    band.show(A, { at: "over", name: "a" })
    band.show(B, { at: "under", name: "b" }, { onOpen: () => openedB++ })
    band.hide(B)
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
      append(child) { child.parentElement = this; this.children.push(child) },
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
      inside: anchor => anchor.at === "top" ? null : body,
      rect: anchor => anchor.at === "top"
        ? { row: null, view, bar, left: 64, scrolled: 0 }
        : { row: { top: 742, bottom: 768 }, within: { top: 42, bottom: 68 }, view, bar, left: 0, scrolled: 0 },
    })
    const m1 = makeNode("div", "menu1"), m2 = makeNode("div", "menu2")
    band.show(m1, { at: "under", name: "a" })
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
