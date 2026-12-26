# ADR-0066: Fat-model / PORO structure with no service layer and empty concern dirs

- **Status:** accepted; "concerns are not used" superseded by [ADR-0072](0072-owned-concern.md)
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

Rails apps commonly grow a service-object layer (`app/services`) and shared concerns to hold
business logic. This app made the opposite structural choice, and it is worth recording so the
absence reads as deliberate.

## Decision

Keep logic in **ActiveRecord models (fat models)** and a handful of **plain-Ruby objects** that
also live under `app/models`, rather than introducing a service layer. There is **no
`app/services` directory**. The scaffold-generated `app/controllers/concerns` and
`app/models/concerns` are **empty** (only `.keep` files) — concerns are not used for extraction.
Non-persistent collaborators (`SlackBot`, `HackClubAuthBuild`, `Proof`,
`OnboardingVisit::LoopsSync`, `Nudge::Stats`) are modeled as POROs alongside the AR classes.

## Alternatives considered

- **Introduce `app/services` with service objects/interactors** for multi-step flows (onboarding,
  nudge scoring, Loops sync) and **extract shared behavior into concerns** — rejected in favor of
  Rails-omakase fat models + POROs.

## Consequences

Business logic is discoverable in the model it belongs to, with no indirection layer. But the
larger models (`Nudge`, `User`, `OnboardingVisit`, `Scene`) carry significant logic and are the
hotspots most likely to tangle — the refactoring report flags specific extractions (e.g. the
dual-ownership `adopt!` pattern, the SHA256-bucket helper, local-time logic) that would move to
POROs/concerns without abandoning this convention. Empty concern dirs signal the choice is
deliberate, not pending.

## Evidence

- No `app/services` directory; `app/controllers/concerns` contains only `.keep`; `app/models/concerns` now contains `app/models/concerns/owned.rb` ([ADR-0072](0072-owned-concern.md))
- Fat AR models (`nudge.rb` ~190 lines, `user.rb`, `scene.rb`, `onboarding_visit.rb`, `activity.rb`); POROs in `app/models` (`slack_bot.rb`, `hack_club_auth_build.rb`, `proof.rb`)
