# ADR-0084: Color timeline clips and gutter pips by semantic lifecycle role

- **Status:** accepted, amended by [ADR-0093](0093-yellow-timeline-appear-clips.md)
- **Date:** 2026-12-24
- **Deciders:** the maintainer, manimator maintainers

## Context

Timeline clip colors were confusing and inconsistent for three reasons:

1. **Technique instead of role (originally):** From the initial timeline (`c514bd7`) until `b9d1783`, `clipKind()` grouped animations by rendering technique rather than what they do to an object on screen — putting `Create`/`Write`/`Uncreate`/`Unwrite` in blue (mixing entrances and exits) and `/^Fade/` (`FadeIn` and `FadeOut`) in teal, so `Write` and `FadeIn` looked unrelated while `GrowFromCenter`/`SpinIn` fell through to yellow.
2. **Low-contrast, clashing 4-hue mapping (post-`b9d1783`):** Moving to `blue` (appearances), `teal` (departures), `purple` (highlights), and `yellow` (changes/transforms) still left several visual problems: `--blue` (`#58C4DD`) and `--teal` (`#5CD0B3`) were nearly indistinguishable, teal did not intuitively read as an exit, `--yellow` clips collided with the `--yellow` playhead, and `--purple` (`#9A72AC`) fell below readable contrast on dark backgrounds (`3.92:1` resting, `2.69:1` filled).
3. **Misclassification & gutter drift:** `renderTimeline()` passed `creates = c === first || !!c.add`, forcing *any* object's first clip to look like an appearance even when it wasn't (for example `self.camera.frame.animate.scale(0.5).move_to(dot)` and `x.animate.set_value(2 * PI)` on `FeatureDemo`, or lanes starting with `FadeOut`). Meanwhile, code-editor gutter pips called `clipKind(c.label)` without that context, and iterated lanes before sections, so a clip and its gutter pip could disagree.

## Decision

We will color timeline clips, provisional preview clips, and code-editor gutter pips using **three semantic lifecycle roles** from the existing Manim/3Blue1Brown palette (`app/assets/stylesheets/application.css`):

| Role | Class suffix | Token | Hex | Meaning |
| --- | --- | --- | --- | --- |
| Appearance | `appear` | `--green` | `#83C167` | Brings a mobject onto screen (`Create`, `Write`, `FadeIn`, `Grow*`, `SpinInFromNothing`, `self.add()`, or `introducer=True, remover=False`). |
| Animation | `animate` | `--blue` | `#58C4DD` | Acts on, transforms, moves, updates, or highlights a mobject (`.animate.*`, `Transform*`, `Rotate`, `Indicate`, `Wiggle`, `Circumscribe`, `Flash`, `ShowPassingFlash`, `FocusOn`, `ApplyWave`, `Broadcast`, …). |
| Departure | `depart` | `--red` | `#FC6255` | Removes a mobject from screen (`FadeOut`, `Uncreate`, `Unwrite`, `ShrinkToCenter`, `self.remove()`, or `remover=True, introducer=False`). |

*Amended by [ADR-0093](0093-yellow-timeline-appear-clips.md): `appear` clips and gutter pips now use `--yellow` (`#F4D345`) instead of `--green` (`#83C167`).*

Structural elements stay neutral: wait blocks and empty plays (`muted` in the gutter), play blocks, group brackets, `always_redraw` spans, and mobject-construction lines (`ink` white pip in the gutter).

To prevent engine/editor drift and keep the rule testable in Node ([ADR-0073](0073-node-tests-for-pure-modules.md)):

