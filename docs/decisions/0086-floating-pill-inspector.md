# ADR-0086: Float element and play inspectors as content-sized pills with a top pip and parallax shadow

- **Status:** accepted (amends [ADR-0070](0070-inspector-in-the-row.md))
- **Date:** 2026-12-25
- **Deciders:** the maintainer, manimator maintainers

## Context

[ADR-0070](0070-inspector-in-the-row.md) unified editing into one light band in the timeline: full-width over a row for
row properties (`at: "over"`), and pushing rows below down for clips/spots/groups (`at: "under"`) and plays/waits
(`at: "top"`). While keeping editing in context worked well, expanding a full-width band beneath every clicked clip or
play introduced two bits of friction:

1. **Unwanted layout motion:** Clicking a clip or play pushed every row below it down and hid the `+` gap buttons,
   breaking spatial stillness across the timeline (Principle 1: calm at rest, layout stays still when nothing asked it
   to move).
2. **Oversized chrome for small edits:** A play inspector holding only `run_time`, `Done`, and `Delete` stretched across
   the entire window width even though its contents took ~220px.

The maintainer asked to trial a floating pill treatment specifically for **element and play inspectors** (`under` and
`top`), while keeping the **row inspector** (`over`) and new-row category selector untouched as full-width sliding bands.

## Decision

We will render element and play inspectors (`anchor.at === "under"` and `anchor.at === "top"`) as a **floating,
content-sized light pill** hovering directly over whatever falls beneath it on the timeline, with a small top pip
pointing at the horizontal midpoint of the inspected target and a subtle screen-position-driven 3D parallax shadow.
Row inspectors (`anchor.at === "over"`) remain full-width sliding bands with their rounded right cap (`overEnterFrames`
/ `overLeaveFrames`).

Key details:

1. **No row pushing (`bandSlot`):** Element and play inspectors never add `.tl__row--under` or `.tl__frame--top` spacing.
   Rows below stay completely still when opening, switching, or closing a pill inspector. To keep bottom-most row pills
   fully visible and clickable above the horizontal scrollbar, `.tl__body` reserves `--tl-pad-b: 58px` (synced with
   `.tl__body::before`'s and `.tl__scroll--y`'s negative bottom margins) and `seeBand()` reserves `PILL_GAP + PILL_PIP_H +
   height + 6` beneath the inspected row.
2. **Single light capsule with concentric geometry and top pip (`pillLayout`):**
   - Outer height is `28px` (`PILL_HEIGHT`), forming a concentric `4px` rim (`border-radius: 999px`) around `20px` inner
     chips (`padding: 0 4px`).
   - Width always hugs its full natural content width (never capped to the viewport). Pills travel 1:1 horizontally with
     their inspected timeline element as the user scrolls — extending freely past both edges of the frame and clipped
     cleanly clear of `.app__rail` by `.tl__band-clip`. The only horizontal clamp is against the physical timeline start
     wall (`scrollLeft = 0`, `edge` = `16px` desktop / `10px` narrow `<520px`). When a pill is wider than the frame,
     `anchorDx` opens it aligned near the left edge while the top pip still points directly at `targetCenter`; scrolling
     the timeline sideways (or dragging/wheeling on the pill itself) carries the rest of the pill cleanly into view.
   - A `10×6` inline SVG pip (`.tl__pill-pip`) overlaps the pill body by `1px` (`top: -5px`) in the same `--tl-surface`
     fill so there is no hairline seam.
   - On every frame (`placePill`), the pill stays physically attached to its live target's horizontal midpoint
     (`target()`) in track space. When clamped against the `0s` start wall (or while scrubbing `r.frozen`), `--pip-x`
     slides along the flat top span clamped to `[19px, width - 19px]` (`PILL_PIP_INSET`) to stay clear of the semicircular
     caps; `.tl__pill-pip--hidden` applies only when no target geometry is available.
   - While scrubbing a numeric argument or retiming (`r.frozen`), the pill box holds its horizontal `left` steady
     without viewport clamping so the control never slides out from under the pointer while only `--pip-x` tracks the
     stretching clip; on release it glides smoothly back to center.
