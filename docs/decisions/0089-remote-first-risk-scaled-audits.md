# ADR-0089: Run audits remote-first, non-blocking, with 6 parallel subagents, fast-lane slots, and 2-wave convergence

- **Status:** accepted
- **Date:** 2026-12-25
- **Deciders:** Hack Club / manimator maintainers

## Context

Both `bin/transition-audit` ([ADR-0085](0085-transition-integrity-audit.md)) and
`bin/virtual-user-qa` ([ADR-0088](0088-virtual-user-qa-skill.md)) drive real Chromium instances
with Pyodide workers, WebCodecs MP4 encoding, and `ffmpeg` screencast compression, alongside
`bin/kb-audit` ([ADR-0090](0090-bidirectional-kb-codebase-audit.md)). Running browser audits
locally clogs developer laptops (RAM, CPU, and tight disk space) and forces a low 2-browser
concurrency cap. Meanwhile, running 6 parallel `transition-audit` shards against one shared
`FeatureDemo` row caused `409 Conflict` optimistic-concurrency races, running audits serially
stalled active development on `indy-main`, and unbounded audit-fix-reaudit loops risked churn.

At the same time, running all 55 transition scenarios and all 6 end-to-end shipped-video journeys
for a small, low-risk edit wastes time, while skipping or running unfocused checks on a broad or
high-risk change misses real regressions. All three audits need to focus intelligently on the work that
spawned them and scale intensity to change size and risk.

## Decision

We will standardize `.agents/skills/{transition-audit,virtual-user-qa,kb-audit}/SKILL.md` on six shared rules:

- **Non-blocking workflow:** Audits never stall edits, merges, or other work on `indy-main`.
  Feature work stays on `Main Thread` (`indy-main`) while audits run asynchronously on
  `Audit Thread: indy-audit` (or remote subagents) and merge back once converged.
- **Unified fast-lane browser semaphore & per-shard isolated `FeatureDemo` scenes:**
  `withBrowserSlot` (`transition-audit`, `priority: "high"`) and `withQaBrowserSlot`
  (`virtual-user-qa`, `priority: "normal"`) share one cross-process slot directory at
  `/tmp/manimator-audit-browser-slots` (`AUDIT_BROWSER_SLOTS_DIR`). High-priority waiters register
  `high-waiters/<pid>` (cleaning stale PIDs) and normal callers yield `250ms` while any live
  high-priority waiter exists so 60fps transition shards run ahead of heavy Pyodide/WebCodecs
  users. Each `--shard=k/n` isolates its own `dev!ui-transitions-shard-<k>@example.test` user,
  `FeatureDemo` scene, and `.session-shard-<k>.json` cache (`bin/transition-audit cleanup` purges
  them), eliminating cross-shard `409 Conflict` races.
- **2-Wave `--changed=<S₀>` + `docs/` topological sink convergence (`bin/audit-all`):**
  `bin/audit-all scope --changed=<ref> --json` plans all three audits in `<100ms`, emits
  `sinkOnly: true` when only `docs/`/KB files changed (skipping browser audits), and structures
  convergence into Wave 1 (parallel active audits + code fixes), Wave 2
  (`bin/audit-all plan-wave --since=<S₀> --json` cross-checking only files touched by Wave 1
  fixes), and a final `docs/` topological sink sealed by `bin/kb-audit check --fail-on=med`.
- **Two-thread `Main Thread` (`indy-main`) → `Audit Thread: indy-audit` auto-audit handoff
  (`bin/audit-indy-main`):** Non-blocking git hooks (`post-commit`, `post-merge`, `post-rewrite`,
  chaining any existing `.local` hook, bypassable via `MANIMATOR_SKIP_AUTO_AUDIT=1`) evaluate the
  `lastAuditedSha..HEAD` delta on `indy-main`, auto-advance `lastAuditedSha` when all 3 audits
  skip, and otherwise spawn `t3 thread send <mainThreadId> <prompt>` detached (`<150ms`) with the
  pre-computed `bin/audit-all` scope and handoff instructions for `Audit Thread: indy-audit`
  (`git merge indy-main` on `manimator-codespace`, or `/tmp/manimator-indy-main-<headSha>.patch`
  when triggered locally). Thread IDs auto-discover via `t3 thread list --project <repo> --json`
  whenever unset.

- **Remote-first execution by default:** Whenever an audit skill runs, agents check
  `t3_environment_links` first and execute on the linked remote machine (such as the 64 GB,
  16-core GitHub Codespace `manimator-codespace`) via `delegate_task` (`target.environmentId`) or
  `t3_thread_handoff`. If no remote machine is linked, agents call `t3_environment_link` instead
  of silently launching headless Chromium locally. Local execution happens only when explicitly
  requested. `defaultMaxSlots()` in `script/transition_audit/env.mjs` auto-scales the browser
  semaphore to `6` slots on Codespace/remote/32 GB+ hosts (keeping `2` locally).
