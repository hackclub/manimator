# ADR-0060: Throttle nudges with quiet-hours and multi-tier caps in the user's local time

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

Unsolicited Slack DMs ([ADR-0056](0056-fixed-nudge-rules.md)) risk annoying users and causing
opt-outs. The system must bound frequency and avoid overnight pings, respecting each user's
timezone.

## Decision

Throttle with several **local-time** rules in `Nudge::Context#may_nudge?`/`may_cheer?`:
`QUIET_FROM = 22` / `QUIET_UNTIL = 8` (no sends 10pm–8am local), `DAILY_CAP = 1`,
`WEEKLY_CAP = 5`, `MESSAGE_GAP = 1h` minimum between any two messages, and skip if the user is
actively in the editor (5 min) or already met today's goal. Cheers are exempt from the weekly cap
("they're earned") but still obey one-a-day, quiet hours, and the gap, **deferring to morning or
+1h rather than dropping**. Caps count `issued` (holdout included,
[ADR-0057](0057-deterministic-nudge-holdout.md)) so control users keep the same cadence.

## Alternatives considered

- **A global UTC schedule**, **a single rate cap**, or **dropping messages that fall in quiet
  hours** instead of deferring — rejected to protect UX.

## Consequences

Low-spam, timezone-aware delivery. The logic is split between `Nudge::Context` (the facts) and
`Nudge::Eligibility` (the rules) and depends on the user having a timezone (no timezone → no slot,
so only a sit-down they booked, or a cheer for a day they've just finished, can reach them, with quiet hours judged in
UTC). Caps counting holdout keeps the
experiment clean. (The timezone fallback and the 2am day boundary live in `Activity`:
`zone_for`, `date_for`, `day_start`.)

## Evidence

- `app/models/nudge.rb` (`DAILY_CAP`, `WEEKLY_CAP`, `MESSAGE_GAP`, `QUIET_FROM`, `QUIET_UNTIL`)
- `app/models/nudge/context.rb` (`quiet?`, `in_slot?`, `just_messaged?`, `working_now?`); `app/models/nudge/eligibility.rb` (`may_nudge?`, `may_cheer?`, `cheer_waits_until`); `app/jobs/nudge_cheer_job.rb` (reschedules via `wait_until`)
