# ADR-0033: Spawn the Pyodide worker from a blob: URL so it inherits the page's COEP

- **Status:** accepted; its claim that the blob is enough is corrected by [ADR-0078](0078-coep-header-on-the-worker-script.md) (Safari needs the header too)
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

Under cross-origin isolation ([ADR-0032](0032-cross-origin-isolation-sab.md)), a module
Worker won't instantiate unless its script response itself carries a COEP header — and
Rails/Propshaft asset responses for the worker JS do **not**. A plain
`new Worker(assetUrl, {type:"module"})` silently fails.

## Decision

Never load the worker from its asset URL directly. Build a tiny **blob: Worker** whose body is
`import "<absolute asset URL of the worker>"`, create it as a module worker, then revoke the
blob URL. A blob: worker **inherits the embedding page's COEP policy**, sidestepping the
missing per-asset header. The worker module lives outside the import map
(`app/javascript/workers/python_worker.js`) and imports nothing by bare name; it fetches
`manim.py` and dynamically imports `tex_paths.js` by **absolute** asset URL
(`new URL(src, location.href).href`).

## Alternatives considered

- **Emit a COEP header on the worker's asset response** — would need custom
  Propshaft/Thruster middleware per asset; not done.
- **Drop cross-origin isolation** and lose SharedArrayBuffer interrupts — rejected (core UX).
- **Inline the worker source as a string** — rejected (large manim/tex payloads).

## Consequences

The blob-wrapper is **load-bearing and fragile**: it must use an absolute URL or the import
fails. It was once **duplicated across four spawn sites** (editor, style preview, docs engine,
exporter), which drifted; all four now spawn through one helper, `spawnPythonWorker`.
Because the worker is outside the import map, its dependencies are passed as absolute asset
paths, coupling it to Rails' digest-stamped paths.

## Evidence

- `app/javascript/editor/python_worker_host.js` (`spawnPythonWorker`: blob/import/`new Worker`/`revokeObjectURL` + comment)
- Its callers: `app/javascript/editor/bake_session.js` (used by `app/javascript/controllers/editor_controller.js` via `startWorker`), `app/javascript/controllers/style_controller.js`, `app/javascript/editor/exporter.js`, `app/javascript/docs/engine.js`
- `app/javascript/workers/python_worker.js` header; commit `0bf88dd`
