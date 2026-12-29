<!-- sources: app/assets/python/manim.py, app/views/editors/show.html.erb, app/assets/stylesheets/app.css, app/javascript/controllers/editor_controller.js, app/javascript/editor/clip_kind.js, app/javascript/editor/inspector_band.js, app/javascript/editor/animate_chain.js, app/javascript/editor/playback.js, app/javascript/editor/scrub.js, app/javascript/editor/pan.js, app/javascript/editor/recorder.js, app/javascript/editor/timeline_ops.js, app/javascript/editor/frames.js -->
# The timeline

The timeline is the bottom third of the **code** view — the band under the preview where the
scene is laid out in time. It shows one **lane per mobject** and one **clip per animation**,
a **ruler** of seconds across the top, and a **playhead** that you drag to scrub. It is a
read-and-trigger view: nothing here is the source of truth. The lanes, clips and section
blocks are all **derived from the last bake** of the scene, and editing a clip rewrites the
Python and re-bakes rather than mutating a private model
([ADR-0037](/kb/decisions/0037-baked-frames-source-of-truth), [ADR-0040](/kb/decisions/0040-direct-manipulation-rewrites-source)).

> This page covers the **layout, the playhead and how baked frames drive it**. The scrubbing
> gesture — pointer capture, the glide spring, and why buttons inside a track still click — is
> its own page: [scrubbing](scrubbing.md).

![The full timeline under the preview: the seconds ruler with its play blocks on top, the row labels at the left, and the lanes with clips. The yellow playhead stands at the moment on screen.](images/full-timeline.png)

## The parts, top to bottom

The whole surface is one `.app__timeline` section. Its markup (in
`app/views/editors/show.html.erb`) stacks two things, each in two columns (what's before 0s, as wide as the labels, and what's after):

- **The ruler row** (`.tl__rulerbox`). Always in sight as the rows scroll up and down; sideways it goes with them.
  First **the corner** (`.tl__corner`): the zoom slider (`.tl__zoom`) and the fold toggle (`.tl__fold`), separated from the
  pinned labels below by a bottom border and scrolling off to the left with the seconds ([ADR-0079](/kb/decisions/0079-zoom-and-fold-on-the-timeline)). Then `.tl__strip`, which holds the seconds
  ticks (`.tl__ruler`), a **play block per `play()`/`wait()`** (`.tl__plays`, each a
  `.tl__playblock`), and the ruler's own piece of the playhead (`.tl__head--ruler`, the piece
  that carries the round knob).
- **The lanes** — a pinned column of row labels (`.tl__names`, target `laneNames`) sitting **over** the scrolling
  body (`.tl__body` → `.tl__track`) and under the inspector, over a darker far-left column (`--tl-col: #060708`): label pills
  and `+` buttons stay above scrolled clips, while empty space between them passes clicks through. The track holds the wait shading (`.tl__waits`), the
  lanes themselves (`.tl__lanes`, one row per mobject with its `.clip`s), and the body's piece
  of the playhead (`.tl__head`).

The ruler stays put vertically while the lanes scroll under it. The labels are in the lanes' own scroller, stuck to its left, so
each is always beside its row. The ruler row is a second scroller, brought level sideways by `timelineScrolled` (`levelRuler`).

![Scrolled a little along: the zoom slider and the fold toggle have gone off to the left with the ruler, while the row label pills and + buttons stay on top of the scrolled clips.](images/scrolled.png)

## The inspector, over the rows

Press something in the timeline and [the inspector](../inspector/README.md) opens on it: a full-width light band over a
row when its label is pressed ([ADR-0070](/kb/decisions/0070-inspector-in-the-row)), or a **floating, content-sized
pill** with a top pip and subtle 3D parallax shadow hovering directly beneath a clip, spot, group, or play/wait
([ADR-0086](/kb/decisions/0086-floating-pill-inspector)). Element and play pills never push rows below down — the timeline
layout stays still, pills keep their full natural width and move physically 1:1 with the timeline as you scroll sideways
(clamped only at `0s` and clipped clear of `.app__rail`), and `.tl__body` keeps `58px` of bottom padding so bottom-row
pills scroll cleanly above the horizontal scrollbar. `InspectorBand` mounts it outside the markup and tracks its row and
target midpoint every frame.

