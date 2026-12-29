# Architecture Decision Records

The *why* behind manimator's architecture and design, one decision per file. See
[ADR-0001](0001-record-architecture-decisions.md) for how and why we keep these,
and [`template.md`](template.md) for the format. Decisions 0002+ are a **backfill**
of choices already made (reconstructed from code and git history), so most are
documented here for the first time.

For the patterns that run *across* these decisions, see
[../engineering-principles.md](../engineering-principles.md) and the companion
[../ui-ux-principles.md](../ui-ux-principles.md); for duplication and cleanup
work they surface, see [../refactoring-notes.md](../refactoring-notes.md).

Status legend: **accepted** · **evolving** (accepted but actively changing) ·
**superseded**.

## Meta
- [0001](0001-record-architecture-decisions.md) — Record architecture decisions in-repo · accepted

## Platform & data model
- [0002](0002-postgresql-single-database.md) — PostgreSQL in a single database · accepted
- [0003](0003-solid-stack-jobs-and-cache.md) — Solid stack for jobs & cache, Solid Queue in Puma, no Redis · accepted
- [0004](0004-active-storage-cloudflare-r2.md) — Active Storage on Cloudflare R2, disk fallback · accepted
- [0005](0005-scene-saves-json-optimistic-concurrency.md) — JSON scene saves with optimistic concurrency, no websockets · accepted
- [0074](0074-scene-style-outside-the-concurrency-guard.md) — A scene's style stays outside the save guard until the editor is its only writer · accepted
- [0006](0006-scene-code-and-frame-as-text-columns.md) — Scene code & frame as capped text columns; MP4 as attachment · accepted
- [0007](0007-server-side-heartbeat-time.md) — Count editor time server-side from heartbeats · accepted
- [0008](0008-jsonb-domain-data-and-encrypted-address.md) — jsonb for semi-structured data; encrypted address · accepted
- [0009](0009-authored-content-in-files.md) — Authored onboarding content in files, not the DB · accepted
- [0010](0010-posthog-first-party-proxy.md) — Reverse-proxy PostHog through our own domain · accepted

## Identity, session & security
- [0011](0011-hack-club-auth-oidc.md) — Authenticate solely via Hack Club Auth (OIDC) · accepted
- [0012](0012-visitor-id-adopt-on-sign-in.md) — Preserve pre-sign-in work via a visitor_id cookie, adopted on sign-in · accepted
- [0013](0013-cookie-session-and-401-json.md) — Cookie session keyed to user_id; JSON endpoints answer 401 · accepted
- [0014](0014-runtime-oauth-redirect-uri.md) — Derive the OAuth redirect_uri from the request host · accepted
- [0015](0015-dev-only-sign-in.md) — Development-only sign-in that bypasses Hack Club Auth · accepted
- [0016](0016-per-worktree-session-cookie.md) — Per-worktree dev session cookie name · accepted
- [0017](0017-oauth-return-path-allowlist.md) — Open-redirect guard on OAuth returns · accepted
- [0018](0018-derived-encryption-keys.md) — Derive Active Record Encryption keys from secret_key_base · accepted
- [0019](0019-csp-disabled.md) — Content-Security-Policy deliberately disabled (accepted risk) · accepted

## Delivery & ops
- [0020](0020-kamal-docker-deploy.md) — Self-built Docker image deployed via Kamal · **superseded** by [0075](0075-deploy-on-orchard.md)
- [0075](0075-deploy-on-orchard.md) — Deploy on Orchard, from pushes to main · accepted
- [0021](0021-thruster-and-upstream-ssl.md) — Thruster in front of Puma; assume upstream SSL · accepted
- [0022](0022-local-ci-pipeline.md) — CI via bin/ci, not GitHub Actions · evolving
- [0023](0023-rake-tasks-as-admin.md) — Operations via rake tasks, no admin UI · accepted

## Frontend build strategy
- [0024](0024-buildless-importmap.md) — Buildless JS via import maps (abandon Vite) · accepted
- [0025](0025-vendored-esm-dependencies.md) — Vendor npm deps as unbundled ESM · accepted
- [0026](0026-editor-preload-scoping.md) — Scope heavy editor JS via preload groups · accepted
- [0027](0027-handwritten-css-propshaft.md) — Hand-written CSS via Propshaft, no Tailwind/build · accepted
- [0076](0076-style-fonts-from-google.md) — Styles load their fonts from Google Fonts · accepted
- [0028](0028-editor-on-stimulus.md) — Editor on Stimulus + plain modules, no SPA framework · accepted

