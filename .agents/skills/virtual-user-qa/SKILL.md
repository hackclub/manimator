---
name: virtual-user-qa
description: >-
  Use this skill whenever asked to run end-to-end virtual-user QA across manimator
  with up to 6 independent parallel subagents (onboarding, puzzle animation creation,
  WebCodecs MP4 export, 3h ship-gate verification, shipping, bug-fixing with
  before/after videos, and open-question logging). Always executes on the linked
  remote machine with intensity scaled to change size and risk.
---

# Virtual-User End-to-End QA Loop

Runbook for validating manimator end-to-end with **up to 6 independent parallel virtual-user subagents**
acting as real teenagers in isolated browser contexts (`http://127.0.0.1:<port>`, never `localhost`),
always executed on the **linked remote machine** and scoped to the work that spawned the audit.

## Remote-First Execution (Mandatory Default)

**Always run virtual-user QA on the linked remote machine** (e.g., the 64 GB GitHub Codespace `manimator-codespace`), **never on the user's local laptop**, unless the user explicitly requests a local run:

1. Call `t3_environment_links` first.
2. If a remote environment is linked and online:
   - Dispatch the QA run there via `delegate_task` (`target.environmentId = <remote-id>`) or move the thread via `t3_thread_handoff`.
   - On the remote 64 GB host, `defaultMaxSlots()` automatically raises the browser semaphore from `2` to **`6`** so all 6 virtual-user subagents run truly in parallel.
3. If no remote environment is linked yet:
   - Do **not** silently launch headless Chromium locally. Call `t3_environment_link` (with a hint like `"manimator-codespace"`) so the user can connect the remote machine.

## Non-Blocking Workflow & Coordination

- **Never block active work:** Audits never stall edits, merges, or feature work on `indy-main`. Run QA asynchronously via `Audit Thread: indy-audit` (triggered automatically via `bin/audit-indy-main` hooks on `indy-main` → `Main Thread` → `Audit Thread: indy-audit`) or remote subagents.
- **Unified fast-lane browser semaphore:** `withQaBrowserSlot` shares `/tmp/manimator-audit-browser-slots` (`AUDIT_BROWSER_SLOTS_DIR`) with `transition-audit` at `priority: "normal"`, yielding `250ms` whenever any live high-priority `transition-audit` shard is queued (`high-waiters/<pid>`).
- **2-Wave `--changed=<S₀>` + `docs/` sink convergence (`bin/audit-all`):** Run `bin/audit-all scope --changed=<ref> --json` before Wave 1 and `bin/audit-all plan-wave --since=<S₀> --json` for Wave 2 delta cross-checks; docs-only diffs emit `sinkOnly: true` and skip browser audits, sealing with `bin/kb-audit check --fail-on=med`.

## Read First

Before starting a run or fixing any bug, read:
- `AGENTS.md`
- `docs/engineering-principles.md`
- `docs/ui-ux-principles.md`
- `docs/decisions/0052-ship-gate-and-seal.md`
- `docs/decisions/0077-questions-from-files-not-idea-cards.md`
- `docs/decisions/0085-transition-integrity-audit.md`
- `docs/decisions/0088-virtual-user-qa-skill.md`
- `docs/decisions/0089-remote-first-risk-scaled-audits.md`
- `.agents/skills/transition-audit/SKILL.md`
- `tmp/kb_comments.jsonl` (if present)

## Change-Focused, Risk-Scaled Intensity

Before initializing a run, classify the diff that spawned the audit:

```bash
bin/virtual-user-qa scope --changed --json
# Optional explicit base ref, intensity override, tunable agent cap (1..6), or focus string:
bin/virtual-user-qa scope --changed=indy-main --intensity=auto --max-agents=4 --focus="mobile ship dial" --json
```

`script/audit_scope.mjs` maps changed files to affected personas, `requireShip`, `maxAgents`, `focusHints`, and one of four intensity tiers:

| Intensity | Trigger (auto) | Virtual Users (up to 6) | `requireShip` (3h gate + WebCodecs MP4 + immutability) |
| --- | --- | --- | --- |
| `skip` | 0 user-facing / backend QA-relevant files changed | 0 (exit immediately) | no |
| `smoke` | 1–2 targeted files, ≤ 60 lines, no broad core files | 1–2 matched personas focused on the changed area | only if ship/style-lock/engine/auth touched |
| `targeted` | 2–4 files, 61–250 lines, 1 broad file ≤ 120 lines, or 2–3 subsystems | 2–4 matched personas (desktop + mobile when CSS/shared UI changed) | only if ship/style-lock/engine/auth touched |
| `full` | ≥ 5 files, > 250 lines, ≥ 2 broad files, 1 broad file > 120 lines, ≥ 4 subsystems, or `script/virtual_user_qa/` changed | up to **6 parallel virtual users** (`vuser-1..vuser-6`, capped by `--max-agents=1..6`) | **yes** (assigned users must ship valid MP4s!) |

