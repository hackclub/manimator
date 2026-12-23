# Refactoring notes — duplication & architecture

A review of the codebase for messy / poorly-architected code and for components
duplicated across areas that should be generalized and merged. Every finding was
re-verified against the code at `d372b6f`, after the three-phase refactor
(PR #26, PR #27, then `494c793`..`d372b6f`). **What's still open comes first; what
the refactor closed is one line each under [Resolved](#resolved).** Findings keep
their original numbers and letters, since other docs cite them.

The one dominant theme: **copy-paste where a shared seam was never created.** In
every multi-site case the copies had measurably drifted — twice into live bugs,
once into a broken correctness invariant. The fix is almost always "introduce the
missing importable unit, route every site through it."

> The [review of the whole codebase and these docs](#open--behaviour-found-in-review-not-fixed) on 2026-12-22 fixed
> what had one clear answer. What's listed there is what's left: each needs someone to choose what should happen.

## Priority order (open findings, severity vs effort)

| Finding | Severity | Effort | Why now |
|---------|----------|--------|---------|
| G1. Shipping locks a scene before its video is stored | **high** | medium | a failed upload leaves a locked scene with no video |
| G2. One bad Slack reply stops someone's messages for good | **high** | **small** | silent, and it skews the holdout comparison |
| G3. The visitor cookie outlives signing out | **high** | **small** | the next person on a shared computer sees the last one's email |
| H1, H2. Two string-editing bugs in the inspector | **high** | **small** | clicking a text value and away can rewrite the code |
| A. Carve up `editor_controller.js` | **high** | large | do incrementally; next is `bake_session`, then the menus |
| I1. Motion that ignores "reduce motion" | medium | medium | the homepage flashes and shakes regardless |
| C. Raw timers that outlive `disconnect()` | medium | medium | the scheduler exists; the rest need moving onto it |
| 5. Shared syntax-token palette | medium | **small** | verbatim-copy cleanup |
| 6. π's dialogue box, twice | medium | medium | goes with the idea-step gallery, if that goes |
| E, 8, 10, 11. Scaffolding, the gallery, sliders, fold duration | low | **small** | tidiness |

## Open — behaviour found in review, not fixed

### G. On the server
1. **Shipping locks the scene before its video is stored** (`Scene#ship!`). Active Storage uploads after the
   transaction commits, and `shipped_at` commits with it. If R2 fails then, the scene is locked, in review, and has no
   video, and can't be shipped again. Upload first (a direct upload, or `create_and_upload!`), then lock.
2. **One bad reply from Slack stops someone's messages for good.** Any error except rate limiting, a 503 included, sets
   `slack_dm_failed_at`, and nothing clears it. Tell errors that will pass from ones that won't (`user_not_found`).
3. **The visitor cookie outlives signing out.** `SessionsController#destroy` resets the session but not `visitor_id`, so
   on a shared computer the next person shares the last one's `OnboardingVisit`: their steps are recorded on it, and the
   last person's email is filled in for sign-in. (The story itself resumes only if the last person's pledge didn't save.)
4. **A rate-limited slot nudge is lost.** `Nudge` rescues every error per person, `SlackBot::RateLimited` included, and
   the next run is already outside the 15-minute slot. (A booked sit-down has a 30-minute window, so it gets another run,
   and cheers are retried by their job.) [ADR-0061](decisions/0061-slackbot-raw-nethttp.md) expects a retry.
5. **A Loops batch can keep the staler of two visits** with one email (`OnboardingVisit::LoopsSync` breaks the tie by
   whichever sorted first) and marks both as sent.
6. **A shipped video's style can still be changed.** `Scene#stays_as_shipped` covers the code, not `style_id`. The MP4
   doesn't change, but how the scene looks when opened does ([ADR-0052](decisions/0052-ship-gate-and-seal.md)).
7. **The story's offline copy never opens.** When saving the story's scene fails it's left in `localStorage`, which the
   editor reads only for someone with no scenes, and everyone now starts with the feature demo.
8. **A pledge that doesn't save isn't noticed** (`story_controller#sign`): π says it's official either way, and
   nobody's told. The answers survive only on the `OnboardingVisit`, so they'd have to know to go back to `/start`.
9. **Idea cards reach nobody.** The model, its seeds and its pipeline
   ([ADR-0054](decisions/0054-idea-content-pipeline.md)) are kept up, but the live story deals the questions in
   `config/demo_questions.yml` and never sends an `idea`.
10. **Resetting a scene takes no lock** (`ScenesController#reset`), unlike saving: one that loads the scene just before a
    ship commits could still change the shipped scene's code.

### H. In the editor
1. **A text value with a line break loses it** (`editor/args.js`): it's edited in a one-line field, which drops the
   break, so clicking `Text("Hello\nWorld")`'s words and away writes `HelloWorld`.
2. **An escaped backslash before an n is read as a line break** (`stringValue` in `editor/args.js`): the same click on
   `MathTex("\\neq")` breaks the formula. Unescape in one pass.
3. **Space and ⌘Z still work the editor from other tabs.** `key()` stops only for Home, so on Style, Docs and Proof they
   play a hidden video or undo code out of sight.
4. **The view switch leaves an open object, play or group bar up**: `viewChanged()` closes the other menus, not that one.

### I. Against the interface principles
1. **Motion that ignores "reduce motion":** the homepage's particles, flash and shake, π's hops, and most of the story.
   There are also a dozen separate copies of the check itself, which don't all agree; principle 2 asks for one `still()`.
2. **Things move at the hand-off from the story to the editor:** the story still sizes its stage the way the editor used
   to (`targetRect()` against `fitStage`), and its rail has 8 friends, one of whom (Φ) you never meet, to the editor's 5.
3. **The Ship, Export and Sound dialogs** open and close with no transition, and **the Style tab** makes no sound.
4. **Style fonts come from Google Fonts**, against [ADR-0027](decisions/0027-handwritten-css-propshaft.md)'s
   self-hosting: each person who styles a video is seen by Google. Host them here, or record the exception.

### J. Nothing uses these
`Activity.for_range`, `Scene.approved`, `Proof#title`/`#shows`, some of `Nudge::Stats`, `POSTCARD_RULE` (its words are
written out again in the story and the goal dial), several Stimulus targets nothing reads, and the
"end" variant of `pi_controller.js`. Two that look unused but aren't: `labelOf` in `editor/args.js` only returns what it's
given, but the editor calls it twice (inline those, then delete it); and the story draws with `Pen` from
`onboarding/sketches.js`, whose `QUESTIONS` only `script/ideas/cards.py` reads.

## Open — duplication

### 5. Syntax-highlight token palette, defined 3× — **confirmed**, medium
The `.tok-*` rules in `app.css` and `docs.css` are identical bar the root prefix
(`.app` vs `.docs`); `story.css` is a third hand with its own class names (`.c-kw`,
`.c-fn`, …) and a **different** mapping (keywords purple rather than yellow, strings
yellow rather than green). Define token colors once (`.tok-kw{color:var(--kw)}`) and
let each root set only the `--kw…` custom properties; decide explicitly whether
story tracks the editor.

### 6. π dialogue box reimplemented twice — **confirmed**, medium
`.story__dialog` and its `.story__portrait/speech/name/text` parts in `story.css` vs
`.pick__dialog` and its matching parts in `ideas_demo.css`, plus duplicated ERB in
`onboarding/story.html.erb` and `onboarding/ideas.html.erb`. Already drifted
(portrait overflow, text min-height, mobile portrait size; the speaker's color is
set by JS in one and by CSS in the other). Extract one `shared/_dialogue.html.erb`
partial + one BEM block, or drop the second copy with the gallery (finding 8).

### 8. 17 near-duplicate `ideas_gen*_controller.js` (~8,600 lines) — **confirmed**, low
Only `gen17` is reachable by default (`OnboardingController#ideas` →
`IDEA_GENS.keys.max`); the others need `/start/ideas/N`. They cost other pages
nothing now: they live in `app/javascript/ideas_gen/`, pinned with `preload: false`,
and `controllers/index.js` imports one only on its own page. What's left is to
decide which generations stay and delete the rest (or factor out a shared base if
the gallery is meant to last).

### 10. Custom range-slider theming, 3× — **confirmed**, low
`.tl__zoom` and `.resume__scrub` in `app.css` · `.story__slider` in `story.css`. One
`.range` base class driven by `--track-h`/`--thumb`/`--thumb-color`; prefer
`accent-color` where the native look suffices (`.sound__volume`, `.pick__dial` and
the homepage's `.hours` slider already do).

### 11. A CSS duration re-declared as a JS constant — **confirmed**, low
`FOLD_MS = 180` in `code_editor.js` ↔ the 180ms `peek-shrink`, `peek-grow` and
`peek-gap-in` animations in `app.css`, kept equal by comment only. Expose a
`--fold-ms` custom property parsed once in JS, or drive `animation-duration` from
the JS constant. (`FOLD_LANES_MS` in `editor_controller.js`, first listed here too,
has no CSS twin: `foldLanes` eases the rows itself.)

## Open — architecture & messiness

### A. `editor_controller.js` is an 8,400-line god-object — **confirmed**, high
It owns the RAF loop, canvas draw, lane-timeline layout, some 2,400 lines of
floating menus, the bake state machine, retime/stretch, scrub/zoom gestures, style
sync, and save/conflict handling, on one `this` with 53 static targets. Phases 1
and 3 took out the pure cores — `editor/python_worker_host.js` (the spawn),
`editor/playback.js` (the clock), `editor/scrub.js` (pointer → frame),
`editor/menu_dock.js` (each menu's outside-click listener) and `editor/el.js` —
but the stateful parts are all still here, and the interrupt-or-restart branch is
still written out in both `requestRun` and `requestSeek`.
**Refactor:** next is `editor/bake_session.js` (cleanest boundary — already
message-based, and the editor, Style tab and docs each still run their own reply
loop over the shared spawn), then the menus themselves, the RAF loop around
`playback.js`, and `editor/timeline/`. Peer modules under `app/javascript/editor/`
already prove the pattern ([ADR-0028](decisions/0028-editor-on-stimulus.md),
[ADR-0047](decisions/0047-shared-ui-primitives.md)). Large — do incrementally, and
check the gesture code with a real pointer
([ADR-0039](decisions/0039-pointer-capture-scrubbing.md)).

`story_controller.js` (2,730 lines) is the second one. Only its question ordering
has come out (`onboarding/question_order.js`); the stateful canvas drawing
(`drawSketch`, `drawCage`, `drawPortal`, `frame`) hasn't.

### C. Hand-rolled timer/race-guard sprawl — **confirmed**, medium
`d734b55` added the named scheduler: `after(key, ms, fn)` / `clearTimer(key)` /
`clearTimers()`, drained by `disconnect()`. Eight timers use it (`blockTip`,
`auraWait`, `shroud`, `newClip`, `retry`, `peek`, `value`, `error`), and their
durations are named constants. Still open in `editor_controller.js`:

- **Raw timer fields** — `undoTimer`, `pipTimer`, `laneFollowTimer`, `laneViewTimer`,
  `foldPlusTimer`, `resumeTimer` and others are plain `setTimeout`s that
  `disconnect()` doesn't clear, so they can fire after teardown. (`styleDebounce`,
  `stuckTimer`, `exportedTimer` and `unpeekTimer` are cleared there by hand.)
- **Magic wall-clock windows** — `performance.now() - h.at < 150`, `< 700` and
  `< 1500` where a menu docks, `< 600` and `< 1200` in `followLanes`. A mismatched
  window silently double-fires an animation or misplaces focus
  ([ADR-0039](decisions/0039-pointer-capture-scrubbing.md),
  [ADR-0051](decisions/0051-frame-clock-easing-and-recorder.md)).

Move the one-shots onto `after()` and hoist the windows into named constants beside
the others.

### E. Inert default Rails scaffolding presented as live — **confirmed**, low
`application_mailer.rb` and its `mailer` layouts (no mailer subclasses exist — all
email goes through Loops, [ADR-0064](decisions/0064-email-via-loops-airtable.md)),
`content_security_policy.rb` (100% commented — [ADR-0019](decisions/0019-csp-disabled.md)),
`config/locales/en.yml` (stub `hello`, never read — [ADR-0067](decisions/0067-english-only-i18n-unused.md)).
In a repo where every model has a careful header, these read as accidental and
invite cargo-culting. Delete the mailer + `en.yml` stub; most valuably, turn the
CSP initializer into an enforced (or report-only) policy covering the PostHog
proxy and asset hosts.

### F. `ideas_demo.css` styles the story, and is a changelog — **confirmed**, low
The card itself (`.pick__card`, its canvas, its `pick-in` keyframe) is all in
`story.css` now, so onboarding no longer leans on the gallery's sheet, and what the
gallery does differently is scoped under `.pick`. Still open: `ideas_demo.css` styles
`.story__choice` directly, and it's organized as a per-generation changelog
mirroring the 17 gen controllers (finding 8). Isolate or retire each generation's
overrides.

## Resolved

- **Latent bug: leaked object URL** — `4b29f27`, then by construction in PR #26: `spawnPythonWorker` in `editor/python_worker_host.js` revokes it for every site.
- **Latent bug: hang on Pyodide load failure** — `4b29f27` surfaces the failure on the bake in flight; since the 2026-12-22 review the Style tab also drops the dead worker and starts another for the next bake.
- **1. Python worker spawn, copied across 4 sites** — PR #26: `editor/python_worker_host.js`. All four spawn through `spawnPythonWorker`; the exporter also uses `PythonWorkerHost` for the reply protocol. (The three bespoke reply loops are part of A.)
- **2. Hash bucketing, 3 ways + a `rand` holdout** — PR #26: `Experiment.bucket` / `Experiment.holdout?` in `app/models/experiment.rb`, always namespaced; the follow-up holdout is now deterministic.
- **3. Timezone fallback + the 2am day boundary** — PR #26: `Activity.zone_for`, `Activity.day_start` and `Activity::DAY_BOUNDARY_HOUR`.
- **4. `el()` copied verbatim** — `538218c`: `editor/el.js`.
- **7. Editor chrome dimensions hardcoded in `story.css`** — `ab4f28f`, `87fae79`: the `--ed-*` tokens on `:root` in `app.css`. (The 1240px breakpoint is still written in both sheets; a media query can't read a custom property.)
- **9. Three hand-rolled `Net::HTTP` clients** — `a68b13a` (PR #27): `Http.run` in `app/models/http.rb`; each caller keeps its own timeouts and rescues.
- **12. jsonb columns validated ad hoc** — closed on re-check, no code change: the user-writable ones are all bounded (`OnboardingVisit` caps `answers` and slices `utm`; `Style` allows only known roles with hex values), and `Idea`'s come from the repo's own seed file.
- **B. Dual-owner identity reimplemented per model** — PR #26: the `Owned` concern in `app/models/concerns/owned.rb`; `User#adopt!` iterates `Owned.models`, and check constraints back it on `activities` and `scenes`.
- **D. `Nudge::Context` mixed facts, policy, and copy** — `7561d3b`: split into `Nudge::Context`, `Nudge::Eligibility` and `Nudge::Vars`.

**From the 2026-12-22 review of the code against these docs:**

- **`/ingest` builds its address more strictly** — the path is set on PostHog's URL, never resolved against it ([ADR-0010](decisions/0010-posthog-first-party-proxy.md)).
- **`kb.css` changed the font tokens of every page**, production included — scoped to `.kb-body`.
- **A style picked after opening another scene was saved on the first one**, and "Your video" previewed the code from page load — the Style tab follows the editor ([ADR-0074](decisions/0074-scene-style-outside-the-concurrency-guard.md)).
- **Edits that couldn't be saved were dropped when switching scenes** — you're asked first, as when signing out.
- **Shipping could send a video in an older style, or one whose code hadn't saved** — both are checked.
- **Two saves at once could both pass the version check** — under a row lock.
- **A style's font could be measured before it loaded**, and the home preview, scene cards and postcard picture didn't use it — both fixed. If Google Fonts hangs, a preview waits 3 seconds and an export 10, then they draw with the fallback.
- **Every page tried to load a dozen modules that don't exist, and preloaded all 17 gallery controllers** (finding 8).
- **Unused code removed** — `onboarding/scenes.js`, `StylesController#index`, `onboarding_classes`, unreachable branches in the story and the renderer, unused CSS rules.

## Overall assessment

Architectural health is **good on the Rails side, mixed in the browser**. The
refactor closed the top three findings of the first review (worker host,
`Experiment` helper, time helper) along with the ownership invariant, and each now
has one seam and tests around it. What remains, beyond the choices in G to I, is mostly the two large Stimulus
controllers, whose stateful parts are harder to move safely because their bugs only
show under a real pointer, plus a handful of small CSS and loading cleanups. Take
the small ones first; then carve `bake_session` out of the editor.
