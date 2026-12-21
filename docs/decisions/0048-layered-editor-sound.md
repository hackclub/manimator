# ADR-0048: Layer editor sound over Web Audio, gesture-gated and per-browser mutable

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

The editor is where people sit for hours, so interaction sound must be present but unobtrusive,
reuse the landing page's instruments, and respect browser autoplay rules.

## Decision

`editor/sounds.js` plays the landing page's `sfx.js` instruments (Web Audio, C-major pentatonic)
at **four quieter levels** (whisper/soft/notable/big) mapped to pick/toggle vs open/close vs
commit vs finish. Each level is a dry+wet gain pair in front of `sfx.js`'s bus. **Nothing plays
until the user's first pointerdown/keydown** (the editor wires `wakeSound` on both, capture
phase) and nothing plays when sound is off (remembered per browser via `audio.on`). A per-key
last-played map throttles held/repeated sounds.

## Alternatives considered

- **A separate sample set**, **no autoplay gating**, or **no throttle** — rejected for coherence
  with the landing page and to avoid annoyance.

## Consequences

Coherent, calm audio shared with the landing page; respects autoplay gating and the global sound
setting. Every interaction site must choose an appropriate level, and drags deliberately sound
only on pick-up/new-grab/release (not on the way).

## Evidence

- `app/javascript/editor/sounds.js` (same instruments as landing, four `LEVEL`s, dry/wet buses, per-key throttle)
- `app/javascript/controllers/editor_controller.js` (`wakeSound` on first pointerdown/keydown); commit `62c6d9c`
