import { test } from "node:test"
import assert from "node:assert/strict"
import { advance, projectFrame } from "editor/playback"

// A frame store stub: only what playback reads.
const store = (over = {}) => ({ fps: 30, length: 100, done: true, ...over })

test("projectFrame is a straight line from the clock's seed", () => {
  // seeded at frame 10 at t=1000ms; at 30fps, one second later (t=2000) is 30 frames on.
  assert.equal(projectFrame({ t: 1000, frame: 10 }, 2000, 30), 40)
  // half a second → 15 frames; fractional is kept (the playhead uses it sub-frame).
  assert.equal(projectFrame({ t: 1000, frame: 10 }, 1500, 30), 25)
  assert.ok(Math.abs(projectFrame({ t: 1000, frame: 0 }, 1016.6666, 60) - 0.999996) < 1e-9) // ~1 frame at 60fps
  // before the seed time, raw projection goes negative (callers clamp as they need)
  assert.equal(projectFrame({ t: 2000, frame: 10 }, 1000, 30), -20)
})

test("advance steps to the floored projected frame mid-video", () => {
  const step = advance({ now: 1500, playClock: { t: 1000, frame: 10 }, store: store(), loop: null })
  assert.deepEqual(step, { frame: 25 }) // 10 + floor(0.5s * 30) = 25, no edge
})

test("advance never steps before the seeded frame when the tick predates the clock", () => {
  // RAF timestamp (now) is earlier than the clock just seeded by a press: hold the seed frame, don't go backward.
  const step = advance({ now: 900, playClock: { t: 1000, frame: 10 }, store: store(), loop: null })
  assert.deepEqual(step, { frame: 10 })
})

test("advance floors the same as frame + floor(delta) for an integer seed frame", () => {
  // The equivalence the extraction relies on: floor(frame + delta) === frame + floor(delta) when frame is an integer.
  for (const [frame, now] of [[7, 1333], [12, 1066], [41, 1999]]) {
    const inline = frame + Math.floor((Math.max(0, now - 1000) / 1000) * 30)
    assert.equal(advance({ now, playClock: { t: 1000, frame }, store: store({ length: 1e6 }), loop: null }).frame, inline)
  }
})

test("advance resets at a loop's end: jump to the loop start and reseed the clock there", () => {
  const step = advance({ now: 5000, playClock: { t: 1000, frame: 20 }, store: store(), loop: [20, 40] })
  assert.deepEqual(step, { frame: 20, loopReset: true, playClock: { t: 5000, frame: 20 } })
})

test("a loop end takes precedence over the video end", () => {
  // f would be past both loop[1] and store.length; the loop branch wins (checked first), as in the original.
  const step = advance({ now: 1e6, playClock: { t: 1000, frame: 0 }, store: store({ length: 50 }), loop: [5, 40] })
  assert.equal(step.loopReset, true)
  assert.equal(step.frame, 5)
})

test("advance stops at the end of a finished video", () => {
  const step = advance({ now: 1e6, playClock: { t: 1000, frame: 0 }, store: store({ length: 100, done: true }), loop: null })
  assert.deepEqual(step, { frame: 99, stop: true })
})

test("advance holds and reseeds at the end of a video still baking (no stop)", () => {
  const step = advance({ now: 1e6, playClock: { t: 1000, frame: 0 }, store: store({ length: 100, done: false }), loop: null })
  assert.deepEqual(step, { frame: 99, playClock: { t: 1e6, frame: 99 } })
  assert.equal(step.stop, undefined)
})

test("an empty store buffering reseeds to frame 0, as setFrame clamps it — not to -1", () => {
  // A bake that's begun but produced no frames yet, played: length 0, not done. The reseed frame must match what
  // setFrame clamps the last frame to (0), not store.length - 1 (which would be -1).
  const step = advance({ now: 1e6, playClock: { t: 1000, frame: 0 }, store: store({ length: 0, done: false }), loop: null })
  assert.deepEqual(step, { frame: 0, playClock: { t: 1e6, frame: 0 } })
})

test("the last frame itself is a normal advance, not the end branch", () => {
  // f === length - 1 is in-bounds; only f >= length is the end.
  const step = advance({ now: 1000 + (99 / 30) * 1000, playClock: { t: 1000, frame: 0 }, store: store({ length: 100 }), loop: null })
  assert.deepEqual(step, { frame: 99 })
})
