# ADR-0058: Score nudges in two phases against a fixed reward window

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

A nudge "works" if the user reaches their daily goal shortly after it. The system must attribute
goal completions to recent nudges, and also eventually score nudges that never paid off, for both
messaged and held-out users, so Stats can compare work rates
([ADR-0059](0059-nudge-stats-causal-lift.md)).

## Decision

Score in two phases. **(1) Immediately on goal completion**: `Activity` calls
`Nudge.day_completed` → `NudgeCheerJob`, which runs `Nudge.worked!` marking every unscored
non-cheer nudge sent in the `REWARD_WINDOW` (**6 h**) before completion as `reward = 1`.
**(2) Hourly**: `NudgeScoringJob` → `Nudge.score_due` scores any nudge whose window has closed and
is still unscored as `0` (didn't work), or `OPT_OUT_PENALTY = -5` if it caused an opt-out. Cheers
use a different window (2am–2am of the next local day), scored `1` only if the next day's goal is
completed. Held-out nudges are scored identically.

## Alternatives considered

- **A single batched scoring pass** — would miss the immediate attribution and need the window
  fully closed before any credit.
- **Attributing to only the most recent nudge** rather than all within the window — rejected.

## Consequences

Credit is assigned promptly on completion and losses are swept up hourly. All nudges in the 6 h
window **share** credit for one completion, which can over-attribute when multiple precede a
completion. Opt-outs are penalized heavily (-5) to discourage arms that drive people away.

## Evidence

- `app/models/nudge.rb` (`REWARD_WINDOW`, `OPT_OUT_PENALTY`; `worked!`; `score_due`; `#window`; `score!`)
- `app/jobs/nudge_cheer_job.rb`; `config/recurring.yml` (`NudgeScoringJob` hourly at :40)
