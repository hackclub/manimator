# ADR-0040: Edit timing by direct manipulation that rewrites the source line

- **Status:** evolving
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

Newcomers should edit animation timing without reading Python, while the code stays the source
of truth ([ADR-0037](0037-baked-frames-source-of-truth.md)). The timeline needs each thing on
screen and each animation visible and adjustable.

## Decision

The timeline is **one lane per mobject with a clip per animation**. The Pyodide engine was
extended to report which user variable each animation targets, `self.add()` calls,
`always_redraw` lanes, and ValueTracker values per frame (so the tracker's lane plots its
curve). **Dragging a clip edge rewrites `run_time=` (or `wait()`) on that exact source line and
re-bakes live** (Bret Victor-style direct manipulation); hovering a number literal puts a scrub
handle under it; clicking a clip opens the inspector whose values each scrub (and `.animate`
chains edit link-by-link inline per [ADR-0083](0083-chained-animate-inspector.md)).

## Alternatives considered

- **A separate timeline data model divorced from source** — rejected: code stays the source of
  truth.
- **Read-only playback** — rejected: the product is about editing.

## Consequences

The engine must emit rich per-animation/per-frame metadata (lane assignment, targets, tracker
values), coupling `manim.py` tightly to the timeline UI. Edits mutate the user's actual source
text, so the clip→code-range mapping must stay exact. Naming a lane from `construct()`'s own
variables (not a helper's locals) was a later fix. Status **evolving** as the engine's reported
metadata grows.

## Evidence

- Commits `c514bd7` (lane per mobject, clip per animation, engine reports targets/tracker values, dragging a clip's edge rewrites the line), `b99b462` (clips edited where they sit; the original "reset timing" undo removed), `dc0e42d` (lane naming fix)
- `app/assets/python/manim.py` (`_lane`, `_targets`, `Animation.clip_kind`); `app/javascript/editor/code_editor.js` (number-literal scrub handle)
- Related: [ADR-0070](0070-inspector-in-the-row.md), [ADR-0080](0080-optimistic-framestore-splicing.md), [ADR-0083](0083-chained-animate-inspector.md), [ADR-0084](0084-semantic-timeline-colors.md)
