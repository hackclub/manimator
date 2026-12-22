# ADR-0032: Serve the editor cross-origin-isolated for SharedArrayBuffer bake interruption

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

A new edit should abort an in-flight Python bake instantly, otherwise edits queue behind a
stale run. Pyodide can be interrupted mid-execution only via `setInterruptBuffer`, which
requires a `SharedArrayBuffer`, which browsers expose only when the page is **cross-origin
isolated**.

## Decision

`EditorsController` sets **`Cross-Origin-Opener-Policy: same-origin`** and
**`Cross-Origin-Embedder-Policy: require-corp`** on every editor response, enabling
`crossOriginIsolated` and thus `SharedArrayBuffer`. The controller allocates an `Int32Array`
over a `SharedArrayBuffer` as an interrupt flag; a new edit `Atomics.store(...,2)`s a SIGINT
that Pyodide turns into a Python `KeyboardInterrupt`. `show.html.erb` forces a full page load
(`turbo-visit-control: reload`) because the isolation headers only apply on full loads, not
Turbo visits. Without isolation, the fallback terminates and restarts the whole worker.

## Alternatives considered

- **No interruption / debounce only**, or **always terminate-and-restart** the worker on each
  edit (loses the warm Pyodide boot) — kept only as the no-isolation fallback.

## Consequences

Cross-origin isolation constrains the **whole page**: every sub-resource (the worker script,
the CDN'd Pyodide) must be CORP/CORS-compatible, which forces the blob-wrapper worker
([ADR-0033](0033-blob-wrapper-worker.md)). Turbo navigation into the editor is disabled.
Interrupt value `2 == SIGINT` is a magic constant shared between JS and Pyodide.

## Evidence

- `app/controllers/editors_controller.rb` (COOP/COEP headers + comment)
- `app/javascript/controllers/editor_controller.js` (`SharedArrayBuffer` interrupt flag; `Atomics.store`)
- `app/views/editors/show.html.erb` (`turbo-visit-control: reload`); `python_worker.js` (`setInterruptBuffer`)
