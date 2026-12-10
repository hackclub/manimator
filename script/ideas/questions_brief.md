# Writing question cards (no scenes yet)

manimator is a Hack Club × 3Blue1Brown program. Teenagers (13–18) make one math video with manim in an in-browser
editor. In onboarding, π (a pi creature) asks a question from real life and deals a what-if twist; the editor opens
with a scene of it. We're building a library of about 500 questions with three what-ifs each. This pass writes the
cards only. Scenes come later, from the best cards.

Read first:
- script/ideas/rubric.md: the bar. Relatable, not mathy. A card should score 28+/35, each what-if 18+/25.
- script/ideas/scenes_brief.md, the "Output" section: the card.json format. Write cards in exactly that shape.
- The 14 cards that exist: the QUESTIONS array at the bottom of app/javascript/onboarding/sketches.js, and
  script/ideas/library/*/card.json. Match their voice. Don't repeat their questions or their underlying math.

## What makes a good one

- It starts from a moment in a teenager's life they've already had: a game, a match, a lunch line, a group chat,
  a bus ride, a sleepover. Never from a math topic. If the question only makes sense once you name the math, drop it.
- Anyone gets it on one read (rubric G4): no game, sport or hobby terms someone outside it wouldn't know, in the
  question or any what-if. "pity timer", "rare drop", "meta", "offside" all fail.
- Their gut gets it wrong, or has no answer, so the bet is real.
- There's one number from their own life that goes into the scene (their class size, their commute, their phone's
  battery %, how many friends are in the group chat).
- Something moves on screen and the motion is the answer. 2D only: shapes, dots, bars, arrows, graphs, counters.
- The three what-ifs pull different ways: one flips the answer, one changes what you count, one goes somewhere odd.
  At most one only turns a number up or down.
- Plain words, π's voice, short. No "explore", "visualize", "fascinating", no em dashes, no hype.
- Say the thing, don't tease it. No slogans ("make it yours", "bring it to life"), no promised surprises ("there's a
  pattern hiding in there", "it isn't where you'd guess"), no praise for the pick ("I like that one"), no "actually",
  "truly" or "basically" for emphasis, and no "X. Not Y." punchlines. If a line could sit on any other card, cut it.

## Check the math

Every claim a card makes (the surprise, each bet's answer) must be checked with a few lines of Python (exact or a
seeded simulation) or a source you've opened. Put it in "facts": the claim, how you checked it, a source URL if
there is one. If the answer depends on the model (traffic, real physics, human behaviour), name the model in facts.
If you can't check a claim, don't write the card.

## Output

Write a JSON array of cards to the file you're given (the scenes_brief card format; leave out nothing; "slug" is
kebab-case and unique). Write in batches as you go so nothing is lost. Spread the cards across the areas you're
given, no one area over a third of your file, and don't write two cards with the same math underneath.

Reply with only: how many cards, the count per area, and the output path.
