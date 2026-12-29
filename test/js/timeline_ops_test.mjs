import { test } from "node:test"
import assert from "node:assert/strict"
import { clipKind, isWaitSection, animCatalog, animMatch, spotAllowed, blockedCellKey, blockedCellClick, spliceOptimisticPlay } from "editor/timeline_ops"

test("clipKind and isWaitSection classify timeline items", () => {
  assert.equal(clipKind("Create"), "appear")
  assert.equal(clipKind("Write"), "appear")
  assert.equal(clipKind("FadeIn"), "appear")
  assert.equal(clipKind("add"), "appear")
  assert.equal(clipKind("FadeOut"), "depart")
  assert.equal(clipKind("ShrinkToCenter"), "depart")
  assert.equal(clipKind("Indicate"), "animate")
  assert.equal(clipKind("Rotate"), "animate")
  assert.equal(clipKind(".animate.set_value"), "animate")

  assert.equal(isWaitSection({ kind: "wait", clips: [] }), true)
  assert.equal(isWaitSection({ kind: "play", clips: [] }), false)
  assert.equal(isWaitSection({ clips: [] }), true)
  assert.equal(isWaitSection({ clips: [{}] }), false)
  assert.equal(isWaitSection(null), false)
})

test("animCatalog and animMatch handle off-screen, on-screen, and Transform targets", () => {
  const off = animCatalog({ mode: "new", section: 0, after: { onScreen: false, line: 5 } }, "c", { allowAppear: true })
  assert.deepEqual(off.map(([cat]) => cat), ["Bring in"])
  assert.ok(off[0][1].some(e => e.label === "Appear"))

  const on = animCatalog(
    { mode: "join", section: 1, join: { onScreen: true, line: 10, shown: ["a", "b"] } },
    "a",
    { sections: [{ on_start: [], on_end: ["a", "b"] }], lanes: [{ name: "a", line: 3 }, { name: "b", line: 4 }] },
  )
  assert.deepEqual(on.map(([cat]) => cat), ["Change It", "Highlight It", "Transform It", "Remove It"])

  const m = animMatch(on, { kind: "call", fn: "Transform", args: { items: [{ name: null, text: "a" }, { name: null, text: "b" }] } })
  assert.equal(m.category, "Transform It")
  assert.equal(m.entry.label, "b")

  const anim = animMatch(on, { kind: "animate", methods: [{ name: "set_color" }] })
  assert.equal(anim.category, "Change It")
  assert.equal(anim.entry.label, "Color")

  const rot = animMatch(on, { kind: "animate", methods: [{ name: "rotate" }] })
  assert.equal(rot.category, "Change It")
  assert.equal(rot.entry.label, "Rotate")
})

test("spotAllowed scopes empty cells to active inspector row or play column", () => {
  const sections = [{ line: 10 }, { line: 20 }]
  assert.equal(spotAllowed(null, {}), false)
  assert.equal(spotAllowed({ name: "a", mode: "join", section: 0 }, {}), true)
  assert.equal(spotAllowed({ name: "a", mode: "join", section: 0 }, { editLane: "a" }), true)
  assert.equal(spotAllowed({ name: "b", mode: "join", section: 0 }, { editLane: "a" }), false)
  assert.equal(spotAllowed({ name: "b", mode: "join", section: 0 }, { addName: "a" }), false)
  assert.equal(spotAllowed({ name: "a", mode: "join", section: 0 }, { playLine: 10, sections }), true)
  assert.equal(spotAllowed({ name: "a", mode: "join", section: 1 }, { playLine: 10, sections }), false)
  assert.equal(spotAllowed({ name: "a", mode: "new", section: 0 }, { playLine: 10, sections }), false)
  assert.equal(spotAllowed({ name: "a", mode: "join", section: 0 }, { groupOpen: true }), false)
  assert.equal(spotAllowed({ name: "a", mode: "join", section: 0 }, { subject: "a" }), true)
  assert.equal(spotAllowed({ name: "b", mode: "join", section: 0 }, { subject: "a" }), false)
})

