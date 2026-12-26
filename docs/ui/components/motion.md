<!-- sources: app/javascript/editor/reduced_motion.js, app/javascript/editor/axis_reveal.js, app/javascript/controllers/editor_controller.js, app/javascript/editor/code_editor.js, app/javascript/editor/playback.js, app/javascript/editor/scrub.js, docs/decisions/0051-frame-clock-easing-and-recorder.md, docs/decisions/0039-pointer-capture-scrubbing.md -->
# Motion helpers (`motion` — extract-pending)

## What it is

The [“transition everything” principle](../../ui-ux-principles.md) ("nothing appears, moves, or changes without a transition") is only as good as the handful of low-level helpers that every animated surface leans on. Those helpers exist, but they're **scattered** — defined inline in `editor_controller.js`, `code_editor.js`, and elsewhere — so each surface re-derives them and the reduced-motion escape hatch is enforced copy-by-copy. The motion module collects them in one place.

The pieces (verified):

| Helper | Where it lives today | Role |
|---|---|---|
| `stepGlide` | `editor_controller.js` | critically-damped spring — the playhead "glides to where you pressed" (ADR-0051) |
| `stepViewSpring` | `editor_controller.js` | the timeline's sideways view spring, a touch under critical |
| `glideStep` | `code_editor.js` | the code pane's own spring and drift, following the playing line |
| `scrub` | `editor_controller.js` | pointer-capture scrubbing (ADR-0039) — drag maps to playhead with capture |
| `AxisReveal` | `editor/axis_reveal.js` | shared pure size + transform + `clip-path` reveal motion for drawers along any axis |
| `prefersReducedMotion()` / `still()` | `editor/reduced_motion.js` | single shared reduced-motion helper used across editor, style, story, particles, π, and docs |

Two pieces of pure maths are already out and tested in `test/js`: the playing clock (`projectFrame`, `advance` in `editor/playback.js`) and pointer-to-frame (`frameFromX`, `frameAtX` in `editor/scrub.js`). The spring maths is still inline, once per spring.

## The plan (decided: low-risk extract first)

Per Q2 (*low-risk extracts first*), the motion helpers are in the **first batch** — pure functions with no DOM ownership, so extracting them can't change behaviour, only remove duplication. The target:

```
motion.js — criticalSpring, glideStep, dragScrub, reducedMotion(), still(), revealOnce()
```

- `still()` / `prefersReducedMotion()` in `editor/reduced_motion.js` is already the single source of truth for reduced-motion checks across every controller (including `story_controller.js`'s [question picker FLIP](question-picker.md), `particles_controller.js`, `pi_controller.js`, `style_controller.js`, and `code_editor.js`).
- `criticalSpring` / `glideStep` run on the frame loop's own clock (ADR-0051), not CSS transitions, so they compose with the bake/record loop.
- `dragScrub` carries the pointer-capture fix (ADR-0039) — the one noted in memory where buttons inside `.tl__track` lose their click unless scrub bails; centralising it means that fix lives in one place.

Grounding ADRs: [0051 frame-clock easing](/kb/decisions/0051-frame-clock-easing-and-recorder), [0039 pointer-capture scrubbing](/kb/decisions/0039-pointer-capture-scrubbing).

## Purpose

Catalogues Manimator's low-level motion and reduced-motion primitives — single-clock critically damped springs, pointer-capture scrubbing, `AxisReveal`, and `prefersReducedMotion()` / `still()` — so every animation stays smooth under real pointers and cleanly honors accessibility preferences.

## Expected User Interactions

- **Reduced motion:** `still()` / `prefersReducedMotion()` in `editor/reduced_motion.js` suppresses springs, WAAPI reveals, ambient loops, and shake across editor, style, onboarding, homepage particles, π, and docs.
- **Springs & playback:** playhead glide (`stepGlide`), view spring (`stepViewSpring`), and code follow (`glideStep`) step from the single frame loop clock so retargeting mid-flight never jumps backwards or overshoots.
- **Pointer-capture scrubbing:** direct drags track 1:1 while taps `< 5px` still activate nested controls.
- **Scope boundaries:** high-level component choreography belongs in [drawer-selector.md](drawer-selector.md), [filmstrip.md](filmstrip.md), and [segswitch-and-pill-thumb.md](segswitch-and-pill-thumb.md).

## Decision Log

- **2026-12-26:** Consolidate all reduced-motion checks onto `editor/reduced_motion.js` (`still()` / `prefersReducedMotion()`) and extract `AxisReveal`, `playback.js`, and `scrub.js` as pure Node-tested modules ([ADR-0073](/kb/decisions/0073-node-tests-for-pure-modules)).
- **2026-12-26:** Drive all springs from the frame-loop timestamp and reconstruct nested clicks in `scrub()` ([ADR-0051](/kb/decisions/0051-frame-clock-easing-and-recorder), [ADR-0039](/kb/decisions/0039-pointer-capture-scrubbing)).
- **2026-12-26:** Added standardized `Purpose`, `Expected User Interactions`, and `Decision Log` sections per the `spec` Standard Base Spec.
