# ADR-0047: Extract dependency-free shared UI primitives (a segmented switch and a filmstrip slide)

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

Both the editor (play|wait toggle) and the Style tab (source switch) need an identical animated
segmented control, and both the source switch and the style-change transition need the same
two-cell slide-swap.

## Decision

`segswitch.js` is a standalone **segmented pill switch** whose thumb slides to the active label,
shared by the editor (tl variant) and the Style source switch (light variant), differing only by
a variant class. It is **deliberately dependency-free**: callers pass `onChange` and an optional
sound hook, so the component never knows about the app's audio; keyboard + radiogroup semantics
and a `ResizeObserver` are built in. `reel.js` provides `slideSwap`, a reusable **filmstrip**
(two frame-sized cells slid as one strip), used for the one-shot style-change transitions; the
persistent source switch is the same filmstrip as a two-cell CSS strip toggled with a class
(`.style__reel`).

## Alternatives considered

- **Duplicate the switch/slide logic in each controller**, or **bake audio/state knowledge into
  the component** — rejected (drift, coupling).

## Consequences

Consistent motion across surfaces and testable pure modules; the components stay
framework-agnostic (plain DOM) so they drop into either Stimulus controller. The editor must
inject sound/onChange hooks rather than the component reaching into globals. (These extractions
are the model for the larger refactoring the editor god-object needs — see the refactoring
report.)

## Evidence

- `app/javascript/editor/segswitch.js` (shared by Style source switch + editor play|wait; "Dependency-free on purpose")
- `app/javascript/editor/reel.js` (filmstrip `slideSwap`); `app/assets/stylesheets/app.css` (`.style__reel`, the source switch's strip); commit `3aebb88`
