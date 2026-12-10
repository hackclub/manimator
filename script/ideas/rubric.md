# Scoring questions and what-ifs

The bar for the idea step's library (app/javascript/onboarding/sketches.js): about 500 questions, three what-ifs each.
The eight questions shipped there are the reference. Each line below comes from what was said about earlier
generations of the idea step, and the anchors use real cards so scorers agree.

A card is scored in three passes: gates (pass or fail), then the question out of 5 on six counts, then each what-if
out of 5 on five counts. Anything that fails a gate is out, however well it scores.

## Gates

**G1. One unfamiliar thing.** Manim is the newcomer's only unknown. A 13-year-old gets the question on one read,
with no lookup, and the math is school math or none at all.
- Pass: "Is one large pizza more than two smalls?"
- Fail: "Hippocrates' moons", "The bridge of asses" (the old Euclid pool: "I don't really get the idea").

**G2. True, and the answer can be found.** The claim holds up, and the answer can be worked out or simulated in
the scene itself. It can't hang on a number nobody can check or a myth that's wrong ("best angle is always 45°").

**G3. Buildable.** 2D only, in our renderer: shapes, text, simple MathTex, axes, graphs, counters, transforms,
updaters. No 3D, images, sound or real data files. A beginner can make a first version in about 3 hours.

**G4. Anyone gets it.** Most teenagers understand the question and every what-if on one read, and want to tap it.
No words only one group knows: game terms, sport rules, slang from one hobby. If a word needs explaining to someone
who doesn't play, it fails, even when the question is about that hobby.
- Pass: "Does anyone in my class share a birthday?", "What if you need two of them?"
- Fail: "Why haven't I got the rare drop yet?" (gamers only), "What if the game has a pity timer?" (the user:
  "what's a pity timer?")

## The question (1–5 each)

**Q1. From their life.** A teenager has wondered this, or would the moment they hear it: games, sport, food,
school, friends, phones, money, weather. ("relate to real life/their problems")
- 5: "Why is a Minecraft circle a lie?" (the user: "amazing")
- 3: "How far can a stack of books lean off a table?" (they've seen it, never wondered)
- 1: "Triangle laid on triangle"

**Q2. Your gut gets it wrong.** Intuition gives the wrong answer, or no answer, so there's something to bet on and
people want to know.
- 5: "Does anyone in my class share a birthday?" (it's far fewer than people think)
- 3: "What's the best angle to shoot a basketball?" (people guess, but the answer doesn't shock)
- 1: anything where the answer is in the question ("Do bigger circles have bigger area?")

**Q3. Your own number.** There's one number from the person's life (their class size, their height, their
pizza place's large) that goes into π's code and changes what the scene shows. Dragging that number was every
persona's favourite moment, and it's how the idea becomes theirs.
- 5: "I guessed 25 people. How many is it really, for you?" (everyone knows their class size)
- 3: a number, but a made-up one nobody has a real value for ("I drew it with a number I made up": "...what?")
- 1: nothing to change

**Q4. The motion explains it.** Something moves, fills, counts up or piles up, and watching it is the answer.
A still picture would do the job worse.
- 5: the birthday lines appearing one person at a time as the chance climbs
- 1: a labelled diagram that only fades in

**Q5. A sketch π can play.** π's ~8-second looping clip in sketches.js says the question without words, on the
story's stage, with one moving thing. If you can't picture the clip, it scores low.

**Q6. Said like a teenager.** The title is a question they'd type or say, about 10 words or fewer, no textbook
words. No rule-speak, no "explore" or "visualize", nothing that "feels like an assignment".
- 5: "I lost five in a row. Am I bad or unlucky?"
- 1: "Investigating streaks in Bernoulli trials"

## Each what-if (1–5 each)

A what-if finishes "What if…", leaves a mystery, a search phrase, a two-sided bet and scene two.

**W1. It changes the answer.** Changing this moves the result, sometimes in the opposite direction, not just the
look. "What if you need two of them?" (worse than double) beats "What if the drop is blue?".

**W2. A real bet.** Both sides sound right to a teenager, and the scene settles it. A bet everyone wins on gut
("Does it get bigger?") scores 1.

**W3. Scene two is one concrete move.** It names one thing to do in the code: "double blocks_wide and count the
ring again", "turn gravity down to a sixth". Not "research X" and not a list of tasks.

**W4. Rabbit hole.** The search phrase leads somewhere real (a Wikipedia page, a Numberphile or 3Blue1Brown video,
a known paradox) and leaves something for them to dig into.

**W5. Unlike its siblings.** The three what-ifs pull different ways: one changes the number, one changes what
you count, one goes somewhere odd (the Moon, a whole deck of cards). Three variations of "make it bigger"
score 1.

## The whole library

Scored once over the 500, not per card:
- **Relatable, not mathy.** Every question starts from something in their life, never from a math topic. If the
  question only makes sense once you name the math, it's the wrong way round.
- **Something for everyone.** Spread over many corners of life (games, sport, food, school, phones, money,
  friends, music, weather, the body), so no one interest takes over: gamers shouldn't get only game questions,
  and someone who doesn't game shouldn't see a wall of them.
- **No near-twins.** Two questions with the same answer underneath ("birthday" and "same locker combo") count as
  one; keep the better.

## Score and cut

- Question score = 2 × Q1 + Q2 + Q3 + Q4 + Q5 + Q6 (out of 35). Q1 counts twice: relatable beats mathy, and without
  it a well-animated textbook idea scores close to a real-life one. Each what-if = W1 + … + W5 (out of 25).
- Keep a question at 28+ with all three what-ifs at 18+. Rewrite a what-if that scores below 18, don't drop the
  question for it.
- Calibration (2026-11-25): the eight shipped questions land 28–34, the old Euclid / Purplemath pool 10–19. Run it
  again whenever the anchors change.

## Rules for whoever writes them

What the first six new questions showed:
- Start from a ritual or a moment they already have (Secret Santa, shuffling a deck, toast falling, unlocking a
  phone, picking a checkout line), never from a math topic.
- The best what-ifs flip the answer or change what you count: 8 perfect shuffles put the deck back in order; fewer
  smudges make a PIN harder to guess. A what-if that only turns the number up or down ("10 lanes instead of 3") is
  the weak kind; one per question at most.
- If the answer depends on how you model it (queues, real physics), say the model in the card and check the claim
  against a source before it ships.

Scorers write one JSON object per card:

  {"title": "...", "gates": {"G1": true, "G2": true, "G3": true},
   "q": {"Q1": 5, "Q2": 4, "Q3": 5, "Q4": 4, "Q5": 4, "Q6": 5},
   "w": [{"W1": 5, "W2": 4, "W3": 5, "W4": 4, "W5": 5}, …],
   "why": "one sentence on the weakest count"}