Treat `--intensity=skip|smoke|targeted|full` and `--max-agents=1..6` as tunable resource knobs: keep routine low-risk diffs at 1–2 agents, scale up to 6 parallel agents for broad or high-risk work.

## Quickstart & CLI Reference

```bash
bin/virtual-user-qa scope --changed --focus="describe change" --json
bin/virtual-user-qa check-env --base-url=http://127.0.0.1:3026
bin/virtual-user-qa init --run-id=qa-1 --base-url=http://127.0.0.1:3026 --changed --intensity=auto --focus="describe change"
bin/virtual-user-qa plan --run-id=qa-1
bin/virtual-user-qa seed-hours --hca-id=dev!vuser-1@example.test --scene-id=123
bin/virtual-user-qa verify-ship --hca-id=dev!vuser-1@example.test --scene-id=123
bin/virtual-user-qa log-issue --run-id=qa-1 --title="..." --severity=high --category=functional --status=open --reporter=vuser-1 --before=/path/to/before.mp4
bin/virtual-user-qa gallery --run-id=qa-1 --open
bin/virtual-user-qa status --run-id=qa-1 --strict
bin/virtual-user-qa prune --run-id=qa-1
bin/virtual-user-qa cleanup
```

`init` automatically queries `Pledge.taken` (unless `--offline` is passed) to exclude prompts that have reached `Pledge::PER_QUESTION` so every assigned puzzle is genuinely selectable in `/start/questions`.

All run artifacts live under gitignored `tmp/virtual-user-qa/<run-id>/`:
- `run.json` — metadata, intensity tier, `focusHints`, `changedFiles`, `requireShip`, and assigned personas
- `users/vuser-<k>/activity.json` + `activity.md` — timestamped actions, routes, timings, errors, gate & ship status
- `issues/issues.json` — canonical deduplicated issues (`VU-01`, `VU-02`, …)
- `clips/VU-XX-before.mp4` + `clips/VU-XX-after.mp4` — compact H.264 evidence clips
- `log.md`, `questions.md`, and `report.html` (dark-mode comparison gallery with Sync Play & slow-mo)

## Orchestration Loop (Up to 6 Parallel Subagents)

### Phase 0 — Remote Setup
1. Verify you are executing on the linked remote host (`t3_environment_links`).
2. Boot an isolated Rails dev daemon bound to `127.0.0.1` on a free port (e.g. `3026`). Never assume port `3000` and never stop servers on other ports.
3. Run `bin/virtual-user-qa cleanup`, `check-env`, and `init --run-id=<id> --base-url=http://127.0.0.1:3026 --changed --intensity=auto --focus="<task summary>"`.
4. Read `tmp/virtual-user-qa/<id>/run.json`. At `full` intensity all 6 personas (`vuser-1..vuser-6`) are assigned distinct open `puzzle.slug` values across distinct areas and viewports (`desktop`, `laptop`, `mobile` touch); at `smoke`/`targeted` only the affected personas run.

### Phase 1 — Parallel Subagent Discovery & Focused Journeys
Spawn **one subagent per persona in `run.json`** (all **6 in parallel** at `full` intensity).
- **Concurrency:** Wrap Playwright inside `withQaBrowserSlot(fn)` from `script/virtual_user_qa/browser.mjs` (auto-defaults to `6` slots on the remote host, `2` locally).
- **Zero concurrent repo edits:** Subagents must **never** edit repository source files or run `git commit`. They only write scripts/outputs under `tmp/virtual-user-qa/<run-id>/users/vuser-<k>/` and `.mp4` clips under `tmp/virtual-user-qa/<run-id>/clips/`.
- **Focus first:** Start each subagent's verification directly on `run.focusHints` and the changed behavior, then finish its assigned persona workflow (and full ship-gate + WebCodecs MP4 + immutability check whenever `run.requireShip` is `true`).

