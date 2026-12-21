# Refactoring notes — duplication & architecture

A review of the codebase for messy / poorly-architected code and for components
duplicated across areas that should be generalized and merged. Findings are
evidence-backed (`file:line`) and were re-verified against the code; each is
marked **confirmed** (checked directly) or **plausible** (consistent with the
code, not line-by-line proven).

The one dominant theme: **copy-paste where a shared seam was never created.** In
every multi-site case the copies have measurably drifted — twice into live bugs,
once into a broken correctness invariant. The fix is almost always "introduce the
missing importable unit, route every site through it."

> Two of these are **latent production bugs**, not just tidiness — see 🐛 below.

## Priority order (severity vs effort)

| # | Finding | Severity | Effort | Why now |
|---|---------|----------|--------|---------|
| 1 | Extract `editor/python_worker_host.js` | **high** | medium | deletes 🐛×2 by construction, single-sources the COEP workaround |
| 2 | One `Experiment` bucketing helper | **high** | medium | fixes the random-vs-deterministic holdout bug + a namespacing confound |
| 3 | `Activity.zone_for` + `DAY_BOUNDARY_HOUR` | medium | **small** | best value/cost — kills 4 literal copies and a desync risk |
| 4 | Shared syntax-token palette + `el()` helper | low/med | **small** | verbatim-copy cleanups |
| 5 | Carve up `editor_controller.js` | **high** | large | do incrementally; start with `bake_session` + `menus` |
| 6 | `Owned` concern for user_id/visitor_id ownership | **high** | large | removes a per-model invariant that already disagrees |

## 🐛 Latent bugs riding in duplicated code

Both live in `style_controller.js`, in logic that exists **correctly three other
times** (editor, exporter, docs):

1. **Leaked object URL** — `editor_controller.js:6817`, `exporter.js:82`,
   `docs/engine.js:24` all `URL.revokeObjectURL(blob)` right after `new Worker`.
   `style_controller.js:102-103` **never revokes**, leaking an object URL every
   time the Style tab opens.
2. **Hang on Pyodide load failure** — the worker reports a load failure as
   `{type:'error', id:-1}`; the editor/exporter/docs copies each special-case
   `msg.id === -1`. `style_controller.js:665` opens with
   `if (msg.id !== this.bakeId) return`, so `id:-1` is dropped and the tab is
   **stuck on "rendering…" with no error**.

Both vanish the moment the four spawn sites share one host (finding 1).

## Duplication — should be generalized and merged

### 1. Pyodide worker host, copied across 4 sites — **confirmed**, high
`editor_controller.js:6809-6819,6980-7051` · `style_controller.js:99-107,654-691`
· `exporter.js:77-119` · `docs/engine.js:19-68`

The whole COEP blob-wrapper workaround ([ADR-0033](decisions/0033-blob-wrapper-worker.md))
— absolutize URL → blob `import` → `new Worker({type:'module'})` → `init`
postMessage → `ready/chunk/done/error/cancelled` switch — is hand-written four
times; the `chunk` arm is byte-identical in all four. Drift: only the editor
passes a real interrupt buffer, the others hard-code `interrupt:null`; `fps` is
read from input in the editor but hard-coded to 30 in style/docs; error-string
formatting differs; plus the two bugs above.
**Refactor:** `editor/python_worker_host.js` exporting
`spawnPythonWorker({workerUrl, manimUrl, texUrl, interrupt=null})` that wraps
blob+revoke+Worker+init and returns a host normalizing the reply protocol,
appending to the caller's `FrameStore`, and routing `id:-1` to an
`onLoadFailure` callback. Callers keep only their policy.

### 2. Deterministic SHA256-modulo bucketing, 3 ways + a broken 4th — **confirmed**, high
`nudge.rb:64-66` · `onboarding_visit.rb:59-61` · `user.rb:120-122` · `onboarding_visit.rb:105`

"Hash a stable id, mod N, pick a bucket" written three times and already drifted:
`Nudge.holdout?` hashes the **full 256-bit** digest and **namespaces** the seed
(`manimator-holdout-#{id}`); `email_arm_for` and `avatar_color` use only
`.first(8)` (32 bits) and **don't namespace** — so a future second per-visitor
experiment hashing the bare `visitor_id` would be perfectly correlated with
`email_arm_for`, a silent confound. Worse, the follow-up holdout
(`onboarding_visit.rb:105`) is `holdout: rand < FOLLOWUP_HOLDOUT` — a per-call
coin flip, **not** the stable per-user holdout its Nudge sibling is
([ADR-0057](decisions/0057-deterministic-nudge-holdout.md) vs
[ADR-0062](decisions/0062-hash-bucketed-ab-arms.md)).
**Refactor:** one `Experiment` PORO — `Experiment.bucket(name, id, into:)` and
`Experiment.holdout?(name, id, share:)` — fixing a single bit-width, always
namespacing by `name`, making the follow-up holdout deterministic.

