# ADR-0085: Verify UI transition smoothness with real-pointer telemetry and before/after clips

- **Status:** accepted
- **Date:** 2026-12-25
- **Deciders:** Hack Club / manimator maintainers

## Context

`docs/ui-ux-principles.md` makes *"Transition everything"* (Principle 2) and
*"Bias for physicality"* (Principle 3) core product standards, especially across
the timeline's overlapping DOM layers (in-row inspectors, `AxisReveal` drawers,
`segswitch` thumbs, scroll-driven row folding, optimistic play splicing, and
async Pyodide re-bakes).

In practice, our most disruptive regressions — phase drift between `clipPath`
and `transform`, single-frame rebuild flashes, wall-clock vs compositor
interruption snaps, scrollbar desyncs, and trailing synthetic touch clicks —
are completely invisible to Minitest integration tests (there are no system
tests) and to synthetic `.click()` smoke checks (`ADR-0039`, `ADR-0051`).

After running an exhaustive ad-hoc transition audit in `tmp/transition-audit/`
that uncovered and fixed 49 findings across 56 commits, we needed that workflow
to be checked in, repeatable, portable across worktrees, and easy for both
humans and agents to run regularly.

## Decision

We will maintain a permanent, dependency-free transition integrity audit suite
under `script/transition_audit/` invoked via `bin/transition-audit`, paired with
the workspace skill at `.agents/skills/transition-audit/SKILL.md`:

- **Pure anomaly analyzer (`script/transition_audit/analyze.mjs`):** Zero DOM or
  Playwright imports so all 17 detector rules (`DESYNC`, `OVERLAP`, `CLIP`,
  `JUMP`, `FLICKER`, `CUT`, `JUDDER`, plus row-height oscillation checks) and
  severity/exit-code filtering are unit-tested directly on Node (`ADR-0073`) in
  `test/js/transition_audit_test.mjs`.
- **Real-pointer Playwright + CDP harness (`harness.mjs`, `env.mjs`):** Drives
  an isolated throwaway `dev!ui-transitions` user's `FeatureDemo` scene with
  real mouse, touch, wheel, and keyboard input, resolving Playwright, cached
  Chromium, `ffmpeg`/`ffprobe`, and user/scene IDs dynamically from env vars or
  local discovery (no hardcoded IDs or machine-specific paths). Passing
  `--boot-server` spawns an isolated ephemeral Rails server on a free port with
  its own PID file under `tmp/transition-audit/` and shuts it down on exit.
- **Diff-aware gating (`changed.mjs`, `config/ci.rb`, `AGENTS.md`):**
  `--changed[=REF]` maps modified paths (`picking.js`, `axis_reveal.js`,
  `segswitch.js`, `inspector_band.js`, `args*.js`, `animate_chain*.js`,
  `pan.js`, `playback.js`, `reduced_motion.js`, `editor_controller.js`,
  `app.css`, `app/views/editors/*`) to the affected scenario groups and exits `0`
  in under 100ms before booting a browser or server when no UI transition files
  changed. `config/ci.rb` runs `bin/transition-audit check --changed
  --boot-server --fail-on=high` (bypassable via `SKIP_TRANSITION_AUDIT=1`), and
  `AGENTS.md` requires the same check on editor UI changes plus adding a
  scenario in `scenarios.mjs` for new timeline/inspector transitions.
- **Curated, shardable catalog (`scenarios.mjs`):** 55 `FeatureDemo` scenarios
  across desktop (`1440×900`), mobile (`390×844` touch), and reduced motion,
  organized into 6 groups with deterministic `--shard=k/n` partitioning. Parallel
  runs run at up to 6 shards on the unified fast-lane `/tmp/manimator-audit-browser-slots`
  pool (see [ADR-0089](0089-remote-first-risk-scaled-audits.md); 2 slots locally).
- **Evidence & gallery (`record`, `gallery.mjs`):** Records real-timestamp
  60fps H.264 before/after `.mp4` clips via CDP `Page.startScreencast` +
  `ffmpeg` (recording the actual git SHA in `manifest-<phase>.json`), validates
  each clip with `ffprobe`, and generates a dark-mode interactive HTML comparison
  gallery (`log.html`) with slow-motion (`0.25×` / `0.5×` / `1×`) and Sync Play.
  It parses `tmp/transition-audit/log.md` when present and otherwise synthesizes
  items from `report.json` and `SCENARIOS`.
- **Gitignored outputs:** Reports, contact sheets, clips, cached session IDs,
  and galleries always write under `tmp/transition-audit/` (never committed).

## Alternatives considered

- **Rails system tests (Capybara/Selenium):** Rejected — adds heavyweight Ruby
  browser dependencies, doesn't expose CDP `Page.startScreencast`, and runs
  poorly against our streaming Pyodide worker and multi-worktree ports.
- **Extending `script/verify_editor_browser.mjs`:** Rejected — that script is a
  fast smoke check for basic wiring and functional state, whereas transition
  auditing needs per-frame `rAF` telemetry, mutating `FeatureDemo` resets, video
  encoding, contact sheets, and shardable parallel runs.
- **Checking generated clips/HTML into git:** Rejected — MP4s and burst JPEGs
  would bloat repository history; keeping the harness and catalog in git while
  writing outputs to `tmp/transition-audit/` keeps clones small.
- **Unbounded parallel browser fan-out (12+ agents):** Rejected — launching a
  dozen headless Chromium instances exhausts laptop memory and starves Puma,
  which introduces false-positive `rAF` timing jitter.

## Consequences

- Any contributor or agent can run `bin/transition-audit setup`,
  `bin/transition-audit check`, `bin/transition-audit record`, and
  `bin/transition-audit gallery --open` against any worktree's dev server port.
- Telemetry rules stay honest because `analyze.mjs` and `SCENARIOS` sharding run
  on Node in milliseconds as part of the JS unit test suite.
- `bin/transition-audit` requires a local Playwright + Chromium installation and
  `ffmpeg` (optional for `check`, required for `record`); `env.mjs` fails loudly
  with actionable env-var hints if any tool is missing.
- Real-device iOS Safari quirks (momentum coasting, rubber-band overscroll,
  software-keyboard viewport resizing) remain outside headless Chromium and
  still need occasional manual spot checks.
- Related decisions: [ADR-0039](0039-pointer-capture-scrubbing.md),
  [ADR-0051](0051-frame-clock-easing-and-recorder.md),
  [ADR-0070](0070-inspector-in-the-row.md),
  [ADR-0073](0073-node-tests-for-pure-modules.md),
  [ADR-0080](0080-optimistic-framestore-splicing.md),
  [ADR-0081](0081-codemirror-undo-timeline-selection.md).

## Evidence

- `bin/transition-audit`
- `script/transition_audit/{env,changed,analyze,harness,scenarios,gallery,cli}.mjs`
- `test/js/transition_audit_test.mjs`
- `config/ci.rb`
- `.agents/skills/transition-audit/SKILL.md`
- `AGENTS.md` (`## Testing & verifying`)