## In-browser rendering engine
- [0029](0029-pyodide-in-browser-python.md) — Run Manim in-browser via Pyodide, no server render · accepted
- [0030](0030-manim-compatible-engine.md) — Reimplement a Manim-compatible engine in pure Python · evolving
- [0031](0031-vector-frame-baking.md) — Bake vector frames to a float32 buffer, draw in JS · accepted
- [0032](0032-cross-origin-isolation-sab.md) — Cross-origin isolation for SharedArrayBuffer bake interruption · accepted
- [0033](0033-blob-wrapper-worker.md) — Spawn the Pyodide worker from a blob: URL to inherit COEP · accepted, see 0078
- [0078](0078-coep-header-on-the-worker-script.md) — Send the worker's script with its own COEP header, for Safari · accepted
- [0034](0034-mathjax-glyph-outlines.md) — LaTeX via a headless MathJax build returning glyph outlines · accepted
- [0035](0035-webcodecs-mp4-export.md) — In-browser MP4 export with WebCodecs + mp4-muxer · accepted
- [0036](0036-style-via-engine-globals.md) — Apply Style by mutating engine globals per bake · accepted

## Editor interaction model
- [0037](0037-baked-frames-source-of-truth.md) — Baked frame data as the timeline's source of truth · accepted
- [0038](0038-canvas2d-manim-coordinates.md) — Render to Canvas2D in Manim coordinates, per-instance font · accepted
- [0039](0039-pointer-capture-scrubbing.md) — Pointer-capture scrubbing; scrub() yields to clickable children · accepted
- [0040](0040-direct-manipulation-rewrites-source.md) — Direct-manipulation timing edits that rewrite the source · evolving
- [0041](0041-in-place-object-selector.md) — One in-place object/type selector anchored to the object column · evolving, amended by [0070](0070-inspector-in-the-row.md)
- [0042](0042-sliding-filmstrip-shell.md) — One shell with sliding full-screen tabs (the "3a" design) · evolving
- [0043](0043-docked-inspector-bar.md) — Dock contextual menus into one fixed inspector bar · **superseded** by [0070](0070-inspector-in-the-row.md)
- [0044](0044-node-relocation-across-layouts.md) — Relocate DOM nodes between layouts instead of duplicating · accepted
- [0045](0045-style-tab-two-pane-auto-apply.md) — Style tab: two panes, auto-apply, built-ins as templates · accepted
- [0046](0046-style-preview-lru-cache.md) — Style preview: own worker, coalesced bakes, bounded LRU cache · accepted
- [0047](0047-shared-ui-primitives.md) — Dependency-free shared UI primitives (segswitch, reel) · accepted
- [0048](0048-layered-editor-sound.md) — Layered Web Audio editor sound, gesture-gated · accepted
- [0049](0049-soundtrack-pipeline.md) — Compressed soundtrack + YAML manifest, streamed bed · accepted
- [0050](0050-section-comment-folding.md) — Section-heading comment convention that drives folding · accepted
- [0051](0051-frame-clock-easing-and-recorder.md) — Frame-clock easing + a pointer-event recorder · accepted
- [0070](0070-inspector-in-the-row.md) — The inspector is a light band in the timeline's rows, on what it's about · accepted, amended by [0086](0086-floating-pill-inspector.md)
- [0079](0079-zoom-and-fold-on-the-timeline.md) — The zoom and the fold are on the timeline, before 0s, and scroll with it · accepted
- [0080](0080-optimistic-framestore-splicing.md) — Splice an optimistic empty play into FrameStore before the re-bake lands · accepted
- [0081](0081-codemirror-undo-timeline-selection.md) — Mirror timeline selection into CodeMirror undo/redo via invertedEffects · accepted
- [0082](0082-code-row-folding-disabled.md) — Keep automatic code-row folding disabled (`CODE_FOLDS = false`) · accepted
- [0083](0083-chained-animate-inspector.md) — Edit chained `.animate` methods inline as paired steps in the inspector · accepted
- [0084](0084-semantic-timeline-colors.md) — Color timeline clips and gutter pips by semantic lifecycle role · accepted, amended by [0093](0093-yellow-timeline-appear-clips.md)
- [0086](0086-floating-pill-inspector.md) — Float element and play inspectors as content-sized pills with a top pip and parallax shadow · accepted (amends [0070](0070-inspector-in-the-row.md))
- [0087](0087-axis-reveal-emerge-then-lift.md) — Emerge above first, then lift in `AxisReveal` · accepted
- [0093](0093-yellow-timeline-appear-clips.md) — Color timeline appearance clips and gutter pips regular yellow instead of green · accepted (amends [0084](0084-semantic-timeline-colors.md))

