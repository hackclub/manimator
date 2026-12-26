// The playing clock, as pure functions so the frame math can be golden-tested in Node and can't drift into the
// stepping bugs it used to (jumping, or stepping backward at a play's edges — ADR-0051).
//
// playClock = { t, frame }: the video was exactly at integer `frame` at wall-clock time `t` (ms, performance.now()).
// From that one seed, where the video is at any later time is a straight line (projectFrame). Advancing one animation
// tick (advance) is just deciding what that line means at the video's three edges: a loop's end, the end of a
// finished video, and the end of a video a bake is still catching up to.

// Where the video is at `now`, as a fractional frame, for a clock seeded at (playClock.t, playClock.frame). Raw: the
// caller decides any clamping. Used sub-frame for the playhead's smooth position, and floored for the shown frame.
export function projectFrame(playClock, now, fps) {
  return playClock.frame + ((now - playClock.t) / 1000) * fps
}

// One tick's decision, with no side effects. The caller applies it (setFrame, pause, reseed the clock). Returns:
//   { frame }                              — advance to this integer frame
//   { frame, loopReset: true, playClock }  — a loop's end: jump back to its start and reseed (caller also sweeps/fades)
//   { frame, stop: true }                  — the end of a finished video: hold the last frame and pause
//   { frame, playClock }                   — the end of a video still baking: hold the last frame, reseed to wait here
//
// `loop` is [start, end] or null. `store` is the frame store: { fps, length, done }.
export function advance({ now, playClock, store, loop }) {
  // The original tick math, bit-for-bit: frame + floor(whole frames of elapsed time), never before the seeded frame
  // (the RAF timestamp can predate a clock just seeded by a press or a glide, and the play's first frame was the play
  // before's last — stepping back onto it would re-trigger its loop). Written frame + floor(delta), not
  // floor(frame + delta), so a half-ULP sum can't round across an integer differently than it used to.
  const f = playClock.frame + Math.floor((Math.max(0, now - playClock.t) / 1000) * store.fps)
  // The last frame as setFrame clamps it: length - 1, but 0 for an empty store (max(0, -1)) — matching the original,
  // which reseeded from this.frame read after setFrame(length - 1) clamped it.
  const last = Math.max(0, store.length - 1)
  if (loop && f >= loop[1]) return { frame: loop[0], loopReset: true, playClock: { t: now, frame: loop[0] } }
  if (f >= store.length) return store.done ? { frame: last, stop: true } : { frame: last, playClock: { t: now, frame: last } }
  return { frame: f }
}
