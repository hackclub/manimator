# ADR-0010: Reverse-proxy PostHog analytics through the app's own domain

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

A large share of the teenage target audience runs ad blockers that block
`posthog.com`, which would erase them from the onboarding funnel data.

## Decision

Proxy all analytics through a **first-party `/ingest/*` route** (`IngestController`)
that forwards to PostHog's asset and API hosts, preserving `X-Forwarded-For` so geo
stays correct. Implemented as a synchronous `Net::HTTP` forward inside a Puma thread,
with an explicit note that at larger scale this belongs in a proxy *in front of*
Rails.

## Alternatives considered

- **Load PostHog directly from `posthog.com`** — rejected: blocked for many users.
- **Front it with a CDN/edge proxy** — deferred: the in-app proxy is simplest and
  adequate now; the code comment flags the scaling limit.

## Consequences

Each analytics call holds a Rails request thread for the upstream round-trip —
acceptable at current size, a known bottleneck later. Keeps analytics resilient to ad
blockers. Pairs with the first-party funnel record in [ADR-0063](0063-first-party-funnel-mirror.md).

The route takes a path from anyone, signed in or not, so **the path must never choose the host**: `IngestController`
validates each path segment (rejecting traversal or URL-like paths with `404`) and opens connections only to PostHog's
configured base host.

## Evidence

- `app/controllers/ingest_controller.rb` ("ad blockers... don't make people vanish from the onboarding funnel"; "past it, this belongs in a proxy in front of Rails"); the connection itself is `Http.run` (`app/models/http.rb`)
- `config/routes.rb` (`match ingest/*path`); `config/initializers/posthog.rb` (`POSTHOG_PROXY`)
