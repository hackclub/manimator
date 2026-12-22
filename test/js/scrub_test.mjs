// The pure timeline position maths: pixels under a pointer -> frame. These pin the exact arithmetic the controller's
// scrub/spot/gap gestures share, so an extraction can't silently change where a click lands.
import { test } from "node:test"
import assert from "node:assert/strict"
import { frameFromX, frameAtX } from "editor/scrub"

test("frameFromX converts pixels-from-left to a continuous frame via pps and fps", () => {
  // 100px in, 50 px/sec => 2 sec; at 30fps => frame 60.
  assert.equal(frameFromX(120, 20, 50, 30), 60)
})

test("frameFromX is unclamped and unrounded (callers decide)", () => {
  // 25px / 50pps = 0.5s * 30fps = 15; a fractional pixel stays fractional.
  assert.equal(frameFromX(45, 20, 50, 30), 15)
  assert.equal(frameFromX(45.5, 20, 50, 30), 15.3)
  // Before the left edge goes negative, not pinned to 0.
  assert.equal(frameFromX(0, 20, 50, 30), -12)
})

test("frameAtX floors and clamps into [0, length-1]", () => {
  assert.equal(frameAtX(120, 20, 50, 30, 200), 60)
  // Fractional floors down.
  assert.equal(frameAtX(45.9, 20, 50, 30, 200), 15)
  // Past the end clamps to length-1.
  assert.equal(frameAtX(100000, 20, 50, 30, 200), 199)
  // Before the start clamps to 0.
  assert.equal(frameAtX(0, 20, 50, 30, 200), 0)
})

test("frameAtX matches frameFromX then floor/clamp exactly", () => {
  const [left, pps, fps, len] = [20, 50, 30, 200]
  for (const x of [20, 37, 88.4, 500, 6000]) {
    const expected = Math.max(0, Math.min(len - 1, Math.floor(frameFromX(x, left, pps, fps))))
    assert.equal(frameAtX(x, left, pps, fps, len), expected)
  }
})
