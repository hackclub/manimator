# ADR-0009: Keep authored content (onboarding questions, proofs, demos) in versioned files, not the DB

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

The onboarding story's question cards, their proofs, and demo scenes are authored
content that changes *with the app*, not per-user data.

## Decision

Store this content as **YAML/Python files under `config/` and `db/scenes`**
(`config/demo_questions.yml`, `config/proofs.yml`, `config/demos/*.yml`,
`db/scenes/feature_demo.py`) and load it through plain Ruby objects (`Proof`,
`DemosController`), re-reading on each request in development and memoizing in
production. Only truly dynamic, user-authored records
(scenes, styles, pledges) live in the DB. (The `Idea` question-cards were the
exception, authored in files yet compiled into DB rows
([ADR-0054](0054-idea-content-pipeline.md)), until
[ADR-0077](0077-questions-from-files-not-idea-cards.md) removed them.)

## Alternatives considered

- **Seed questions/proofs/examples into DB tables with an admin UI** — rejected: this
  content is versioned with the code, so files give git history, code review, and
  dev hot-reload for free.

## Consequences

Content changes require a deploy, not a DB edit. Production memoizes (an edit needs a
restart); development re-reads for a live loop.

## Evidence

- `app/models/proof.rb` (loads `config/demo_questions.yml`, `config/proofs.yml`; memoized only in production)
- `app/controllers/demos_controller.rb` (serves `config/demos/*.yml`)
- `config/routes.rb` comments; `app/models/scene.rb` (`FEATURE_DEMO` read & frozen, `EXAMPLES`)
