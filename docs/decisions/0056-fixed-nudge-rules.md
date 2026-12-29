# ADR-0056: Send Slack retention nudges with fixed hand-written rules, no multi-armed bandit

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

The app sends Slack retention DMs ("nudges") to encourage pledged users to work on their videos.
The design is ported from `hackclub/wrong-tool`'s Nudge system, which used a **multi-armed
bandit** to learn which message arm to send (and a "dramatic" arm). The team had to decide
whether to carry the bandit over or hand-write deterministic rules.

## Decision

Use a **fixed priority ladder of hand-written rules, with no bandit**. `Nudge::Fixed.for` picks
the first applicable rule in a fixed order: `first_frame`, then `milestone`, then `streak_saver`,
then `comeback`. An ordinary day with no triggering condition sends **nothing** ("no message is
better than one with nothing to say"). Within an arm, the specific wording is chosen uniformly at
random from a few variants (`Nudge#variant` records which) **purely so Stats can later see which
wording works** ([ADR-0059](0059-nudge-stats-causal-lift.md)), not to drive selection. The bandit
and the "dramatic arm" were dropped.

## Alternatives considered

- **Keep wrong-tool's multi-armed bandit** (and dramatic arm) to learn arm selection online —
  rejected for a simpler, predictable, debuggable system.

## Consequences

Copy changes are code changes, reviewable. No automatic exploration/optimization of which arm to
send — improvement relies on humans reading Stats. The `variant` field still enables manual A/B
inspection without closing the loop. (See [ADR-0065](0065-port-from-sibling-repos.md) for the
port-and-trim convention this exemplifies.)

## Evidence

- `app/models/nudge.rb` ("There's no bandit: the rules are fixed..."; "wrong-tool's Nudge, without the bandit and the dramatic arm, with the holdout made real")
- `app/models/nudge/fixed.rb` (`self.for` order; `self.session`, the sit-down they booked, is tried before it in `Nudge.deliver_to`); `app/models/nudge/copy.rb` (random variant); commit `11c254b`
