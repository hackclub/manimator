# Building a question: its card and its three scenes

manimator is a Hack Club × 3Blue1Brown program. Teenagers (13–18) make one math video with manim in our in-browser
editor. In onboarding, π (a pi creature) asks them a question from real life, deals a what-if twist, and the
editor opens with a manim scene of that question and twist. The person makes that scene their own over ~3+ hours.
You're building one question: its card (the words π says) and three scenes (one per what-if).

Read first:
- script/ideas/rubric.md: the bar. Relatable, not mathy. Your card should score 28+/35, each what-if 18+/25.
- app/javascript/onboarding/sketches.js, the QUESTIONS array at the bottom: the eight shipped cards. Match their
  voice: short, plain, π talking, no textbook words, no em dashes.
- script/ideas/library/_shipped/*.py: the 24 shipped scenes (qN_mode.py). Match their style.
- app/assets/python/manim.py: the manim the editor runs. It's a subset of Manim CE: 2D only, no 3D, no images,
  no sound. MathTex/Tex are drawn as plain text with unicode, so keep formulas short or use Text. If you use
  something, check it exists there first.

## Output

Write into script/ideas/library/<slug>/ (slug given to you):

card.json:

  {"slug": "...", "title": "the question, in a teenager's words",
   "name": "what π calls the video, 2-4 words, Title Case",
   "area": "one of: games, sport, food, school, phones, money, friends, music, weather, body, home, travel, shopping",
   "number": {"var": "friends", "guess": 8, "note": "how many of you are in it",
              "range": [3, 40, 1], "ask": "I guessed {v} of you. How many are in yours?",
              "go": "That's us", "unit": "{v} people"},
   "whatifs": [
     {"mode": "redraw", "whatif": "you redraw until nobody gets themselves?",
      "mystery": "one or two sentences π leaves you with", "search": "where the rabbit hole starts",
      "bet": {"q": "π's question", "sides": ["side A", "side B"], "answer": 1},
      "next": "scene two: one concrete thing to do in the code, lower case, no period",
      "own": null}],
   "concepts": ["chance", "counting"],
   "explain": {"point": "With 23 people there are 253 pairs, so a shared birthday is more likely than not.",
               "steps": ["ask it: does anyone in your class share a birthday?",
                         "draw a line for every pair, far more than people in the room",
                         "add people one at a time and watch the chance pass half"]},
   "facts": [{"claim": "the math claim the card and scenes rest on", "how": "how you checked it", "source": "url"}]}

- number: the one number from the person's real life that π's scene uses. "ask" is π's one question after it shows
  its guess ({v} is the slider's value). var is the Python variable on the scene's first line.
- whatifs: exactly three, each finishing "What if…". They pull different ways (rubric W5): flip the answer,
  change what you count, go somewhere odd. At most one only turns a number up or down.
- own: only when a what-if needs its own slider instead of the question's: {"var", "guess", "note", "range", "ask"}.
- bet.answer: index of the side that's right. You must have checked it (see facts).
- concepts: 1–3 from this list only, the school math the video runs on: chance, counting, averages, percentages,
  ratios, speed, scaling, area and volume, exponential growth, sequences, angles, circles, pythagoras, graphs,
  parabolas, big numbers, remainders, best choice.
- explain: what the video explains, shown in the editor so the person knows what they're making. point is the one
  sentence their video gets across, with the real number in it, said the way they'd say it to a friend. steps are
  the three beats of the video before the what-if, lower case, no period: the question, the picture that shows
  it, the moment it clicks. The editor adds their what-if as the fourth.
- facts: only claims the card and its scenes make. No notes on what-ifs that were dropped.

<mode>.py, one per what-if: a complete scene the checker can run, in the shipped scenes' shape, minus the title
card and the comment lines under the class (onboarding adds those):

  from manim import *
  import math, random


  class SecretSanta(Scene):
      def construct(self):
          friends = 8  # how many of you are in it

          # ── The hat
          ...

          # ── Playing it
          ...

- The first line of construct is the number, exactly `var = guess  # note`. A what-if with `own` puts its own
  number there instead. Other numbers worth playing with go right under it, same form, then a blank line.
- Then named parts, `# ── Name` comments (the editor folds on them), in the order a newcomer would read: set up
  the things, then the math, then "Playing it" with the self.play calls. Plain Python a 14-year-old can read top to
  bottom: no classes of your own, no lambdas where a def reads better, short comments that say why.
- The scene must work for every value in range, including the extremes. Change the number and the picture and
  the result change with it.
- It shows the what-if, and ends on the answer to the bet (or right at the edge of it, if scene two is how they
  find out). 15–40 seconds. It's scene one of their video, a start that already looks good, not the finished film.
- Look: black background, manim colours (BLUE, YELLOW, GREEN, RED, TEAL, WHITE), one thing moving at a time,
  text at font_size 28–40, nothing within 0.3 of the frame edge (14.2 × 8, origin centre). Few words on screen.
- Randomness: random.seed(something fixed) so it plays the same every bake.
- Speed: it re-bakes in the browser on every keystroke, in Pyodide. Keep the checker's bake time well under a
  second here: no thousands of mobjects, no per-frame Python loops over thousands of points.

## Check your work

For each scene:

  python3 script/ideas/check_scene.py script/ideas/library/<slug>/<mode>.py --sheet /tmp/<slug>-<mode>.png

(use the scratch directory you were given instead of /tmp if you have one). It must print ok: true. Then Read the
PNG and look at it like a viewer would: is the picture clear, nothing overlapping, the answer readable at the end?
Fix and re-run until it's good. Run it at the slider's extremes too (edit the number, check, put it back).

Check every math claim with a short Python simulation or exact calculation, not from memory. If a claim depends on
a model (queues, physics), say the model in the card's facts and keep the scene to that model.

When done, reply with: the card's title, your rubric scores (question /35, each what-if /25) with one line on the
weakest, each scene's checker line, and anything you're unsure about. Don't commit.
