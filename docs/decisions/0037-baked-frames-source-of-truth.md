# ADR-0037: Treat the baked frame data as the single source of truth and derive the timeline from it

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

The timeline shows lanes (one per Manim mobject) and clips (one per animation). This
information is produced by actually running the scene; the editor could instead parse the
Python to build a model.

## Decision

Every bake returns a **`FrameStore`** (`editor/frames.js`) holding frames, per-frame sections,
adds, named mobjects (a lane each even if never animated), and ValueTracker values. The
timeline is **rebuilt from this baked store**, not from a parallel hand-maintained model. A
`timelineDirty` flag marks when the on-screen timeline must be re-derived; after direct
manipulations the timeline deliberately "draws from the bake again" once the triggered bake
lands.

## Alternatives considered

- **Maintain a separate editable scene model** and reconcile with code, or **statically parse
  the Python AST** to build lanes — rejected in favor of running the real scene, so the
  timeline can never drift from what the code renders.

## Consequences

WYSIWYG: the timeline always matches the rendered output. But every structural change requires
a round-trip through the Python worker, so the UI must show provisional/optimistic states
(new clip, provisional bands, retiming stretch) until the bake returns. Code edits are the
write path; the timeline is a read/trigger view over bakes ([ADR-0040](0040-direct-manipulation-rewrites-source.md)).

## Evidence

- `app/javascript/editor/frames.js` (FrameStore: frames, sections, adds, names, values)
- `app/javascript/controllers/editor_controller.js` (`renderTimeline`; `timelineDirty`)
- Related: [ADR-0080](0080-optimistic-framestore-splicing.md) (optimistic play splicing), [ADR-0083](0083-chained-animate-inspector.md) (inline chained `.animate` edits), [ADR-0084](0084-semantic-timeline-colors.md) (`Animation.clip_kind()` metadata)
