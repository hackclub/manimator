# Engineering principles & guidelines

These principles are not aspirations written up front — they are the throughlines
**read back out of the decisions the codebase has already made**
([the ADR log](decisions/README.md)). Each links to the ADRs that evidence it.
The guidelines at the end turn them into concrete do/don't rules for contributors,
and fold in the lessons from the [refactoring notes](refactoring-notes.md).

For how the interface should *look, move, and feel*, see the companion
[UI/UX principles](ui-ux-principles.md). This document is about how the system is
built; that one is about how it behaves on screen.

---

## The principles

### 1. Run at the edge; keep the server thin
All heavy computation — executing user Python, rendering frames, muxing the MP4 —
happens **in the browser**. The Rails server stores state, serves content, and
measures; it never runs user code or renders video. This is why there is a
reimplemented Manim engine, a Pyodide worker, and a WebCodecs exporter rather than
a render farm.
→ [0029](decisions/0029-pyodide-in-browser-python.md),
[0030](decisions/0030-manim-compatible-engine.md),
[0031](decisions/0031-vector-frame-baking.md),
[0035](decisions/0035-webcodecs-mp4-export.md)

### 2. The code is the single source of truth; everything else is derived
The timeline, the section structure, and the lanes are **derived from actually
running the scene**, never from a parallel model or a static parse. Editing is
direct manipulation that **rewrites the user's source**, then re-bakes. If a view
and the code could disagree, the code wins and the view is rebuilt.
→ [0037](decisions/0037-baked-frames-source-of-truth.md),
[0040](decisions/0040-direct-manipulation-rewrites-source.md),
[0050](decisions/0050-section-comment-folding.md)

### 3. Omakase Rails, one box, the fewest moving parts
Prefer the Rails 8 default that removes an operational dependency: the Solid stack
over Redis, a single Postgres over the multi-database split, Thruster over a CDN
tier, buildless importmap over a Node toolchain. Every service
not run is a service not operated. (Deploying is Orchard's job: a push to `main` is
a release, and the old version runs on the new schema for a moment, so remove code
in one release and its column in a later one.)
→ [0002](decisions/0002-postgresql-single-database.md),
[0003](decisions/0003-solid-stack-jobs-and-cache.md),
[0021](decisions/0021-thruster-and-upstream-ssl.md),
[0024](decisions/0024-buildless-importmap.md),
[0075](decisions/0075-deploy-on-orchard.md)

### 4. Measure causally, and own the measurement
Growth decisions are backed by **holdouts and A/B arms the app computes and stores
itself**, joinable in SQL — not inferred from a third-party tool alone. Analytics
is proxied first-party so ad blockers don't erase users; the funnel is mirrored in
our own DB for resumability and causal joins. A feature that claims to drive
behavior carries a control group that proves it.
→ [0010](decisions/0010-posthog-first-party-proxy.md),
[0057](decisions/0057-deterministic-nudge-holdout.md),
[0059](decisions/0059-nudge-stats-causal-lift.md),
[0071](decisions/0071-experiment-one-bucketing-helper.md),
[0063](decisions/0063-first-party-funnel-mirror.md)

### 5. Degrade gracefully; gate every integration on its config
Nothing should fail to boot or crash because a secret is missing. Storage falls
back from R2 to disk; Slack, Loops, and analytics **no-op when unconfigured**;
MathJax falls back to plain text; dev gets sign-in bypasses. External dependence
is always behind a `configured?` gate with a sensible degraded path.
→ [0004](decisions/0004-active-storage-cloudflare-r2.md),
[0015](decisions/0015-dev-only-sign-in.md),
[0034](decisions/0034-mathjax-glyph-outlines.md),
[0061](decisions/0061-slackbot-raw-nethttp.md),
[0064](decisions/0064-email-via-loops-airtable.md)

### 6. Interrupt rarely, and only by fixed rule
Anything that reaches for the user's attention — a nudge, a prompt, an email — is
governed by **fixed, deterministic rules enforced server-side**: quiet hours,
frequency caps, and the standing bar that *"no message is better than one with
nothing to say."* Every nudge carries a holdout so its lift is proven, never assumed
(Principle 4), and the schedule is computed on the server, not trusted to the client
(Principle 7). The audience — teenagers new to code — is why the bar for interrupting
is set high. The *on-screen* expression of this restraint — immediate calm feedback,
an uncluttered screen, never intimidating the newcomer — is
[UI/UX principle 7](ui-ux-principles.md).
→ [0056](decisions/0056-fixed-nudge-rules.md),
[0060](decisions/0060-nudge-quiet-hours-caps.md),
[0057](decisions/0057-deterministic-nudge-holdout.md)

