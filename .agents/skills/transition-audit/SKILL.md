---
name: transition-audit
description: >-
  Use this skill whenever asked to audit, verify, check, or polish UI and timeline
  transitions in manimator, or to hunt for flickers, jumps, judders, clipping,
  desyncs, or improper overlaps across FeatureDemo. Always executes on the linked
  remote machine with up to 6 parallel subagents scaled to change size and risk.
---

# Transition Integrity Audit

Runbook for enforcing Principle 2 ("Transition everything") and Principle 3
("Bias for physicality") of [`docs/ui-ux-principles.md`](../../../docs/ui-ux-principles.md)
with real-pointer Playwright + CDP telemetry, up to **6 parallel subagents**, and
60fps H.264 before/after clips.

## Remote-First Execution (Mandatory Default)

**Always run browser audits on the linked remote machine** (e.g., the 64 GB GitHub Codespace `manimator-codespace`), **never on the user's local laptop**, unless the user explicitly asks for a local run:

1. Call `t3_environment_links` first.
2. If a remote environment is linked and online:
   - Run the audit there via `delegate_task` (`target.environmentId = <remote-id>`) or move the thread via `t3_thread_handoff`.
   - Use `--max-slots=6` (auto-detected on remote/Codespace/32 GB+ hosts by `defaultMaxSlots()` in `script/transition_audit/env.mjs`).
3. If no remote environment is linked yet:
   - Do **not** silently launch headless Chromium locally. Call `t3_environment_link` (with a hint like `"manimator-codespace"`) and let the user connect the remote machine.

## Non-Blocking Workflow, Fast-Lane Slots & Per-Shard Isolation

- **Never block active work:** Audits never stall edits, merges, or feature work on `indy-main`. Use `bin/audit-all` for 2-wave `--changed=<S₀>` convergence and `bin/audit-indy-main` for automatic `Main Thread` (`indy-main`) → `Audit Thread: indy-audit` handoff.
- **Unified fast-lane browser semaphore:** `withBrowserSlot` runs at `priority: "high"` on the shared `/tmp/manimator-audit-browser-slots` (`AUDIT_BROWSER_SLOTS_DIR`) pool, writing `high-waiters/<pid>` while waiting so normal-priority `virtual-user-qa` callers yield `250ms` and 60fps transition shards never starve.
- **Per-shard isolated `FeatureDemo` scenes:** Passing `--shard=k/n` (or `AUDIT_SHARD=k/n`) automatically isolates each shard onto `dev!ui-transitions-shard-<k>@example.test` and `tmp/transition-audit/.session-shard-<k>.json`, eliminating cross-shard `409 Conflict` save races. Clean up shard rows afterward with `bin/transition-audit cleanup`.

## Read First

Before editing any UI transition code, read:
- `docs/ui-ux-principles.md` (Principles 1–3, Motion & feel)
- `docs/decisions/0039-pointer-capture-scrubbing.md`
- `docs/decisions/0041-in-place-object-selector.md`
- `docs/decisions/0042-sliding-filmstrip-shell.md`
- `docs/decisions/0051-frame-clock-easing-and-recorder.md`
- `docs/decisions/0070-inspector-in-the-row.md`
- `docs/decisions/0079-zoom-and-fold-on-the-timeline.md`
- `docs/decisions/0080-optimistic-framestore-splicing.md`
- `docs/decisions/0081-codemirror-undo-timeline-selection.md`
- `docs/decisions/0085-transition-integrity-audit.md`
- `docs/decisions/0086-floating-pill-inspector.md`
- `docs/decisions/0087-axis-reveal-emerge-then-lift.md`
- `docs/decisions/0089-remote-first-risk-scaled-audits.md`

## Change-Focused, Risk-Scaled Intensity

Always classify the diff that spawned the audit **before** fanning out subagents:

```bash
bin/transition-audit scope --changed --json
# Optional explicit base ref, intensity override, tunable agent cap (1..6), or focus string:
bin/transition-audit scope --changed=indy-main --intensity=auto --max-agents=4 --focus="inspector scroll restore" --json
```

`script/audit_scope.mjs` returns one of four intensity tiers, matched scenario groups, `bursts`, `recommendedShards`, `maxAgents`, and concrete `focusHints`:

| Intensity | Trigger (auto) | Groups | Parallel Subagents (up to 6) | Contact Sheets (`--bursts`) |
| --- | --- | --- | --- | --- |
| `skip` | 0 transition-relevant files changed | none | 0 (exit immediately) | no |
| `smoke` | 1–2 targeted files, ≤ 60 lines, no broad core files | matched only | 1–2 shards | off (fast telemetry) |
| `targeted` | 2–4 files, 61–250 lines, 1 broad file ≤ 120 lines, or 2–3 subsystems | matched only | 2–6 shards | on |
| `full` | ≥ 5 files, > 250 lines, ≥ 2 broad files, 1 broad file > 120 lines, ≥ 4 subsystems, or `script/transition_audit/` changed | all 6 groups (51 scenarios) | up to **6 parallel subagents** (`--shard=1/n` .. `--shard=n/n`, `n = recommendedShards ≤ maxAgents`) | on |

Use `--intensity=skip|smoke|targeted|full` and `--max-agents=1..6` as tunable knobs to control how much time and compute a given audit invests (e.g., `--max-agents=2` or `3` for quick low-risk checks, `--max-agents=6` for full pre-merge coverage).

