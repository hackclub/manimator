# ADR-0072: One `Owned` concern for rows that belong to a visitor, then a user

- **Status:** accepted (supersedes the "no concerns" half of [ADR-0066](0066-fat-model-no-service-layer.md); extends
  [ADR-0012](0012-visitor-id-adopt-on-sign-in.md))
- **Date:** 2026-12-22
- **Deciders:** manimator maintainers

## Context

Work made before signing in is kept under a `visitor_id` and handed over on sign-in
([ADR-0012](0012-visitor-id-adopt-on-sign-in.md)). Four models do this (`Pledge`, `Scene`, `Activity`,
`OnboardingVisit`), and each spelled out its own ownership rule and its own line in `User#adopt!`. The rules had drifted
apart, and a fifth model whose line in `adopt!` was forgotten would have lost people's rows without a sound.
[ADR-0066](0066-fat-model-no-service-layer.md) had said that concerns aren't used here.

## Decision

We will keep that behaviour in one concern, **`Owned`** (`app/models/concerns/owned.rb`): the association, the
"needs an owner" validation, `of(user:, visitor_id:)`, and `adopt_to!`. Including it registers the model, and
`User#adopt!` goes through `Owned.models`, so there's no list to forget. `Activity` overrides `adopt_to!` to merge a day
already worked. Check constraints back the rule in the database on `activities` and `scenes`.

Everything else in ADR-0066 stands: fat models and plain Ruby objects, no `app/services`. A concern is for an
**invariant several models share**, not for cutting one long model into pieces.

## Alternatives considered

- **A list of owned models in `User`** — rejected: it's the line people forget.
- **A polymorphic owner, or a table of owners** — rejected: a migration of every row, and a join on every query, for the
  same rule.

## Consequences

A new owned model is adopted from the moment it includes `Owned`. The registry only knows models that have loaded, so
outside production `User#adopt!` eager-loads first; code that reads `Owned.models` elsewhere has to do the same.

## Evidence

- `app/models/concerns/owned.rb`; `User#adopt!`; `Activity.adopt_to!`; `test/models/owned_test.rb`
- `db/schema.rb` (`activities_owner_present`, `scenes_owner_present`)
- Commit `e16bb5d` (PR #26)