- **Up to 6 parallel subagents (tunable resource knob):** Both the animation audit
  (`--shard=1/n` .. `--shard=n/n`) and the virtual-user QA audit (`vuser-1..vuser-6`) run **up to
  6 parallel subagents** concurrently against `http://127.0.0.1:<port>`. `--max-agents=1..6` lets
  callers tune how much compute/time to invest in any given audit while auto-scaling handles
  routine diffs.
- **Shared diff-aware, risk-scaled scoping (`script/audit_scope.mjs`):** A single zero-dependency
  pure module (unit-tested on Node in `test/js/audit_scope_test.mjs`) classifies changed files,
  diff line counts, broad high-risk files, and touched subsystems into four intensity tiers for
  both audits, exposed via `bin/transition-audit scope` and `bin/virtual-user-qa scope`:
  - `skip` — 0 relevant files changed (0 shards/agents, exits immediately).
  - `smoke` — 1–2 targeted files, ≤ 60 lines, no broad core files (1–2 shards / 1–2 focused
    personas; `--bursts` off; `requireShip` only if ship/style-lock/engine/auth touched).
  - `targeted` — 2–4 files, 61–250 lines, 1 broad file ≤ 120 lines, or 2–3 subsystems (2–6 shards
    / 2–4 personas covering desktop + mobile when CSS/shared UI changed; `--bursts` on).
  - `full` — ≥ 5 files, > 250 lines, ≥ 2 broad files, 1 broad file > 120 lines, ≥ 4 subsystems, or
    audit harness changes (**6 parallel shards / all 6 virtual users**, `--bursts` on,
    `requireShip: true`).
  Both CLIs accept `--intensity=auto|skip|smoke|targeted|full`, `--max-agents=1..6`, and
  `--focus="<reason>"` so the subagent briefs always highlight the exact changes that spawned the
  audit and match resource investment to risk.

Additionally, dogfooding fixes rolled into the same update:
- `TRANSITION_RULES` matches `app/views/editors/*` (previously `app/views/editor/`, missing Rails'
  plural directory name).
- `resolveChromiumPath` probes Linux system Chrome paths (`/opt/google/chrome/chrome`,
  `/usr/bin/google-chrome*`) for Codespaces/cloud runners.
- `bin/virtual-user-qa init` queries `Pledge.taken` (unless `--offline`) to avoid assigning
  prompts that have already hit `Pledge::PER_QUESTION` (which `story_controller.js#loadQuestions()`
  rightfully skips).
- `browser.mjs` targets `[data-editor-target="shipButton"], .app__ship:not(.app__ship--dev)` and
  opens the mobile `.goal__dial` when needed so hidden dev-only `approve (dev)` buttons never
  shadow the real Ship button on narrow screens.

## Alternatives considered

- **Always run full 6-subagent suites on every commit:** Rejected — adds unnecessary runtime and
  compute overhead for tiny, isolated edits.
- **Keep separate scoping tables per CLI:** Rejected — violates *"extract before the second copy"*
  (`docs/engineering-principles.md`) and would let transition and virtual-user risk tiers drift.
- **Allow silent fallback to local Chromium when remote is unlinked:** Rejected — risks clogging
  the user's laptop unexpectedly when they explicitly want audits offloaded to the cloud box.

## Consequences

- Small, low-risk changes get fast, focused `smoke` verification without running all 55 scenarios
  or shipping 6 MP4 videos; broad or high-risk changes automatically escalate to all 6 parallel
  subagents on the remote machine.
- All three skills enforce the exact same remote-first, change-focused workflow and share one tested
  scoping table.
- Related decisions: [ADR-0073](0073-node-tests-for-pure-modules.md),
  [ADR-0085](0085-transition-integrity-audit.md),
  [ADR-0088](0088-virtual-user-qa-skill.md),
  [ADR-0090](0090-bidirectional-kb-codebase-audit.md).

## Evidence

- `bin/audit-all` and `script/audit_all.mjs`
- `bin/audit-indy-main` and `script/audit_indy_main.mjs`
- `script/audit_scope.mjs`
- `test/js/audit_scope_test.mjs`
- `script/transition_audit/{env,changed,harness,scenarios,cli}.mjs`
- `script/virtual_user_qa/{prompts,db,browser,store,cli}.mjs`
- `.agents/skills/{transition-audit,virtual-user-qa,kb-audit}/SKILL.md`
- `AGENTS.md` (`## Testing & verifying`)