## Custom scrollbars, always there

The timeline draws its **own** scrollbars (`.tl__scroll--y` sticky inside `.tl__body` at the far left beside the names,
`.tl__scroll--x` along the bottom under the lanes), not the system's. They are always visible
rather than appearing and vanishing, so the layout never reflows when a scrollbar comes and
goes, and so the timeline can fade out cleanly at its bottom edge. Because `.tl__scroll--y` sits
inside `.tl__body` above the clips and playhead and under the inspector, it stays draggable over
scrolled clips while the inspector passes cleanly above it. Each is a track with a
`.tl__thumb`, dragged through `editor#barDown`.

## One lane per mobject, one clip per animation

Every mobject your `construct()` names gets a lane, **even if nothing ever animates it** —
the bake reports named mobjects (`FrameStore.names`) precisely so the lane is there to drag
onto. Each `play(...)` animation becomes a `.clip` on its target's lane, coloured by its
kind; chained `.animate` calls join their method names with ` + ` (e.g. `shift + set_color`)
while keeping canonical dot names internally for source matching and optimistic updates.
A `ValueTracker` plots its value as a curve along its own lane. This metadata all comes
out of the Pyodide engine at bake time ([ADR-0040](/kb/decisions/0040-direct-manipulation-rewrites-source)); the
timeline is rebuilt from it, never hand-maintained.

Cells where an animation can't be added (waits, plays before an object is created, unnamed rows, or plays the object already animates in) are shaded in the dark inter-row background color (`--bg-footer`) with no hover highlight; a first click moves the playhead there quietly, and clicking the same blocked cell a second time opens a tooltip explaining why. Valid empty cells wear a lighter shade (`rgba(255, 255, 255, .048)`) so they stand out cleanly against blocked cells. Clips are colored by their **lifecycle role**, read from the baked engine metadata (`Animation.clip_kind()` in `manim.py`) through `editor/clip_kind.js` ([ADR-0084](/kb/decisions/0084-semantic-timeline-colors), amended by [ADR-0093](/kb/decisions/0093-yellow-timeline-appear-clips)): **appearances** are yellow (`clip--appear`: `Create`, `Write`, `FadeIn`, `GrowFromCenter`, `SpinIn`, `self.add()`, …), **animations** are blue (`clip--animate`: `.animate.*`, `Transform`, `Rotate`, `Indicate`, `Wiggle`, `Circumscribe`, `Flash`, …), and **departures** are red (`clip--depart`: `FadeOut`, `Uncreate`, `Unwrite`, `ShrinkToCenter`). Waits, play blocks, group brackets, and `always_redraw` spans remain neutral.

Clicking a timeline element (a clip, row label, play, wait, or group) scrolls to and highlights its line in the code
(`.cm-line-picked`) without moving the text cursor or stealing focus, so Space still plays/pauses and clicking a clip loops
its column.

Because the bake is the source of truth, a structural edit is a **round-trip**: dragging a
clip's edge rewrites `run_time=` on that exact source line and re-bakes, and the timeline
redraws from the new bake. Until the bake lands the UI shows a provisional state (a stretched
clip, a new clip, a retiming band), then "draws from the bake again" when the real frames
arrive. The `timelineDirty` flag marks when the on-screen timeline must be re-derived;
`tick()` calls `renderTimeline()` on the next frame.

![A close-up of one play block and the clips on a lane. Hovering a play block reveals the grip handle at its right edge that drags run_time; a wait block is shown with its dashed hatch.](images/track-controls.png)

## Play blocks and their handles

The `.tl__plays` row is a block per `play()` and per `wait()`, always in sight even when its
lane has scrolled away. A real `play()` block is solid; a `wait()` is dashed and hatched
(`.tl__playblock--wait`). Each block carries a **grip handle** at its right edge
(`.tl__playblock-handle`) that drags the play's length and rewrites its `run_time`. The grip
is hidden at rest and revealed on hover, focus, or when the block is picked (`--grip`); on
touch it is always shown. A block too narrow to hold its duration keeps just the handle
(`--tiny`).

