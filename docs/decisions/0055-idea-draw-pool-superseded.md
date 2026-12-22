# ADR-0055: (Superseded) Idea draw-and-claim pool with a Postgres advisory lock → shared catalog

- **Status:** superseded by [ADR-0054](0054-idea-content-pipeline.md)
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

This ADR records a decision that is **no longer live**, because reading the git history in
isolation is misleading. Earlier, `Idea` was a **pool** of Common Core / Euclid / Purplemath
math-standard ideas handed out so no two people got the same one. It had draw/claim/release/hold
semantics, `holder`/`claimed_at`/`held_until` columns, a `needs` field (moved to jsonb in the
Postgres switch), a `drawable` flag, and a **transaction-level Postgres advisory lock**
(`DRAW_LOCK = 0x1dea` via `pg_advisory_xact_lock`) to serialize draws — explicitly replacing
SQLite's earlier `BEGIN IMMEDIATE`.

## Decision

Commit `b2c3a08` (2026-12-10) **deleted that whole exclusivity model** (~90 lines: draw/pick/
release/claim, the advisory lock, HOLD, class bands), dropped the lesson-ideas columns
(`drop_lesson_ideas` migration), and replaced it with the current **shared content catalog**
`Idea` ([ADR-0054](0054-idea-content-pipeline.md)). Question cards are now shared — any number of
people can start a video from the same card — so there is no contention to lock against.

## Alternatives considered

- **Keep the exclusive draw-and-claim pool** (one idea per person) with the advisory lock —
  superseded by reusable shared cards.

## Consequences

**No concurrency control is needed on ideas anymore**; the advisory-lock/draw design is dead code,
removed from the repo. Anyone reading commit `c0d1a69` ("Switch to Postgres") in isolation would
wrongly conclude the current model locks draws — it does not. The current concurrency-relevant
code in this area is instead `Scene#ship!`'s row lock ([ADR-0052](0052-ship-gate-and-seal.md)) and
`Sticker.earn`'s `create_or_find_by!`.

## Evidence

- Commit `b2c3a08` ("the Euclid and Purplemath pool goes, with its draw and claim... question cards replace it"; `drop_lesson_ideas` migration)
- `git show c0d1a69:app/models/idea.rb` (historic `pg_advisory_xact_lock(DRAW_LOCK)`, claim, needs)
- Current `app/models/idea.rb` + `db/schema.rb` (no draw/claim/advisory-lock/needs columns)
