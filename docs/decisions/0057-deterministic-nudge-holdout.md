# ADR-0057: Hold out a deterministic 10% of users to measure causal lift — computed, stored, never sent

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

To know whether the nudges ([ADR-0056](0056-fixed-nudge-rules.md)) actually change behavior
(causal lift) rather than just correlating with users who were going to work anyway, some users
must receive nothing while still being tracked. wrong-tool had a holdout concept but, per the
code comment, it was never "made real".

## Decision

Hold out a **deterministic 10%** of users by hashing their id:
`Nudge.holdout?(user) = SHA256("manimator-holdout-#{user.id}") % 100 < HOLDOUT_SHARE*100`
(`HOLDOUT_SHARE = 0.1`). Held-out users go through the **exact same decision path** and have the
nudge saved with `holdout: true` and the exact text they would have received and `sent_at` set,
but **no Slack DM is sent**. The `issued` scope (`delivered OR holdout`) is what caps and
"only once" guards count, so the messaged and held-out groups get an **identical schedule** and
are directly comparable. Test-kind nudges are never held out.

## Alternatives considered

- **A random (non-deterministic) holdout** — rejected: deterministic hashing holds out the same
  tenth on every run without storing a per-user flag.
- **No holdout** (wrong-tool's unrealized version) — rejected: can't establish causation.

## Consequences

A stable, reproducible control group measurable without extra state; lift can be estimated per
nudge kind ([ADR-0059](0059-nudge-stats-causal-lift.md)). Costs ~10% of potential nudge value
permanently. **Changing `HOLDOUT_SHARE` or the hash seed string silently reshuffles the control
group**, invalidating longitudinal comparisons. The SHA256-mod-bucket hashing is
shared with onboarding through `Experiment` ([ADR-0071](0071-experiment-one-bucketing-helper.md)).

## Evidence

- `app/models/nudge.rb` (`HOLDOUT_SHARE`; `self.holdout?`; `deliver!` returns before `SlackBot.dm` when holdout; `issued` scope; header comment "the words they'd have got, but nothing is sent")
- `app/models/experiment.rb` (`Experiment.holdout?`, the hashing behind `Nudge.holdout?`)
