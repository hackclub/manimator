# ADR-0034: Render LaTeX with a custom headless MathJax build returning glyph outlines

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

Real Manim uses a LaTeX install + dvisvgm to render `MathTex`/`Tex`; none of that exists in
Pyodide ([ADR-0029](0029-pyodide-in-browser-python.md)). Equations still need to be real LaTeX
that can be Written, colored by part, and transformed like any other Mobject.

## Decision

Vendor a **custom MathJax 3.2.2 build** (`vendor/javascript/tex_paths.js`, ~1.6 MB) built to
run **without a DOM**, exposing `texToPaths(tex)`. The worker loads it alongside Pyodide and
injects it into `manim.py` via `_set_tex_renderer`; `manim.py` calls back out to JS
**synchronously** during the bake to turn a TeX string into JSON glyph outlines (or an
`{error}`), caches up to 2000 results, and builds VMobjects from the outlines. If the TeX
bundle fails to load, equations silently fall back to plain text.

## Alternatives considered

- **KaTeX** — less complete LaTeX coverage.
- **Render TeX to SVG/PNG images** — couldn't be Written/morphed as vector Mobjects.
- **Run real LaTeX** — impossible in-browser. MathJax-to-outlines keeps equations as
  transformable vector geometry consistent with the rest of the engine.

## Consequences

A ~1.6 MB bundle loads per worker; a synchronous JS↔Python callback mid-bake couples the two;
a custom build step (`script/tex/build.sh`) must be maintained; glyph outlines are cached to
bound repeated cost. Graceful degradation to plain text on load failure.

## Evidence

- `app/javascript/workers/python_worker.js` (`loadTex`; "If it fails to load, equations stay plain text")
- `vendor/javascript/tex_paths.js` header (MathJax 3.2.2, built by `script/tex/build.sh`)
- `app/assets/python/manim.py` (`_set_tex_renderer`, `_tex_shapes`, `_tex_cache` bounded 2000); commit `9b812f4`
