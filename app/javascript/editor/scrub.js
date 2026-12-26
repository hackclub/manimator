// The pure position maths behind the timeline's pointer gestures (scrubbing the playhead, placing a spot, hit-testing
// the new-play gap). The pointer-capture and bail logic stays in the controller; this is only the arithmetic, so it
// can be unit-tested on its own.

// The continuous frame under a pointer on the timeline: pixels from the timeline's left edge, scaled by pps (pixels
// per second) into seconds, then by fps into frames. Unclamped and unrounded — callers clamp and floor as they need.
export function frameFromX(clientX, rectLeft, pps, fps) {
  return ((clientX - rectLeft) / pps) * fps
}

// That frame as a real, playable integer frame: floored and held inside [0, length - 1].
export function frameAtX(clientX, rectLeft, pps, fps, length) {
  return Math.max(0, Math.min(length - 1, Math.floor(frameFromX(clientX, rectLeft, pps, fps))))
}
