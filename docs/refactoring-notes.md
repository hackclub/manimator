# Refactoring notes — duplication & architecture

A review of the codebase for messy / poorly-architected code and for components
duplicated across areas that should be generalized and merged. Re-verified and updated at `00f30d8` on `indy-audit` after the first full 3-suite audit (`transition-audit`, `virtual-user-qa`, `kb-audit`) and Wave 1 fixes. **What's still open comes first; what's closed is
one line each under [Resolved](#resolved).** Findings keep their original
numbers and letters, since other docs cite them.

## Open — still deliberately deferred

### G. On the server
3. **Closing the browser isn't signing out.** Signing out forgets the visitor, but closing the browser only ends the
   session; a shared computer still records the next person's steps on the last visitor's `OnboardingVisit`.
4. **A slot nudge Slack doesn't take is lost.** `Nudge` rescues errors per person and the next run is already outside
   the 15-minute slot ([ADR-0061](decisions/0061-slackbot-raw-nethttp.md)). Needs a product call on retry windows.
7. **The story's offline copy never opens.** Everyone starts with the feature demo, so the `localStorage` fallback is
   only read for someone with no scenes.
8. **A pledge that doesn't save isn't noticed** (`story_controller#sign`): π says it's official either way.

### Schema cleanup (deferred for zero-downtime deploy)
- **Drop `ideas` table and `scenes.idea_id` / `scenes.whatif` columns.** Deferred per
  [ADR-0075](decisions/0075-deploy-on-orchard.md) / [ADR-0077](decisions/0077-questions-from-files-not-idea-cards.md)
  until after `19c2a5d` is deployed on Orchard.

### A. Remaining `editor_controller.js` & `story_controller.js` work — medium
`editor_controller.js` is now **9,618 lines** (up from 8,972 at `ab3fe2a` as floating pills, undo coalescing, shipped-scene guards, and timeline polish landed). Extracted so far:
`python_worker_host.js`, `bake_session.js`, `picking.js`, `axis_reveal.js`, `reduced_motion.js`, `segswitch.js`,
`reel.js`, `inspector_band.js`, `pan.js`, `playback.js`, `scrub.js`, `menu_dock.js`, `el.js`, `args_parse.js`,
`code_ast.js`, `timeline_ops.js`, `clip_kind.js`, `animate_chain.js`, `animate_chain_inspector.js`, `python_string.js`,
`style_fonts.js`.
Still inside `editor_controller.js`: the RAF/render loop around `playback.js`, the timeline lane layout & pointer-capture
gestures (`scrub`, `retime`), and save/conflict handling.

`story_controller.js` (~2,740 lines) still owns stateful canvas drawing (`drawSketch`, `drawCage`, `drawPortal`, `frame`)
and beat choreography; `onboarding/question_order.js` (`spread`) and `onboarding/pen.js` are already extracted.

### I. Remaining interface alignment
2. **Story → editor hand-off:** the story still has its own stage sizing (`targetRect()` vs `fitStage`) and 8 rail
   slots (7 met friends plus unmet Φ) vs the editor's 5.

### J. Verified-keep items (not dead)
- `OnboardingHelper::POSTCARD_RULE` — asserted directly as a copy contract in `test/helpers/onboarding_helper_test.rb`.
- `Nudge::Stats` — used by `lib/tasks/nudges.rake`.
- `.card` in `application.css` — used by `app/views/nudge_links/stop.html.erb`.
- `.tl__menu-head` in `app.css` — used by `editor_controller.js`.
- `.story__choice-wrap` / `.story__choice-link` / `.story__choices--list` in `story.css` — used by `story_controller.js`.

### E. Remaining default Rails stubs
- `config/initializers/content_security_policy.rb` (commented out — [ADR-0019](decisions/0019-csp-disabled.md)).
- `config/locales/en.yml` (stub — [ADR-0067](decisions/0067-english-only-i18n-unused.md)).

## Resolved

- **First 3-suite VPS audit & Wave 1 fixes (`bdef7ce`..`00f30d8`)** — added zero-dependency read-only audit dashboard (`bin/audit-dashboard`, [ADR-0091](decisions/0091-audit-dashboard.md)); fixed `F30`, `F12`, `F16`, `F38`, shipped-scene inspector/style controls (`fb12896`), `VU-01..05`/`VU-09`, dashboard/analyzer `errors` summary & `audit_scope`/`kb_audit` checks (`d28a454`), and stale onboarding comments (`00f30d8`).
- **Post-`a8b4321` re-evaluation & remediation (`627c749`, `7330d7e`, `ab3fe2a`)** — fixed `PICK_EDGE` `ReferenceError` in `picking.js`, `.tl__typesel-opt--danger` & `.tl__drawer-btn--open` CSS specificity bugs, `.clip__props` WCAG AA contrast, `endPreview`/`followLanes`/`resetScene`/`codeOut` timer & `disconnect()` ordering bugs, `menuDrawer` commit-interruption/scroll-out/keyboard/header-hover/post-close refresh/listener-cleanup bugs, `deselectOnPress`/`deselect()` `pendingRestore`/global Escape/`pressedAway` click-bleed, `spliceOptimisticPlay` `lane_line` shifts & `newPlayClick` gutter pips, `animMatch` for `.animate.rotate`, `parsePlayCall` null-`ArgList` & required-kwarg deletion guards, and `manim.py` `Animation.__init__` `introducer`/`remover` kwargs + `ShrinkToCenter#clean_up` + `Scene.add` `"kind"`; extracted `animate_chain_inspector.js` (357 lines, dead `.animate` code + 11 unused imports removed, `trashSvg` deduplicated, `ValueTracker` chip fixed); extended `clip_kind_test.mjs` (full Python inheritance parity across 45 classes/aliases), `animate_chain_test.mjs`, `timeline_ops_test.mjs`, and `script/verify_editor_browser.mjs` (semantic colors, chained `.animate`, danger hover, `Add change`, `ValueTracker`, camera filters).
- **H1, H2 — String-editing bugs in the inspector** — fixed by `app/javascript/editor/python_string.js` (single-pass unescape, line breaks preserved, rejects concatenated literals like `"a" + "b"`).
- **H3 — Space / ⌘Z leaking across editor tabs** — Wave 1B (`1c7c0fe`): `key()` guards on `this.view !== "code"`.
- **H4 — View switch leaving open menus/picking/inert state** — Wave 1B (`1c7c0fe`) & Wave 4B (`51d4f7a`): `viewChanged()` calls `picker.dispose()` and closes all menus.
- **G5 — Loops sync tie-breaking** — Wave 1A (`21c2c8b`): newest-updated visit wins.
- **G6 — Shipped-scene style seal** — Wave 2 (`562f4ad`): `Scene#stays_as_shipped` seals `style_id`/`ship_note`, `Style#locked_by_ship?` blocks edits/deletes (`before_destroy prepend: true` + validation + 403s + Style tab read-only hint).
- **Wave 1A Rails fixes (`21c2c8b`)** — `HEAD /ingest` + `Net::HTTPBadResponse` rescues, `SlackBot` nil-body/error handling, `Nudge` orphan-row/rate-limit/lock-ordering/2am-timezone fixes, production-memoized `Proof.demos`/`demo`/`proof_questions`, `/kb` dev-only guard, `DevController#approve` auth guard, `OnboardingVisit#email_pledged?` blank guard, `Scene#ship!` `attached` flag.
- **Wave 1B frontend lifecycle fixes (`1c7c0fe`)** — `clearInertMenus()`, `disconnect()` full cleanup, `scrub()` bail fix, `seeBand()` RAF timestamp, `code_editor.js` observer/timer cleanup, `style_controller.js` `sceneStyleId` vs `appliedId` & `tabOnly` switch & clock clamp, `story_controller.js` dt clamps & timer cleanup.
- **Wave 2 pure modules & browser smoke suite (`562f4ad`)** — `args_parse.js` (deleted identity `labelOf`), `timeline_ops.js`, `code_ast.js`, importmap-aware `test/js/loader.mjs`, `script/verify_editor_browser.mjs` real-pointer Playwright suite.
- **Wave 4A shared primitives & reduced motion (`f1231ae`)** — `editor/reduced_motion.js`, `editor/axis_reveal.js`, unified `editor/segswitch.js` (preview/commit + `allowReselect`, deleted `choiceTo()` / `.tl__choice`), reduced-motion gating in `particles_controller.js`, `pi_controller.js`, and all 4 stylesheets (**I1**).
- **Wave 4B major extractions (`51d4f7a`)** — `TimelinePicker` (`editor/picking.js`) and dependency-injected `BakeSession` (`editor/bake_session.js`, 6 Node tests).
- **Wave 4C dead sweep, timers, polish & CSS DRY (`ea3355a`)** — deleted dead JS (`replaceClip`, `menuOption`, `menuReady`, `menuUnchoose`, dead constants, `.tl__menu--bare`, unread `b.menu.leaving`, dead `pi_controller` `"end"` variant), dead backend (`Activity.for_range`, `Scene.approved`, `Proof#shows`), inert mailer scaffolding + `action_mailer/railtie`, dead CSS, routed raw `editor_controller.js` timers onto `after()` and hoisted magic wall-clock windows (**C**), added Style tab Web Audio sounds and `.ship` `<dialog>` `@starting-style` transitions (**I3**), unified `--tok-*` syntax tokens (**5**), shared range-slider base (**10**), and synced `--ed-fold-ms`/`--ed-room-ms`/`--ed-under-ms` (**11**).
- **Prior PR #26 / #27 / phase-3 resolutions** — `python_worker_host.js` (URL revoke + load failure surface), `Experiment.bucket`/`holdout?`, `Activity.zone_for`/`day_start`, `editor/el.js`, `--ed-*` chrome tokens, `Http.run`, `Owned` concern, `Nudge::Context` split (`Eligibility` + `Vars`).
