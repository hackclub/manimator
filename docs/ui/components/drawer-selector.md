<!-- sources: docs/decisions/0041-in-place-object-selector.md, docs/decisions/0083-chained-animate-inspector.md, docs/decisions/0087-axis-reveal-emerge-then-lift.md, app/javascript/editor/picking.js, app/javascript/editor/axis_reveal.js, app/javascript/controllers/editor_controller.js, app/assets/stylesheets/app.css -->
# Drawer selector

## What it is

The **drawer selector** is implemented across two extracted modules: `AxisReveal` ([`app/javascript/editor/axis_reveal.js`](../../../app/javascript/editor/axis_reveal.js)) owns the pure size + transform + `clip-path` reveal motion along any of the four growth directions, and `TimelinePicker` ([`app/javascript/editor/picking.js`](../../../app/javascript/editor/picking.js)) owns the portalled DOM, placement, calm-hover gating, focus, and keyboard handling.

It serves all three selector shapes from the same visual grammar and `AxisReveal` core:

1. **In-place object/type selector** (`openCategorySelector`, `openTypeChooser`, `openTypeSelector`) — five category pills on the timeline band whose chosen pill rises into a vertical drawer (category header on top, types below).
2. **Animation adder / chooser** (`openAnimAdder`, `openAnimChooser`) — the same portalled category strip and vertical `AxisReveal` drawers, reusing the exact fan-out and reverse-cascade transitions for empty spots and single-animation chips.
3. **Single-level vertical drawer (`menuDrawerButton`)** — used for the play **Group** picker (`LaggedStart`, `AnimationGroup`, `Succession`), **Add change** (`+`) on `.animate` clips, and single-link **`Change It` / `Remove`** drawers on 2+ chained `.animate` clips and `self.camera.frame` ([ADR-0083](/kb/decisions/0083-chained-animate-inspector)).

## Key invariants (`menuDrawerButton` + `AxisReveal`)

- **Bold, muted, non-selectable headers:** `.tl__typesel-head` carries `role="presentation"`, `cursor: default`, `user-select: none`, and a bottom hairline, inheriting the standard option row's background and muted text color so it never reads as selected.
- **Calm until pointer moves:** opening under a still cursor applies `.tl__typesel-body--calm` so hover highlights and live previews wait until `REVEAL_OPEN_MS` settles and the pointer moves (or keyboard focus arrives).
- **Staggered switching & commit safety:** switching between drawers on one inspector animates the prior drawer shut while staggering the next open by 50% (`CASCADE = 0.5`), tracking closing portals in `closingDrawers`. In-flight commits (`d.committing`) lock out interruption, and `placeMenuDrawer()` tears down non-`top` drawers whose row scrolls past `.tl__body` (calling `onRestore` on active drawers).
- **Clamping & keyboard:** drawers clamp horizontally past `.app__rail` on desktop and within the viewport on phones. `Escape` and `Tab` close the drawer first before dismissing the inspector (`Home`/`End` jump within the drawer); global `Backspace`/`Delete` is suppressed while a drawer is open or pending.
- **Emerge above first, then lift ([ADR-0087](/kb/decisions/0087-axis-reveal-emerge-then-lift)):** when `selected > 0`, `selected` and `near` rows stay parked on the resting pill while `far` rows emerge from `selected`'s far seam (clipped strictly to that seam, outer header flush with the clip edge); once the last `far` row clears `selected`, the whole stack lifts together at that same eased velocity. Close and commit-close run the exact reverse with zero clip-height stall.
- **Reduced motion:** `still()` skips WAAPI animations and swaps cleanly.

Spec references: [ADR-0041](/kb/decisions/0041-in-place-object-selector), [ADR-0070](/kb/decisions/0070-inspector-in-the-row), [ADR-0083](/kb/decisions/0083-chained-animate-inspector), [ADR-0087](/kb/decisions/0087-axis-reveal-emerge-then-lift). Interface context: [timeline guide](/kb/ui/editor/timeline/README), [inspector guide](/kb/ui/editor/inspector/README), [objects guide](/kb/ui/editor/objects/README).

## Purpose

Unifies all vertical/cascading timeline pickers — new object insertion, type swapping, animation adding/replacing, play grouping, and chained `.animate` link editing — around `AxisReveal` and `TimelinePicker` so every drawer shares identical motion, calm-hover safety, clamping, and keyboard behavior.

## Expected User Interactions

- **Open & calm state:** expands upward from the clicked pill (downward only if cramped above) with `.tl__typesel-body--calm` blocking hover highlights/previews until open settles and the pointer moves or keyboard focus arrives.
- **Browse & commit:** hover/focus previews live; click or `Enter` commits (locking `d.committing` during close); bold non-selectable `.tl__typesel-head` labels never highlight as selected.
- **Keyboard & dismissal:** `↑`/`↓` walk options, `Home`/`End` jump to ends, `Escape` / `Tab` close the drawer before the inspector, and global `Backspace`/`Delete` are suppressed while open. Switching drawers staggers close/open by `50%`.
- **Clamping & reduced motion:** clamps horizontally past `.app__rail` (and viewport on phones); tears down non-`top` drawers scrolled out of `.tl__body`; skips WAAPI under `still()`.
- **Scope boundaries:** non-timeline card pickers (like onboarding's question picker) remain separate.

## Decision Log

- **2026-12-26:** Extract `AxisReveal` (`axis_reveal.js`) and `TimelinePicker` (`picking.js`) to share one emerge-then-lift motion across object, animation, group, and chain drawers ([ADR-0041](/kb/decisions/0041-in-place-object-selector), [ADR-0083](/kb/decisions/0083-chained-animate-inspector), [ADR-0087](/kb/decisions/0087-axis-reveal-emerge-then-lift)).
- **2026-12-26:** Style drawer headers bold and muted with `role="presentation"` so they cannot be mistaken for a selected option.
- **2026-12-26:** Added standardized `Purpose`, `Expected User Interactions`, and `Decision Log` sections per the `spec` Standard Base Spec.
