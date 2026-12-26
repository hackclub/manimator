<!-- sources: app/javascript/controllers/editor_controller.js, app/javascript/editor/pan.js, app/javascript/editor/scrub.js -->
# Scrubbing, the glide, and clicks inside the track

The timeline's core gesture is **press-and-drag to move the playhead**. One handler,
`editor#scrub`, is wired to both the ruler's strip (`.tl__strip`: the seconds and the plays, not the zoom and the
fold beside them) and the lane track (`.tl__track`) by `pointerdown`. This page is about how that one gesture coexists with the
buttons, clips and play blocks that live *inside* the same track — a tension resolved in
[ADR-0039](/kb/decisions/0039-pointer-capture-scrubbing) — and about the spring that makes the playhead glide
to where you press.

![The playhead mid-scrub: pressed on the ruler and dragged, the yellow line with its knob tracks the pointer while the preview above shows that exact frame.](images/mid-scrub.png)

## Pointer capture, and why nested buttons would go dead

When you press the track, `scrub()` calls `track.setPointerCapture(e.pointerId)` so the
playhead keeps following your pointer **even after it leaves the track**. The capture is
wrapped in `try/catch` because a synthetic pointer (a scripted test) cannot be captured, and
that is fine.

The catch: `setPointerCapture` **retargets** the following `pointerup` and `click` to the
track. So a `<button>` nested in the lanes — a play block's handle, a clip, the fold strip —
**never receives its own click**. Left alone, every control inside the track would silently
stop working under a real pointer while still passing scripted `.click()` tests. This is the
bug [ADR-0039](/kb/decisions/0039-pointer-capture-scrubbing) exists to prevent.

## Two ways the gesture yields to a control

The track keeps pointer-capture scrubbing as its one gesture, but interactive children get
their click back in one of two ways:

1. **The child bubbles into `scrub()` and lets `scrub()` hand off drag vs tap.** A new-play
   `.tl__pip` button calls `newPlayDown()` without `stopPropagation()` so dragging across a pip
   still scrubs the playhead smoothly on mouse and touch; if the pointer moves `< 5px` (a tap),
   `scrub()` reconstructs `openNewPlayPip(pip)` on pointerup (and `newPlayClick` handles keyboard
   activation).
2. **`scrub()` detects what was pressed and reconstructs that control's action on
   pointerup**, but only when the gesture was a **click, not a drag** (the pointer moved less
   than ~5px, `Math.hypot(...) < 5`). On that condition `scrub()` itself calls:
   - a **fold strip** → `openStrip`
   - a **play block** → `openPlayMenu`
   - a **lane's empty space** → `pickSpot` / `pickLine`
   - a **clip** → `editClipAt`
   When a selector is already open, `scrub()` bails for targets inside it.

The standing rule from the ADR: **every new interactive element added inside the track must
be added to `scrub()`'s bail/reconstruct list, or it appears dead** — and the regression
reproduces only under a real pointer. Verify these with real pointer events, never scripted
`.click()`.

## Touch is different

On a stacked (narrow) layout a finger dragging across the lanes needs to **scroll** them, not
scrub. So on touch, over the lanes, `scrub()` treats only a **tap** (a press that doesn't
travel) as moving the playhead and picking what's under it; a travelling finger scrolls.
Over the **ruler**, a finger scrubs exactly as the mouse does.

What's open over the rows (the inspector, the category selector) goes by the same rule: a tap outside
it closes it, a finger scrolling the rows doesn't (`unlessScrolling`).

The browser does this scrolling, except with the category selector open: then the editor does (`editor/pan`), coasting on when
the finger lets go, so the selector stays exactly on its row. A touch that stops the coast does nothing else (`stopCoast`).

## Press glides, drag tracks

Scrubbing distinguishes a **press** from a **drag**:

- A **press** calls `scrubTo(x, true)` — the playhead *glides* to the pressed moment rather
  than jumping, so the preview plays the animation between where it was and where you pressed
  and you get a feel for it.
