import { test } from "node:test"
import assert from "node:assert/strict"
import { evaluate, angleCode, vectorCode, summary, turnWords, kwargChange, callItem, defaultOf, makeDefaultOf, minimalTextChange } from "editor/args_parse"

test("evaluate reads numbers, constants, vectors, and np.array", () => {
  assert.equal(evaluate("2"), 2)
  assert.equal(evaluate("-0.5 + 1.5"), 1)
  assert.ok(Math.abs(evaluate("PI / 2") - Math.PI / 2) < 1e-12)
  assert.deepEqual(evaluate("2 * RIGHT + UP"), [2, 1])
  assert.deepEqual(evaluate("np.array([1.5, -2, 0])"), [1.5, -2])
  assert.equal(evaluate("foo()"), null)
  assert.equal(evaluate("UP + 1"), null)
  assert.equal(evaluate("UP * RIGHT"), null)
  assert.equal(evaluate("1 / 0"), null)
})

test("angleCode and vectorCode format clean Manim expressions", () => {
  assert.equal(angleCode(0), "0")
  assert.equal(angleCode(90), "PI / 2")
  assert.equal(angleCode(-180), "-PI")
  assert.equal(angleCode(360), "TAU")
  assert.equal(angleCode(37), "37 * DEGREES")
  assert.equal(vectorCode([0, 0]), "ORIGIN")
  assert.equal(vectorCode([1, -2]), "RIGHT + 2 * DOWN")
  assert.equal(vectorCode([-0.5, 1]), "0.5 * LEFT + UP")
})

test("summary and turnWords format values for display", () => {
  assert.equal(summary("run_time", "1.5"), "1.5s")
  assert.equal(summary("angle", "PI / 2"), "90°")
  assert.equal(summary("color", "BLUE"), "blue")
  assert.equal(summary("shift", "2 * LEFT + UP"), "(-2, 1)")
  assert.equal(summary("text", '"Hello\\nWorld"'), '"Hello↵World"')
  assert.equal(turnWords("PI / 2"), "90° anticlockwise")
  assert.equal(turnWords("-PI"), "180° clockwise")
})

test("kwargChange inserts, replaces, and deletes keyword arguments cleanly", () => {
  const empty = { open: 10, close: 10, items: [] }
  assert.deepEqual(kwargChange(empty, "run_time", "2"), { from: 10, to: 10, insert: "run_time=2" })
  assert.equal(kwargChange(empty, "run_time", null), null)

  const two = { open: 10, close: 33, items: [
    { name: "angle", nameFrom: 10, from: 16, to: 18 },
    { name: "run_time", nameFrom: 20, from: 29, to: 33 },
  ] }
  assert.deepEqual(kwargChange(two, "run_time", "1.5"), { from: 29, to: 33, insert: "1.5" })
  assert.deepEqual(kwargChange(two, "run_time", null), { from: 18, to: 33, insert: "" })
  assert.deepEqual(kwargChange(two, "angle", null), { from: 10, to: 20, insert: "" })
  assert.deepEqual(kwargChange(two, "color", "RED"), { from: 33, to: 33, insert: ", color=RED" })
})

test("callItem resolves named and positional args and defaults", () => {
  const call = { fn: "Rotate", args: { items: [{ name: null, text: "sq" }, { name: null, text: "TAU" }] } }
  assert.equal(callItem(call, "angle")?.text, "TAU")
  assert.equal(defaultOf("Write", "run_time"), "auto")
  assert.equal(defaultOf("FadeIn", "run_time"), "1")
  assert.equal(makeDefaultOf("Circle", "color"), "RED")
  assert.equal(makeDefaultOf("Square", "color"), "WHITE")
})

test("minimalTextChange computes minimal single-range diff for coalesced scrub undo", () => {
  assert.equal(minimalTextChange("self.play(Create(sq))", "self.play(Create(sq))"), null)
  assert.deepEqual(
    minimalTextChange("self.play(Create(sq), run_time=1)", "self.play(Create(sq), run_time=2.2)"),
    { from: 31, to: 32, insert: "2.2" }
  )
  assert.deepEqual(
    minimalTextChange("self.play(Create(sq))", "self.play(Create(sq), run_time=2.2)"),
    { from: 20, to: 20, insert: ", run_time=2.2" }
  )
  assert.deepEqual(
    minimalTextChange("self.play(Create(sq), run_time=2.2)", "self.play(Create(sq))"),
    { from: 20, to: 34, insert: "" }
  )
})
