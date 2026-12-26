# Onboarding Context — Hack Club Manimator

Auto-generated when `manimator` was onboarded to `spec`. Synthesize durable notes into `docs/README.md`, principles, and ADRs without discarding existing guides.

## Detected Stack & Metadata

- **Ownership:** `hackclub`
- **Theme policy:** `project-custom`
- **Branch:** `indy-main`
- **Stack:** `rails`
- **Recommended `/~/spec/` adapter:** `adapters/rails/spec_dev_middleware.rb`
- **Enabled personal tools:** `spec`

## Adapter Snippet

```
# config/environments/development.rb
require Rails.root.join("vendor/spec/adapters/rails/spec_dev_middleware")
config.middleware.use SpecDevMiddleware, root: Rails.root
```

## Existing AI Guides

- `AGENTS.md` (7570 bytes)
- `CLAUDE.md` (symlink -> `AGENTS.md`)
- `GEMINI.md` (symlink -> `AGENTS.md`)

## Existing Root Markdown & Wiki Files

- `EDITOR_SOUNDS.md` (21306 bytes)
- `README.md` (374 bytes)
- `UI_STRESS_TEST_PR.md` (3011 bytes)
- `UI_STRESS_TEST.md` (15666 bytes)

## Existing `docs/` Files

- `docs/decisions/0001-record-architecture-decisions.md`
- `docs/decisions/0002-postgresql-single-database.md`
- `docs/decisions/0003-solid-stack-jobs-and-cache.md`
- `docs/decisions/0004-active-storage-cloudflare-r2.md`
- `docs/decisions/0005-scene-saves-json-optimistic-concurrency.md`
- `docs/decisions/0006-scene-code-and-frame-as-text-columns.md`
- `docs/decisions/0007-server-side-heartbeat-time.md`
- `docs/decisions/0008-jsonb-domain-data-and-encrypted-address.md`
- `docs/decisions/0009-authored-content-in-files.md`
- `docs/decisions/0010-posthog-first-party-proxy.md`
- `docs/decisions/0011-hack-club-auth-oidc.md`
- `docs/decisions/0012-visitor-id-adopt-on-sign-in.md`
- `docs/decisions/0013-cookie-session-and-401-json.md`
- `docs/decisions/0014-runtime-oauth-redirect-uri.md`
- `docs/decisions/0015-dev-only-sign-in.md`
- `docs/decisions/0016-per-worktree-session-cookie.md`
- `docs/decisions/0017-oauth-return-path-allowlist.md`
- `docs/decisions/0018-derived-encryption-keys.md`
- `docs/decisions/0019-csp-disabled.md`
- `docs/decisions/0020-kamal-docker-deploy.md`
- `docs/decisions/0021-thruster-and-upstream-ssl.md`
- `docs/decisions/0022-local-ci-pipeline.md`
- `docs/decisions/0023-rake-tasks-as-admin.md`
- `docs/decisions/0024-buildless-importmap.md`
- `docs/decisions/0025-vendored-esm-dependencies.md`
- `docs/decisions/0026-editor-preload-scoping.md`
- `docs/decisions/0027-handwritten-css-propshaft.md`
- `docs/decisions/0028-editor-on-stimulus.md`
- `docs/decisions/0029-pyodide-in-browser-python.md`
- `docs/decisions/0030-manim-compatible-engine.md`
- `docs/decisions/0031-vector-frame-baking.md`
- `docs/decisions/0032-cross-origin-isolation-sab.md`
- `docs/decisions/0033-blob-wrapper-worker.md`
- `docs/decisions/0034-mathjax-glyph-outlines.md`
- `docs/decisions/0035-webcodecs-mp4-export.md`
- `docs/decisions/0036-style-via-engine-globals.md`
- `docs/decisions/0037-baked-frames-source-of-truth.md`
- `docs/decisions/0038-canvas2d-manim-coordinates.md`
- `docs/decisions/0039-pointer-capture-scrubbing.md`
- `docs/decisions/0040-direct-manipulation-rewrites-source.md`
- `docs/decisions/0041-in-place-object-selector.md`
- `docs/decisions/0042-sliding-filmstrip-shell.md`
- `docs/decisions/0043-docked-inspector-bar.md`
- `docs/decisions/0044-node-relocation-across-layouts.md`
- `docs/decisions/0045-style-tab-two-pane-auto-apply.md`
- `docs/decisions/0046-style-preview-lru-cache.md`
- `docs/decisions/0047-shared-ui-primitives.md`
- `docs/decisions/0048-layered-editor-sound.md`
- `docs/decisions/0049-soundtrack-pipeline.md`
- `docs/decisions/0050-section-comment-folding.md`
- `docs/decisions/0051-frame-clock-easing-and-recorder.md`
- `docs/decisions/0052-ship-gate-and-seal.md`
- `docs/decisions/0053-stubbed-video-approval.md`
- `docs/decisions/0054-idea-content-pipeline.md`
- `docs/decisions/0055-idea-draw-pool-superseded.md`
- `docs/decisions/0056-fixed-nudge-rules.md`
- `docs/decisions/0057-deterministic-nudge-holdout.md`
- `docs/decisions/0058-two-phase-nudge-scoring.md`
- `docs/decisions/0059-nudge-stats-causal-lift.md`
- `docs/decisions/0060-nudge-quiet-hours-caps.md`
- `docs/decisions/0061-slackbot-raw-nethttp.md`
- `docs/decisions/0062-hash-bucketed-ab-arms.md`
- `docs/decisions/0063-first-party-funnel-mirror.md`
- `docs/decisions/0064-email-via-loops-airtable.md`
- `docs/decisions/0065-port-from-sibling-repos.md`
- `docs/decisions/0066-fat-model-no-service-layer.md`
- `docs/decisions/0067-english-only-i18n-unused.md`
- `docs/decisions/0068-dev-onboarding-step-control.md`
- `docs/decisions/0069-kb-viewer-file-inbox.md`
- `docs/decisions/0070-inspector-in-the-row.md`
- `docs/decisions/0071-experiment-one-bucketing-helper.md`
- `docs/decisions/0072-owned-concern.md`
- `docs/decisions/0073-node-tests-for-pure-modules.md`
- `docs/decisions/0074-scene-style-outside-the-concurrency-guard.md`
- `docs/decisions/0075-deploy-on-orchard.md`
- `docs/decisions/0076-style-fonts-from-google.md`
- `docs/decisions/0077-questions-from-files-not-idea-cards.md`
- `docs/decisions/0078-coep-header-on-the-worker-script.md`
- `docs/decisions/0079-zoom-and-fold-on-the-timeline.md`
- `docs/decisions/0080-optimistic-framestore-splicing.md`
- `docs/decisions/0081-codemirror-undo-timeline-selection.md`
- `docs/decisions/0082-code-row-folding-disabled.md`
- `docs/decisions/0083-chained-animate-inspector.md`
- `docs/decisions/0084-semantic-timeline-colors.md`
- `docs/decisions/0085-transition-integrity-audit.md`
- `docs/decisions/0086-floating-pill-inspector.md`
- `docs/decisions/0087-axis-reveal-emerge-then-lift.md`
- `docs/decisions/0088-virtual-user-qa-skill.md`
- `docs/decisions/0089-remote-first-risk-scaled-audits.md`
- `docs/decisions/0090-bidirectional-kb-codebase-audit.md`
- `docs/decisions/0091-audit-dashboard.md`
- `docs/decisions/README.md`
- `docs/decisions/template.md`
- `docs/engineering-principles.md`
- `docs/README.md`
- `docs/refactoring-notes.md`
- `docs/ui/components/dialog.md`
- `docs/ui/components/docked-menu.md`
- `docs/ui/components/drawer-selector.md`
- `docs/ui/components/filmstrip.md`
- `docs/ui/components/motion.md`
- `docs/ui/components/question-picker.md`
- `docs/ui/components/README.md`
- `docs/ui/components/segswitch-and-pill-thumb.md`
- `docs/ui/editor/code-and-docs/docs.md`
- `docs/ui/editor/code-and-docs/README.md`
- `docs/ui/editor/export-and-ship/README.md`
- `docs/ui/editor/inspector/README.md`
- `docs/ui/editor/objects/README.md`
- `docs/ui/editor/README.md`
- `docs/ui/editor/shell.md`
- `docs/ui/editor/sound/README.md`
- `docs/ui/editor/style/README.md`
- `docs/ui/editor/timeline/README.md`
- `docs/ui/editor/timeline/scrubbing.md`
- `docs/ui/homepage/README.md`
- `docs/ui/MAINTAINING.md`
- `docs/ui/onboarding/commit-and-sign.md`
- `docs/ui/onboarding/README.md`
- `docs/ui/onboarding/the-hook.md`
- `docs/ui/onboarding/your-idea.md`
- `docs/ui/README.md`
- `docs/ui-ux-principles.md`

