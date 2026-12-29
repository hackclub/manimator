<!-- sources: app/javascript/controllers/story_controller.js, app/javascript/onboarding/question_order.js, app/controllers/onboarding_controller.rb, app/javascript/editor/parts.js, config/demo_questions.yml -->
# Your idea — code, docs, idea

The middle phase turns watching into doing. { } reveals the code behind the field and hands you a knob; √ points at the docs; then you pick the question your first video will answer, and the editor fills in around your choice.

## code

{ } slides in from the left and `reveal("code")` opens the code pane (`.story__code`). It shows the field scene line by line — the same `from manim import *` … `ArrowVectorField(flow)` you've been standing in. `light(id)` makes a line glow (`.sl--lit`) as someone talks about it.

The beat is built around **one number, `k`**. { } points at it, sweeps it slowly for `K_SWEEP` seconds with a live readout on the stage, then hands it to you on a slider:

> "See k? It's one number. Watch the field as it changes." → "Your turn. Drag it!"

The slider is `slide({ min: .2, max: 3, step: .1 })`; dragging calls `setK()`, which updates the field, the `k =` line in the code (`[data-k]`), and the stage readout together, with a soft tick each tenth. The design intent is that your first act of authorship is a single, reversible, visible edit — change one number, watch everything respond.

![{ } hands you the k slider; dragging it changes the field and the code at once](images/slider.png)

## docs

√ arrives and introduces the docs — how to draw a circle, plot a graph, write an equation, move the camera — and tells you where to find it: "In the editor I'm in the rail. Pick a recipe, change its numbers, and add it to your scene." There is no interaction here; it is a short, deliberate signpost so that √'s rail slot means something later.

## idea

`askIdea()` is where your video gets its subject. The cast steps out of the way (`choose(true)` sets `data-choosing`, fading `.story__cast` and letting the picker fill the dialogue), and `questionCards()` deals a picker over the whole editor.

Three **question cards** come up to start, all the same size, each playing its own real manim scene on a `<canvas>` — the scenes are baked once in the page's Python worker (`proofClip`, via `docs/engine`) and drawn by the editor's renderer. The questions come from `OnboardingController#questions`, which reads `config/demo_questions.yml` and each question's problem scene from `config/demos/<slug>.yml`. They are dealt so people don't all make the same video: `loadQuestions()` prefers the ones fewest others have taken (`Pledge::PER_QUESTION`), spread so four in a row come from different areas (`spread` in `onboarding/question_order.js`).

![The idea picker deals three question cards, each playing its own baked scene](images/idea-picker.png)

Interaction model:

- **Hover or focus** a card and its scene plays; the rest hold still (`moving()`), so the picker isn't a wall of motion. On touch, the row nearest the middle of the screen plays.
- **Select** a card (`select`) and it grows to the middle with a *Make this my video* button, the others shrinking into a row — a FLIP animation (`flip()`) moves every card from where it was to where it lands.
- **"Show me 3 more"** deals three additional cards that grow in one after another (`grow`), scroll into view, and each get a golden halo with a plink (`flourish`). Nothing dealt ever goes away.
- **"I have my own idea"** swaps in a text field — your video starts from the blank field scene instead of a problem scene.

Whichever you choose, π narrates what you're building ("'…', then. This scene sets the problem up and stops on the question. Your video is the answer."), the chosen scene becomes the stage sketch (`perform`), the timeline reveals (`reveal("timeline")`), and the code pane switches to that scene's source. Because a real problem scene is a lot of code, it is **folded into named parts** (`partsOf`, `editor/parts.js`) and { } says so once — "Your video is N lines of code ... so I folded it into M parts. Click one to open it" — rather than hiding anything quietly. Keeping the questions in files is [ADR-0009](/kb/decisions/0009-authored-content-in-files).

This is the beat where the email ask lands for the `idea` test arm: π has your pick in hand, so "I love '…'. Where should I send it?" reads as keeping something of yours rather than a gate.

## Purpose

The middle onboarding beats (`code`, `docs`, `idea`) bridge watching into making: { } gives visitors one safe, reversible number edit (`k`), √ signposts the docs drawer, and the question picker lets them commit to a concrete video prompt backed by real baked Manim scenes.

## Expected User Interactions

- **`code` beat:** drag the `k` slider (`0.2`–`3.0`, step `0.1`) to update the live vector field, glowing `k =` line, and stage readout simultaneously with audio ticks.
- **`docs` beat:** passive signpost introducing √; advance via click, `Space`, or `Enter`.
- **`idea` picker:** hover/focus (or scroll into view on touch) to play one card's baked scene at a time; click to expand via FLIP with *Make this my video*; click *Show me 3 more* to deal additional least-taken prompts spread across math areas; click *I have my own idea* to enter custom text and start from the blank field scene.
- **Code folding & email arm:** selecting a question reveals the timeline, folds large starter scenes into named sections, and prompts for email if in the `idea` experiment arm.
- **Scope boundaries:** deeper code/timeline editing waits until `/editor`; this picker only chooses the starting prompt.

## Decision Log

- **2026-12-26:** Load question prompts and problem scenes from repo files (`config/demo_questions.yml`, `config/demos/*.yml`) ordered by fewest claims and spread across areas ([ADR-0009](/kb/decisions/0009-authored-content-in-files), [ADR-0077](/kb/decisions/0077-questions-from-files-not-idea-cards)).
- **2026-12-26:** Fold large starter scenes into named sections on reveal so beginners are greeted by structure rather than intimidating Python ([ADR-0050](/kb/decisions/0050-section-comment-folding)).
- **2026-12-26:** Place the `idea` email-ask arm after selection through `Experiment` bucketing ([ADR-0071](/kb/decisions/0071-experiment-one-bucketing-helper)).
- **2026-12-26:** Added standardized `Purpose`, `Expected User Interactions`, and `Decision Log` sections per the `spec` Standard Base Spec.