### 7. Be tamper-resistant and keep integrity at the trust boundary
Anything that gates a reward or crosses a trust line is enforced server-side:
working time is **counted on the server, never taken from the browser**; a shipped
scene is **sealed immutably** for review; PII is encrypted; OAuth returns are
allowlisted. Don't trust the client with anything that matters.
→ [0007](decisions/0007-server-side-heartbeat-time.md),
[0017](decisions/0017-oauth-return-path-allowlist.md),
[0018](decisions/0018-derived-encryption-keys.md),
[0052](decisions/0052-ship-gate-and-seal.md)

### 8. Preserve the user's work across every transition
Work made before sign-in is kept and adopted; concurrent saves use optimistic
concurrency rather than clobbering. State survives identity changes and tab races.
→ [0005](decisions/0005-scene-saves-json-optimistic-concurrency.md),
[0012](decisions/0012-visitor-id-adopt-on-sign-in.md)

### 9. Reuse by porting from siblings; trim, and record the provenance
Infrastructure is lifted from named sibling Hack Club repos (`wrong-tool`,
`stardance`, `auth`) and cut down, with a header comment naming the source and
what was dropped. We don't reinvent proven plumbing, and we don't hide where it
came from.
→ [0065](decisions/0065-port-from-sibling-repos.md)

### 10. Write the *why* down at the site of the decision
The codebase documents rationale in rich header comments on nearly every model and
module — and now in this ADR log. A non-obvious choice without a recorded reason
is a latent trap for the next reader (human or AI).
→ [0001](decisions/0001-record-architecture-decisions.md), and the headers
throughout `app/models` and `app/javascript/editor`.

---

## Guidelines for contributors

Concrete rules that follow from the principles above and from the recurring
mistakes in the [refactoring notes](refactoring-notes.md). The strongest single
lesson: **the codebase's main failure mode is copy-paste where a shared seam was
never created — it has already produced two live bugs and one broken invariant.**

### Architecture & reuse
- **Extract before the second copy.** If you're about to paste a block to a second
  site, stop and make it an importable unit instead. Every multi-site duplication
  in this repo has drifted. (Principle 1–10; refactoring notes, all of §Duplication.)
- **Spawn Python workers through the shared host**, `spawnPythonWorker` in
  `editor/python_worker_host.js`, not a hand-written blob wrapper: it revokes the
  blob URL. Baking one scene at a time? Wrap it in `PythonWorkerHost`, which also
  handles the `id:-1` load failure; with your own message loop, handle it yourself.
- **New owned model?** `include Owned`, which registers it for `adopt!` —
  don't re-spell the user_id/visitor_id invariant or hand-edit `User#adopt!`.
  → [0072](decisions/0072-owned-concern.md)
- **Pull logic that needs no DOM out into a pure module, and test it on Node**
  (`test/js`), rather than adding it to a controller where nothing can.
  → [0073](decisions/0073-node-tests-for-pure-modules.md)
- **Keep logic in fat models + POROs; no `app/services`, no new concerns dir
  sprawl** — but a genuinely cross-cutting primitive (bucketing, time-zone, day
  boundary) belongs in *one* shared helper, not re-derived per model.
  → [0066](decisions/0066-fat-model-no-service-layer.md)

### The editor
- **Any new interactive element inside `.tl__track` must be wired into `scrub()`**
  (stop its pointerdown, or let `scrub` reconstruct its click) — or it will appear
  dead under a real pointer. → [0039](decisions/0039-pointer-capture-scrubbing.md)
- **Time-based animation takes its clock from the frame loop**, never an ad-hoc
  `performance.now()` read. → [0051](decisions/0051-frame-clock-easing-and-recorder.md)
- **Verify editor interactions with a real pointer** (via `script/verify_editor_browser.mjs` or the `?rec=1` recorder),
  not synthetic `.click()` — the capture/clock bug class is invisible to `.click()`.
  → [0051](decisions/0051-frame-clock-easing-and-recorder.md),
  [0028](decisions/0028-editor-on-stimulus.md) (there are no Rails system tests)