Clicking a block opens its inspector under the plays bar (`openPlayMenu`); dragging a clip
sideways onto another block moves the animation to that play. These are clicks on elements
**inside** the scrub track, which is only possible because `scrub()` reconstructs them — see
[scrubbing](scrubbing.md).

## Zoom and fold

The zoom slider (`.tl__zoom` → `editor#zoom`) sets **pixels-per-second** (`this.pps`); `px()`
and `frameAtX()` convert between frames and track pixels through it. Zoom is read out as *how
many seconds the view shows across* (`sayZoom`), the same wording at any width. The slider is on the
timeline, so while it's in sight the view **stays where it is** and everything grows or shrinks to the right of 0s:
zooming about anything else would scroll the slider out from under the pointer. The view doesn't follow the playhead
while the slider's held either (`holdForZoom`). Worked from the keyboard once it's out of sight, it zooms about the
playhead when that's in view, else about the centre of the view. Tab to it from further along and the timeline
comes back to the start (`rulerFocused`). The slider position is remembered per scene in `localStorage`.

The fold toggle (`.tl__fold`) is a borderless colored pill reading **Collapsed** (blue, inward chevrons,
when rows with nothing in view are folded) or **Expanded** (neutral, outward chevrons, when all rows are open). Clicking it
leaves the current selection and open inspector intact. It folds away rows that have nothing in the visible slice of the
timeline — like a code peek — and opens them again as their clips scroll into view, the
scroll itself driving how open each row is (`foldLanes`, `laneOpenness`). A row being worked
on stays open.

## The playhead

The playhead is the yellow 2px line (`.tl__head`, z-index above the clips), drawn as two
pieces that move as one: the body piece over the lanes and the ruler piece (`.tl__head--ruler`)
that carries the round knob (`::before`). `placeHead()` positions both from a single source,
`headAt()`, each frame.

`headAt()` returns a **sub-frame** position so the playhead glides smoothly rather than
stepping whole frames:

- **playing** → interpolated from the play clock (`playClock.frame` plus elapsed time × fps),
  clamped within the current frame;
- **gliding** → the spring's current position (`glide.x`);
- **pushed by a scroll** → where the push put it (`pushAt`);
- **otherwise** → the frame itself.

The clip and play the playhead is inside fill like a progress bar as it passes
(`passOver`, the `--pass` custom property). The fill is computed in **pixels** — its leading
edge sits just left of the playhead line — so the fill front never drifts behind the
playhead as a clip's inner padding would make a time-based fill do.

## How baked frames drive it

The current moment is an integer **frame index** (`this.frame`) into the `FrameStore`;
`setFrame()` clamps it to `0 … length-1`. The preview canvas renders that frame, and the
playhead's pixel position is `px(frame) = frame / fps × pps`. There is no separate clock for
the timeline and the preview — both read the same frame.

Playback advances the frame from the **frame clock** in `tick(now)`, never from an ad-hoc
`performance.now()` read mixed with a frame timestamp — that mix is exactly the class of bug
that ran easing backwards under a real mouse ([ADR-0051](/kb/decisions/0051-frame-clock-easing-and-recorder)). If
playback reaches the end of the baked frames while the scene is **still baking**, the clock
holds on the last frame and waits for the bake to catch up (`store.done`) rather than
stopping — the timeline buffers.

For verifying drag and scrub behaviour that only misbehaves under a real hand, `recorder.js`
(off unless the page is opened with `?rec=1` or you call `tlRecord()` in the console) logs
every pointer event, what the editor did, and what the timeline drew each frame. It only
watches; it changes nothing.

## Related