3. **2D reveal and dynamic width morphing:**
   - Open (`PILL_OPEN_MS = 320ms`) and reverse close (`PILL_CLOSE_MS = 240ms`) animate `clip-path: inset(... round 14px)`
     on `.tl__pill-body` emanating from `pipX` (vertical slightly leading horizontal), paired with a subtle `5px` shell
     unfold and staggered per-item opacity fades (`staggerDelays` / `staggerFadeItems`, radiating outward from `pipX` on
     open and collapsing inward toward `pipX` on close) — avoiding `transform: scale()` so glyphs stay sharp.
   - Same-anchor swaps (`under ↔ under`, `top ↔ top`) slide old/new menus inside `.tl__pill-body` over
     `PILL_SWAP_MS = 380ms` while morphing width (`widthTween`), gliding `left` from the old target midpoint to the
     new one (`swapTween`), and staggering outgoing/incoming property items in the motion direction (or RTL out / LTR in
     on crossfades).
   - Cross-anchor switches (`under → under` across different rows, `under ↔ top`, `over → over`, `over ↔ under`,
     `over ↔ top`) stagger the incoming inspector to open at **50%** of the outgoing inspector's close duration
     (`SWITCH_CASCADE = 0.5`), keeping leaving bands `inert` with `pointer-events: none` so clicks pass cleanly to the
     incoming inspector during the overlap.
   - In-place property updates (`flipMenuArgs`, `menuStage`, `animate_chain_inspector`) share `PROPERTY_ITEM_SELECTOR`
     with `picking.js`'s `fadeMenu` and stagger entering items left-to-right and exiting items (via an inert
     `.tl__menu-ghosts` overlay for removed controls) right-to-left while persistent controls FLIP cleanly.
   - Discrete content changes (adding/removing chained `.animate` steps, `play | wait`, arg `×`, `warnMenu`) ease width
     via a frame-clock `widthTween` (`PILL_MORPH_MS = 260ms`, `easeOutPill` = `cubic-bezier(.22, .61, .36, 1)`).
   - Running CSS/WAAPI child width transitions (such as Delete arming's `grid-template-columns` or `menuDrawerButton`'s
     `width` animation) are detected by `hasChildWidthAnim()` and tracked 1:1 with no double-easing.
   - `prefers-reduced-motion: reduce` (`still()`) skips all reveals, morphs, and glides instantly.
4. **Seamless 3D parallax shadow (`pillShadow`):**
   - `.tl__pill-shell` wraps both `.tl__pill-pip` and `.tl__pill-body` and applies two layered `filter: drop-shadow(...)`
     passes (a tight contact shadow plus a softer directional shadow driven by `--pill-shadow-x` / `--pill-shadow-y`).
   - Treating a soft overhead light at `(viewportWidth / 2, viewportHeight * 0.25)`, horizontal offset `dx` shifts
     smoothly in `[-7px, +7px]` away from screen center and `dy` shifts gently in `[3.5px, 7.5px]` down the screen.
   - Vertical viewport clipping only activates when `above > 0 || below > 0`, leaving horizontal and bottom padding
     (`-48px` / `-24px`) so the shadow never clips harshly.
5. **Inline animation choosers & drawers (`picking.js`):**
   - `openAnimChooser` and `openAnimAdder` mount compact `.tl__catsel--pill` rows synchronized to the pill via
     `band.setContentSource(catsel, { pad: PILL_CATSEL_PAD, dur })`. Because pills keep their full natural width and ride
     with the timeline, dragging/wheeling moves the timeline directly and `scrollPickingDrawerIntoView()` scrolls the
     timeline smoothly (after `sizeTrack()`) to reveal any open drawer.
   - `menuDrawerButton` (`Group`, `Change It`, `Add change`) likewise scrolls `.tl__body` horizontally (after
     `sizeTrack()`) when an opened drawer extends past either edge, while `placeMenuDrawer()` keeps portals locked to
     their trigger every frame.
   - Element/play pills stay in `.tl__band-clip` even on mobile (`inside` returns `null` for pill anchors) and sync
     directly inside `timelineScrolled()` so native touch scrolling never lags.

