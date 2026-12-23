# ADR-0054: Author Idea question-cards outside the app, reconcile by idempotent upsert with a soft-delete

- **Status:** superseded by [ADR-0077](0077-questions-from-files-not-idea-cards.md)
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

The question cards that seed a video (the real-life question, its math concepts, the explain
plan, three what-if modes) are rich editorial content, better authored as source files than
entered through the app. But cards change over time and get retired, and a `Scene` remembers the
idea it was started from (`belongs_to :idea`) plus which what-if mode — so a hard delete would
orphan in-progress videos.

## Decision

Cards live as **Python/JSON source under `script/ideas`** (`cards.py` gathers them from
`library/`, `candidates/` and the story's `QUESTIONS` in `app/javascript/onboarding/sketches.js`), compiled
by `python3 script/ideas/build.py` into `db/seeds/ideas.json` keeping only the fields the app
uses. `Idea.import!` loads that JSON and **reconciles the ideas table idempotently**:
`upsert_all(unique_by: :slug, ...)` inserts/updates cards, then
`where.not(slug: present).update_all(listed: false)` **soft-deletes** any card no longer in the
file. The `listed` boolean (scope `:listed`) hides retired cards from selection while the row
stays, so scenes started from it keep their idea and whatif. `Scene` validates `whatif` is one of
the idea's modes. (A files-vs-DB middle ground, distinct from [ADR-0009](0009-authored-content-in-files.md):
cards *are* DB rows so scenes can FK to them, but are authored in files.)

## Alternatives considered

- **Hard-delete removed cards** — would orphan started scenes (`dependent: :nullify` also guards
  this).
- **Author cards through an in-app CMS** — rejected for file-authored content with git history +
  soft-delete.

## Consequences

Content ships via code (rebuild JSON + run `Idea.import!`); retiring a card is safe but rows
accumulate; selection must always filter by `listed`.

## Evidence

- `app/models/idea.rb` (`import!`: `upsert_all unique_by :slug` + `update_all(listed: false)`; scope `:listed`; `has_many :scenes, dependent: :nullify`)
- `script/ideas/build.py`; `app/models/scene.rb` (`belongs_to :idea`, whatif validated); `db/schema.rb` (ideas: slug unique, jsonb concepts/explain/whatifs, listed default true)
