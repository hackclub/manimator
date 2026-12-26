# ADR-0022: Run CI through bin/ci (ActiveSupport::ContinuousIntegration), not GitHub Actions

- **Status:** evolving
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

The project needs a repeatable lint/security gate but has no hosted CI wired up (there
is no `.github/` directory).

## Decision

Use Rails 8.1's **`bin/ci` / `config/ci.rb`** pipeline: setup, RuboCop
(`rubocop-rails-omakase`), `bundler-audit`, importmap vulnerability audit, and Brakeman
static analysis (`--exit-on-warn`). A GitHub commit-status signoff step (`gh signoff`) is
scaffolded but **left commented out**.

## Alternatives considered

- **GitHub Actions / external CI** — not yet adopted (the file even scaffolds the
  `gh signoff` hook for it).

## Consequences

No automated CI runs on push/PR until the signoff step and a GitHub workflow are enabled;
the toolchain only gates when someone runs `bin/ci` locally. `config/ci.rb` originally did not
run any tests; it now runs `bin/rails test`, the Node-run `test/js` suite (see [ADR-0073](0073-node-tests-for-pure-modules.md)),
and the diff-gated `bin/transition-audit check --changed --boot-server --fail-on=high` step
(see [ADR-0085](0085-transition-integrity-audit.md); skipped when `SKIP_TRANSITION_AUDIT=1` in
environments without Chromium).
Status is **evolving** because enabling hosted CI is an obvious next step.

## Evidence

- `config/ci.rb` (`bin/rails test`, `node --test` over `test/js`, `bin/transition-audit` gated by `SKIP_TRANSITION_AUDIT=1`, rubocop, bundler-audit, importmap audit, brakeman; commented `gh signoff`)
- `bin/ci`; absence of `.github/workflows`; `Gemfile` (brakeman, bundler-audit, rubocop-rails-omakase)
