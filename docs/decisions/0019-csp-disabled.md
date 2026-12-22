# ADR-0019: Ship with Content-Security-Policy deliberately disabled (accepted risk)

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

A CSP is the standard Rails hardening layer, and Rails ships a commented-out template.
But the editor runs inline scripts/styles and a blob-spawned, cross-origin-isolated
Pyodide worker ([ADR-0032](0032-cross-origin-isolation-sab.md),
[ADR-0033](0033-blob-wrapper-worker.md)) that would need nonce plumbing and relaxed
directives to coexist with a policy.

## Decision

Ship with **no Content-Security-Policy header at all**:
`config/initializers/content_security_policy.rb` is left exactly as the Rails scaffold
generated it (every policy line commented out). This is a standalone **accepted-risk**
security choice — notable because the team otherwise invests in security static analysis
(Brakeman, bundler-audit, importmap audit all wired into CI; see
[ADR-0022](0022-local-ci-pipeline.md)).

## Alternatives considered

- **Enable the scaffold policy** (`default_src :self`, `object_src :none`, a nonce
  generator for importmap/inline) — deferred: making CSP coexist with the blob worker and
  inline content costs more than it buys at this app's single-tenant onboarding stage.

## Consequences

No defense-in-depth against injected inline scripts; any stored-XSS vector is unmitigated
by CSP. Recorded as a deliberate deferral, not an oversight, so it can be revisited.

## Evidence

- `config/initializers/content_security_policy.rb` (entire policy block commented; untouched default)
- `config/ci.rb` (Brakeman `--exit-on-warn`, bundler-audit, importmap audit — active elsewhere)
