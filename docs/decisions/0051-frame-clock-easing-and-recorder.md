# ADR-0051: Drive drag/animation easing from the frame clock, and keep a pointer-event recorder

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

Every drag of a play's end handle or `run_time` chip went wrong under a real mouse: the easing
loop took its *start* from `performance.now()` in the pointer handler but its *step* from the
(earlier) frame timestamp, so easing ran backwards — the play stood still or ran away from the
scrubbed value. The same clock mistake broke playback-on-start, code-pane glides, and a home
shockwave (negative radius). All were invisible to synthetic `.click()` tests.

## Decision

Use **one easing loop on the frames' own clock**, never a negative step. Add
`editor/recorder.js` (off unless `?rec=1` or `tlRecord()`) that logs pointer events, what the
editor did, and what the timeline drew each frame, so a drag that only misbehaves under a real
hand can be replayed. Guard every `setPointerCapture` with try/catch and comments distinguishing
a "live" pointer from a synthetic one.

## Alternatives considered

- **Mix `performance.now()` with frame timestamps** — the original bug.
- **Rely on unit/`.click()` tests alone** — rejected: they missed this entire class of bug.

## Consequences

New time-based animation must take its clock from the frame loop, not ad-hoc `now()` reads. UI
changes to drag/scrub should be verified with a real pointer (or the recorder). This reinforces
why the app has no reliable automated coverage of these interactions
([ADR-0028](0028-editor-on-stimulus.md)'s testing note) — a gap the engineering-principles note calls
out.

## Evidence

- Commit `535dd74` ("fix run_time drags under a real pointer, add a drag recorder" — explains the `performance.now` vs frame-timestamp bug)
- `app/javascript/editor/recorder.js`; `editor_controller.js` / `code_editor.js` (try/catch `setPointerCapture`, "live" vs "synthetic pointer")
- `app/javascript/editor/playback.js` (the playing clock's arithmetic: `advance` never steps back before the seeded frame; tested in `test/js/playback_test.mjs`)
