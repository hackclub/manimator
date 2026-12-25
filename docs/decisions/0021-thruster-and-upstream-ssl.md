# ADR-0021: Front Puma with Thruster for asset caching; assume upstream SSL termination

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

A buildless importmap app serves many individual, digest-stamped static assets
(unbundled CodeMirror modules, a 1.6 MB `tex_paths.js`, fonts, the Python engine) — see
[ADR-0024](0024-buildless-importmap.md) and [ADR-0025](0025-vendored-esm-dependencies.md).
Without a bundler-produced single file or a CDN, HTTP caching and compression of those
many assets matter. Production sits behind an SSL-terminating proxy.

## Decision

Run the production container as `./bin/thrust ./bin/rails server`, putting Basecamp's
**Thruster** proxy in front of Puma to add HTTP asset caching, compression, and
`X-Sendfile` acceleration. Assets are far-future cacheable because Propshaft
digest-stamps them. Set `config.assume_ssl = true` and `config.force_ssl = true`,
**trusting an upstream terminator** for TLS. The `thruster` gem is `require: false` (used
only via the bin wrapper).

## Alternatives considered

- **A CDN or nginx reverse proxy** for asset delivery — not configured; `config.asset_host`
  is left commented.
- **Bundling assets** so there are fewer files — rejected with the buildless decision.
- **Terminating TLS in the app** — rejected: an upstream proxy does it.

## Consequences

Thruster is the single-node asset edge — no separate nginx/CDN tier, but also no
multi-region edge caching. `force_ssl` + `assume_ssl` means the app must sit behind HTTPS
termination: over plain HTTP it won't redirect, and its `Secure` cookies won't stick. Partly
compensates for the buildless many-small-files cost.

## Evidence

- `Gemfile` (`gem "thruster", require: false`); `Dockerfile` (`CMD ["./bin/thrust", "./bin/rails", "server"]`, `EXPOSE 80`)
- `config/environments/production.rb` (`assume_ssl`, `force_ssl`, far-future asset expiry); Orchard's ingress terminates TLS ([ADR-0075](0075-deploy-on-orchard.md))