## Recent Git History

- `b76b236` Allow extra dev hostnames via DEV_ALLOWED_HOSTS
- `51199fd` Sync KB guides, ADRs, refactoring notes, and inspector screenshot (docs sink)
- `00f30d8` Update stale comments in onboarding story view, stylesheet, and helper
- `d28a454` Include transition errors count in dashboard and tighten audit scope/KB checks
- `7d7f37b` Insert CamelCase <wbr> break points in Home resume scene name (VU-05)
- `384beb2` Use touch-aware 'Reset? Tap again' confirmation copy on mobile (VU-04)
- `be43d1a` Format Rails validation errors and escape accent dot colors in Style tab (VU-03)
- `f517ebe` Expand mobile touch hit targets on error banner buttons (VU-09)
- `3c703db` Use ❚❚ pause glyph in Style tab preview button (VU-02)
- `36fd900` Use 1-column mobile onboarding picker with bottom player clearance (VU-01)

## AI Synthesis Prompt

```text
Onboard the existing knowledge and AI context for "Hack Club Manimator" (manimator) into its new spec KB.

1. Read `docs/onboarding-context.md` and every existing AI guide / markdown file listed below:
   - `AGENTS.md`
   - `EDITOR_SOUNDS.md`
   - `README.md`
   - `UI_STRESS_TEST_PR.md`
   - `UI_STRESS_TEST.md`

2. Synthesize durable facts without deleting or clobbering existing docs:
   - Update `docs/README.md` with accurate system map and quickstart commands.
   - Populate `docs/engineering-principles.md` with real invariants and verification commands.
   - Populate `docs/ui-ux-principles.md` (or mark headless/CLI-only if no UI exists).
   - Record consequential choices as ADRs under `docs/decisions/` and index them in `docs/decisions/README.md`.
   - Wire the `/~/spec/` dev adapter (adapters/rails/spec_dev_middleware.rb) so collaborators can browse without private access.
   - Keep enabled personal tools (spec) up to date via `./bin/spec-sync`.

3. Run `spec check --dir .` and resolve any broken links, missing `<!-- sources: ... -->` headers, or manifest drift.
```
