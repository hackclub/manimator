# ADR-0014: Derive the OAuth redirect_uri from the request's own host at runtime

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

Sign-in is exercised across production, bare localhost, a locally-run Hack Club Auth,
and ngrok tunnels. A fixed callback URL would break the OAuth state/session when the
callback lands on a different host than the one the flow started on.

## Decision

An OmniAuth `setup` lambda rewrites `client_options.redirect_uri` to
`#{Rack::Request.new(env).base_url}/auth/hackclub/callback` **per request**, so the
callback returns to whichever host initiated sign-in and reuses that host's
session/OAuth state. A credentials/env `redirect_uri` still overrides it when set.

## Alternatives considered

- **A single configured `APP_URL` / `redirect_uri`** — rejected: it forced `APP_URL` to
  be correct in every environment and broke tunnels and multi-host dev.

## Consequences

The HCA app must allowlist multiple redirect URIs. A misconfigured proxy that rewrites
`Host` could redirect the callback wrongly.

## Evidence

- `config/initializers/hack_club_auth.rb` (`setup` lambda: `redirect_uri = base_url + '/auth/hackclub/callback'`)
- Commit `ac71179` ("Sign-in comes back to the host it started on, not localhost")
