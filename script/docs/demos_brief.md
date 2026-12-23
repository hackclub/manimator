# Writing a demo: a problem and the tools to answer it

manimator is a Hack Club × 3Blue1Brown program: teenagers (13–18) make one math video with manim in an in-browser
editor. A video starts from a question (config/demo_questions.yml). A demo turns one into what the person starts with:

1. **The problem**: a scene π made that sets up a well-defined problem with diagrams, and stops on the question.
   It never gives the answer. The person's own number is in it, so it's their problem.
2. **The tools**: 3–5 small scenes, each one thing they'll need to answer the question themselves. Built for this
   problem, not general manim lessons.

Their video is the problem, then their own scenes answering it, built from the tools.

## Read first

- The question you're given in config/demo_questions.yml, and its answer in config/proofs.yml: keep that out of the
  problem.
- config/docs.yml: the header (the `[[start:least:most]]` and `[[A|B]]` knob syntax, the recipe fields) and a few
  recipes, for the voice and size of a recipe.
- Two or three demos that are there already (config/demos/*.yml). Match their style.
- app/assets/python/manim.py, our own manim, which everything must run on. It's a subset of Manim CE (2D only, no images
  or sound): check what it has before you use something.

## Output: config/demos/<slug>.yml

```yaml
slug: pizza
question: Which is more pizza, one large or two smalls?   # what the problem ends on, in π's words
problem:
  id: pizza-problem
  title: The problem
  uses: Circle Text ...
  code: |
    large = [[18:10:22]]  # inches, the large at your pizza place
    ...
tools:
  - id: pizza-area
    title: Fill a pizza with square inches        # what you want to do, like a docs recipe
    does: One sentence on what it's for.
    uses: Square VGroup ...
    code: |
      ...
```

- Every `code` is the inside of `construct()`, exactly like a docs recipe, and runs on its own.
- **problem**: 20–40 seconds. Its first line is the person's number as a knob. Diagrams that make the problem
  concrete (shapes, labels, numbers on screen), one thing moving at a time, then the question as text, held at the
  end. A viewer should understand exactly what's being asked and want to know the answer. No answer, no hint of
  which side wins.
- **tools**: each does one job the answer needs (draw the thing at any size, measure it, compare two amounts as
  bars, count pairs, scale something up...). Each has 1–2 knobs worth dragging. Short (5–15 s), plain Python a
  14-year-old can read, short comments that say why. Together they're enough to answer the question; alone, none of
  them answers it.
- Look: black background, manim colours (BLUE, YELLOW, GREEN, RED, TEAL, WHITE), text at font_size 28–40, few words on
  screen, and nothing within 0.3 of the frame's edge (14.2 × 8, origin in the centre).
- Randomness: random.seed(something fixed), so it plays the same every time.
- Speed: it re-bakes in the browser as they drag, so no thousands of mobjects and no per-frame loops over thousands of
  points.
- It has to work at every value a knob can take, the ends included.
- Plain words on screen and in titles. No "explore", "visualize", em dashes or hype.
- Say the thing, don't tease it. No slogans ("make it yours", "bring it to life"), no promised surprises ("there's a
  pattern hiding in there", "it isn't where you'd guess"), no praise for the pick ("I like that one"), no "actually",
  "truly" or "basically" for emphasis, and no "X. Not Y." punchlines. If a line could sit on any other card, cut it.

## Check

    python3 script/docs/check_scenes.py --sheets script/docs/.cache/<slug> config/demos/<slug>.yml

It bakes every scene at every knob's start, least and most. Fix until every line says ok, then open the contact
sheets (PNG) and look: is the problem clear without sound, does it end on the question, does each tool do its job.
