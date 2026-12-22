// Characterization tests for the baked-frame store — the single read-truth for the timeline
// (ADR-0037). FrameStore is pure (no imports, no DOM), so it runs under plain `node --test`.
// Pins append()'s chunk-splitting, metadata concatenation, and ValueTracker merge so the
// worker-host extraction (which drives exactly this append path) can't silently change it.

import { test } from "node:test"
import assert from "node:assert/strict"
import { FrameStore, HEADER } from "../../app/javascript/editor/frames.js"

// A minimal meta payload matching what the worker posts per chunk.
function meta(over = {}) {
  return {
    strings: [],
    sections: [],
    adds: [],
    names: [],
    values: {},
    background: "#000000",
    font: "",
    fps: 30,
    ...over,
  }
}

test("HEADER is the fixed 15-field per-item stride shared with manim.py/renderer.js", () => {
  // This constant is one side of a positional contract across manim.py (emit) and
  // renderer.js (offsets 12/13/14, stride HEADER + n*2). If it drifts, frames mis-stride.
  assert.equal(HEADER, 15)
})

test("append() splits a chunk into per-frame subarray views by lengths", () => {
  const store = new FrameStore(7)
  const data = Float32Array.from([1, 2, 3, 4, 5, 6])
  store.append(data, [2, 4], meta())

  assert.equal(store.length, 2)
  assert.deepEqual([...store.frames[0]], [1, 2])
  assert.deepEqual([...store.frames[1]], [3, 4, 5, 6])
  // Frames are views into the chunk, not copies.
  assert.ok(store.frames[0] instanceof Float32Array)
  assert.equal(store.frames[0].buffer, data.buffer)
})

test("append() concatenates string/section/add/name metadata across chunks", () => {
  const store = new FrameStore(1)
  store.append(Float32Array.from([0]), [1], meta({
    strings: ["a"], sections: [{ start: 0, end: 1 }], adds: ["add0"], names: [{ lane: "x", lane_line: 1 }],
  }))
  store.append(Float32Array.from([0]), [1], meta({
    strings: ["b"], sections: [{ start: 1, end: 2 }], adds: ["add1"], names: [{ lane: "y", lane_line: 2 }],
  }))

  assert.deepEqual(store.strings, ["a", "b"])
  assert.deepEqual(store.sections, [{ start: 0, end: 1 }, { start: 1, end: 2 }])
  assert.deepEqual(store.adds, ["add0", "add1"])
  assert.deepEqual(store.names, [{ lane: "x", lane_line: 1 }, { lane: "y", lane_line: 2 }])
})

test("append() tolerates a missing names array (older meta) without throwing", () => {
  const store = new FrameStore(1)
  const m = meta()
  delete m.names
  store.append(Float32Array.from([0]), [1], m)
  assert.deepEqual(store.names, [])
})

test("append() merges per-frame ValueTracker values at their start offset", () => {
  const store = new FrameStore(1)
  store.append(Float32Array.from([0, 0]), [1, 1], meta({
    values: { t: { start: 0, values: [10, 11] } },
  }))
  store.append(Float32Array.from([0, 0]), [1, 1], meta({
    values: { t: { start: 2, values: [12, 13] } },
  }))

  assert.deepEqual(store.values.t, [10, 11, 12, 13])
})

test("append() sets background/font/fps from the latest chunk's meta", () => {
  const store = new FrameStore(1)
  store.append(Float32Array.from([0]), [1], meta({ background: "#101010", font: "Inter", fps: 60 }))
  assert.equal(store.background, "#101010")
  assert.equal(store.font, "Inter")
  assert.equal(store.fps, 60)
})

test("font defaults to the empty serif marker when meta.font is absent", () => {
  const store = new FrameStore(1)
  const m = meta()
  delete m.font
  store.append(Float32Array.from([0]), [1], m)
  assert.equal(store.font, "")
})

test("sectionAt() returns the containing section, or the last one past the end", () => {
  const store = new FrameStore(1)
  store.append(Float32Array.from([0, 0, 0]), [1, 1, 1], meta({
    sections: [{ start: 0, end: 2 }, { start: 2, end: 3 }],
  }))
  assert.deepEqual(store.sectionAt(0), { start: 0, end: 2 })
  assert.deepEqual(store.sectionAt(2), { start: 2, end: 3 })
  // Past the end clamps to the last section rather than returning undefined.
  assert.deepEqual(store.sectionAt(99), { start: 2, end: 3 })
})

test("runId is retained from the constructor", () => {
  assert.equal(new FrameStore(42).runId, 42)
})
