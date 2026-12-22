<!-- sources: app/javascript/controllers/story_controller.js, app/controllers/onboarding_controller.rb -->
# The hook — drop, hello, examples

The opening three beats have one job: turn an unexplained landing page into something that feels like **play**, fast, before asking for anything. π falls out of the sky, says hi, and ∫ proves that these little symbols draw real math.

## drop

`drop()` is pure animation. π enters above the stage (`enter("pi")`), falls under gravity (`pi.falling`, an eased `y` from the top to its resting spot), hits the field with a squash-and-stretch wobble and a `sfx.fall` → `sfx.land`, and wakes the vector field with a `burst()` ripple. The field behind everything is the live `ArrowVectorField(flow)` scene — `F(x, y)` evaluates `sin(k·y), sin(k·x)` — the same scene whose code { } will show you two beats later.

When the story is *racing* to a later step (a dev `⇧←` or a chapter jump), `drop()` skips the fall entirely: π is already down, the field already awake.

![π has landed and greets you; the first click is a choice, not a continue](images/hello.png)

## hello

`meet("pi")` lights π's rail slot, then the very first line is a **choice**, on purpose — the first click should feel like playing, not reading:

> "Whoa! Hi, I'm π. Wave your cursor around. The field tickles." — *Hi π!* / *Where am I?*

Choices are rendered by `offer()` into `.story__choices` as `.story__choice` buttons; picking one plays `sfx.tick` and resolves. Moving your cursor genuinely stirs the field — `stir()` feeds pointer velocity into the simulation — so the "wave your cursor around" line is literally true.

After hello, π may ask for your **email** (`askEmail`). Where it asks is an A/B test, `OnboardingVisit::EMAIL_ARMS` (`hello` vs `idea`): some visitors are asked here, right after saying hi; others not until they've picked an idea and π has something of theirs to keep. The ask uses `emailForm()` (a validated `type="email"` input with a privacy note) and there is no skipping it — but if whoami or a prior visit already gave us your email, π stays quiet.

### Coming back

Two entry points reuse this phase. If a prior visit is handed in as `@progress`, `resumeVisit()` runs a `resumed` beat instead of `drop` — "You're back! ... is right where you left it" — rebuilding the met friends and the editor chrome, then offering to continue or start over. Both `resumed` and `drop`/`hello` belong to the same chapter on the dev bar.

## examples

∫ walks on from the right (`enter("int")`), the editor grows its first real chrome (`reveal("frame")`), and ∫ shows off *while it talks*:

> "I'm ∫! I collect scenes. Watch: circles riding on circles can draw anything. Even π."

That is a Fourier epicycle drawing. `PI_PATH` is a rough outline of the glyph π; `epicycles()` takes its discrete Fourier transform (biggest circles first), and the stage traces the outline with circles riding on circles over `EPI_LOOP` seconds. It is passed to `say()` as an `until` moment, so the line holds while the drawing plays — and a click calls its `rush()` to finish the trace at once and make π cheer (`cheer()`).

This beat is the payoff of the hook: before you have typed anything, you have seen the symbols on the rail *do* the math they stand for. It is the concrete face of ∫'s role — the examples gallery — which you'll find again in the editor's rail.

![∫ traces the π glyph with Fourier epicycles while the editor frame appears](images/examples.png)