- Once you **drag** (past a 4px jitter threshold) the playhead sticks **under the pointer**
  with `scrubTo(x)` — no glide, direct — and pushes the view the way it's going (`dragPush`)
  so you can drag past the visible edge.

## The glide spring

`glideTo(f)` runs a **critically damped spring** (`GLIDE_STIFFNESS = 180`, `GLIDE_DAMPING = 1`),
stepped each frame by `stepGlide(now)` on the **frame clock**. Critical damping means the
playhead slows into the target **without overshooting**, and the spring is scaled to the
distance so a long jump and a short one both settle in about half a second. It snaps the last
sliver rather than crawling it, and — importantly — a glide retargeted mid-flight can never
carry *past* its target: if a step would cross the target it clamps to it.

Taking the glide's clock from the frame loop rather than from `performance.now()` in the
pointer handler is the lesson of [ADR-0051](/kb/decisions/0051-frame-clock-easing-and-recorder): the original easing
took its *start* from the pointer handler and its *step* from the earlier frame timestamp,
so easing ran backwards. One clock, never a negative step.

## Frames, pixels, and the zoom

Every conversion goes through `this.pps` (pixels per second, set by the zoom slider):

- `frameAtX(clientX)` → the frame under a pixel: `((x − trackLeft) / pps) × fps`, floored and
  clamped to `0 … length-1`.
- `px(frames)` → the pixel for a frame: `(frames / fps) × pps`.

So scrubbing is purely a mapping from pointer-x to a frame index into the baked `FrameStore`;
the preview and the playhead both read that one frame.

![A clip clicked open: its floating inspector pill hovers under its row without pushing rows down, with a top pip pointing to the clip center and scrubbed values.](images/clip-inspector.png)

## Sound

Scrubbing is quietly scored. Pressing on the ruler gives a tiny pluck at the frame the
playhead lands on (`sound("whisper", … tick)`), panned to where you pressed. Dragging a clip
to another play lifts it with a soft press, ticks softly over each new drop target, and lands
with a pop (`arrive`) or settles back with a low footfall if it has nowhere to go.

## Related

- [The timeline overview](README.md)
- [ADR-0039 — pointer-capture scrubbing, and scrub() yielding to children](/kb/decisions/0039-pointer-capture-scrubbing)
- [ADR-0051 — frame-clock easing and the recorder](/kb/decisions/0051-frame-clock-easing-and-recorder)
- [ADR-0037 — baked frames are the source of truth](/kb/decisions/0037-baked-frames-source-of-truth)

## Purpose

Defines the timeline's primary pointer gesture — pressing and dragging on the ruler or lanes to scrub the playhead smoothly — while preserving reliable clicks and taps on nested clips, play blocks, `+` pips, and fold strips under pointer capture.

## Expected User Interactions

- **Mouse press vs drag:** a short press (`< 5px`) glides the playhead smoothly via a critically damped spring and activates any underlying control (`.tl__pip`, fold strip, play block, empty cell, or clip); dragging past `4px` tracks the pointer 1:1 and pushes view scroll at edges.
- **Touch behavior:** dragging over the ruler scrubs directly; dragging over lanes scrolls (using `editor/pan` coasting while a category selector is open), while a stationary tap moves the playhead and opens the target.
- **Keyboard:** new-play pips remain keyboard-activatable (`newPlayClick`), and Space plays/pauses from the selected frame.
- **Scope boundaries:** lane layout, zoom/fold, and inspector contents are documented in [timeline/README.md](README.md) and [inspector/README.md](../inspector/README.md).

## Decision Log

- **2026-12-26:** Keep pointer-capture scrubbing on the track and reconstruct child clicks below the `5px` drag threshold in `scrub()` so controls never go dead under real pointers ([ADR-0039](/kb/decisions/0039-pointer-capture-scrubbing)).
- **2026-12-26:** Drive glide springs from the single `requestAnimationFrame` clock rather than mixing `performance.now()` timestamps ([ADR-0051](/kb/decisions/0051-frame-clock-easing-and-recorder)).
- **2026-12-26:** Added standardized `Purpose`, `Expected User Interactions`, and `Decision Log` sections per the `spec` Standard Base Spec.
