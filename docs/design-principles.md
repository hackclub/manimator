# Design principles & guidelines

These principles are not aspirations written up front — they are the throughlines
**read back out of the decisions the codebase has already made**
([the ADR log](decisions/README.md)). Each links to the ADRs that evidence it.
The guidelines at the end turn them into concrete do/don't rules for contributors,
and fold in the lessons from the [refactoring notes](refactoring-notes.md).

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
tier, Kamal over a PaaS, buildless importmap over a Node toolchain. Every service
not run is a service not operated.
→ [0002](decisions/0002-postgresql-single-database.md),
[0003](decisions/0003-solid-stack-jobs-and-cache.md),
[0020](decisions/0020-kamal-docker-deploy.md),
[0021](decisions/0021-thruster-and-upstream-ssl.md),
[0024](decisions/0024-buildless-importmap.md)

### 4. Measure causally, and own the measurement
Growth decisions are backed by **holdouts and A/B arms the app computes and stores
itself**, joinable in SQL — not inferred from a third-party tool alone. Analytics
is proxied first-party so ad blockers don't erase users; the funnel is mirrored in
our own DB for resumability and causal joins. A feature that claims to drive
behavior carries a control group that proves it.
→ [0010](decisions/0010-posthog-first-party-proxy.md),
[0057](decisions/0057-deterministic-nudge-holdout.md),
[0059](decisions/0059-nudge-stats-causal-lift.md),
[0062](decisions/0062-hash-bucketed-ab-arms.md),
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

### 6. Protect the newcomer's experience and respect their attention
The audience is teenagers who may never have coded. Feedback is immediate
(WYSIWYG preview, auto-apply with no "use it" step); interruptions are restrained
("no message is better than one with nothing to say", quiet hours, caps); sound is
calm and gesture-gated. The product optimizes for *not* annoying or intimidating
the person.
→ [0045](decisions/0045-style-tab-two-pane-auto-apply.md),
[0048](decisions/0048-layered-editor-sound.md),
[0056](decisions/0056-fixed-nudge-rules.md),
[0060](decisions/0060-nudge-quiet-hours-caps.md)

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
concurrency rather than clobbering; retired content is soft-deleted so nothing
started from it orphans. State survives identity changes, tab races, and content
churn.
→ [0005](decisions/0005-scene-saves-json-optimistic-concurrency.md),
[0012](decisions/0012-visitor-id-adopt-on-sign-in.md),
[0054](decisions/0054-idea-content-pipeline.md)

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

### 11. Nothing appears, moves, or changes without a transition
On screen, state changes are animated, never cut. Views slide between side-by-side
panes rather than swapping in place; drawers grow in place from the element that
opened them; menus slide past each other instead of blinking away; the playhead
glides to where you pressed on a critically damped spring; styles cross-fade and a
stand-in is never allowed to pop to a finished frame mid-transition; even audio
glides rather than clicks. Position, size, opacity, and colour all ease, on the
frame loop's own clock. This is deliberate mimicry: the interface is meant to feel
like the thing it makes. Manim's own animations are smooth, calm, and pleasing to
watch — shapes easing continuously from one state to the next, nothing ever cutting
— so the editor wrapped around them moves the same way, and using the tool should
feel like watching one of its videos. The result is a product that never startles:
feedback is immediate but calm, and layout stays still when nothing asked it to
move. The one exception is deliberate — `prefers-reduced-motion` collapses every
reveal to an instant appearance, and a story fast-forward skips the entrance it
would otherwise play — so honour the instant path as carefully as the eased one.
→ [0042](decisions/0042-sliding-filmstrip-shell.md),
[0051](decisions/0051-frame-clock-easing-and-recorder.md),
[0039](decisions/0039-pointer-capture-scrubbing.md),
[0041](decisions/0041-in-place-object-selector.md),
[0047](decisions/0047-shared-ui-primitives.md),
[0049](decisions/0049-soundtrack-pipeline.md)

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
- **Spawn Python workers through the shared host**, not a hand-written blob
  wrapper. (Once `editor/python_worker_host.js` exists — refactoring finding 1.)
  Until then, if you must touch a spawn site, copy the **editor's** version, which
  revokes the blob URL and handles `id:-1`.
