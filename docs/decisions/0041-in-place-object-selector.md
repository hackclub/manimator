# ADR-0041: Make row-creation and type-editing one in-place selector anchored to the object column

- **Status:** evolving; amended by [ADR-0070](0070-inspector-in-the-row.md): a row's label is one button, and changing its type
  starts from the type on the inspector, not from an icon in the label
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

Adding a timeline row (a new mobject) and changing an existing row's type both need a
category→type picker. An earlier design floated a separate category selector (`tl__catsel`)
inside the lanes track with a detached drawer that visually clipped over it; it was rejected
across 4+ iterations (confirmed with the user 2026-12-15).

## Decision

The timeline's far-left label column **is** the object selector; each row label is an object
element (type-icon + name). Clicking a "+" gap or an existing row's type-icon **expands that
spot in place** into a category selector + type drawer, driven from the column. New-row and
edit-existing share the same component and choreography. The open drawer **is the category pill
grown in place**: a bottom-anchored overflow-clip body whose height animates from the label-row
height up to the full slab, so the drawer reads as the same pill expanding rather than a
separate floating panel. Committing a type rewrites **only the constructor call** in the code —
the code remains the write path ([ADR-0040](0040-direct-manipulation-rewrites-source.md)).

## Alternatives considered

- **A separate floating category selector in the lanes track with a portalled drawer above it**
  (the `tl__catsel`-in-`tl__lane--newrow` approach) — rejected as looking disconnected and
  clipping.
- **A translateY slide** instead of height-grow — switched away from so the label chip stays
  visible during horizontal expansion.

## Consequences

One spatial model for both flows. The mechanism needs careful geometry (bottom anchor +
top-aligned inner) and **extensive race handling** (deferred-close timers flushed before reuse;
committing locks out interruption paths). Defaults to opening upward (fixed bottom timeline
band), flipping down only when there's room. Status **evolving** — the choreography has gone
through several revisions.

## Evidence

- Commits `0151adb` (in-place row creation & type-selector choreography), `3d7dc9f` (collapsedSize = pill height; edit-flow re-park)
- `app/javascript/editor/picking.js` (`TimelinePicker`: `openCategorySelector`/`openTypeSelector`/`chooseType`/`commitNewType`/`openTypeChooser`/`openAnimChooser`/`openAnimAdder`); `app/javascript/editor/axis_reveal.js` (`AxisReveal`); `app/javascript/editor/code_ast.js` (`madeAt(...).base` source range)
