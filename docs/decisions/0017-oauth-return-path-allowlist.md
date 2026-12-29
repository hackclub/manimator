# ADR-0017: Guard OAuth return paths against open redirects with a same-site allowlist

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

OmniAuth passes an `origin` back to the app that controls where the user lands after
sign-in. An attacker-supplied origin could redirect off-site (an open-redirect).

## Decision

`safe_return_path` parses the origin and returns it **only if it is a path starting
with a single `/`** (rejecting `//host` protocol-relative URLs and absolute URLs),
otherwise falling back to `editor_path`/`root_path`.

## Alternatives considered

- **Trust the origin directly** — rejected: open-redirect vector.
- **Whitelist exact routes** — rejected as needlessly rigid; the path-prefix check is a
  minimal, sufficient defense.

## Consequences

Only on-site returns are honored: an absolute URL is cut down to its path on this site, so
its host is never followed, and one with no usable path silently drops to a default.

## Evidence

- `app/controllers/application_controller.rb` (`safe_return_path`: `start_with?('/') && !start_with?('//')`)
- `app/controllers/sessions_controller.rb`, `app/controllers/dev_controller.rb` (both use it)
