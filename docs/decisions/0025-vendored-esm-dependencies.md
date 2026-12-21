# ADR-0025: Vendor npm dependencies as unbundled ESM into vendor/javascript

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

Going buildless ([ADR-0024](0024-buildless-importmap.md)) means no `npm install`. But
CodeMirror 6 (with lang-python, lezer, autocomplete, lint, search), `mp4-muxer`, `crelt`,
`style-mod`, `w3c-keyname`, and a DOM-less MathJax build still need to reach the browser,
and the editor imports them by bare specifier (e.g. `import { EditorView } from "codemirror"`).

## Decision

Download each package's dist ESM from jspm.io into `vendor/javascript/` as **one file per
package** (scope flattened, e.g. `@codemirror--view.js`), keeping the bare inter-package
import specifiers intact, and **pin every one in `config/importmap.rb`** with a `to:` mapping
and a pinned-version comment. The import map resolves bare specifiers at runtime; nothing is
concatenated or minified beyond what jspm shipped. Each vendored file carries a provenance
header (e.g. `// codemirror@6.0.2 downloaded from https://ga.jspm.io/npm:codemirror@6.0.2/...`).

## Alternatives considered

- **Load from a CDN/jspm at runtime** — rejected for app JS: ties editor availability to a
  third party and breaks offline/COEP guarantees. (Pyodide/MathJax CDN is still used inside
  the worker — [ADR-0029](0029-pyodide-in-browser-python.md).)
- **Re-introduce a bundler to pull from npm** — rejected with the buildless decision.

## Consequences

Upgrading a dep is manual: re-download, rename, re-pin, bump the version comment — no
lockfile, no `npm audit`, no automated transitive resolution. Version drift between the
pinned comment and the file is possible and unchecked. ~1.9 MB of third-party JS lives in
git, fetched as separate modules on the editor page.

## Evidence

- `vendor/javascript/` (20 files incl. `@codemirror--view.js` 204 KB, `tex_paths.js` 1.6 MB), provenance headers
- `config/importmap.rb` (pins with `to:` + version comments); `app/javascript/editor/code_editor.js` (bare-specifier imports); commit `0bf88dd`
