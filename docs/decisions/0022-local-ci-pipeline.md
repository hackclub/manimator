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
the security toolchain only gates when someone runs `bin/ci` locally. Notably, `config/ci.rb`
does **not run the test suite** (`bin/rails test`), so the tests
([ADR-0028-adjacent](0028-editor-on-stimulus.md); see testing in the index) are not a gate.
Status is **evolving** because enabling hosted CI is an obvious next step.

## Evidence

- `config/ci.rb` (rubocop, bundler-audit, importmap audit, brakeman; commented `gh signoff`; no `bin/rails test`)
- `bin/ci`; absence of `.github/workflows`; `Gemfile` (brakeman, bundler-audit, rubocop-rails-omakase)
