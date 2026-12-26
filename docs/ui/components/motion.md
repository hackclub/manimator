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
