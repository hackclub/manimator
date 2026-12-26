# ADR-0031: Bake vector frames to a float32 buffer and draw them in JS

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

Something must turn scene state into something the browser shows, for both the live preview
and the MP4 export. Pyodide↔JS data-transfer cost and per-frame rasterization cost matter.

## Decision

After every `self.play()`/`self.wait()`, Python emits a flat **`Float32Array`** of per-item
records (kind, src_line, point count, stroke/fill rgba, stroke width, string index, reveal,
font, then points) plus an `Int32Array` of per-frame lengths and a JSON meta blob. These are
transferred **zero-copy** (transferable `ArrayBuffer`s) to the main thread, where `Renderer`
draws them to a Canvas2D in Manim's coordinate system ([ADR-0038](0038-canvas2d-manim-coordinates.md)).
The same baked frames feed both the on-screen canvas and the export canvas.

## Alternatives considered

- **Rasterize to pixels/ImageData in Python** — far more data to transfer and slow under WASM.
- **Render via WebGL** — rejected; the float32-vector contract keeps the Python side tiny and
  lets one bake serve any output resolution.

## Consequences

Each `src_line` is carried per item, enabling the editor to hit-test and highlight which code
line produced a shape. Text is **not** shaped in Python (only a box + string index), so JS
measures/lays out fonts — meaning the body font can be swapped at draw time without re-baking.
A fixed 15-float header couples `manim.py` and `frames.js`/`renderer.js`: they must change
together (`manim.py` asserts the length it emits against its own `HEADER`, so a one-sided change to
the emission fails at bake).

## Evidence

- `app/assets/python/manim.py` (buffer layout; `_flush` concatenates frames, emits data/lengths/meta)
- `app/javascript/workers/python_worker.js` (copies to Float32/Int32Array, postMessage with transferables)
- `app/javascript/editor/frames.js` (FrameStore keeps chunks as views; `HEADER`, the field map `F`, `walkItems`); `app/javascript/editor/renderer.js`; `test/js/frame_header_test.mjs`
