# ADR-0073: Test the browser code by pulling pure modules out and running them on Node

- **Status:** accepted (qualifies [ADR-0024](0024-buildless-importmap.md) and [ADR-0022](0022-local-ci-pipeline.md))
- **Date:** 2026-12-22
- **Deciders:** manimator maintainers

## Context

The editor and the story are two very large Stimulus controllers, and nothing in the browser code had a test. A refactor
of either had only a person clicking around to say whether it still worked. [ADR-0024](0024-buildless-importmap.md) ruled
out a Node toolchain: no `package.json`, no `node_modules`, no build.

## Decision

We will move logic that needs neither the DOM nor a clock **out of the controllers into small modules**, and test those
with **Node's own test runner**: `node --import ./test/js/register.mjs --test 'test/js/**/*_test.mjs'`, in `bin/ci`.
`test/js/loader.mjs` resolves the importmap's bare names (`editor/frames`) to files. There is still no `package.json` and
nothing to install: these tests need Node itself and no more, and the app is still built and served without it.

A module that's extracted keeps its behaviour exactly, and its test pins that behaviour down first.

## Alternatives considered

- **Vitest or Jest with jsdom** — rejected: brings back `package.json` and `node_modules`, and jsdom has none of what
  goes wrong here (pointer capture, canvas, frame timing).
- **Rails system tests** — not adopted: the bugs in the editor's gestures don't show under a synthetic click
  ([ADR-0039](0039-pointer-capture-scrubbing.md), [ADR-0051](0051-frame-clock-easing-and-recorder.md)).

## Consequences

The arithmetic (frame striding, playback, scrubbing, menu docking, question order, the worker's replies) is now pinned
down, and each extraction makes the controllers a little smaller. Everything left in a controller is still untested, so
gestures still have to be checked with a real pointer. `bin/ci` needs a Node recent enough for `--import` and globs in
`--test` (21 or later).

## Evidence

- `config/ci.rb`; `test/js/` (`register.mjs`, `loader.mjs`, `README.md`)
- `app/javascript/editor/{frames,playback,scrub,menu_dock,python_worker_host,python_string,args_parse,code_ast,timeline_ops,clip_kind,animate_chain,parts,axis_reveal,segswitch,bake_session,reduced_motion,inspector_band,pan,style_fonts}.js`; `app/javascript/docs/code.js`; `app/javascript/onboarding/question_order.js`
- `test/js/loader.mjs` resolves both `config/importmap.rb` app pins and vendored `@codemirror/*` / `@lezer/*` packages under `vendor/javascript/`
- Commits `e16bb5d` (PR #26), `494c793`, `ab89851`, `3fa4702`, `aaf7650`, `8f1ef1c`, and Phase 3–4 extractions (`t3/despaghettify-phase-3`)