### 3. Timezone fallback + the 2am day boundary, across 4 models — **confirmed**, medium
`activity.rb:45-46` (canonical) · `pledge.rb:58` · `nudge.rb:126-127` · `nudge/context.rb:14`

`ActiveSupport::TimeZone[x.to_s] || ActiveSupport::TimeZone["UTC"]` appears
verbatim three times — but `context.rb:14` falls back to the bare string `"UTC"`,
so one copy returns a `TimeZone` and one a `String`. The **2am** day boundary
([ADR-0007](decisions/0007-server-side-heartbeat-time.md)) is encoded twice with
no shared constant, so moving it to 3am would silently desync cheer scoring from
the activity day it scores against.
**Refactor:** `Activity.zone_for(tz)` + `Activity::DAY_BOUNDARY_HOUR = 2` +
`Activity.day_start(date, tz)`; route the other three through them.

### 4. `el()` DOM-builder copied verbatim — **confirmed**, low
`editor_controller.js:661` · `editor/args.js:263` · `aura.js:11-16` (span variant).
`editor_controller` already imports from `editor/args`, so promote one `el()` to
`editor/dom.js`, import everywhere, delete the copies.

### 5. Syntax-highlight token palette, defined 3× — **confirmed**, medium
`app.css:1061-1067` and `docs.css:51-57` are byte-identical bar the root prefix
(`.app` vs `.docs`); `story.css:73-76` is a fourth hand with a **different**
mapping. Define token colors once (`.tok-kw{color:var(--kw)}`) and let each root
set only the `--kw…` custom properties; decide explicitly whether story tracks
the editor.

### 6. π dialogue box reimplemented twice — **confirmed**, medium
`story.css:192-209,324` (`.story__dialog*`) vs `ideas_demo.css:26-37,207`
(`.pick__dialog*`), plus duplicated ERB in `onboarding/story.html.erb:114` and
`ideas.html.erb:50`. Already drifted (overflow, name color, min-height, mobile
portrait size). Extract one `shared/_dialogue.html.erb` partial + one BEM block.

### 7. Editor chrome dimensions hardcoded in `story.css` — **confirmed**, medium
`story.css:12-52` hardcodes `--bar`/`--rail`/`--left` and the 1240px breakpoint
that `app.css:13-15,1136` already defines — the "nothing moves when the story
hands over to /editor" invariant rests on two files agreeing by hand. Promote the
tokens to shared `:root` in `application.css`.

### 8. 17 near-duplicate `ideas_gen*_controller.js` (~8,600 lines) — **confirmed**, medium
Only `gen17` is reachable by default (`onboarding_controller.rb:49` → `keys.max`),
but `index.js:4` `eagerLoadControllersFrom` registers all 17 on every page load.
Decide which generations ship; delete or move retired ones out of the
eager-loaded tree (or factor a shared base if the gallery is intentional).

### 9. Three hand-rolled `Net::HTTP` clients — **confirmed**, low
`slack_bot.rb:44` (5/10) · `ingest_controller.rb:17` (5/15) ·
`hack_club_auth_build.rb:13` (2/3). Same `Net::HTTP.start` boilerplate, drifted
timeouts and rescue sets. Add one thin `Http.request(...)` transport (shared
connection/SSL/timeout rescue); keep per-site body/response parsing. (Relates to
[ADR-0061](decisions/0061-slackbot-raw-nethttp.md).)

### 10. Custom range-slider theming, 3× — **confirmed**, low
`app.css:293-301,1007-1010` · `story.css:265-278`. One `.range` base class driven
by `--track-h`/`--thumb`/`--thumb-color`; prefer `accent-color` where the native
look suffices (a fourth slider already does).

### 11. CSS durations re-declared as JS constants — **plausible**, low
`code_editor.js:143` (`FOLD_MS=180`) ↔ `app.css:1083-1086` (180ms keyframes);
`editor_controller.js:52` (`FOLD_LANES_MS=240`) ↔ `app.css:826`. Kept equal by
comment only. Expose a `--fold-ms` custom property parsed once in JS, or drive
`animation-duration` from the JS constant.

### 12. Bounded jsonb columns validated ad hoc — **plausible**, low
`onboarding_visit.rb:134-136` · `scene.rb:120-127` · `style.rb:75-82` (no size
bound) · Idea jsonb (no bound). A scattered `MAX_*` convention, not enforced. Low
priority: a shared `validates_jsonb_size` and an explicit user-writable-vs-import
split. (Relates to [ADR-0008](decisions/0008-jsonb-domain-data-and-encrypted-address.md).)

## Architecture & messiness