## Alternatives considered

- **Keep pushing rows down and just round the inspector into a pill.** Rejected: row displacement was the primary noise
  source the user wanted to test removing, and pushing rows shifts neighboring clips and `+` buttons unnecessarily.
- **Convert the row inspector (`at: "over"`) into a pill too.** Rejected by explicit scope: the row inspector stands in
  for the whole row and retains its physical full-width sliding-band metaphor.
- **Animate pill open/close with `transform: scale()`.** Rejected: blurs text and distorts border radii mid-transition;
  animating `clip-path: inset(... round 14px)` expands cleanly in X and Y while keeping glyphs crisp.
- **Put `box-shadow` on `.tl__pill-body` and a separate shadow on `.tl__pill-pip`.** Rejected: casts a visible seam
  where the pip meets the pill. Using `filter: drop-shadow(...)` on the `.tl__pill-shell` wrapper shadows their union as
  one solid shape.
- **Mount pills inside `.tl__body` on mobile (`inside`).** Rejected: `.tl__body` clips shadows and overflowing upward
  drawers; calling `band.place()` inside `timelineScrolled()` keeps the fixed pill locked to native mobile scrolls.

## Consequences

- Opening, switching, and closing element or play inspectors never moves timeline rows or hides `+` buttons.
- The pill overlaps the row directly beneath the inspected clip/play while open; clicking beside the pill, clicking
  another clip, or pressing Escape/Done immediately clears or switches it to reveal what sits underneath.
- `.tl__body` always keeps `58px` of bottom padding so the final row can scroll high enough to display its pill and
  shadow cleanly above the horizontal scrollbar.
- All pill math (`isPillAnchor`, `pillEdge`, `pillLayout`, `pillShadow`, `easeOutPill`) lives in pure, Node-tested
  `app/javascript/editor/inspector_band.js` (`test/js/inspector_band_test.mjs`), keeping `editor_controller.js` thin.
- Related decisions: [ADR-0070](0070-inspector-in-the-row.md), [ADR-0083](0083-chained-animate-inspector.md), [ADR-0084](0084-semantic-timeline-colors.md), [ADR-0085](0085-transition-integrity-audit.md).

## Evidence

- `app/javascript/editor/inspector_band.js` (`isPillAnchor`, `pillLayout`, `pillShadow`, `easeOutPill`, `bandPlace`, `InspectorBand` pill lifecycle)
- `app/javascript/controllers/editor_controller.js` (`dockMenu`, `bandRect`, `bandSlot`, `placeBand`, `carryBand`, `showInBand`, `seeBand`, `warnMenu`, `timelineScrolled`, `openGroupMenu`, `openAddMenu`, `openEditMenu`, `openMakeMenu`, `openPlayMenu`)
- `app/javascript/editor/picking.js` (`buildCatsel`, `armRowScroll`, `placePicking`, `scrollPickingDrawerIntoView`, `collapseChooser`, `backToInspector`, `closeCategorySelector`, `openAnimChooser`, `openAnimAdder`, `menuDrawerButton`)
- `app/assets/stylesheets/app.css` (`.tl__body --tl-pad-b`, `.tl__inspector--pill`, `.tl__pill-shell`, `.tl__pill-pip`, `.tl__pill-body`, `.tl__catsel--pill`)
- `test/js/inspector_band_test.mjs`, `script/verify_editor_browser.mjs`
- `docs/ui/editor/inspector/README.md`, `docs/ui/editor/timeline/README.md`, `docs/ui/screenshots.manifest.json`
