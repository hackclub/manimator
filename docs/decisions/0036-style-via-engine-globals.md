# ADR-0036: Apply the chosen Style by mutating engine globals per bake, threaded through every worker

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

The Style tab lets users pick a palette + font. That look must appear not just in the tab's
preview but on the main editor stage **and** in the exported MP4, and "no style" must render
exactly Manim's defaults.

## Decision

Style travels as a **JSON string** passed to `_run_user_scene` as a keyword arg (so it can be
omitted and the legacy plain call still works). Each bake first **resets config to Manim's
plain look**, then `_apply_style` sets background/default ink/body font on config **and remaps
Manim's color-name globals** (`BLUE`, `RED`, …) onto the palette roles, returning a `restore()`
run in a `finally` so the next bake starts clean. The font family is applied JS-side at draw
time (`Renderer.setBodyFont`), not in Python. The font-key→CSS-family map lives in a shared
`editor/style_fonts` module used by preview and export alike.

## Alternatives considered

- **Post-process colors in JS after the bake** — can't remap color-name constants used *inside*
  user code.
- **Bake the style into the engine permanently** — would break "no style == Manim defaults" and
  the plain legacy call. Global mutation with restore keeps the single warm interpreter reusable
  across differing styles.

## Consequences

Mutating module globals in a long-lived interpreter requires **save/restore discipline** (a
missed restore leaks a palette into the next bake); `_ORIG_WHITE` is kept aside so remapping
`WHITE` to the ink doesn't hide ink-colored shapes. Style must be re-sent on every run and
threaded identically through the editor, style-preview, and exporter workers.

## Evidence

- `app/assets/python/manim.py` (`_apply_style`: mutates config + remaps color globals, returns `restore()`; reset each bake, restore in `finally`)
- `app/javascript/workers/python_worker.js` (style passed as kwarg); `app/javascript/editor/exporter.js` (styleJson threaded in); commit `f3f453e`