test("blockedCellKey and blockedCellClick require a second click on the same dead cell", () => {
  assert.equal(blockedCellKey(null), null)
  assert.equal(blockedCellKey(undefined), null)
  const cellA = { row: 1, from: 0, to: 30, later: false, why: "unnamed" }
  const cellARow = { ...cellA, row: 2 }
  const cellAFrom = { ...cellA, from: 30 }
  const cellATo = { ...cellA, to: 60 }
  const cellALater = { ...cellA, later: true }
  const cellAWhy = { ...cellA, why: "wait" }
  const keyA = blockedCellKey(cellA)
  assert.notEqual(keyA, blockedCellKey(cellARow))
  assert.notEqual(keyA, blockedCellKey(cellAFrom))
  assert.notEqual(keyA, blockedCellKey(cellATo))
  assert.notEqual(keyA, blockedCellKey(cellALater))
  assert.notEqual(keyA, blockedCellKey(cellAWhy))

  assert.deepEqual(blockedCellClick(null, { armedKey: keyA }), { action: "clear", key: null, armedKey: null })
  assert.deepEqual(blockedCellClick(cellA), { action: "arm", key: keyA, armedKey: keyA })
  assert.deepEqual(blockedCellClick(cellA, { armedKey: keyA }), { action: "show", key: keyA, armedKey: null })
  assert.deepEqual(blockedCellClick(cellA, { tipKey: keyA }), { action: "show", key: keyA, armedKey: null })
  assert.deepEqual(blockedCellClick(cellA, { armedKey: null, tipKey: null }), { action: "arm", key: keyA, armedKey: keyA })

  const keyB = blockedCellKey(cellAFrom)
  assert.deepEqual(blockedCellClick(cellAFrom, { armedKey: keyA }), { action: "arm", key: keyB, armedKey: keyB })
  assert.deepEqual(blockedCellClick(cellAFrom, { tipKey: keyA }), { action: "arm", key: keyB, armedKey: keyB })
})

test("spliceOptimisticPlay shifts later sections, clips, adds, names, frames, and values", () => {
  const f0 = new Float32Array([1]), f1 = new Float32Array([2])
  const store = {
    fps: 10,
    sections: [
      { start: 0, end: 10, line: 5, label: "play()", kind: "play", clips: [{ line: 5, lane_line: 4, start: 0, end: 10 }], groups: [], on_start: [], on_end: ["c"] },
      { start: 10, end: 20, line: 6, label: "play()", kind: "play", clips: [{ line: 6, lane_line: 8, start: 10, end: 20 }], groups: [{ start: 10, end: 20 }], on_start: ["c"], on_end: ["c"] },
    ],
    adds: [{ line: 7, lane_line: 9, frame: 15 }],
    names: [{ name: "c", lane_line: 4 }, { name: "d", lane_line: 8 }],
    frames: Array(10).fill(f0).concat(Array(10).fill(f1)),
    values: { t: Array(10).fill(0).concat(Array(10).fill(1)) },
    code: "old",
  }
  const out = spliceOptimisticPlay(store, 6, 10, 1, "new")
  assert.deepEqual(out, { idx: 1, start: 10, end: 20, len: 10 })
  assert.equal(store.sections.length, 3)
  assert.equal(store.sections[1].line, 6)
  assert.equal(store.sections[1].kind, "play")
  assert.deepEqual(store.sections[1].on_start, ["c"])
  assert.equal(store.sections[0].clips[0].lane_line, 4)
  assert.equal(store.sections[2].line, 7)
  assert.equal(store.sections[2].start, 20)
  assert.equal(store.sections[2].end, 30)
  assert.equal(store.sections[2].clips[0].start, 20)
  assert.equal(store.sections[2].clips[0].lane_line, 9)
  assert.equal(store.sections[2].groups[0].start, 20)
  assert.equal(store.adds[0].line, 8)
  assert.equal(store.adds[0].lane_line, 10)
  assert.equal(store.adds[0].frame, 25)
  assert.equal(store.names[0].lane_line, 4)
  assert.equal(store.names[1].lane_line, 9)
  assert.equal(store.frames.length, 30)
  assert.equal(store.frames[15], f0)
  assert.equal(store.values.t.length, 30)
  assert.equal(store.values.t[15], 0)
  assert.equal(store.code, "new")
})