## Product domain lifecycles
- [0052](0052-ship-gate-and-seal.md) — Ship gate (3h) that seals the scene immutably · accepted
- [0053](0053-stubbed-video-approval.md) — Video approval stubbed until the review queue is built · evolving
- [0054](0054-idea-content-pipeline.md) — Idea question-cards authored in files, upserted with soft-delete · **superseded** by [0077](0077-questions-from-files-not-idea-cards.md)
- [0077](0077-questions-from-files-not-idea-cards.md) — Questions come from files; the idea cards and their gallery are gone · accepted
- [0055](0055-idea-draw-pool-superseded.md) — Idea draw-and-claim pool with advisory lock · **superseded** by [0054](0054-idea-content-pipeline.md)

## Growth, retention & measurement
- [0056](0056-fixed-nudge-rules.md) — Fixed hand-written nudge rules, no bandit · accepted
- [0057](0057-deterministic-nudge-holdout.md) — Deterministic 10% holdout, stored but never sent · accepted
- [0058](0058-two-phase-nudge-scoring.md) — Two-phase nudge scoring against a reward window · accepted
- [0059](0059-nudge-stats-causal-lift.md) — Read causal lift by comparing messaged vs holdout · accepted
- [0060](0060-nudge-quiet-hours-caps.md) — Quiet-hours and multi-tier caps in local time · accepted
- [0061](0061-slackbot-raw-nethttp.md) — Slack over raw Net::HTTP, token-optional · accepted
- [0062](0062-hash-bucketed-ab-arms.md) — Deterministic hash-bucketed A/B arms with holdouts · **superseded** by [0071](0071-experiment-one-bucketing-helper.md)
- [0071](0071-experiment-one-bucketing-helper.md) — One namespaced hash, `Experiment`, for every arm and holdout · accepted
- [0063](0063-first-party-funnel-mirror.md) — First-party funnel record alongside PostHog · accepted
- [0064](0064-email-via-loops-airtable.md) — Email outsourced to Loops via Airtable; ActionMailer unused · evolving

## Conventions
- [0065](0065-port-from-sibling-repos.md) — Port-and-trim from named sibling Hack Club repos · accepted
- [0066](0066-fat-model-no-service-layer.md) — Fat-model / PORO structure, no service layer · accepted; its "no concerns" half **superseded** by [0072](0072-owned-concern.md)
- [0072](0072-owned-concern.md) — One `Owned` concern for rows that belong to a visitor, then a user · accepted
- [0067](0067-english-only-i18n-unused.md) — English-only; i18n scaffolding retained but unused · accepted

## Developer tooling
- [0068](0068-dev-onboarding-step-control.md) — Dev-only ⋯ step/skip control for the onboarding story · accepted
- [0069](0069-kb-viewer-file-inbox.md) — Dev-only /kb docs viewer with a file-inbox for comments · accepted
- [0073](0073-node-tests-for-pure-modules.md) — Test pure browser modules directly on Node via importmap loader · accepted
- [0085](0085-transition-integrity-audit.md) — Verify UI transition smoothness with real-pointer telemetry and before/after clips · accepted
- [0088](0088-virtual-user-qa-skill.md) — Run 6-subagent virtual-user end-to-end QA with real MP4 exports and before/after clips · accepted
- [0089](0089-remote-first-risk-scaled-audits.md) — Run audits remote-first, non-blocking, with 6 parallel subagents, fast-lane slots, 2-wave convergence, and auto-audit handoff · accepted
- [0090](0090-bidirectional-kb-codebase-audit.md) — Enforce bidirectional KB and codebase alignment with a shared risk-scaled audit · accepted
- [0091](0091-audit-dashboard.md) — Serve a read-only zero-dependency audit dashboard across all three suites · accepted
- [0092](0092-adopt-spec-dev-dual-serving.md) — Adopt `spec` dev dual-serving at `/~spec/` alongside `/kb` (`tools: ["spec"]` only) · accepted
