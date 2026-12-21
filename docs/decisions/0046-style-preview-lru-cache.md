# ADR-0046: Give the Style preview its own worker and coalesce bakes behind a bounded LRU cache

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

The Style tab shows a live scrubbable preview that re-bakes a scene whenever the user clicks
through styles. Baking through Pyodide is expensive; naive per-click bakes pile a backlog and
feel frozen, and flipping back to a style would needlessly re-bake.

## Decision

The Style preview runs a **second Pyodide worker**, booted **lazily** only when the tab first
opens. Bakes are **coalesced** (one in flight, latest wins). Rendered styles are kept in a
**bounded per-source LRU cache** (`this.cache = { mine, demo }`, `STYLE_CACHE_MAX=12`,
insertion-order Maps, a hit re-inserted to the end, oldest evicted). A cache hit serves frames
with no worker and plays at once; only genuinely-new styles bake. Only committed styles are
cached (live keystroke edits produce a new key each time).

## Alternatives considered

- **Reuse the single editor worker** — rejected: the preview must bake independently without
  stalling the main editor.
- **Bake on every selection with an unbounded queue / no cache** — rejected (backlog, frozen
  feel, unbounded memory).

## Consequences

Flipping back to a style is instant and clicking through doesn't pile up; memory is bounded to 12
renders per source. Two Pyodide workers can be alive (editor + style preview), doubling WASM
memory. Adds cache bookkeeping and "never repaint a stale previous-style frame" guards.

## Evidence

- `app/javascript/controllers/style_controller.js` (`STYLE_CACHE_MAX=12`; LRU Maps; `serveFromCache`/`cacheStore`; lazy worker boot)
- Commit `3aebb88` ("Cache rendered styles per source (bounded LRU)... Preview worker coalesces bakes")