### A. `editor_controller.js` is an 8,386-line god-object — **confirmed**, high
It owns the RAF playback engine, canvas draw, lane-timeline layout, a ~1,200-line
floating-menu toolkit, the worker lifecycle + bake state machine, retime/stretch,
scrub/zoom gestures, style sync, and save/conflict handling, on one `this` with
~40 static targets. Because the worker machinery is methods on `this` rather than
an importable unit, it got copy-pasted (finding 1). Even the restart-on-failure
pair is duplicated inside the file (~6852, ~6867).
**Refactor:** carve out `editor/bake_session.js` (cleanest boundary — already
message-based; gives the other three sites an object to reuse), `editor/menus.js`
(a `MenuDock` class), `editor/playback.js` (the RAF clock), `editor/timeline/`.
Peer modules under `app/javascript/editor/` already prove the pattern
([ADR-0028](decisions/0028-editor-on-stimulus.md),
[ADR-0047](decisions/0047-shared-ui-primitives.md)). Large — do incrementally.

### B. Dual-owner identity reimplemented per model — **confirmed**, high
`scene.rb:149-151` · `activity.rb:37-40,109-115` · `pledge.rb:31` ·
`onboarding_visit.rb` (DB only) · `user.rb:60-67,141-153`. The "owned by user_id,
or visitor_id until sign-in" invariant ([ADR-0012](decisions/0012-visitor-id-adopt-on-sign-in.md))
is spelled three different ways (a private `has_owner`, a `presence` validation, a
DB `null:false` with no model check), the owner-scope branch is written twice
inside `Activity` alone, and `User#adopt!` hard-codes one `update_all` per model —
so adding a fifth owned model means remembering to edit `User`. DB indexes
disagree (partial-unique on activities, plain on scenes/pledges).
**Refactor:** an `Owned` concern (`belongs_to :user optional`, the validation, an
`of(user:, visitor_id:)` scope, an `adopt_to!(user)` class method); `User#adopt!`
iterates the registered `Owned` models. Align the index strategy while there.

### C. Hand-rolled timer/race-guard sprawl — **plausible**, medium
~40 `this.*Timer` fields, ~54 `setTimeout`/~67 `clearTimeout`, and magic
wall-clock windows (`now() - h.at < 150`, `< 700`) scattered through
`editor_controller.js`. A missed clear or mismatched window silently double-fires
an animation or misplaces focus — the pointer-capture memory note shows these
edges already bite ([ADR-0039](decisions/0039-pointer-capture-scrubbing.md),
[ADR-0051](decisions/0051-frame-clock-easing-and-recorder.md)). Introduce a
named-timer scheduler (`debounce(key, ms, fn)` / `once(key)`) that clears-before-
setting and auto-cleans on disconnect; hoist the magic windows into named
constants.

### D. `Nudge::Context` mixes facts, policy, and copy — **plausible**, medium
~30 methods spanning time math, user-fact queries, the eligibility policy
(`may_nudge?`/caps/quiet hours), **and** English wording (`vars`,
`minutes`/`hours` pluralization that belongs with `Nudge::Copy`). Split into a
lean `Context` (facts + zone), a `Nudge::Eligibility` (predicates/caps), and move
wording into `Nudge::Copy`. (Relates to [ADR-0060](decisions/0060-nudge-quiet-hours-caps.md).)

### E. Inert default Rails scaffolding presented as live — **confirmed**, low
`application_mailer.rb` (no mailer subclasses exist — all email goes through Loops,
[ADR-0064](decisions/0064-email-via-loops-airtable.md)),
`content_security_policy.rb` (100% commented — [ADR-0019](decisions/0019-csp-disabled.md)),
`config/locales/en.yml` (stub `hello`, never read — [ADR-0067](decisions/0067-english-only-i18n-unused.md)).
In a repo where every model has a careful header, these read as accidental and
invite cargo-culting. Delete the mailer + `en.yml` stub; most valuably, turn the
CSP initializer into an enforced (or report-only) policy covering the PostHog
proxy and asset hosts.

### F. `ideas_demo.css` reaches into story-owned classes — **plausible**, low
It styles `.story__choice` directly and `story.css:298` pulls in `pick__card` —
bidirectional coupling — and is organized as a per-generation changelog mirroring
the 17 gen controllers (finding 8). Factor the shared primitives into named
components; isolate or retire each generation's overrides.

## Overall assessment

Architectural health is **mixed but not alarming**. The Rails models and the peer
modules under `app/javascript/editor/` show genuine care — explanatory headers
everywhere, an established extraction pattern. But the two largest surfaces,
`editor_controller.js` and the onboarding/experiment models, have outgrown their
structure, and the recurring failure mode is copy-paste where a shared seam was
never created. Fixing the top three (worker host, `Experiment` helper, time
helper) removes two production bugs and a broken invariant for medium-to-small
effort; the two god-object carve-outs are high-value but large, best done
incrementally starting with the already-self-contained `bake_session` and `menus`
boundaries.
