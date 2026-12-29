# ADR-0071: Sort people into experiments with one namespaced hash, `Experiment`

- **Status:** accepted (supersedes [ADR-0062](0062-hash-bucketed-ab-arms.md))
- **Date:** 2026-12-22
- **Deciders:** manimator maintainers

## Context

[ADR-0062](0062-hash-bucketed-ab-arms.md) chose hashed, stored A/B arms with a holdout. In practice the hash was
written out by hand in each place that needed one: the onboarding email arm, the nudge holdout and the avatar colour.
Two of the copies hashed the bare id, so any second experiment on the same `visitor_id` would have split people exactly
as the first did, and the two readouts could not have been told apart. The follow-up holdout wasn't a hash at all but
`rand < 0.1`, which can't be reproduced or audited afterwards.

## Decision

We will sort people only through **`Experiment`** (`app/models/experiment.rb`):

- `Experiment.bucket(name, id, into:)` picks one of a list, `Experiment.holdout?(name, id, share:)` says whether
  someone is held out.
- Both hash `"#{name}-#{id}"`. The name keeps two experiments on the same id independent of each other.
- Never `rand`. Never change the name, the share or the hashing of an experiment that's running.

The rest of ADR-0062 stands: arms are still stored on the row once decided, a tenth are still held out and never
emailed, and the arm is still registered on every PostHog event.

## Alternatives considered

- **Keep each call site's own formula, and fix only the `rand`** — rejected: the copies had already drifted, and the
  next one would start from whichever was nearest.
- **Give the existing experiments names that reproduce their old split** — not possible for the email arm, which hashed
  no name at all; a special case for it would have kept the un-namespaced form alive.

## Consequences

New experiments get independence and reproducibility without thinking about it. The change itself moved some people:

- **Nudge holdout:** nobody moved. Its string was already `manimator-holdout-<id>`.
- **Onboarding email arm:** visitors who already had an arm keep it, since it's stored. New visitors split by the new
  hash. It's an even split either way, so `bin/rails onboarding:email_ab` can still be read across the date.
- **Follow-up holdout:** arms already given are stored and stand; from here on they can be recomputed.
- **Avatar colours:** these aren't stored, so most people's colour changed once.

## Evidence

- `app/models/experiment.rb`; `test/models/experiment_test.rb`
- Callers: `Nudge.holdout?`, `OnboardingVisit.email_arm_for`, `OnboardingVisit#follow_up!`, `User#avatar_color`
- Commit `e16bb5d` (PR #26)
