# ADR-0077: Questions come from files; the idea cards and their gallery are gone

- **Status:** accepted (supersedes [ADR-0054](0054-idea-content-pipeline.md))
- **Date:** 2026-12-23
- **Deciders:** manimator maintainers

## Context

The onboarding story deals the questions in `config/demo_questions.yml`, each with its real problem scene in
`config/demos/`. The question cards of [ADR-0054](0054-idea-content-pipeline.md) came before that. Nothing sent an `idea`
any more, yet the model, its seeds (loaded on every boot), a pipeline of Python scripts and the cards' own scenes
were all kept up. So was `/start/ideas`, a page linked from nowhere that compared 17 generations of the idea step in
17 controllers.

## Decision

**Remove both.** A question is a file ([ADR-0009](0009-authored-content-in-files.md)): `config/demo_questions.yml` for the
list, `config/demos/<slug>.yml` for its problem and tools. A pledge keeps the question's slug. There is no `Idea`, and a
scene doesn't remember a card or a what-if.

The database goes in two steps ([ADR-0075](0075-deploy-on-orchard.md)): the code went first, with `Scene` ignoring
`idea_id` and `whatif`. **Still to do, once that's released:** a migration dropping `scenes.idea_id`, `scenes.whatif` and
the `ideas` table, and with it the `ignored_columns` line.

## Alternatives considered

- **Keep the cards for later** — rejected: they're in git, and unused code was being read, documented and fixed.
- **Keep the gallery as a record of what was tried** — rejected: what each generation taught is in the one that won.

## Consequences

About 9,000 lines of browser code and a table's worth of content are gone, and booting no longer seeds anything. A scene
made from a card before the cards went no longer shows its plan; nothing in the editor showed it.

## Evidence

- `app/controllers/onboarding_controller.rb` (`questions`, `proof_questions`); `app/models/scene.rb` (`ignored_columns`)
- `script/docs/demos_brief.md` (writing a question's demo), `script/docs/check_scenes.py` and `check_scene.py` (checking it)
- `app/javascript/onboarding/pen.js` (`Pen`, the one part of the cards' sketches the story still draws with)
- `git show 4a4412e:script/ideas/`, `git show 4a4412e:app/javascript/ideas_gen/` for what was there
