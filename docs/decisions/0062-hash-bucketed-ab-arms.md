# ADR-0062: Assign A/B arms by deterministic hash with baked-in holdouts for causal measurement

- **Status:** superseded by [ADR-0071](0071-experiment-one-bucketing-helper.md) (the hashing; storing the arm and the holdout stand)
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

The team runs real onboarding experiments (where π asks for an email; whether a follow-up email
brings people back) and wants to measure **lift causally**, not just observe correlations. Every
visitor must land in a stable group (same variant across page loads and devices), and the DB must
hold the assignment so analysis can join against pledges/returns.

## Decision

Assign experiment arms by **hashing a stable key modulo the arm count, then persisting it on the
row**. `OnboardingVisit.email_arm_for` computes
`EMAIL_ARMS[SHA256(visitor_id).first(8).to_i(16) % size]` and writes it once per visit (never
recomputed) — a uniform, dependency-free split keyed to `visitor_id`
([ADR-0012](0012-visitor-id-adopt-on-sign-in.md)). The follow-up experiment adds a **randomized
holdout**: `follow_up!` buckets visits into `sent`/`holdout`/`duplicate` with
`holdout = rand < FOLLOWUP_HOLDOUT` (0.1); the holdout group is **never emailed** so lift is
measurable. The arm is registered on every PostHog event so the first-party DB and the analytics
tool share one experiment key.

## Alternatives considered

- **A third-party feature-flag/experiment service** (PostHog itself offers this, and is wired in)
  — rejected in favor of owning the assignment in the DB (plain-SQL/rake analysis, survives cookie
  loss).
- **No holdout** (observational only) — can't establish causation.

## Consequences

Analysis runs with plain SQL/rake against Postgres and arms survive device changes, but the split
ratio is fixed in code constants (changing `EMAIL_ARMS` re-buckets everyone), and the holdout
permanently sacrifices 10% of reachable users' conversions. The **same SHA256-mod-bucket idiom
also lives in `Nudge.holdout?`** ([ADR-0057](0057-deterministic-nudge-holdout.md)) — a
shared-helper candidate (see the refactoring report).

## Evidence

- `app/models/onboarding_visit.rb` (`EMAIL_ARMS`; `email_arm_for` SHA256 mod; arm written once; `FOLLOWUP_HOLDOUT`, `FOLLOWUP_ARMS`; `follow_up!(holdout: rand < ...)` with_lock)
- `app/javascript/controllers/story_controller.js` (`posthog.register({ email_arm })`); `lib/tasks/onboarding.rake` (`email_ab`); commits `4cc95b2`, `16ae656`
