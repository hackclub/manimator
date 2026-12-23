# ADR-0065: Port-and-trim infrastructure from named sibling Hack Club repos as the source of truth

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

manimator is one of several related Hack Club apps (`wrong-tool`, `stardance`, `auth`). Rather than
invent infrastructure or document patterns in isolation, the codebase treats those sibling repos as
the canonical reference implementation.

## Decision

Establish a **meta-convention**: when adding infrastructure or a cross-cutting feature, **port the
known-good implementation from a named sibling repo and trim it** to what manimator needs,
recording the provenance in a header comment ("as wrong-tool does", "as hackclub/stardance does
it", "cut down to what manimator uses", "without the bandit and the dramatic arm"). The sibling
repo, not local docs, is the source of truth for why the code is shaped as it is. This spans auth,
deploy, analytics, email/Loops sync, nudges, streaks, and the User model.

## Alternatives considered

- **Extract shared code into a common gem/engine** — rejected: a shared-dependency release cycle
  across Hack Club apps.
- **Build each piece bespoke** — rejected: copy-and-trim reuses proven code and keeps each app
  self-contained, at the cost of divergence over time.

## Consequences

Readers must consult the sibling repo to fully understand a component's rationale and omitted
features; constraints like "Airtable is the only sanctioned path to Loops" are carried as comments
rather than enforced. **Upstream fixes in siblings don't propagate automatically.** This ADR log is
partly a response to that: it writes down the *why* that previously lived only in a sibling repo.

## Evidence

- `config/initializers/hack_club_auth.rb`, `posthog.rb`, `airtable.rb` (provenance headers)
- `app/models/user.rb`, `nudge.rb`, `slack_bot.rb`, `onboarding_visit/loops_sync.rb` (ported-and-trimmed comments)
- Commits `1b2d250` ("as wrong-tool does"), `c06cfcc` ("Deploy as a Docker image, as wrong-tool does"); ~15 provenance references across a dozen or so files (also cites `hackclub/auth`)
