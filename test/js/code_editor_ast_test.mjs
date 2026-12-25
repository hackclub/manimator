import { test } from "node:test"
import assert from "node:assert/strict"
import { EditorState } from "@codemirror/state"
import { pythonLanguage } from "@codemirror/lang-python"
import { history, undo, redo } from "@codemirror/commands"
import { animationsAt, madeAt, computeRunTimeEdit, partRanges, historySelEffect, historySelectionExtension } from "editor/code_ast"

const makeState = (doc, extra = []) => EditorState.create({ doc, extensions: [pythonLanguage, ...extra] })

test("animationsAt parses calls, chained .animate, and groups", () => {
  const doc = [
    "class S(Scene):",
    "    def construct(self):",
    "        c = Circle(color=BLUE).shift(UP)",
    "        self.play(c.animate.shift(DOWN).set_color(RED), LaggedStart(Create(c), Rotate(c, PI), lag_ratio=0.5), run_time=2)",
  ].join("\n")
  const state = makeState(doc)
  const parsed = animationsAt(state, 4)
  assert.equal(parsed.anims.length, 3)
  assert.equal(parsed.anims[0].kind, "animate")
  assert.equal(parsed.anims[0].target, "c")
  assert.deepEqual(parsed.anims[0].methods.map(m => m.name), ["shift", "set_color"])
  assert.equal(parsed.groups.length, 1)
  assert.equal(parsed.groups[0].fn, "LaggedStart")
  assert.equal(parsed.anims[1].fn, "Create")
  assert.equal(parsed.anims[2].fn, "Rotate")
  assert.equal(parsed.play.items.find(i => i.name === "run_time")?.text, "2")
})

test("madeAt parses constructor call past chained methods", () => {
  const doc = '    c = Circle(radius=1.5, color=BLUE).to_edge(UP)\n'
  const made = madeAt(makeState(doc), 1, "c")
  assert.equal(made.fn, "Circle")
  assert.deepEqual(made.methods.map(m => m.name), ["to_edge"])
  assert.equal(made.args.items.find(i => i.name === "radius")?.text, "1.5")
  assert.equal(madeAt(makeState(doc), 1, "other"), null)
})

test("computeRunTimeEdit rewrites play and wait durations minimally", () => {
  const doc = makeState("self.wait()\nself.wait(2)\nself.play()\nself.play(Create(c), run_time=1)\nself.play(Create(c))").doc
  assert.deepEqual(computeRunTimeEdit(doc, 1, 1.5), { from: 10, to: 10, insert: "1.5" })
  assert.equal(computeRunTimeEdit(doc, 2, 2).noop, true)
  assert.equal(computeRunTimeEdit(doc, 2, 3.2).insert, "3.")
  assert.equal(computeRunTimeEdit(doc, 2, 3.2).to - computeRunTimeEdit(doc, 2, 3.2).from, 0)
  assert.equal(computeRunTimeEdit(doc, 3, 2).insert, "run_time=2")
  assert.equal(computeRunTimeEdit(doc, 4, 4).insert, "4")
  assert.equal(computeRunTimeEdit(doc, 5, 1.5).insert, ", run_time=1.5")
})

test("partRanges computes foldable line ranges from headings", () => {
  const doc = "# ── Setup\na = 1\n\n# ── Play\nself.wait()\n"
  const ranges = partRanges(makeState(doc))
  assert.equal(ranges.length, 2)
  assert.equal(ranges[0].name, "Setup")
  assert.equal(ranges[1].name, "Play")
})

test("historySelectionExtension inverts selection snapshots across undo and redo", () => {
  let current = { kind: "row", name: "c" }
  let state = makeState("a = 1", [history(), historySelectionExtension(() => current)])
  state = state.update({
    changes: { from: 5, to: 5, insert: "\nb = 2" },
    effects: historySelEffect.of({ target: { kind: "row", name: "c" }, opposite: { kind: "play", line: 2 } }),
  }).state

  let undoEff = null
  undo({ state, dispatch: tr => { undoEff = tr.effects.find(e => e.is(historySelEffect))?.value; state = tr.state } })
  assert.deepEqual(undoEff?.target, { kind: "row", name: "c" })

  let redoEff = null
  redo({ state, dispatch: tr => { redoEff = tr.effects.find(e => e.is(historySelEffect))?.value; state = tr.state } })
  assert.deepEqual(redoEff?.target, { kind: "play", line: 2 })
})
