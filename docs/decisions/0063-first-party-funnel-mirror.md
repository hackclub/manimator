# ADR-0063: Keep a first-party, server-side onboarding funnel record alongside proxied PostHog

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

The product is aimed at teenagers, so ad blockers that drop `posthog.com` are common and
client-side analytics alone would make people vanish from the funnel. The team also wants
**resumability** (someone who leaves `/start` without signing in should return to the exact
question/answers they left — which PostHog can't provide) and **causal measurement joinable to
outcomes** (pledges).

## Decision

Maintain an **`OnboardingVisit` row per visitor** that records the whole funnel server-side —
`last_step`, `question_index`, `answers`, utm/referrer, email, and timestamps — explicitly "the
funnel in our own database, next to PostHog's". It doubles as **resumable state** (`record!` /
`progress` / `restart!` let a returning unsigned visitor pick up where they left). This is
deliberately redundant with PostHog, which is kept but **routed through the app's own `/ingest`
domain** so blockers don't drop events ([ADR-0010](0010-posthog-first-party-proxy.md)); the DB and
PostHog share the `email_arm` key ([ADR-0071](0071-experiment-one-bucketing-helper.md)) so the two datasets
line up.

## Alternatives considered

- **Rely solely on PostHog** — rejected: ad-blocker loss, and no server-side resume state.
- **A separate key-value/session store for resume state** decoupled from analytics — rejected in
  favor of one `OnboardingVisit` row carrying both.

## Consequences

Two sources of funnel truth must be kept consistent (the shared `email_arm` helps). The proxy puts
PostHog traffic on Puma threads — acceptable only at current scale and flagged to move out later.
The DB record is what makes cross-device resume and SQL-level causal joins possible.

## Evidence

- `app/models/onboarding_visit.rb` ("the funnel in our own database, next to PostHog's"; `record!`, `progress`, `restart!`)
- `app/controllers/ingest_controller.rb`; `config/initializers/posthog.rb` (`POSTHOG_PROXY`); commits `4b75d48`, `0f266e8`
