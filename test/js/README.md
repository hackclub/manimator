# JavaScript tests

Characterization tests for the app's **pure** ES modules, run with Node's built-in test
runner — no bundler, no `node_modules`, nothing shipped. This stays within the buildless
importmap rule (ADR-0024): the suite imports the same source files the browser does (with
`loader.mjs` resolving `config/importmap.rb` pins and vendored `@codemirror/*` / `@lezer/*`
packages), covering modules that don't require a live browser DOM.

```sh
node --import ./test/js/register.mjs --test 'test/js/**/*_test.mjs'
```

(wired into CI as the `Tests: JavaScript` step in `config/ci.rb`.) `register.mjs` installs
`loader.mjs`, a resolver hook mirroring `config/importmap.rb` so a test can `import … from
"editor/frames"` — the same bare name the browser uses — instead of a brittle relative path.

## Scope

- **Pure / dependency-injected logic only.** `FrameStore` and the frame-header layout (`frames.js`),
  `renderPayload` / font loading (`style_fonts.js`), the worker reply protocol (`python_worker_host.js`),
  the bake/seek/interrupt session manager (`bake_session.js`), the playback clock (`advance()`,
  `playback.js`), the scrub position maths (`scrub.js`), `OutsideDock` (`menu_dock.js`), `InspectorBand`
  and `Pan` (`inspector_band.js`, `pan.js`), `AxisReveal` (`axis_reveal.js`), `segswitch` (`segswitch.js`),
  Python string parsing (`python_string.js`), argument parsing/formatting (`args_parse.js`),
  CodeMirror AST & undo-selection inversion (`code_ast.js`), timeline clip/catalog/optimistic-play ops
  (`timeline_ops.js`), semantic clip classification & Python parity (`clip_kind.js`), chained `.animate`
  parsing and minimal edit planning (`animate_chain.js`), part headings (`parts.js`), docs snippet parsing
  (`docs/code.js`), and the idea step's `spread()` (`onboarding/question_order.js`).
- **Importmap-aware loader.** `loader.mjs` resolves both `config/importmap.rb` app pins and vendored
  `@codemirror/*` / `@lezer/*` packages under `vendor/javascript/`.
- **Not here:** real browser pointer-capture, canvas rendering, real `Worker` / Pyodide, or
  `requestAnimationFrame` timing. For those, run the headless Chromium real-pointer smoke suite:
  `node script/verify_editor_browser.mjs [http://127.0.0.1:3027]` (ADR-0039). See `docs/refactoring-notes.md`.

## Why these first

They are the safety net the de-spaghettify sequence is built on: the worker-host extraction
and the editor playback carve-out both changed exactly this kind of pure code, which had zero
coverage before. A `FrameStore` round-trip also proves the `node --test` path works at all.
