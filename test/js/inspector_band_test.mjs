import { test } from "node:test"
import assert from "node:assert/strict"
import { InspectorBand, SLIDE_MS, SWAP_MS, bandPlace, easeSlide, overEnterFrames, overLeaveFrames, sameAnchor, underSlideFrames } from "editor/inspector_band"

const view = { top: 700, bottom: 890 }, bar = 695, height = 26
const at = (anchor, row) => bandPlace(anchor, { row, view, bar, height })

test("over a row: on it", () => {
  assert.equal(at({ at: "over", name: "circle" }, { top: 742, bottom: 768 }).top, 742)
})

test("under a row: past the gap beneath it", () => {
  assert.equal(at({ at: "under", name: "circle" }, { top: 742, bottom: 768 }).top, 772)
})

test("a play's, or a row that isn't there: under the plays bar", () => {
  assert.equal(at({ at: "top" }, null).top, 695)
  assert.equal(at({ at: "over", name: "gone" }, null).top, 695)
})

test("a row scrolled past an edge takes the band with it, cut off there as the row is", () => {
  assert.deepEqual(at({ at: "over", name: "circle" }, { top: 742, bottom: 768 }), { top: 742, above: 0, below: 0 })
  assert.deepEqual(at({ at: "over", name: "circle" }, { top: 690, bottom: 716 }), { top: 690, above: 10, below: 0 })
  assert.deepEqual(at({ at: "over", name: "circle" }, { top: 600, bottom: 626 }), { top: 600, above: 26, below: 0 })
  assert.deepEqual(at({ at: "under", name: "circle" }, { top: 846, bottom: 872 }), { top: 876, above: 0, below: 12 })
  assert.deepEqual(at({ at: "under", name: "circle" }, { top: 950, bottom: 976 }), { top: 980, above: 0, below: 26 })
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
  band.now.anchor = { at: "under", name: "circle" }; band.place()
  assert.equal(style.top, "72px")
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
  const prevDoc = globalThis.document, prevIW = globalThis.innerWidth
  globalThis.innerWidth = 1000
  const makeNode = (tag, cls = "") => {
    const anims = []
    const node = {
      tagName: tag.toUpperCase(),
      className: cls,
      children: [],
      parentElement: null,
      inert: false,
      offsetHeight: 26,
      offsetWidth: 1000,
      style: { setProperty(k, v) { this[k] = v } },
      append(child) {
        if (child.parentElement) child.parentElement.children = child.parentElement.children.filter(c => c !== child)
        child.parentElement = this
        this.children.push(child)
      },
      remove() {
        if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(c => c !== this)
        this.parentElement = null
      },
      animate(kf, opts) {
        const a = { kf, opts, onfinish: null, cancel() {}, finish() { this.onfinish?.() } }
        anims.push(a)
        return a
      },
      _anims: anims,
    }
    return node
  }
  globalThis.document = {
    createElement: tag => makeNode(tag),
    activeElement: null,
  }
  const makeBand = ({ calm = false } = {}) => {
    const host = makeNode("div", "host")
    const slots = []
    const band = new InspectorBand({
      host,
      calm: () => calm,
      slot: (a, h) => slots.push({ a, h }),
      rect: () => ({ row: { top: 742, bottom: 768 }, view, bar, left: 0, scrolled: 0 }),
    })
    return { host, slots, band, makeMenu: id => makeNode("div", `menu-${id}`) }
  }
  try { fn(makeBand) } finally {
    globalThis.document = prevDoc
    globalThis.innerWidth = prevIW
  }
}

test("switching anchor A -> B completes A's close before mounting B or setting B's slot", () => {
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
    assert.equal(host.children[0].children[0], B)
    assert.equal(openedB, 1)
    assert.deepEqual(band.anchor, { at: "under", name: "b" })
    assert.deepEqual(slots.at(-1), { a: { at: "under", name: "b" }, h: 26 })
  })
})

