# ADR-0087: Emerge above first, then lift in `AxisReveal`

- **Status:** accepted
- **Date:** 2026-12-25
- **Deciders:** manimator maintainers

## Context

A 10× slow-motion visual and DOM-geometry audit of `AxisReveal` drawers with an existing
selection (`selected > 0`, e.g., `Change It` on `Color` or `Move`, `Shapes` on `Star` or
`Annulus`, and `grow: "down"` flips) uncovered three motion defects in the original
conveyor partition (`app/javascript/editor/axis_reveal.js`):

1. **Out-of-order conveyor & pass-through behind `selected`:** stacking `far` items below
   the clip base caused the header and options *above* `selected` to appear *below*
   `selected` and slide behind it (`z-index: 5`) mid-open, violating Principle 3 (elements
   must not pass through one another).
2. **Clip-height stall plateau:** `clipSizeAt(t)` parked `selEdge` at `nearExt + selSize`
   before `farEdge` caught up, freezing drawer height flat mid-open (most visibly on
   bottom-selected items like `ValueTracker` and `Annulus`).
3. **Commit-close freeze:** when closing or switching selection (`setSelected()`), the
   chosen row held completely still for most of the ease-in close before dropping in the
   final ~10%, while the header poked out underneath it.

## Decision

We will drive `AxisReveal` with a **two-phase, single-velocity emerge-then-lift** motion
across all four growth directions (`"up"`, `"down"`, `"left"`, `"right"`):

1. **Phase 1 (`u ∈ [0, uSplit]`):** `selected` and `near` items stay parked stationary on
   the base pill while `far` items emerge cleanly from `selected`'s far seam at velocity
   `dFar = full - cs`, each masked to that seam by per-item `clip-path: inset(...)` with
   the outer header pinned flush to the growing clip edge.
2. **Phase 2 (`u ∈ [uSplit, 1]`):** the exact instant the last `far` item clears
   `selected` (`uSplit = (farExt + pad) / dFar`), `selected` and `near` latch on and rise
   at that **same** velocity `dFar`, so the entire list finishes opening as one rigid slab
   with no speed discontinuity.
3. **Linear clip growth:** `clipSizeAt(t) = cs + dFar * t` grows monotonically from `cs`
   to `full` with no stall plateau.
4. **Reverse close / commit-close:** closing drops the entire list together as one rigid
   slab from frame 0 until `selected` lands on the base pill, then telescopes `far` items
   cleanly behind `selected`'s far seam. `setExpanded()` and `clear()` strip `transform`,
   `zIndex`, and `clipPath` so no stale stacking context or clip remains at rest.

Because `dFar = full - cs = (farExt + pad) + (nearExt + pad) = span + dLow` holds as an
identity (`selSize - cs = 2 * pad`), both phases share the exact same eased velocity.

## Alternatives considered

- **Original conveyor partition** — rejected because `far` items appeared on the wrong
  side of `selected`, passed behind it, stalled clip growth, and froze on commit-close.
- **Option 1: unified rigid slab unmask** — clean and simple (2 animations), and briefly
  landed on `indy-main` as `slabTravel`, but loses the signature feel of the header
  leading the rising top rim when `selected > 0`.
- **Option 2: simultaneous split-zone emergent rim** — keeps the header pinned to the top
  rim, but starts lifting `selected` immediately before the items above it have finished
  emerging.
- **Option 3: accordion card-fan unfurl** — rejected after slow-motion video review
  because opaque overlapping rows compress into unreadable horizontal slivers.

## Consequences

- Zero ordering inversion, zero pass-through behind `selected`, zero clip-height stall,
  and immediate motion on commit-close across both `.tl__catsel` and `.tl__drawer-portal`
  drawers and all four `grow` directions.
- Each `far` item adds one synced `clip-path` WAAPI animation alongside its `transform`
  animation (all sharing the same effect `duration` and `easing` so `transform`,
  `clip-path`, and `clip` size stay locked together).
- `setExpanded()` and `clear()` must clear inline `clipPath` as well as `transform` and
  `zIndex`.
- Resting collapsed and expanded visuals are unchanged; no UI screenshots needed
  re-shooting. Companion items from the audit (pill padding/gap handoff, moving the 1px
  inset hairline onto `::after`, `closeTypeSelector` `onfinish` teardown, and
  `menuDrawerButton` spacer drag) remain separate follow-ups.

Related: [ADR-0041](0041-in-place-object-selector.md),
[ADR-0047](0047-shared-ui-primitives.md),
[ADR-0083](0083-chained-animate-inspector.md).

## Evidence

- `app/javascript/editor/axis_reveal.js` (`AxisReveal`, `partition`, `_farClipMeta`,
  `clipSizeAt`, `_run`)
- `app/javascript/editor/picking.js` (`openTypeSelector`, `playCommitClose`,
  `menuDrawerButton`)
- `test/js/axis_reveal_test.mjs`