- **New `Owned` model?** Use the ownership concern and register it for `adopt!` —
  don't re-spell the user_id/visitor_id invariant or hand-edit `User#adopt!`.
  (Principle 8; refactoring finding B.)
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
- **Verify editor interactions with a real pointer** (or the `?rec=1` recorder),
  not synthetic `.click()` — the capture/clock bug class is invisible to `.click()`.
  → [0051](decisions/0051-frame-clock-easing-and-recorder.md),
  [0028](decisions/0028-editor-on-stimulus.md) (there are no system tests)
- **Prefer a named-timer scheduler** over another bespoke `this.*Timer` field +
  manual `clearTimeout`. (Refactoring finding C.)

### The rendering engine
- **Preserve "no style == Manim defaults."** Style is applied by mutating engine
  globals per bake with a `restore()` in a `finally`; a missed restore leaks a
  palette into the next bake. → [0036](decisions/0036-style-via-engine-globals.md)
- **The float32 frame header couples `manim.py` and `frames.js`/`renderer.js`** —
  change them together. → [0031](decisions/0031-vector-frame-baking.md)
- **Thread style identically through every worker** (editor, style preview,
  exporter) or the export won't match the preview.
  → [0036](decisions/0036-style-via-engine-globals.md)

### Experiments & growth
- **A holdout must be deterministic and namespaced.** Use one bucketing helper;
  **never `rand`** for a holdout (that bug exists today —
  [refactoring finding 2](refactoring-notes.md)). Changing a share constant or hash
  seed reshuffles the control group and invalidates history.
  → [0057](decisions/0057-deterministic-nudge-holdout.md),
  [0062](decisions/0062-hash-bucketed-ab-arms.md)
- **Caps and schedules count the holdout too** (`issued = delivered OR holdout`) so
  the control group gets an identical cadence. → [0057](decisions/0057-deterministic-nudge-holdout.md)
- **The day boundary is 2am local** — use the shared time helper, don't re-encode
  the literal. → [0007](decisions/0007-server-side-heartbeat-time.md) (refactoring finding 3)

### Backend & ops
- **Gate every external integration on `configured?`** and no-op (log, don't raise)
  when unconfigured; surface rate limits as a raised error for job retry.
  → [0061](decisions/0061-slackbot-raw-nethttp.md)
- **The app sends no email itself** — write timestamps/fields for Loops via
  Airtable; don't reach for ActionMailer (the scaffold mailer is dead).
  → [0064](decisions/0064-email-via-loops-airtable.md)
- **Never trust the browser for anything that gates a reward** — count it on the
  server. → [0007](decisions/0007-server-side-heartbeat-time.md)
- **Authored content lives in versioned files**, reconciled by idempotent upsert
  with a soft-delete; don't build an admin CMS for it.
  → [0009](decisions/0009-authored-content-in-files.md),
  [0054](decisions/0054-idea-content-pipeline.md)

### Design system (CSS/views)
- **Define a shared value once.** Chrome dimensions, syntax-token palettes, slider
  recipes, dialogue components, and animation durations are each duplicated 2–4×
  today and synced by hand — the "nothing moves" onboarding→editor handoff already
  rests on two files agreeing. New shared values go in `:root` tokens or a shared
  partial. (Refactoring findings 5–7, 10, 11.)
- **A CSS duration a JS timer depends on belongs in one place** (a `--custom-prop`
  parsed in JS, or a JS constant driving `animation-duration`). (Refactoring 11.)
- **Animate state changes; never cut them in.** A new or changed on-screen element
  eases in by position/size/opacity/colour rather than popping; a thing that leaves
  eases out. And every such animation ships with a `@media (prefers-reduced-motion:
  reduce)` instant path — the eased path is the default, the instant path is the
  accessible fallback, and both are first-class. (Principle 11.)

### Decisions & docs
- **Add an ADR in the same PR** as any consequential architectural or design
  choice — context, decision, alternatives, consequences, evidence. Supersede, don't
  rewrite. → [0001](decisions/0001-record-architecture-decisions.md)
- **Don't leave inert scaffolding looking live.** Remove or annotate dead defaults
  (the mailer, `en.yml`, the commented CSP) so they don't misrepresent the app.
  (Refactoring finding E.)