- [Scrubbing, the glide, and clicks inside the track](scrubbing.md)
- [ADR-0037 — baked frames are the source of truth](/kb/decisions/0037-baked-frames-source-of-truth)
- [ADR-0038 — frames rendered in Manim coordinates](/kb/decisions/0038-canvas2d-manim-coordinates)
- [ADR-0040 — direct manipulation rewrites the source](/kb/decisions/0040-direct-manipulation-rewrites-source)
- [ADR-0070 — the inspector in the timeline's rows](/kb/decisions/0070-inspector-in-the-row)
- [ADR-0086 — floating pill inspector for elements and plays](/kb/decisions/0086-floating-pill-inspector)
- [ADR-0079 — the zoom and the fold on the timeline](/kb/decisions/0079-zoom-and-fold-on-the-timeline)
- [ADR-0080 — optimistic `FrameStore` splicing](/kb/decisions/0080-optimistic-framestore-splicing)
- [ADR-0081 — CodeMirror undo/redo timeline selection](/kb/decisions/0081-codemirror-undo-timeline-selection)
- [ADR-0083 — chained `.animate` methods inline in the inspector](/kb/decisions/0083-chained-animate-inspector)
- [ADR-0084 — semantic colors on the timeline](/kb/decisions/0084-semantic-timeline-colors)
- [ADR-0093 — yellow timeline appearance clips](/kb/decisions/0093-yellow-timeline-appear-clips)
- [ADR-0051 — frame-clock easing and the recorder](/kb/decisions/0051-frame-clock-easing-and-recorder)

## Purpose

The timeline visualizes the baked scene across time — one lane per named mobject, one clip per animation, a pinned ruler with play/wait blocks, and a sub-frame playhead — so makers can read structure, scrub directly, and trigger timing or animation edits that rewrite the Python source honestly.

## Expected User Interactions

- **Play blocks & clips:** click a play/wait block or clip to select and open its floating inspector pill without stealing focus from Space playback; drag a play block's right grip handle to edit `run_time`; drag a clip sideways onto another play to move it.
- **Empty & blocked cells:** valid empty cells highlight and open the adder pill; blocked cells (waits, pre-creation, unnamed, occupied) stay dark — the first click moves the playhead there quietly, and a second click in the same blocked cell opens its explanatory tooltip.
- **Zoom, fold, and scrollbars:** adjust `.tl__zoom` (anchored at `0s` while visible, playhead/center when scrolled past), toggle `.tl__fold` (`Collapsed` / `Expanded`) without dropping selection, and drag custom always-visible `.tl__scroll--y` / `.tl__scroll--x` thumbs.
- **Semantic colors:** read yellow (`clip--appear`), blue (`clip--animate`), red (`clip--depart`), and neutral waits/groups/redraws directly from engine metadata.
- **Scope boundaries:** pointer-capture scrubbing mechanics live in [scrubbing.md](scrubbing.md); object column and inspector details live in [objects](../objects/README.md) and [inspector](../inspector/README.md).

## Decision Log

- **2026-12-26:** Derive lanes, clips, and curves solely from baked `FrameStore` output and rewrite Python on edit ([ADR-0037](/kb/decisions/0037-baked-frames-source-of-truth), [ADR-0040](/kb/decisions/0040-direct-manipulation-rewrites-source)).
- **2026-12-26:** Place zoom and fold in the ruler corner before `0s` so they scroll with the timeline, and color clips by lifecycle role ([ADR-0079](/kb/decisions/0079-zoom-and-fold-on-the-timeline), [ADR-0084](/kb/decisions/0084-semantic-timeline-colors)).
- **2026-12-26:** Float element/play inspectors as pills over rows without shifting lane heights ([ADR-0086](/kb/decisions/0086-floating-pill-inspector)) and advance playhead/springs from one frame clock ([ADR-0051](/kb/decisions/0051-frame-clock-easing-and-recorder)).
- **2026-12-26:** Added standardized `Purpose`, `Expected User Interactions`, and `Decision Log` sections per the `spec` Standard Base Spec.
- **2026-12-28:** Switched `clip--appear` from `--green` (`#83C167`) to regular `--yellow` (`#F4D345`) for cleaner appearance clips with passing WCAG AA contrast ([ADR-0093](/kb/decisions/0093-yellow-timeline-appear-clips)).
- **2026-12-28:** Delay blocked ("dead") cell `.tl__why` tooltips and soft refusal sound until a second click in the same blocked cell, treating the first click as a playhead move.
