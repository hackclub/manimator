# ADR-0030: Reimplement a Manim-compatible engine in pure Python + numpy

- **Status:** evolving
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

Real Manim CE depends on cairo, ffmpeg, LaTeX, and other native libraries that cannot run
under Pyodide/WASM ([ADR-0029](0029-pyodide-in-browser-python.md)), and it rasterizes frames.
The product needs Manim's *authoring API* to work in the browser.

## Decision

Ship `app/assets/python/manim.py`: a ~150 KB **hand-written subset of the Manim CE API**
(constants, colors, Mobjects, Scene, play/wait, animations, camera, LaTeX) that does **not
rasterize**. Instead `Scene` "bakes" every frame into a flat float32 buffer of vector data
(bezier paths + text boxes) that the browser draws ([ADR-0031](0031-vector-frame-baking.md)).
`ZoomedScene`/`MovingCameraScene` are stubbed to keep names valid.

## Alternatives considered

- **Run actual Manim CE** — impossible in Pyodide (native deps, raster/ffmpeg pipeline).
  Accepting the reimplementation means only a curated subset exists and some constructs are
  stubs.

## Consequences

The engine is intentionally incomplete and diverges from real Manim where native rendering
would be needed; features are ported one by one (status **evolving**). Vector-baking makes
frames resolution-independent (reused for preview and any export height) and cheap to stream,
but all drawing/measuring (fonts, path fills) is redone in JS.

## Evidence

- `app/assets/python/manim.py` (module docstring: "pure-Python + numpy implementation... Nothing here rasterizes"; documented frame-buffer layout; stubbed `MovingCameraScene`/`ZoomedScene`)
- Commits `ba7fd95`, `891177b`, `30710e8`, `14ef782` (incrementally adding Manim features)
