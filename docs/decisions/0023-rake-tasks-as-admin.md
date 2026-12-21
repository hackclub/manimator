# ADR-0023: Run operations through rake tasks and dev-only routes, with no admin UI

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

The app has consequential back-office work: posting physical pi stickers to people who
earn them, fulfilling prizes, and approving shipped videos. There is no admin controller,
namespace, or authenticated staff UI anywhere — only user-facing controllers and a
development-only `DevController`.

## Decision

The operational/admin surface is a set of **rake tasks** (`lib/tasks/stickers.rake`,
`nudges.rake`, `onboarding.rake`) plus plain model scopes, run by a human operator.
Sticker fulfillment is intentionally **manual and offline**: `bin/rails stickers:due`
prints earned-but-unsent stickers whose owner has an address as a tab-separated sheet to
paste into whatever posts them, warns about those still waiting on an address, and
`bin/rails "stickers:sent[3 4 9]"` marks them posted by id. Nudge and onboarding A/B
analysis are read-only rake reports (`nudges:stats`, `onboarding:email_ab`). There is no
dashboard — the rake task *is* the interface.

## Alternatives considered

- **Build an authenticated admin UI / fulfillment queue** — rejected for now: a human
  operator pasting a TSV into a spreadsheet is enough at this scale, with no admin surface
  to build or secure.

## Consequences

Zero admin-UI surface to build or secure, but fulfillment depends on a person running CLI
tasks on production and tracking sent-state by hand. Address gating lives in the task's
select/reject split. Relates to the stubbed review flow in
[ADR-0053](0053-stubbed-video-approval.md).

## Evidence

- `lib/tasks/stickers.rake` (TSV from `Sticker.due`, `stickers:sent` marks by id)
- `app/models/sticker.rb` ("Whoever posts them works from `Sticker.due`"); `lib/tasks/nudges.rake`, `onboarding.rake`
- `app/controllers/` (no admin controller)
