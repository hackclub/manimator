# ADR-0093: Color timeline appearance clips and gutter pips regular yellow instead of green

- **Status:** accepted (amends [ADR-0084](0084-semantic-timeline-colors.md))
- **Date:** 2026-12-28
- **Deciders:** the maintainer, manimator maintainers

## Context

Under [ADR-0084](0084-semantic-timeline-colors.md), appearance clips (`Write`, `Create`, `FadeIn`, `Grow*`, `SpinInFromNothing`, `self.add()`) used Manim's `--green` token (`#83C167`, hue ~101°). Mixed over `--bg-raised` (`#121417`) at `16%` resting (`#243024`) and `34%` filled (`#384f32`), the clips read as a murky olive yellow-green rather than a clean hue. The maintainer asked to switch appearance clips to regular yellow.

## Decision

We will map timeline appearance clips (`.clip--appear`) and their matching code-editor gutter pips (`.cm-tl-line--appear`) to the existing regular yellow palette token (`--yellow`, `#F4D345` in `app/assets/stylesheets/application.css`).

- **Semantic mapping:** `appear` uses `--yellow` (`#F4D345`), `animate` stays `--blue` (`#58C4DD`), and `depart` stays `--red` (`#FC6255`). All clip states (resting, `.clip::before` progress fill, hover, `.clip--cursor`, `.clip--peek`, `.clip--pending`, `.clip__handle`, and `.clip__props`) inherit `var(--c)` automatically.
- **Non-timeline `--green` untouched:** `--green` in `application.css` and all non-timeline uses (`.app__ship`, `.ship__go`, `.sound__all`, `.style-card__check`, and Manim's `GREEN` palette) remain unchanged.
- **Playhead unchanged:** `.tl__head` remains `--yellow`. Against the `34%` filled appearance bar (`#5f5527`), the playhead measures `5.07:1` contrast, while `.clip__label` measures `9.10:1` resting / `5.32:1` filled and `.clip__props` measures `8.05:1` resting / `4.70:1` filled — all passing WCAG AA (`>= 4.50:1`).

## Alternatives considered

- **Pure `#FFFF00`:** Rejected because it looks overly neon against `#121417` and drops `.clip__props` contrast on filled bars below WCAG AA (`4.33:1`).
- **Change `--green` globally:** Rejected because it would distort unrelated Ship, approved-badge, sound-toggle, style-checkmark, and landing-page semantics as well as Manim's `GREEN` constant.
- **Keep `--green` on appearance clips:** Rejected because the dark-mixed olive yellow-green was visually unpleasant to the maintainer.

## Consequences

- Appearance clips (`Write`, `Create`, `FadeIn`, …) and their code-editor gutter pips now render in warm Manim yellow (`#F4D345`) with higher readability than `--green`, while animations remain blue and departures remain red.
- Appearance clips share the `--yellow` hue family with the playhead, trading hue separation on that single role for better aesthetics while preserving `5.07:1` playhead contrast against the filled clip body.
- Regression parity is asserted in `test/js/clip_kind_test.mjs`.

## Evidence

- `app/assets/stylesheets/app.css` (`.clip--appear`)
- `app/javascript/editor/code_editor.js` (`.cm-tl-line--appear::after`)
- `app/javascript/editor/clip_kind.js`
- `test/js/clip_kind_test.mjs`
- `docs/ui/editor/timeline/README.md`
- `docs/ui/editor/code-and-docs/README.md`
