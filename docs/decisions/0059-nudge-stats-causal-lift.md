# ADR-0059: Read causal lift by comparing messaged vs holdout work rates

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

Given the holdout ([ADR-0057](0057-deterministic-nudge-holdout.md)), the team needs a way to read
out whether each nudge kind (and each wording variant) actually moves the needle.

## Decision

`Nudge::Stats` groups scored nudges by `(kind, holdout)` and computes
`work_rate = worked / scored` for the **messaged** group vs the **held-out** group. If the two
rates are about equal, the message isn't causing the return. The rates, and totals across kinds,
are rendered as a plain-text table via `bin/rails nudges:stats`; per-variant breakdowns (`variants`,
messaged only) and mute/failed-DM counts are there to call from the console. The honest read is
baked into comments (e.g. cheers: 60% returned after one vs 68% without).

## Alternatives considered

- **Measure only absolute engagement of messaged users** (no control) — can't establish causation.
- **Wire results into an automated optimizer** — rejected; the team chose a human-read causal
  table (consistent with [ADR-0056](0056-fixed-nudge-rules.md)'s no-bandit stance).

## Consequences

Honest causal measurement, surfaced manually through a rake task
([ADR-0023](0023-rake-tasks-as-admin.md)). No statistical-significance testing in code; the reader
eyeballs rates. Variant-level comparison is messaged-only (no per-variant control).

## Evidence

- `app/models/nudge/stats.rb` ("the people who were messaged against the people held out... If the two work rates are about the same, the message isn't what's bringing people back"; `by_kind` groups by `:kind, :holdout`)
- `app/models/nudge/cheer.rb` (observed rates in comments); rake task `nudges:stats`
