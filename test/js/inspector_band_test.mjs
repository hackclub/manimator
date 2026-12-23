import { test } from "node:test"
import assert from "node:assert/strict"
import { bandTop, sameAnchor } from "editor/inspector_band"

const view = { top: 700, bottom: 890 }, bar = 695, height = 26
const at = (anchor, row) => bandTop(anchor, { row, view, bar, height })

test("over a row: on it", () => {
  assert.equal(at({ at: "over", name: "circle" }, { top: 742, bottom: 768 }), 742)
})

test("under a row: past the gap beneath it", () => {
  assert.equal(at({ at: "under", name: "circle" }, { top: 742, bottom: 768 }), 772)
})

test("a play's, or a row that isn't there: under the plays bar", () => {
  assert.equal(at({ at: "top" }, null), 695)
  assert.equal(at({ at: "over", name: "gone" }, null), 695)
})

test("a row scrolled out of view leaves the band at the edge it went past", () => {
  assert.equal(at({ at: "over", name: "circle" }, { top: 600, bottom: 626 }), 700)
  assert.equal(at({ at: "over", name: "circle" }, { top: 950, bottom: 976 }), 864)
  assert.equal(at({ at: "under", name: "circle" }, { top: 866, bottom: 892 }), 864)
})

test("two anchors are one place only when both where and which row match", () => {
  assert.ok(sameAnchor({ at: "top" }, { at: "top" }))
  assert.ok(sameAnchor({ at: "under", name: "a" }, { at: "under", name: "a" }))
  assert.ok(!sameAnchor({ at: "over", name: "a" }, { at: "under", name: "a" }))
  assert.ok(!sameAnchor({ at: "under", name: "a" }, { at: "under", name: "b" }))
  assert.ok(!sameAnchor(null, { at: "top" }))
})