- **`app/assets/python/manim.py`** adds `Animation.clip_kind()` (deriving `appear` / `depart` / `animate` from `introducer` and `remover`), marks `ShrinkToCenter.remover = True` (matching Manim CE), overrides `Broadcast.clip_kind()` to always return `"animate"` (even when `remover=False`), and emits `"kind": a.clip_kind()` on every clip in `Scene.play()`. Temporary-effect animations (`Circumscribe`, `Flash`, `ShowPassingFlash`, `FocusOn`) set both `introducer = True` and `remover = True`, so they naturally classify as `"animate"`.
- **`app/javascript/editor/clip_kind.js`** is the single pure JS source of truth exporting `CLIP_KINDS`, `APPEAR_LABELS`, `DEPART_LABELS`, `clipKind()`, and `timelineLineKinds()`. `clipKind()` trusts authoritative `clip.kind` metadata first, treats `.add` clips as `"appear"`, guards `.animate.*` labels as `"animate"` before checking label sets, and never assumes a lane's first clip is an appearance. `timelineLineKinds()` checks `sections` in source order first, then lane clips (for `self.add()`), then lane construction lines (`"ink"`).
- **`app/javascript/controllers/editor_controller.js`** computes `kind: clipKind(c)` in `lanes()` *before* stripping the `.animate.` prefix, stores `kind: "appear"` on `self.add()` clips, renders `clip--${c.kind}`, and passes `timelineLineKinds(this.laneData, this.store?.sections)` to `code_editor.js`. `creates: c === first` is kept solely on `entry` for `startCenter()` preview-drag anchoring.
- **`app/assets/stylesheets/app.css`** replaces `.clip--blue` / `.clip--teal` / `.clip--purple` / `.clip--yellow` with `.clip--appear`, `.clip--animate`, and `.clip--depart`; updates `.clip--pending` to inherit `var(--c)` so add-menu previews match their true semantic color; and mixes clip text with `72%` `--c` / `28%` `--ink` against a `34%` playback progress fill (`.clip::before`) so all three colors meet WCAG AA (`>= 4.50:1`) both at rest and filled.
- **`app/javascript/editor/code_editor.js`** replaces `.cm-tl-line--blue/teal/purple/yellow` with `.cm-tl-line--appear/animate/depart` (keeping `--muted` and `--ink`).

The onboarding story's decorative mini-timeline (`story_controller.js` / `story.css`) and inspector chrome (selection rings, focus outlines, Delete button) are unchanged.

## Alternatives considered

- **Keep 4 hues (yellow changes + purple highlights):** Rejected because yellow clips collided with the yellow playhead, purple had poor contrast on `#121417`, and the split added cognitive load compared with the user's three lifecycle buckets (appearances, animations, departures).
- **Use blue / teal / red:** Rejected because `--blue` and `--teal` are visually close; green → blue → red reads cleanly left-to-right across a mobject's lifecycle and contrasts strongly with the yellow playhead.
- **Keep pure JS regexes without engine metadata:** Rejected because custom/subclassed animations and `introducer`/`remover` flags already live in `manim.py`; exporting `kind` lets the engine remain authoritative while `clip_kind.js` keeps a verified fallback cross-checked by unit tests.

## Consequences

- `Write` and `FadeIn` (and every other bring-in) now share green; `camera.frame.animate` and `ValueTracker.animate` correctly show as blue animations even when they are their lane's first clip; `FadeOut`, `Uncreate`, `Unwrite`, and `ShrinkToCenter` share red.
- Code gutter pips match timeline clips deterministically, using the first animation in source order for multi-clip `self.play(...)` calls.
- Because `ShrinkToCenter` now sets `remover = True`, the target mobject is removed from the scene when the animation finishes, matching Manim CE and `FadeOut`/`Uncreate`/`Unwrite`.
- All concrete `Animation` classes and aliases in `manim.py` are cross-checked against `clipKind()` in `test/js/clip_kind_test.mjs`.

## Evidence

- `app/assets/python/manim.py` (`Animation.clip_kind`, `ShrinkToCenter.remover`, `Broadcast.clip_kind`, `Scene.play`)
- `app/javascript/editor/clip_kind.js` (`CLIP_KINDS`, `APPEAR_LABELS`, `DEPART_LABELS`, `clipKind`, `timelineLineKinds`)
- `app/javascript/controllers/editor_controller.js` (`tick`, `lanes`, `renderTimeline`)
- `app/javascript/editor/code_editor.js` (`.cm-tl-line--appear/animate/depart`)
- `app/assets/stylesheets/app.css` (`.clip--appear/animate/depart`, `.clip::before`, `.clip--pending`)
- `test/js/clip_kind_test.mjs`
- `docs/ui/editor/timeline/README.md`, `docs/ui/editor/code-and-docs/README.md`
