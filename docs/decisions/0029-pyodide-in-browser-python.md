# ADR-0029: Run Manim in the browser via Pyodide in a Web Worker, no server-side rendering

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

The editor must execute arbitrary user Python (Manim-style animation code) and show results
live as the user types. The options were server-side rendering (run Python/Manim on a backend
and stream video/frames) or running Python client-side. Real Manim is a heavy
Python + FFmpeg render.

## Decision

Boot **Pyodide (CPython compiled to WASM) once inside a dedicated Web Worker** and execute
all user scene code there; the Rails server **never** runs user Python. Pyodide is loaded from
the jsDelivr CDN pinned to a specific version, and only numpy is loaded as an extra package.
The worker is kept warm and reused across bakes.

## Alternatives considered

- **Server-side rendering with real Manim + a job queue** — rejected implicitly: no live
  interruptible bake, needs a compute backend, and running untrusted user Python server-side is
  a sandboxing liability. No evidence the server path was ever built.

## Consequences

Hard dependency on a third-party CDN at a pinned Pyodide version; a cold-start cost to boot
Pyodide + numpy per page load. Everything must fit Pyodide's pure-Python/WASM constraints — no
native Manim, no cairo/ffmpeg — which forces a reimplemented engine
([ADR-0030](0030-manim-compatible-engine.md)) and client-side export
([ADR-0035](0035-webcodecs-mp4-export.md)).

## Evidence

- `app/javascript/workers/python_worker.js` (boots Pyodide once; `PYODIDE_URL` cdn.jsdelivr.net; `loadPackage("numpy")`)
- Commit `0bf88dd` ("a Pyodide worker executes the Manim-compatible engine")
