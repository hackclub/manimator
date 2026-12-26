# ADR-0080: Splice an optimistic empty play into FrameStore before the re-bake lands

- **Status:** accepted
- **Date:** 2026-12-24
- **Deciders:** manimator maintainers

## Context

Clicking `+` in the timeline ruler inserts an empty `self.play()` into Python. Waiting for Pyodide to re-bake the entire
scene before showing the new column and its `play | wait` inspector made the gesture feel sluggish (~0.5–1.5s dead air),
even though the new column's duration, position, and shifted frame offsets are completely known up front when the current
`FrameStore` is already finished and non-preview.

## Decision

We splice an optimistic empty play section directly into the live `FrameStore` via `spliceOptimisticPlay()` in
`app/javascript/editor/timeline_ops.js` whenever `this.store?.done && !this.store.preview` and the insertion sits in a
single contiguous section range. Later sections, clips, `add` markers, name-line bindings, frame counts, and tracker
values shift forward immediately, the timeline re-renders, the top `play | wait` inspector opens on the new column, and
the real Pyodide re-bake is queued right behind it to reconcile truth.

## Alternatives considered

- **Show a placeholder gap until the bake finishes** — leaves two competing mental models (fake gap vs real column) and
  delays editing the `play | wait` toggle until the bake returns.
- **Wait silently for the re-bake** — makes every ruler `+` click feel laggy or dropped.

## Consequences

- Inserting a play feels instantaneous and opens the inspector in the same frame.
- `spliceOptimisticPlay()` must shift every frame-indexed table in `FrameStore` consistently; it is isolated as a pure
  function in `editor/timeline_ops.js` and pinned by `test/js/timeline_ops_test.mjs`.
- If the subsequent bake fails or differs, the real bake replaces or clears the optimistic state.

## Evidence

- `app/javascript/editor/timeline_ops.js` (`spliceOptimisticPlay`)
- `app/javascript/controllers/editor_controller.js` (`newPlayClick` calling `this.spliceOptimisticPlay`)
- `test/js/timeline_ops_test.mjs`
