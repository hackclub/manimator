# ADR-0068: A dev-only step/skip control for onboarding

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

Onboarding is a long, linear, gesture- and input-heavy story (`story_controller.js`, ~2700 lines,
see [0042](0042-sliding-filmstrip-shell.md)) that ends by signing in and handing off to the editor.
Testing a change near the end means replaying the whole thing — answering every question and holding
to sign. Dev affordances already exist (Shift+←/→/S keys, the bottom chapter bar, `drawDevBar`), but
they are keyboard-first and desktop-only, which is useless on the phone/tailnet where onboarding is
now also tested ([0069](0069-kb-viewer-file-inbox.md) serves over Tailscale too).

## Decision

Add a muted **⋯** control in the top-right corner of the story that opens a small icon popover —
**◂** back a step, **▸** forward a step, **⏭** skip the whole onboarding. It reuses the existing
navigation primitives rather than inventing new ones: **▸** = `fill()` when a question is on screen
(it fills the dev email / picks choices and holds the sign gesture — there is no name prompt) else `jump(1)`; **◂** = `jump(-1)` (reload+replay);
**⏭** auto-pilots to the editor on a timer, auto-answering everything and persisting across the
sign-in page reload via `sessionStorage`. Dev-only (gated on `jumpValue` = `Rails.env.development?`),
and it lives inside `.story`, so it disappears the moment the story hands off to the editor
(`[data-final]`).

## Alternatives considered

- **Keyboard-only (status quo)** — rejected: not reachable on touch devices, which are now part of
  the test loop over Tailscale.
- **Ship a skip to real users** — rejected: a skip-with-stand-in-answers button in production would
  create junk `Pledge`s and wreck the funnel ([0052](0052-ship-gate-and-seal.md)). It must be dev-only.
- **Replace the bottom chapter bar** — rejected for now: the bar offers chapter-level jumping the
  popover doesn't; both are kept.

## Consequences

Two dev UIs coexist (bottom chapter bar + top-right popover) — no overlap, some redundancy. Skip-all
drives the real (dev) sign-in round-trip, so it depends on `DevController#auth`. The gesture path has
no automated coverage, consistent with [0028](0028-editor-on-stimulus.md); the control was verified
by driving a real browser.

## Evidence

- `app/javascript/controllers/story_controller.js` — `jumpUI`, `stepForward`, `skipAll`,
  `driveAutopilot`, `stopAutopilot`; dev gate `jumpValue`; hidden at `handOff`
- `app/assets/stylesheets/story.css` — `.story__jump` (+ `[data-final]` hide, mobile sizing)
- Commit `904f927`
