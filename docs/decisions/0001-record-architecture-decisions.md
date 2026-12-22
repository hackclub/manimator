# ADR-0001: Record architecture decisions in-repo

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

manimator is a Rails 8 app with a substantial buildless JavaScript editor and
an in-browser Python/Manim pipeline. Several consequential, non-obvious choices
shape the code — running Python in the browser, going buildless with importmap,
the timeline interaction model, the cross-origin-isolation requirement — but
their rationale lived only in commit messages, pull-request descriptions, and
contributors' heads. A new contributor (human or AI) reading the code could see
*what* was done but not *why*, and risked "fixing" a deliberate workaround.

We needed a lightweight, durable, reviewable place to record the *why* that
travels with the code and goes through normal code review.

## Decision

We will keep **Architecture Decision Records (ADRs)** in `docs/decisions/`, one
Markdown file per decision, using the lightweight [MADR](https://adr.github.io/madr/)-style
format captured in [`template.md`](template.md).

- Files are named `NNNN-kebab-case-title.md`, numbered sequentially.
- Each ADR has a status (`proposed` → `accepted`, or `superseded`/`deprecated`).
- A decision is never edited to reverse it; instead a new ADR supersedes it and
  the old one's status is updated with a link. This preserves the trail.
- [`README.md`](README.md) is the index.

## Alternatives considered

- **A project wiki / external doc tool** — rejected: drifts from the code, is not
  reviewed alongside changes, and is invisible from a checkout.
- **A single long ARCHITECTURE.md** — rejected: merges poorly, buries the history
  of *when* and *why* a choice changed, and grows into an unmaintained dump.
- **Leaving rationale in commit messages / PRs only** — rejected: not discoverable
  from the working tree, and easily lost when history is squashed or a repo moves.

## Consequences

- Any change that makes a consequential architectural or design choice should add
  or update an ADR in the same PR.
- The barrier to writing one is intentionally low (the template is short); the goal
  is capture, not ceremony.
- The first batch of ADRs (0002+) is a **backfill** of decisions already made, so
  some rationale is reconstructed from code and history rather than recorded at the
  time. Those carry a note where confidence is lower.

## Evidence

- This directory, `docs/decisions/`.
- Branch `t3/architecture-decision-log`, which introduced it.
