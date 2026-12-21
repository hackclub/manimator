# ADR-0012: Preserve pre-sign-in work via a signed visitor_id cookie, adopted on sign-in

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

Onboarding deliberately lets people pledge, start scenes, and accrue editor time
*before* they sign in ([ADR-0011](0011-hack-club-auth-oidc.md)). That anonymous work
must survive and attach to the real user once they authenticate.

## Decision

Give every visitor a **permanent signed `visitor_id` cookie** (`SecureRandom.uuid`).
Anonymous `Pledge`/`Scene`/`OnboardingVisit`/`Activity` rows are keyed by it.
`User#adopt!(visitor_id)` **reassigns** those rows to the user at sign-in (`update_all
user_id`), merging same-day activity rows, and triggers `Sticker.earn` for a session
finished before signing in.

## Alternatives considered

- **Require sign-in before any work** — rejected: onboarding's whole funnel depends on
  acting first.
- **Merge via server-side session instead of a durable cookie** — rejected: a durable
  signed cookie survives across visits before auth.

## Consequences

Every ownable table carries **both** `user_id` and `visitor_id` with partial-unique
indexes, and `adopt!` must merge carefully under locks. Losing the `visitor_id` cookie
orphans pre-sign-in work. (The per-model repetition of this dual-ownership pattern is a
noted refactoring candidate.)

## Evidence

- `app/controllers/application_controller.rb` (`visitor_id` via `cookies.permanent.signed`)
- `app/models/user.rb` (`adopt!` reassigns pledges/scenes/visits/activities)
- `app/controllers/sessions_controller.rb` (`user.adopt!(visitor_id)` then `reset_session`)
- `db/schema.rb` (nullable `user_id` + `visitor_id` with partial-unique indexes)