test("switching selection 1 -> 2 at the same anchor slides horizontally inside the same band", () => {
  withFakeDom(makeBand => {
    const { host, slots, band, makeMenu } = makeBand()
    const m1 = makeMenu("1"), m2 = makeMenu("2")
    let opened2 = 0
    band.show(m1, { at: "under", name: "ball" }, { pos: 10 })
    const bandEl = host.children[0]
    slots.length = 0
    band.show(m2, { at: "under", name: "ball" }, { pos: 40, onOpen: () => opened2++ })
    assert.equal(host.children.length, 1)
    assert.equal(host.children[0], bandEl)
    assert.equal(opened2, 1)
    assert.equal(slots.some(s => s.a === null), false) // slot never resets to 0
    assert.equal(m1.inert, true)
    assert.equal(m1.style.position, "absolute")
    assert.equal(m1._anims.at(-1).opts.duration, SWAP_MS)
    // pos2 (40) > pos1 (10) -> slide LEFT (old goes negative, new enters from positive)
    assert.ok(parseFloat(m1._anims.at(-1).kf.at(-1).transform.slice(11)) < 0)
    assert.ok(parseFloat(m2._anims.at(-1).kf[0].transform.slice(11)) > 0)
    m1._anims.at(-1).finish()
    assert.deepEqual(bandEl.children, [m2])

    // Reverse: pos3 (5) < pos2 (40) -> slide RIGHT (old goes positive, new enters from negative)
    const m3 = makeMenu("3")
    band.show(m3, { at: "under", name: "ball" }, { pos: 5 })
    assert.equal(host.children[0], bandEl)
    assert.ok(parseFloat(m2._anims.at(-1).kf.at(-1).transform.slice(11)) > 0)
    assert.ok(parseFloat(m3._anims.at(-1).kf[0].transform.slice(11)) < 0)
    m2._anims.at(-1).finish()
    assert.deepEqual(bandEl.children, [m3])

    // Equal / null pos -> crossfade (no horizontal transform)
    const m4 = makeMenu("4")
    band.show(m4, { at: "under", name: "ball" }, { pos: 5 })
    assert.equal(m3._anims.at(-1).kf[0].transform, undefined)
    assert.equal(m4._anims.at(-1).kf[0].transform, undefined)
    m3._anims.at(-1).finish()
    assert.deepEqual(bandEl.children, [m4])
  })
})

