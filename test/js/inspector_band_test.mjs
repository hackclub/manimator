import { test } from "node:test"
import assert from "node:assert/strict"
import { InspectorBand, bandPlace, sameAnchor } from "editor/inspector_band"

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
      animate() {
        const a = { onfinish: null, cancel() {}, finish() { this.onfinish?.() } }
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

test("switching selection 1 -> 2 at the same anchor closes 1 before opening 2", () => {
  withFakeDom(makeBand => {
    const { host, band, makeMenu } = makeBand()
    const m1 = makeMenu("1"), m2 = makeMenu("2")
    let opened2 = 0
    band.show(m1, { at: "under", name: "ball" })
    band.show(m2, { at: "under", name: "ball" }, { onOpen: () => opened2++ })
    assert.equal(host.children.length, 1)
    assert.equal(host.children[0].children[0], m1)
    assert.equal(opened2, 0)
    host.children[0]._anims.at(-1).finish()
    assert.equal(host.children.length, 1)
    assert.equal(host.children[0].children[0], m2)
    assert.equal(opened2, 1)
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
