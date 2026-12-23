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