test("rapid same-anchor swaps m1 -> m2 -> m3 flush m1 immediately and leave only m3", () => {
  withFakeDom(makeBand => {
    const { host, band, makeMenu } = makeBand()
    const m1 = makeMenu("1"), m2 = makeMenu("2"), m3 = makeMenu("3")
    band.show(m1, { at: "top" }, { pos: 10 })
    const bandEl = host.children[0]
    band.show(m2, { at: "top" }, { pos: 20 })
    band.show(m3, { at: "top" }, { pos: 30 })
    assert.equal(bandEl.children.includes(m1), false)
    assert.equal(bandEl.children.includes(m2), true)
    assert.equal(bandEl.children.includes(m3), true)
    m2._anims.at(-1).finish()
    assert.deepEqual(bandEl.children, [m3])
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
    assert.equal(host.children[0].children[0], clipMenu)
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
    assert.equal(host.children[0].children[0], C)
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
    assert.equal(host.children[0].children[0], B)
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

test("InspectorBand adds tl__inspector--over only on over anchors", () => {
  withFakeDom(makeBand => {
    const { host, band, makeMenu } = makeBand()
    band.show(makeMenu("row"), { at: "over", name: "title" })
    assert.equal(host.children[0].className, "tl__inspector tl__inspector--over")
    band.show(makeMenu("clip"), { at: "under", name: "title" }, { enter: "none" })
    assert.equal(host.children[0].className, "tl__inspector")
    band.show(makeMenu("play"), { at: "top" }, { enter: "none" })
    assert.equal(host.children[0].className, "tl__inspector")
  })
})

test("band.align preserves positive and negative offsets, carries with scroll, and resets on rewind", () => {
  const style = { setProperty() {} }, menu = { style: {} }, body = {}
  let scrolled = 0
  const band = new InspectorBand({ calm: () => true, slot() {}, rect: () => ({ row: { top: 742, bottom: 768 }, view, bar, left: 64, scrolled }) })
  band.now = { el: { style, offsetHeight: height }, menu, anchor: { at: "top" }, waiting: null, shift: 0, origin: 0 }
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

  // Mobile inside mode
  scrolled = 0
  const mBand = new InspectorBand({ calm: () => true, slot() {}, inside: () => body, rect: () => ({ row: { top: 742, bottom: 768 }, within: { top: 42, bottom: 68 }, view, bar, left: 0, scrolled }) })
  mBand.now = { el: { style, offsetHeight: height, parentElement: body, inside: true }, menu, anchor: { at: "under", name: "ball" }, waiting: null, shift: 0, origin: 0 }
  mBand.align(120)
  assert.equal(menu.style.left, "120px")
  scrolled = 80; mBand.carry(-80); mBand.place()
  assert.equal(menu.style.left, "120px")
  mBand.align(-25)
  assert.equal(menu.style.left, "55px")
  mBand.rewind(); mBand.place()
  assert.equal(menu.style.left, "80px")
})

test("inside under-row band shifts up by height on leave so removing it doesn't shrink scrollHeight", () => {
  const prevDoc = globalThis.document, prevIW = globalThis.innerWidth
  globalThis.innerWidth = 390
  const body = { append() {}, children: [] }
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
      append(child) { child.parentElement = this; this.children.push(child) },
      remove() { this.parentElement = null },
      animate(kf, opts) { const a = { kf, opts, onfinish: null, cancel() {}, finish() { this.onfinish?.() } }; anims.push(a); return a },
      _anims: anims,
    }
  }
  globalThis.document = { createElement: tag => makeNode(tag), activeElement: null }
  try {
    const band = new InspectorBand({
      host: makeNode("div", "host"),
      calm: () => false,
      inside: () => body,
      slot() {},
      rect: () => ({ row: { top: 742, bottom: 768 }, within: { top: 42, bottom: 68 }, view, bar, left: 0, scrolled: 0 }),
    })
    const menu = makeNode("div", "menu")
    band.show(menu, { at: "under", name: "ball" })
    const el = band.el
    assert.equal(el.style.top, "72px") // 68 + 4
    el._anims.at(-1).finish()
    band.hide(menu)
    assert.equal(el.style.top, "46px") // 72 - 26
    assert.equal(el._anims.at(-1).kf[0].transform, "translateY(100%)")
    assert.equal(el._anims.at(-1).kf.at(-1).transform, "translateY(0%)")
    assert.equal(el._anims.at(-1).kf.at(-1).opacity, 0)
    el._anims.at(-1).finish()
    assert.equal(band.open, false)
  } finally {
    globalThis.document = prevDoc
    globalThis.innerWidth = prevIW
  }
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
      append(child) { child.parentElement = this; this.children.push(child) },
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
    band.show(m1, { at: "under", name: "ball" }, { pos: 10 })
    band.carry(-40)
    band.place()
    band.show(m2, { at: "under", name: "ball" }, { pos: 60 })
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

test("mid-open leave scales duration and avoids full-open snap", () => {
  const prevDoc = globalThis.document, prevIW = globalThis.innerWidth, prevPerf = globalThis.performance
  globalThis.innerWidth = 1000
  let now = 1000
  globalThis.performance = { now: () => now }
  try {
    withFakeDom(makeBand => {
      const { host, band, makeMenu } = makeBand()
      const m = makeMenu("A")
      band.show(m, { at: "under", name: "a" })
      now = 1090 // 30% of 300ms
      band.hide(m)
      const leaveAnim = host.children[0]._anims.at(-1)
      assert.ok(leaveAnim.opts.duration < 300)
      assert.notEqual(leaveAnim.kf[0].transform, "translateY(0px)")
    })
  } finally {
    globalThis.document = prevDoc
    globalThis.innerWidth = prevIW
    globalThis.performance = prevPerf
  }
})

test("clearAll drops active, leaving, and queued bands without firing queued onOpen", () => {
  withFakeDom(makeBand => {
    const { host, slots, band, makeMenu } = makeBand()
    const A = makeMenu("A"), B = makeMenu("B")
    let openedB = 0
    band.show(A, { at: "over", name: "a" })
    band.show(B, { at: "under", name: "b" }, { onOpen: () => openedB++ })
    const leavingAnim = host.children[0]._anims.at(-1)
    slots.length = 0
    band.clearAll()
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
      append(child) { child.parentElement = this; this.children.push(child) },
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
    band.show(menu, { at: "under", name: "a" })
    now = 1270 // wall clock says 90%, but compositor currentTime is 60ms (20%)
    band.hide(menu)
    const leaveAnim = host.children[0]._anims.at(-1)
    assert.equal(blurred, 1)
    assert.equal(leaveAnim.kf[0].transform, "translateY(-12px)") // 20% currentTime (not wall clock 90% -> -1px)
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
      inside: anchor => anchor.at === "top" ? null : body,
      rect: anchor => anchor.at === "top"
        ? { row: null, view, bar, left: 64, scrolled: 0 }
        : { row: { top: 742, bottom: 768 }, within: { top: 42, bottom: 68 }, view, bar, left: 0, scrolled: 0 },
    })
    const m1 = makeNode("div", "menu1"), m2 = makeNode("div", "menu2")
    band.show(m1, { at: "under", name: "a" })
    band.show(m2, { at: "top" })
    // Force finish of m1's leave transition, check m2 opens with 64px while simulating a leaving inside band
    const leavingEl = makeNode("div", "tl__inspector")
    leavingEl.inside = true
    leavingEl.parentElement = body
    band.leaving.add({ el: leavingEl, menu: m1, anchor: { at: "under", name: "a" } })
    band.queued = null
    band.now = { el: makeNode("div", "tl__inspector"), menu: m2, anchor: { at: "top" }, origin: 0, shift: 0 }
    band.now.el.inside = false
    band.now.el.parentElement = host
    band.place()
    assert.equal(host.style["--ins-left"], "64px")
    assert.equal(leavingEl.parentElement, body)
  } finally {
    globalThis.document = prevDoc
    globalThis.innerWidth = prevIW
  }
})
