# ADR-0028: Build the editor on Stimulus + plain ES modules, with no SPA framework

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

The editor is a large, highly interactive single-page tool (CodeMirror, a canvas stage, a
lane timeline, a Pyodide worker). This is the kind of surface teams usually reach for React
or Vue plus a bundler.

## Decision

Server-render ERB with **Hotwired Stimulus** controllers wired via `data-action`/`data-target`,
and deliver JS unbundled through importmap ([ADR-0024](0024-buildless-importmap.md)).
`editor_controller.js` is a single large (~8,970-line, down from ~10,700 after Phase 4 and chained-`.animate` extractions) Stimulus controller that owns playback,
timeline, worker, save, and interactions; shared pure logic is factored into small ES modules
under `app/javascript/editor/` (frames, renderer, reel, segswitch, parts, sounds, style_fonts).
**State lives in plain controller instance fields and the DOM** — no virtual DOM, no reactive
store.

## Alternatives considered

- **React/Vue/Svelte + a JS bundler** and a client-side store — rejected in favor of the
  Rails-native Hotwire + importmap stack already in the app.

## Consequences

No build step; modules load as native ESM; server-rendered markup stays authoritative and
Turbo-friendly. **Cost:** one enormous controller file concentrates most complexity, and all
DOM updates are hand-written imperative code (an `el()` helper). This god-object is the top
refactoring target — see the engineering-principles note and the refactoring report.

**Testing note:** the app has Minitest integration/model/job tests with OmniAuth test-mode and
inline record creation (no fixtures), and Node tests (`test/js`) over the pure `editor/` modules,
but **zero system/browser tests** — the riskiest surface (this controller, pointer capture, the
real worker) is verified by hand, in tension with the hard-won lesson that those bugs "only
surface under a real hand."

## Evidence

- `config/importmap.rb` (`pin_all_from app/javascript/editor`, CM pins `preload: "editor"`)
- `app/javascript/controllers/editor_controller.js` (single Controller, ~8,970 lines); carved-out modules under `app/javascript/editor/`: `el.js`, `playback.js`, `scrub.js`, `menu_dock.js`, `python_worker_host.js`, `python_string.js`, `args_parse.js`, `code_ast.js`, `timeline_ops.js`, `clip_kind.js`, `animate_chain.js`, `animate_chain_inspector.js`, `axis_reveal.js`, `reduced_motion.js`, `picking.js`, `bake_session.js`, `segswitch.js`, `reel.js`, `inspector_band.js`, `pan.js`, `style_fonts.js`; `app/views/editors/show.html.erb` (`data-controller`, `data-action` wiring)
- `test/` (integration/models/jobs; no `test/system`; `test_helper.rb` OmniAuth test-mode); `test/js/README.md`; `config/ci.rb` (runs both suites)