### Phase 2 — Triage, Fix (One Commit Per Root Cause), & Re-Verify
1. Deduplicate findings and record canonical issues (`VU-01`, …) via `bin/virtual-user-qa log-issue`.
2. **Clear, confident fixes:**
   - Ensure `clips/<ID>-before.mp4` exists, is valid H.264, and clearly shows the bug before changing code.
   - Fix **one root cause per commit** with unit/Rails tests, honoring `still()` / `@media (prefers-reduced-motion: reduce)` for motion edits, and updating docs/ADRs if consequential.
   - Run the risk-scaled `bin/transition-audit check --changed --boot-server --fail-on=high` whenever editor UI/transition files change.
   - Run `node --import ./test/js/register.mjs --test 'test/js/**/*_test.mjs'`, `bin/rails test`, and `bin/rubocop`.
   - Commit the fix, re-verify on `http://127.0.0.1:<port>`, record `clips/<ID>-after.mp4`, and update the issue (`--status=fixed --commit=<SHA> --after=...`).
3. **Uncertain issues (ambiguous UX/design call, product trade-off, architectural risk):**
   - Do **not** guess. Ensure `clips/<ID>-before.mp4` shows the issue and log `--status=question --question="..." --options="Option A||Option B"` into `log.md`, `questions.md`, and `report.html`.

### Phase 3 — Strict Exit Gate
Run:
```bash
bin/virtual-user-qa gallery --run-id=<id>
bin/virtual-user-qa status --run-id=<id> --strict
bin/virtual-user-qa prune --run-id=<id>
```
If any persona in `run.json` failed its check (or lacked ship verification when `run.requireShip === true`), resume that subagent until `status --strict` exits `0`.

### Phase 4 — Cleanup & Final Verification
1. Run `bin/virtual-user-qa cleanup` (synchronously purges throwaway `dev!vuser-*@example.test` DB rows and MP4 blobs while keeping `tmp/virtual-user-qa/<id>/` reports and clips).
2. Stop ONLY your own QA dev server PID.
3. Run JS tests, `bin/rails test`, `bin/rubocop`, and `bin/transition-audit check --changed --boot-server --fail-on=high`.
4. Confirm `git status` is clean (nothing inside `tmp/` committed).
5. Report all virtual-user outcomes, fixed issues (commit SHA + before/after clip paths + `report.html`), and every open question from `questions.md`.

## Subagent Brief Template

> You are `<persona.id>` (`<persona.email>`, HCA ID `<persona.hcaId>`) running an end-to-end virtual-user QA session on the remote host against `<baseUrl>` (always `127.0.0.1`, never `localhost`).
> - Intensity: `<run.intensity>` | `requireShip`: `<run.requireShip>`
> - Viewport: `<persona.viewport>` | Start path: `<persona.startPath>`
> - Assigned puzzle: `<persona.puzzle.slug>` (`<persona.puzzle.area>`) — "<persona.puzzle.question>"
> - **Change focus hints (test these FIRST and deepest):** `<run.focusHints>`
> - Workflow focus: `<persona.focus>`
>
> Rules:
> 1. Never edit repo source files or commit. Write outputs under `tmp/virtual-user-qa/<run-id>/users/<persona.id>/` and clips under `tmp/virtual-user-qa/<run-id>/clips/`.
> 2. Wrap browser work in `withQaBrowserSlot(fn)` from `script/virtual_user_qa/browser.mjs` (auto-defaults to 6 slots on remote hosts).
> 3. Use real pointer/touch input (never synthetic `.click()` on timeline elements or `story__hold`).
> 4. Record compact H.264 before clips (`clips/<persona.id>-bug-<n>-before.mp4`) for every bug, error, layout defect, transition glitch, or UX/copy issue found.
> 5. When `requireShip` is `true`, author a clean ~8–15s Manim puzzle animation, verify the 3h ship gate (UI disabled + `POST /scenes/:id/ship` HTTP 422), run `bin/virtual-user-qa seed-hours`, export & ship a real WebCodecs MP4 via the UI, and verify with `bin/virtual-user-qa verify-ship`.
> 6. Flush `activity.json` and `activity.md` and return a structured report.

## Constraints

- Always execute on the linked remote machine by default; never silently run browsers on the user's laptop.
- Never weaken `Scene#ship!` or `Scene::MIN_SHIP_SECONDS`.
- Never touch `dev!local`, `dev!ui-transitions`, or any non-`vuser` user.
- Delete raw screencast frame directories immediately and run `cleanup` to synchronously purge ActiveStorage MP4 blobs.
- Never commit anything inside `tmp/`.
- Always write **"Hack Club"** with that exact capitalization.
