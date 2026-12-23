# JavaScript tests

Characterization tests for the app's **pure** ES modules, run with Node's built-in test
runner — no bundler, no `node_modules`, nothing shipped. This stays within the buildless
importmap rule (ADR-0024): the suite imports the same source files the browser does, and only
covers modules that don't need the importmap or the DOM.

```sh
node --import ./test/js/register.mjs --test 'test/js/**/*_test.mjs'
```

(wired into CI as the `Tests: JavaScript` step in `config/ci.rb`.) `register.mjs` installs
`loader.mjs`, a resolver hook mirroring `config/importmap.rb` so a test can `import … from
"editor/frames"` — the same bare name the browser uses — instead of a brittle relative path.

## Scope

- **Pure logic only.** `FrameStore` and the frame-header layout (frames.js), `renderPayload`
  (style_fonts.js), the worker reply protocol (python_worker_host.js), the playback clock
  (`advance()`, playback.js), the scrub position maths (scrub.js), `OutsideDock` (menu_dock.js)
  and the idea step's `spread()` (onboarding/question_order.js). These import cleanly under
  plain Node.
- **Not here:** anything touching `document`, Stimulus, a real `Worker`, pointer capture, or
  `requestAnimationFrame`. DOM/pointer interactions are verified with the in-repo `?rec=1`
  recorder replay fixtures or a real-pointer (CDP) driver — synthetic `.click()` is actively
  misleading for the pointer-capture class (ADR-0039). See `docs/refactoring-notes.md`.

## Why these first

They are the safety net the de-spaghettify sequence is built on: the worker-host extraction
and the editor playback carve-out both changed exactly this kind of pure code, which had zero
coverage before. A `FrameStore` round-trip also proves the `node --test` path works at all.
