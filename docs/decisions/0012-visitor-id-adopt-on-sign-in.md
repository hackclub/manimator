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

Every ownable table carries **both** `user_id` and `visitor_id` (activities with
partial-unique indexes on each), and adopting activities must merge carefully under locks.
Losing the `visitor_id` cookie orphans pre-sign-in work. Signing out deletes it on purpose, since by then the work is the
account's and the next person on a shared computer is someone else; and a visit that belongs to an account never offers
its email to someone signed out. (The dual-ownership pattern, once
repeated per model, now lives in the `Owned` concern: a model that includes it is adopted
without an edit to `adopt!`.)

## Evidence

- `app/controllers/application_controller.rb` (`visitor_id` via `cookies.permanent.signed`)
- `app/models/user.rb` (`adopt!` runs `adopt_to!` on every model in `Owned.models`)
- `app/models/concerns/owned.rb` (ownership, `of`, `adopt_to!`); `app/models/activity.rb` (overrides `adopt_to!` to merge a day already worked)
- `app/controllers/sessions_controller.rb` (`user.adopt!(visitor_id)` then `reset_session`)
- `db/schema.rb` (nullable `user_id` + `visitor_id`; partial-unique indexes on activities; `activities_owner_present` and `scenes_owner_present` checks)