- **Prefer the named-timer scheduler** (`after(key, ms, fn)` in
  `editor_controller.js`) over another bespoke `this.*Timer` field + manual
  `clearTimeout`.

### The rendering engine
- **Preserve "no style == Manim defaults."** Style is applied by mutating engine
  globals per bake with a `restore()` in a `finally`; a missed restore leaks a
  palette into the next bake. → [0036](decisions/0036-style-via-engine-globals.md)
- **The float32 frame header couples `manim.py` and `frames.js`** (`HEADER` and the
  field map `F`, which `renderer.js` reads through) — change them together.
  → [0031](decisions/0031-vector-frame-baking.md)
- **`Animation.clip_kind()` in `manim.py` and `editor/clip_kind.js` share the semantic lifecycle contract**
  (`appear` / `animate` / `depart`) — `test/js/clip_kind_test.mjs` verifies inheritance parity across every
  concrete `Animation` class and alias. → [0084](decisions/0084-semantic-timeline-colors.md)
- **Thread style identically through every worker** (editor, style preview,
  exporter) or the export won't match the preview.
  → [0036](decisions/0036-style-via-engine-globals.md)

### Experiments & growth
- **A holdout must be deterministic and namespaced.** Use the one bucketing helper,
  `Experiment` (`Experiment.holdout?`, `Experiment.bucket`); **never `rand`** for a
  holdout. Changing a share constant or hash seed reshuffles the control group and
  invalidates history.
  → [0057](decisions/0057-deterministic-nudge-holdout.md),
  [0071](decisions/0071-experiment-one-bucketing-helper.md)
- **Caps and schedules count the holdout too** (`issued = delivered OR holdout`) so
  the control group gets an identical cadence. → [0057](decisions/0057-deterministic-nudge-holdout.md)
- **The day boundary is 2am local** — use `Activity.date_for` and
  `Activity.day_start`, don't re-encode the literal.
  → [0007](decisions/0007-server-side-heartbeat-time.md)

### Backend & ops
- **Gate every external integration on `configured?`** and no-op (log, don't raise)
  when unconfigured; surface rate limits as a raised error for job retry.
  → [0061](decisions/0061-slackbot-raw-nethttp.md)
- **The app sends no email itself** — write timestamps/fields for Loops via
  Airtable; don't reach for ActionMailer (`ApplicationMailer` and `action_mailer/railtie` were removed in Phase 4C).
  → [0064](decisions/0064-email-via-loops-airtable.md)
- **Never trust the browser for anything that gates a reward** — count it on the
  server. → [0007](decisions/0007-server-side-heartbeat-time.md)
- **Authored content lives in versioned files** under `config/`, read by plain Ruby
  objects; don't copy it into the database or build an admin CMS for it.
  → [0009](decisions/0009-authored-content-in-files.md),
  [0077](decisions/0077-questions-from-files-not-idea-cards.md)

### Design system (shared values)
- **Define a shared value once.** Syntax tokens (`--tok-*`), the shared range-slider
  base, animation durations (`--ed-fold-ms`, `--ed-room-ms`, `--ed-under-ms`), and chrome
  dimensions (`--ed-*` tokens in `app.css`, read by `story.css` too) are single-sourced in
  `:root` tokens. Keep new shared values there or in a shared partial.
- **Every stylesheet loads on every page** of the application layout
  (`stylesheet_link_tag :app`, in alphabetical order; only `/kb` links just its own), so one surface's sheet must not set `:root` tokens or bare
  element rules: `kb.css` did, and changed the whole site's code font. Scope them to
  the surface's own class.
- **A CSS duration a JS timer depends on belongs in one place** (a `--custom-prop`
  parsed in JS, or a JS constant driving `animation-duration`). (Refactoring 11.)

(For the *motion and feel* rules — animate state changes, honour the instant path,
sound on interaction — see the [UI/UX principles](ui-ux-principles.md) and their
guidelines.)

### Decisions & docs
- **Add an ADR in the same PR** as any consequential architectural or design
  choice — context, decision, alternatives, consequences, evidence. Supersede, don't
  rewrite. → [0001](decisions/0001-record-architecture-decisions.md)
- **Don't leave inert scaffolding looking live.** Remove or annotate dead defaults
  (`en.yml`, the commented CSP; ActionMailer was removed in Phase 4C) so they don't misrepresent the app.
  (Refactoring finding E.)
