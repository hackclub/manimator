# ADR-0039: Scrub the timeline with pointer capture, and make scrub() yield to clickable children

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

The timeline `.tl__track` has a single `pointerdown → editor#scrub` handler that calls
`setPointerCapture` so the playhead follows a drag even when the pointer leaves the track. But
`setPointerCapture` **retargets** the ensuing pointerup/click to the track, so any `<button>`
nested inside the lanes never receives its own click — those controls silently stop working
under a real pointer.

## Decision

Keep pointer-capture scrubbing as the timeline's core gesture, but have interactive children
inside the track either **stop the pointerdown from reaching `scrub`** **or** have `scrub()`
itself **detect what was pressed and reconstruct that control's action** on pointerup when the
gesture was a click, not a drag (new-play `.tl__pip` → `openNewPlayPip`, fold-strip → openStrip,
playblock → openPlayMenu, empty lane → pickSpot/pickLine, clip → editClipAt). Letting `.tl__pip`
bubble into `scrub()` lets dragging across a ruler `+` still scrub smoothly on mouse and touch.
When a selector is open, `scrub()` bails for targets inside it. Verify with real pointer events,
not scripted `.click()`.

## Alternatives considered

- **Scrub only on the empty track background** — not taken: clips/plays sit on the track and
  must also move the playhead.
- **Rely on native clicks without pointer capture** — rejected: the playhead must keep following
  the pointer outside the element during a drag.

## Consequences

The timeline can host clickable UI (the in-place selector) without losing clicks, but **every
new interactive element inside the track must be added to `scrub()`'s bail/reconstruct list** or
it appears dead — a regression that reproduces only under a real pointer, not synthetic
`.click()`.

## Evidence

- `app/javascript/controllers/editor_controller.js` (`scrub()` with `setPointerCapture`; strip/touch/stacked branches; click reconstruction including `openNewPlayPip` for `.tl__pip` taps)
- `app/javascript/editor/scrub.js` (the pointer-to-frame arithmetic, `frameFromX`, tested in `test/js/scrub_test.mjs`)
- `script/verify_editor_browser.mjs` (real-pointer headless Chromium smoke suite covering playblock, ruler `+` & `play | wait`, clip inspector, arg scrub, empty cell, row label/type drawer, Escape, and tab switch cleanup)
- `app/views/editors/show.html.erb` (`.tl__track` `pointerdown → editor#scrub`)
