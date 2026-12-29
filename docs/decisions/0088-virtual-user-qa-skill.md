# ADR-0088: Run 6-subagent virtual-user end-to-end QA with real MP4 exports and before/after clips

- **Status:** accepted
- **Date:** 2026-12-25
- **Deciders:** Hack Club / manimator maintainers

## Context

`bin/transition-audit` ([ADR-0085](0085-transition-integrity-audit.md)) verifies timeline and
inspector motion smoothness across `FeatureDemo`, and Minitest covers server models and
controllers, but neither walks the full user journey from homepage/onboarding through puzzle
selection (`config/demo_questions.yml`, `config/demos/`), authoring an original Manim scene,
verifying the 3-hour ship gate ([ADR-0052](0052-ship-gate-and-seal.md)), exporting a real MP4 via
WebCodecs ([ADR-0035](0035-webcodecs-mp4-export.md)), shipping (`POST /scenes/:id/ship`), and
verifying sealed immutability on both desktop and mobile viewports.

At the same time, running six parallel Playwright + Pyodide agents ad hoc risks exhausting laptop
memory, starving Puma's 3-thread pool, polluting a human dev account in `manimator_development`,
leaving gigabytes of raw screencast frames or ActiveStorage blobs on disk, or guessing on
ambiguous UX/product decisions instead of asking the user.

## Decision

We will maintain a reusable 6-subagent virtual-user QA harness under `script/virtual_user_qa/`
invoked via `bin/virtual-user-qa`, paired with the workspace skill at
`.agents/skills/virtual-user-qa/SKILL.md`:

- **Pure prompt, store, exit-gate, and report modules (`prompts.mjs`, `store.mjs`,
  `gallery.mjs`):** Dependency-free ESM modules unit-tested on Node ([ADR-0073](0073-node-tests-for-pure-modules.md))
  in `test/js/virtual_user_qa_test.mjs`. `prompts.mjs` parses `config/demo_questions.yml` and
  `config/proofs.yml` and deterministically selects 6 distinct puzzle prompts across 6 distinct
  areas and viewports (`desktop`, `laptop`, `mobile` touch) with broad workflow coverage.
- **Strict throwaway identity isolation (`dev!vuser-*@example.test`):** Every virtual user signs
  in through `POST /dev/auth` with an isolated email (`vuser-1@example.test` ..
  `vuser-6@example.test`). Both JS (`assertSafeVirtualUserIdentity`) and Ruby DB helpers assert
  `Rails.env.development?` and the `dev!vuser-` / `@example.test` identity guard so no human dev
  account or `dev!ui-transitions` is ever modified.
- **Unweakened 3-hour ship gate verification (`db.mjs`):** Virtual users verify that shipping is
  blocked in both the UI and API (`HTTP 422`) before 3 hours. Only then does `seed-hours` insert
  real 60-second `Heartbeat` rows for that throwaway scene (never bypassing or weakening
  `Scene#ship!` or `Scene::MIN_SHIP_SECONDS`), allowing a real WebCodecs MP4 export, upload,
  shipping, and `verify-ship` check (`in_review`, `ffprobe`-validated H.264 stream,
  `stays_as_shipped` immutability).
- **Concurrency & disk discipline (`browser.mjs`, `cleanup`, `prune`):** Reuses
  `script/transition_audit/env.mjs` and `harness.mjs` for Playwright/Chromium/`ffmpeg` discovery
  and real-pointer/touch helpers. Shares the cross-process fast-lane browser semaphore at
  `/tmp/manimator-audit-browser-slots` (`AUDIT_BROWSER_SLOTS_DIR`, capped at `defaultMaxSlots()`
  = `6` on remote/32 GB+ hosts and `2` locally) at `priority: "normal"` so high-priority 60fps
  `transition-audit` shards run ahead of heavy Pyodide/WebCodecs users. Compresses clips as
  compact H.264 (`-crf 26`), deletes raw JPEG frames immediately in `finally`, and synchronously
  calls `scene.video.purge` (destroying scenes before styles so `Style#prevent_destroy_if_shipped`
  stays respected) on `cleanup`.
- **Single-writer fix loop with evidence & open questions:** Subagents discover bugs and record
  `before` `.mp4` clips without editing repo source files. Clear bugs are fixed one root cause
  per commit with tests, transition audit gating, and `after` `.mp4` clips. Uncertain UX or
  product trade-offs are never guessed — they are logged with a `before` clip and explicit
  options in `questions.md` and `report.html`. `status --strict` enforces the exit criteria.
- **Gitignored outputs:** All activity logs, issue registries, clips, `log.md`, `questions.md`,
  and `report.html` live under `tmp/virtual-user-qa/<run-id>/` (never committed).

## Alternatives considered

- **Weakening `Scene::MIN_SHIP_SECONDS` via an env var or header:** Rejected — mutating the trust
  boundary ([ADR-0052](0052-ship-gate-and-seal.md), Principle 7) would stop testing the real gate
  and risk leaking a bypass into app code. Seeding real `Heartbeat` rows only for throwaway
  `dev!vuser-*` scenes in development keeps `Scene#ship!` untouched.
- **Letting all 6 subagents edit source code concurrently:** Rejected — causes merge conflicts,
  flaky concurrent test runs, and mixed-root-cause commits. Keeping subagents read-only on the
  repo while the coordinator fixes one root cause per commit keeps history clean and auditable.
- **Extending `bin/transition-audit` directly:** Rejected — `transition-audit` is a fast,
  diff-gated `FeatureDemo` telemetry suite run inside `bin/ci`; full 6-user onboarding + WebCodecs
  MP4 export runs take minutes and belong in an on-demand workflow that reuses its low-level
  helpers.

## Consequences

- Agents can reliably run full 6-user end-to-end QA passes against any worktree port with
  reproducible artifacts, side-by-side before/after video comparisons, and explicit open
  questions.
- The harness requires local Playwright, Chromium with H.264 WebCodecs support on `127.0.0.1`,
  and `ffmpeg`/`ffprobe` (reused from `script/transition_audit/env.mjs`).
- Related decisions: [ADR-0035](0035-webcodecs-mp4-export.md),
  [ADR-0039](0039-pointer-capture-scrubbing.md),
  [ADR-0052](0052-ship-gate-and-seal.md),
  [ADR-0073](0073-node-tests-for-pure-modules.md),
  [ADR-0077](0077-questions-from-files-not-idea-cards.md),
  [ADR-0083](0083-chained-animate-inspector.md),
  [ADR-0085](0085-transition-integrity-audit.md),
  [ADR-0089](0089-remote-first-risk-scaled-audits.md),
  [ADR-0090](0090-bidirectional-kb-codebase-audit.md).

## Evidence

- `bin/virtual-user-qa`
- `script/virtual_user_qa/{prompts,store,gallery,db,browser,cli}.mjs`
- `test/js/virtual_user_qa_test.mjs`
- `.agents/skills/virtual-user-qa/SKILL.md`
- `AGENTS.md` (`## Testing & verifying`)
