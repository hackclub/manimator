<!-- sources: app/controllers/onboarding_controller.rb, app/javascript/controllers/story_controller.js, app/javascript/controllers/disc_controller.js, app/views/onboarding/story.html.erb, app/views/onboarding/_player.html.erb, app/assets/stylesheets/story.css, app/models/hack_club_auth_build.rb -->
# The onboarding story

`/start` is a narrative that runs *before* the editor. π, a math symbol, falls into a vector field; as the story goes on you meet friends — each a math symbol who shows you something and brings an editor tool along — and **the editor assembles itself around you** as they arrive. You leave having picked an idea, chosen a pace, signed a pledge (which signs you in with Hack Club), and landed in `/editor` with your first scene open.

The whole experience is one Stimulus controller, `story_controller.js` (~2700 lines), drawing to a full-screen `<canvas>` and driving a small amount of HTML chrome. `OnboardingController#show` renders `app/views/onboarding/story.html.erb`, which hands the controller everything it needs as `data-story-*` values: the prize shelf, the pace options (`Pledge::SLOTS`), the pledge/scenes/visit URLs, whether you are signed in, and the dev flag.

![π drops into the vector field on the opening "drop" beat](images/drop.png)

## It is a story, not a form

The script is `run()`: a plain, linear list of **beats**. Each beat is a method (`drop()`, `askIdea()`, `askPrize()`, …) that moves the cast, reveals a piece of the editor, and speaks a line or two through `say()`. There is no router and no step model — the sequence *is* the call order in `run()`.

Every beat announces itself with `step(name)`, which logs an `onboarding_step_viewed` analytics event and persists progress, so drop-off can be read beat by beat. The canonical run of names is `STEP_ORDER`:

```
drop · hello · examples · code · docs · idea · buddy · prize · sign · signed · proof · editor
```

Those group into the three phases documented here:

- **[The hook](the-hook.md)** — `drop`, `hello`, `examples`: π lands, introduces itself, and ∫ shows what Manimator makes.
- **[Your idea](your-idea.md)** — `code`, `docs`, `idea`: { } and √ arrive, you drag `k`, then pick the question your first video answers.
- **[Commit and sign](commit-and-sign.md)** — `buddy`, `prize`, `sign`, `signed`, `proof`, `editor`: ∞ and Σ set your pace and prize, you hold to sign, and the story hands off to the editor.

## The sliding-filmstrip shell

The editor's pieces are not drawn by the story — they are the **real editor chrome**, revealed one at a time. Each piece is a CSS length variable the others lay out around: `--bar`, `--rail`, `--code`, `--tl`. `reveal(part)` flips a flag and calls `layout()`, which toggles `data-bar`, `data-rail`, `data-code`, `data-timeline`, `data-dialog`, `data-frame`, `data-final` on `.story`. `story.css` sizes the variables from those attributes, off the `--ed-*` tokens in `app.css` that the editor's own layout uses, and slides each panel in from its own edge (`.story__bar`, `.story__rail`, `.story__code`, `.story__timeline` translate to `none` when their attribute is present).

The stage itself is the canvas. `targetRect()` computes where the "live area" sits inside whatever chrome is currently showing, and `frame()` draws a rounded border around it. The target is meant to be the editor's own canvas geometry, so that when the story finally hands over to `/editor` **nothing jumps on screen**. The editor has since changed how it fits its stage, so for now it shifts a little ([refactoring notes](/kb/refactoring-notes), I2). This is the filmstrip/one-shell design of [ADR-0042](/kb/decisions/0042-sliding-filmstrip-shell).

## How beats advance

`say(who, text, options)` is the heart of the loop. It:

1. Shows the speaker's portrait and name, pops the dialogue (`.story__dialog--pop`), and types the line with `type()` — a typewriter that plays a soft `sfx.blip` per couple of characters and slows at punctuation.
2. For a plain line, waits for you: a click anywhere, or Space/Enter, calls `next()` and resolves. The bobbing `.story__next` ▾ marks "click to continue."
3. For a **big moment** (`until`), it holds until the moment plays out — or a click calls `rush()` to jump it to its end. Clicking to read faster never skips the moment itself; it only finishes the line.
4. For a **decision** (`choices`, `input`, `slider`, `pick`, `hold`), it renders the matching UI into `.story__choices` and awaits your answer.

The `skip ▸▸` button (`.story__skip`) fast-forwards talk and entrances to the next question, the way a game skips a cutscene — you still answer everything, so the pledge still gets made.

## The cast and the rail

The friends are defined in `FRIENDS` and ordered in `RAIL`: π (home), { } (code), ∞ (buddy), Σ (board), ∫ (examples), √ (docs), Δ (proof), plus an unmet Φ placeholder slot (8 rail slots total; 7 met friends). They begin as silhouettes in `.story__rail`; `meet(id)` un-dims the slot (`.story__slot--met`), plays a note (`sfx.meet`), and flings an achievement-style `.story__toast` out of the slot ("∫ joined · 2 of 7 friends"). Actors walk on and off a `.story__cast` layer; `moveActors()` gives them a bobbing walk, and whoever isn't speaking steps back (`.story__actor--back`) so a sketch can be seen. A corner music player (`app/views/onboarding/_player.html.erb`, `disc_controller.js`) morphs its CD rim through Lissajous figures while playing.

