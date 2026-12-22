# ADR-0026: Scope the editor's heavy JS to preload only on the editor page

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

With no bundler to code-split ([ADR-0024](0024-buildless-importmap.md)), every pinned module
could be eagerly loaded on every page via the single shared import map, forcing the
landing/onboarding/docs pages to carry CodeMirror (~500 KB+) they never use.

## Decision

Pin the editor-only modules with **`preload: "editor"`** so modulepreload links are emitted
only on pages that opt into the `editor` preload group, and pin the editor source dir with
`pin_all_from "app/javascript/editor", under: "editor", preload: "editor"`. CodeMirror, its
lezer deps, `crelt`/`style-mod`/`w3c-keyname`, and `mp4-muxer` all carry `preload: "editor"`.
The import map still makes them resolvable everywhere, but they are only preloaded/fetched
where used. Preload grouping is the buildless substitute for route-based code splitting.

## Alternatives considered

- **Eagerly load everything** in the single import map — rejected: bloats non-editor pages.
- **Dynamic `import()`** for lazy loading — not used for CodeMirror; used only for
  Pyodide/MathJax inside the worker.

## Consequences

Non-editor pages stay light, but the editor page preloads the whole CodeMirror tree up front
(heavy first editor load). The `editor` preload tag must be emitted on exactly the right
pages or the scoping silently breaks. The partitioning is manual and must be maintained as
modules are added.

## Evidence

- `config/importmap.rb` (`pin_all_from ... preload: "editor"`; every CM/lezer/mp4-muxer pin tagged `preload: "editor"`)
- `app/javascript/application.js` (imports analytics/turbo/controllers/audio — not CodeMirror); commit `0bf88dd`
