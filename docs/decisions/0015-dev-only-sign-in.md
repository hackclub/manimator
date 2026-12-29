# ADR-0015: Provide development-only sign-in routes that bypass Hack Club Auth

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

Hack Club Auth requires the app to be registered and reachable, which is friction when
iterating on the editor and onboarding story locally. A full HCA round-trip is not
always available in dev, and the pledge sign-in otherwise fails with "identifier
required" before leaving the app.

## Decision

In `Rails.env.development?` **only**, expose `GET /dev/sign_in(/:id)` (sign in as a
given or synthesized `dev!local` user) and `POST /dev/auth` (onboarding's sign-in
stand-in that mints a verified, `ysws_eligible` dev user). `DevController` hard-returns
404 unless development. The onboarding form posts to `dev_auth_path` instead of
`/auth/hackclub` when `config.x.dev_auth` is set. With `HACK_CLUB_AUTH_URL` set, the
real sign-in is used.

## Alternatives considered

- **Always run a local Hack Club Auth instance** (still supported via `HACK_CLUB_AUTH_URL`)
  — the higher-fidelity path, kept available but not required for everyday work.
- **Mock OmniAuth in test only** — rejected: that wouldn't let you click through
  onboarding in a running dev app.

## Consequences

`/dev/auth`'s user is granted `verification_status: verified` and `ysws_eligible: true`
unconditionally — safe only because the routes 404 outside development.
`DevController#approve` also stands in for a not-yet-built review flow (see
[ADR-0053](0053-stubbed-video-approval.md)). To view the editor locally: `GET /dev/sign_in`.

## Evidence

- `config/routes.rb` (dev routes guarded by `Rails.env.development?`)
- `app/controllers/dev_controller.rb` (`head :not_found unless development`); `config/initializers/hack_club_auth.rb` (`config.x.dev_auth`)
- Commit `e5a5fe5`