## Non-Blocking Workflow (Audits Never Block Other Work)

- Audits — whether full-suite or targeted `--ids=` / `--group=` runs — must **never** block edits, merges, user requests, or other work.
- Always allow new changes to go in immediately while an audit is running; never pause or wait for an in-flight audit to finish before editing or responding.
- Cancel or let stale background runs finish on their own; treat results collected mid-edit as stale once source files change (the dev server serves JS/CSS/ERB live). If you want fresh telemetry after edits settle, kick off a non-blocking run in the background or on demand when asked.

## Up to 6 Parallel Subagents (Tunable Resource Knob)

Partition the 55 curated `FeatureDemo` scenarios with `--shard=k/n` or `--group=<name>`, fanning out **up to 6 parallel subagents** on the remote machine (`n = recommendedShards`, capped by `--max-agents=1..6`, `--shard=1/n` .. `--shard=n/n`):

- On the remote 64 GB host (`defaultMaxSlots() === 6`), all 6 shards run truly in parallel against `http://127.0.0.1:<port>` on the unified fast-lane `/tmp/manimator-audit-browser-slots` semaphore.
- Local fallback (only when explicitly requested by the user) caps the semaphore at `2` slots.
- Inspect the 6 groups with `bin/transition-audit list`.

### Subagent Brief Template

Give each shard subagent the exact `focusHints` from `bin/transition-audit scope --changed --json`:

> You are animation-audit shard `<k>/<n>` running on the remote host against `<baseUrl>` (always `http://127.0.0.1:<port>`, never `localhost`).
> - Shard flag: `--shard=<k>/<n>` (or `--group=<groups>` for `smoke`/`targeted`).
> - Intensity: `<intensity>` (`--bursts` when `targeted`/`full`).
> - **Change focus hints:** `<focusHints joined cleanly>` — scrutinize transitions touched by these changes first.
> - Command: `bin/transition-audit check --base-url=<baseUrl> --shard=<k>/<n> [--bursts] --fail-on=high --out=tmp/transition-audit/shard-<k>.json`
> - Visually inspect any generated contact sheets (`tmp/transition-audit/sheets/*.jpg`) for color flashes, rounded-cap seams, border pops, text reflows, and hover-ring jumps.
> - Never edit repo source files during discovery; return structured findings (scenario ID, severity, kind, timestamp, screenshot/sheet path, and suspected root cause).

## Quick CLI Reference

```bash
# Classify changed files & risk tier (fast, no browser)
bin/transition-audit scope --changed --json

# Run diff-scoped gate (exits in <100ms when no UI transition files changed)
bin/transition-audit check --changed --boot-server --fail-on=high

# Run against an already running server on a free port (never assume 3000)
bin/transition-audit setup --base-url=http://127.0.0.1:3022
bin/transition-audit check --base-url=http://127.0.0.1:3022 --changed --intensity=auto --fail-on=high

# Full 6-shard run on the remote host (each shard uses its own FeatureDemo scene)
bin/transition-audit check --base-url=http://127.0.0.1:3022 --shard=1/6 --bursts --max-slots=6

# Clean up throwaway dev!ui-transitions-shard-*@example.test rows & cache files
bin/transition-audit cleanup
```

`bin/ci` runs `bin/transition-audit check --changed --boot-server --fail-on=high` automatically (set `SKIP_TRANSITION_AUDIT=1` in environments without Chromium). Outputs live in gitignored `tmp/transition-audit/`.

## Visual Verification Rule

DOM telemetry (`DESYNC`, `OVERLAP`, `CLIP`, `JUMP`, `FLICKER`, `CUT`, `JUDDER`) misses pure visual glitches such as color/background flashes, rounded-cap seams, border pops, text reflows, and hover-ring jumps. At `targeted` and `full` intensity, always inspect contact sheets (`tmp/transition-audit/sheets/*.jpg`) and recorded `.mp4` clips.

## Fix-Loop Contract

For every transition bug you fix:
1. **Record `before` clip first (before editing code):**
   `bin/transition-audit record --phase=before --base-url=http://127.0.0.1:<port> --ids=<ID>`
2. **Fix one root cause per commit** — honor `still()` (`editor/reduced_motion.js`) in JS and `@media (prefers-reduced-motion: reduce)` in CSS.
3. **Verify unit & Rails suites:**
   - `node --import ./test/js/register.mjs --test 'test/js/**/*_test.mjs'`
   - `bin/rails test`
4. **Re-check telemetry & record `after` clip:**
   - `bin/transition-audit check --base-url=http://127.0.0.1:<port> --ids=<ID> --bursts`
   - `bin/transition-audit record --phase=after --base-url=http://127.0.0.1:<port> --ids=<ID>`
5. **Visually compare** before/after, update `tmp/transition-audit/log.md` (findings, commit SHA, clip links, open questions), and rebuild the gallery:
   `bin/transition-audit gallery --open`
6. **Prune raw burst JPEGs** (`rm -rf tmp/transition-audit/sheets`) once diagnosed and verified so disk stays small; keep compact JSON reports, logs, and MP4 clips.

## Constraints

- Always execute on the linked remote machine by default; never silently run browsers on the user's laptop.
- Always use real pointer/touch/wheel/keyboard input (never synthetic `.click()` on timeline elements).
- Never commit anything inside `tmp/`.
- Always write **"Hack Club"** with that exact capitalization.
- Stop your own dev server daemon when finished.
