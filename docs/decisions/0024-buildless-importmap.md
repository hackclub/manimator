# ADR-0024: Ship JavaScript buildless via import maps, abandoning the Vite prototype

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

The live editor began as a Vite-built SPA prototype. Porting it into the Rails 8 app
forced a choice: keep a Node/Vite build (`package.json`, `node_modules`, a bundle step) or
adopt Rails 8's omakase buildless stack (`importmap-rails`).

## Decision

Use **`importmap-rails`** (ESM import maps resolved in the browser) with **no Node
toolchain at all**. There is no `package.json`, lockfile, or `node_modules` anywhere. JS is
authored as plain ES modules under `app/javascript/**` and pinned in `config/importmap.rb`.
The Vite prototype became "an editor Stimulus controller plus plain modules under
`app/javascript/editor`" and was archived locally and gitignored. Production asset build is
just `./bin/rails assets:precompile` — no npm/node stage in the Dockerfile.

## Alternatives considered

- **Keep the Vite/Node bundler** from the prototype — explicitly replaced.
- **`jsbundling-rails`/esbuild or `cssbundling-rails`** — not in the Gemfile; the Rails 8
  default omakase buildless path was taken.

## Consequences

No tree-shaking, build-time minification, or code-splitting; every module is a separate HTTP
request (HTTP/2 multiplexing + Thruster caching are relied on — [ADR-0021](0021-thruster-and-upstream-ssl.md)).
Editor JS must be hand-partitioned for load performance ([ADR-0026](0026-editor-preload-scoping.md)).
npm packages can't be installed transparently — each is vendored ([ADR-0025](0025-vendored-esm-dependencies.md)).
With no bundler to stitch many small modules, editor code concentrated into one very large
Stimulus controller ([ADR-0028](0028-editor-on-stimulus.md)).

Node never builds, serves or deploys the app. Developers do need it for a few things: the tests of the pure modules,
with nothing to install ([ADR-0073](0073-node-tests-for-pure-modules.md)); regenerating the idea seeds (`script/ideas`
reads `sketches.js` with it); and `script/tex`, where rebuilding the vendored MathJax also takes npm and esbuild. `pin_all_from` preloads what it pins unless told `preload: false`.

## Evidence

- Commits `0bf88dd` ("The Vite prototype becomes an editor Stimulus controller plus plain modules"), `d4fb43c`
- `Gemfile` (propshaft, importmap-rails, turbo-rails, stimulus-rails; no jsbundling/cssbundling)
- Absence of `package.json`/lockfile/`node_modules`; `Dockerfile` (`assets:precompile`, no Node stage); `config/importmap.rb`