## The dev stepper (development only)

Because the story is long, gesture-heavy, and ends by signing in, replaying it to test a late change is painful. In development (`data-story-jump-value`, gated on `Rails.env.development?`) three affordances do the same navigation:

- **Keyboard** — `⇧←`/`⇧→` step back/forward, `⇧S` answers what's on screen and moves on. Held keys advance one step at a time (`held()`), not in a blur.
- **Bottom chapter bar** — `drawDevBar()` renders `.story__dev`, a button per chapter that jumps there (`toChapter`), with the current one lit and where a keypress is heading shown as it catches up.
- **Top-right ⋯ control** — `jumpUI()` renders `.story__jump`, an unobtrusive, touch-friendly popover: **◂** back a step, **▸** forward a step, **⏭** skip the whole thing. It reuses the same primitives (`fill()`, `jump()`, `skipAll()`).

![The ⋯ dev control open, showing back / forward / skip-all](images/dev-control.png)

Back reloads and replays to the step before; forward auto-answers (`autoAnswer` prefers your previous answer, else the first choice / the slider as-is / a dev email); skip-all (`driveAutopilot`) autopilots all the way to the editor on a timer and **persists across the sign-in page reload** via `sessionStorage`. All of it lives inside `.story`, and `[data-final]` hides the ⋯ control the instant the handoff begins. See [ADR-0068](/kb/decisions/0068-dev-onboarding-step-control). None of this ships to real users: a stand-in-answers skip in production would create junk `Pledge`s and wreck the funnel ([ADR-0052](/kb/decisions/0052-ship-gate-and-seal)).

## Persistence, resume, and handoff

`save()` PATCHes your current beat and answers to an `OnboardingVisit` (keepalive, so it survives tab close; cross-device `?v=` links resume that visit). Come back without having signed and `OnboardingController#show` hands back `@progress`; `resumeVisit()` rebuilds the scene as far as it got and offers "pick up where I left off" or "start over." Signing navigates to Hack Club Auth and back (with `data-story-whoami-url-value` omitted when `Rails.configuration.x.dev_auth` is enabled); your answers wait in the tab (`SIGNING_KEY`) and `resume()` signs the pledge on return. In `story_controller.js`, `prefersReducedMotion()` currently gates `questionCards` scrolling (full canvas loop gating is tracked as an open audit question).

The last beat, `handOff()`, opens the timeline to full height, hops every friend home into their rail slot (`goHome()`), snapshots the last frame to `sessionStorage` as a poster, and does a **full page load** of `/editor` — Python needs a fresh page. The editor shows the poster on its stage until Pyodide draws the first real frame.

![On a phone the code pane drops away and the dialogue spans the width](images/mobile-dialogue.png)

On narrow screens (760px and below) `story.css` drops the code pane entirely and the dialogue spans the width, so the story still reads on a phone — where it is now also tested over Tailscale.

## Purpose

The narrative onboarding flow at `/start` turns a brand-new visitor into a signed-in maker with a chosen math question, pace, prize target, and first scene before loading `/editor`. Visually it reveals the real editor chrome piece by piece over a full-screen animated canvas so the experience feels like meeting characters inside a live world rather than filling out a signup form.

## Expected User Interactions

- **Linear beats (`STEP_ORDER`):** click anywhere or press `Space`/`Enter` to advance dialogue; click during a big moment to `rush()` the animation without skipping the beat; `skip ▸▸` fast-forwards talk to the next decision.
- **Decisions & forms:** answer choice buttons, email inputs (A/B-tested `hello` vs `idea` placement), `k` slider, question-card picker, pace/prize selectors, and hold-to-sign button that launches Hack Club Auth (or dev sign-in in development).
- **Resume & handoff:** returning visitors with an `OnboardingVisit` can resume or start over; completing sign-in snapshots a poster frame and navigates cleanly to `/editor`.
- **Responsive & dev-only controls:** drops the code pane at `≤760px`; development builds expose `⇧←`/`⇧→`/`⇧S`, the bottom chapter bar, and the top-right `⋯` stepper popover (never shipped in production).
- **Scope boundaries:** full scene authoring, timeline editing, and MP4 export happen after handoff in `/editor`.

## Decision Log

- **2026-12-26:** Reveal real editor chrome variables (`--bar`, `--rail`, `--code`, `--tl`) so `/start` shares the editor's filmstrip shell rather than drawing a disposable mockup ([ADR-0042](/kb/decisions/0042-sliding-filmstrip-shell)).
- **2026-12-26:** Authenticate via Hack Club Auth OIDC (preserving pre-sign-in answers with `visitor_id` adoption) and gate the `⋯` stepper strictly to development ([ADR-0011](/kb/decisions/0011-hack-club-auth-oidc), [ADR-0012](/kb/decisions/0012-visitor-id-adopt-on-sign-in), [ADR-0068](/kb/decisions/0068-dev-onboarding-step-control)).
- **2026-12-26:** Enforce the 3-hour ship gate server-side with no production skip shortcut ([ADR-0052](/kb/decisions/0052-ship-gate-and-seal)).
- **2026-12-26:** Added standardized `Purpose`, `Expected User Interactions`, and `Decision Log` sections per the `spec` Standard Base Spec.
