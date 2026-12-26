<!-- sources: app/javascript/controllers/story_controller.js, app/javascript/editor/reduced_motion.js, app/javascript/onboarding/question_order.js -->
# Onboarding question picker & its FLIP (latent)

## Correction

An earlier draft of this page called this a reusable **"magnify selector"** for picking the user's puzzle. That was wrong: **no magnify/zoom selector exists, and no proper magnifying puzzle-picker has been built yet.** What exists today is the onboarding **question picker** (`questionCards` in `story_controller.js`) — a working picker whose chosen card *grows and recentres* while the others reflow into a row. It uses a hand-rolled FLIP, but it is not a zoom control and not a designed "magnify" component. If a proper magnifying selector gets built later, this page should be rewritten to describe *that*.

## What actually exists

`questionCards` deals three question cards, same size, each playing its own scene clip held on the question frame. Its behaviour, from its own header comment:

- Choosing a card **grows it and brings it to the middle**, with a "Make this my video" button, while the rest **shrink into a row** beneath it.
- "Show me 3 more" returns the cards to one size and adds three, which grow in one after another, scroll into view, and each gets a golden halo with a plink.
- Nothing dealt ever disappears.

The motion that makes the grow / shrink / reflow smooth is a **FLIP** (First-Last-Invert-Play), `flip` inside `questionCards`:

```
measure every card's rect → run the layout change → for each card, animate from
(old rect, inverted) to identity: 480ms cubic-bezier(.2,.8,.2,1). It short-circuits
on prefers-reduced-motion via `prefersReducedMotion()` from `editor/reduced_motion.js`.
```

It animates *all* cards together (the one that grew and the ones that reflowed) — not a single card "to a stage."

## Status: latent, not extract-pending

The `flip` helper is genuinely reusable-looking motion, but today it has **exactly one caller**, inside a part of the story that isn't finished. Under the [ADR-0047](/kb/decisions/0047-shared-ui-primitives) house rule — a primitive earns extraction when it has multiple adopters or a concrete planned second use — pulling `flip.js` out now would be premature: there is no second FLIP site to justify it, and the picker itself may be redesigned.

So this is recorded as a **latent** candidate, not a planned extraction:

- **If** a second "measure → relayout → animate the delta" moment appears (or the picker is rebuilt into whatever the proper version becomes), factor the FLIP into `app/javascript/editor/flip.js` then (it already uses the shared `prefersReducedMotion()` check from [motion](motion.md)).
- **Until then** it stays inline in `story_controller.js`, documented here so the next person knows the picker's grow/reflow is a FLIP and doesn't reinvent it.

> **Not the mascot.** `pi_controller.js` → the Mascot (the animated guide character) is a separate concern, unrelated to the picker or to FLIP.

Interface context: the [onboarding guide](/kb/ui/onboarding/README) (picking your question).

## Purpose

Documents the onboarding `/start` question picker (`questionCards` inside `story_controller.js`) and its inline FLIP reflow motion — letting visitors preview real baked problem scenes, expand one into focus, and deal additional prompts — while recording explicitly that no separate "magnify selector" exists yet.

## Expected User Interactions

- **Preview:** hovering/focusing a card (or centering a row on touch) plays that card's baked Manim scene; other cards hold still to avoid visual noise.
- **Select & reflow:** clicking a card runs a `480ms` FLIP animation growing it to the center with *Make this my video* while remaining cards shrink into a row below.
- **Deal more:** *Show me 3 more* equalizes card sizes, appends three new least-taken questions spread across math areas with a golden halo, and scrolls them into view without removing earlier cards.
- **Reduced motion:** uses `prefersReducedMotion()` from `editor/reduced_motion.js` to skip FLIP animation.
- **Scope boundaries:** stays inline as a latent single-caller helper rather than extracting `flip.js` prematurely; unrelated to `pi_controller.js` or homepage `deck_controller.js`.

## Decision Log

- **2026-12-26:** Keep the FLIP helper inline in `story_controller.js` until a second FLIP caller justifies extracting `editor/flip.js` ([ADR-0047](/kb/decisions/0047-shared-ui-primitives)).
- **2026-12-26:** Order dealt cards from file-authored YAML by fewest claims and area spread ([ADR-0009](/kb/decisions/0009-authored-content-in-files), [ADR-0077](/kb/decisions/0077-questions-from-files-not-idea-cards)).
- **2026-12-26:** Added standardized `Purpose`, `Expected User Interactions`, and `Decision Log` sections per the `spec` Standard Base Spec.
