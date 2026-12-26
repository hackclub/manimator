<!-- sources: app/javascript/controllers/story_controller.js, app/controllers/onboarding_controller.rb -->
# The hook — drop, hello, examples

The opening three beats have one job: turn an unexplained landing page into something that feels like **play**, fast, before asking for anything. π falls out of the sky, says hi, and ∫ proves that these little symbols draw real math.

## drop

`drop()` is pure animation. π enters above the stage (`enter("pi")`), falls under gravity (`pi.falling`, an eased `y` from the top to its resting spot), hits the field with a squash-and-stretch wobble and a `sfx.fall` → `sfx.land`, and wakes the vector field with a `burst()` ripple. The field behind everything is the live `ArrowVectorField(flow)` scene — `F(x, y)` evaluates `sin(k·y), sin(k·x)` — the same scene whose code { } will show you three beats later.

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

This beat is the payoff of the hook: before you have typed anything, you have seen the symbols on the rail *do* the math they stand for. It is the concrete face of ∫'s role, the examples gallery (which the editor's rail hides for now).

![∫ traces the π glyph with Fourier epicycles while the editor frame appears](images/examples.png)

## Purpose

The opening beats (`drop`, `hello`, `examples`) hook visitors within seconds by proving the canvas is alive and playful before asking for any personal details. The visual framing keeps chrome minimal — just π, the interactive vector field, a single choice prompt, and ∫'s Fourier epicycle drawing — so curiosity leads naturally into coding.

## Expected User Interactions

- **`drop` & `hello`:** watch π fall with squash-and-stretch ripple; move pointer to stir the live vector field; answer *Hi π!* / *Where am I?* via click, `Space`, or `Enter` (no passive continue-only first click).
- **Email ask (`hello` A/B arm):** validated `type="email"` input when assigned to the `hello` arm and no email is already known.
- **Resume path:** returning visits replace `drop`/`hello` with a resume prompt offering continue or start over.
- **`examples`:** watch ∫ trace π via Fourier epicycles while the editor frame appears; clicking rushes the trace to completion and triggers π's cheer without skipping the beat.
- **Scope boundaries:** code editing, question picking, and pledge signing occur in later beats (`your-idea.md`, `commit-and-sign.md`).

## Decision Log

- **2026-12-26:** Make the first user click a dialogue choice rather than a "Next" button so onboarding immediately feels interactive ([ADR-0042](/kb/decisions/0042-sliding-filmstrip-shell)).
- **2026-12-26:** Run the `hello` vs `idea` email-ask placement as a deterministic hash-bucketed experiment (`Experiment`) ([ADR-0071](/kb/decisions/0071-experiment-one-bucketing-helper)).
- **2026-12-26:** Added standardized `Purpose`, `Expected User Interactions`, and `Decision Log` sections per the `spec` Standard Base Spec.
