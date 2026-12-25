---
name: virtual-user-qa
description: >-
  Use this skill whenever asked to run end-to-end virtual-user QA across manimator
  with 6 independent subagents (onboarding, puzzle animation creation, WebCodecs MP4
  export, 3h ship-gate verification, shipping, bug-fixing with before/after videos,
  and open-question logging).
---

# Virtual-User End-to-End QA Loop

Runbook for validating manimator end-to-end with **6 independent virtual-user subagents**
acting as real teenagers on isolated browser contexts (`http://127.0.0.1:<port>`, never `localhost`),
from onboarding through puzzle animation authoring, 3-hour ship-gate verification, real WebCodecs
MP4 export, shipping (`POST /scenes/:id/ship`), bug-fixing with compact H.264 before/after clips,
and logging uncertain product/design calls as open questions.

## Read First

Before starting a run or fixing any bug, read:
- `AGENTS.md`
- `docs/engineering-principles.md`
- `docs/ui-ux-principles.md`
- `docs/decisions/0052-ship-gate-and-seal.md`
- `docs/decisions/0077-questions-from-files-not-idea-cards.md`
- `docs/decisions/0085-transition-integrity-audit.md`
- `docs/decisions/0086-virtual-user-qa-skill.md`
- `.agents/skills/transition-audit/SKILL.md`
- `tmp/kb_comments.jsonl` (if present)

## Quickstart & CLI Reference

```bash
export PATH="$HOME/.rbenv/shims:$PATH"
bin/virtual-user-qa check-env --base-url=http://127.0.0.1:3026
bin/virtual-user-qa init --run-id=dogfood-1 --base-url=http://127.0.0.1:3026
bin/virtual-user-qa plan --run-id=dogfood-1
bin/virtual-user-qa seed-hours --hca-id=dev!vuser-1@example.test --scene-id=123
bin/virtual-user-qa verify-ship --hca-id=dev!vuser-1@example.test --scene-id=123
bin/virtual-user-qa log-issue --run-id=dogfood-1 --title="..." --severity=high --category=functional --status=open --reporter=vuser-1 --before=/path/to/before.mp4
bin/virtual-user-qa gallery --run-id=dogfood-1 --open
bin/virtual-user-qa status --run-id=dogfood-1 --strict
bin/virtual-user-qa prune --run-id=dogfood-1
bin/virtual-user-qa cleanup
```

All run artifacts live under gitignored `tmp/virtual-user-qa/<run-id>/`:
- `run.json` — run metadata and the 6 assigned personas/puzzle prompts
- `users/vuser-<k>/activity.json` + `activity.md` — timestamped actions, routes, timings, errors, gate & ship status
- `issues/issues.json` — canonical deduplicated issues (`VU-01`, `VU-02`, …)
- `clips/VU-XX-before.mp4` + `clips/VU-XX-after.mp4` — compact H.264 evidence clips
- `log.md` — human-readable summary table of all 6 virtual users and all issues
- `questions.md` — uncertain design/product questions paused pending user input
- `report.html` — interactive dark-mode comparison gallery with Sync Play and slow-motion controls

## Orchestration Loop (6 Subagents)

### Phase 0 — Isolated Setup
1. Pick a free dev port (e.g., `3026`). **Never assume port `3000` and never stop servers on other ports.**
2. Boot your own Rails dev daemon bound to `127.0.0.1`:
   ```bash
   export PATH="$HOME/.rbenv/shims:$PATH"
   mkdir -p tmp/virtual-user-qa tmp/pids
   bin/rails server -b 127.0.0.1 -p 3026 -P tmp/pids/vuser-qa-3026.pid > tmp/virtual-user-qa/server-3026.log 2>&1
   ```
3. Run `bin/virtual-user-qa cleanup` (clears any stale `dev!vuser-*@example.test` records only), `check-env`, and `init --run-id=<id> --base-url=http://127.0.0.1:3026`.
4. Read `tmp/virtual-user-qa/<id>/run.json`. Verify all 6 personas have distinct `puzzle.slug` values across distinct areas, both desktop/laptop and mobile (`390×844` touch) viewports, and throwaway identities `dev!vuser-1@example.test` .. `dev!vuser-6@example.test`.

### Phase 1 — Parallel 6-Subagent Discovery & End-to-End Journeys
Spawn **6 distinct subagents** (one per persona in `run.json`).
- **Concurrency & Memory Cap:** Every subagent wraps its Playwright session in `withQaBrowserSlot(fn, { maxSlots: 2 })` from `script/virtual_user_qa/browser.mjs` so at most 2 Chromium + Pyodide instances run concurrently (protects laptop RAM and Puma's 3-thread pool).
- **Zero concurrent repo edits:** Subagents must **never** edit repository source files or run `git commit`. They only write temporary scripts/outputs under `tmp/virtual-user-qa/<run-id>/users/vuser-<k>/` and `.mp4` clips under `tmp/virtual-user-qa/<run-id>/clips/`.
- Each subagent walks the full real-pointer/touch journey from onboarding to shipping, verifying the 3-hour gate before calling `seed-hours`, exporting a real WebCodecs MP4, shipping via `POST /scenes/:id/ship`, verifying `in_review` + immutability with `verify-ship`, recording a compact H.264 **before** `.mp4` clip for every bug/friction issue it hits, and saving `activity.json` + `activity.md`.

### Phase 2 — Triage, Fix (One Commit Per Root Cause), & Re-Verify
When subagents return:
1. Deduplicate findings and record every canonical issue (`VU-01`, …) via `bin/virtual-user-qa log-issue`.
2. **Clear, confident fixes:**
   - Ensure `clips/<ID>-before.mp4` exists, is valid H.264, and clearly shows the bug before changing code.
   - Fix **one root cause per commit** with relevant Minitest or Node JS unit tests, honoring `still()` / `@media (prefers-reduced-motion: reduce)` for motion edits, and updating docs/ADRs if consequential.
   - Run `bin/transition-audit check --changed --boot-server --fail-on=high` whenever editor UI/transition files change (`editor_controller.js`, `app/javascript/editor/*`, `app.css`, `app/views/editor/*`).
   - Run `node --import ./test/js/register.mjs --test 'test/js/**/*_test.mjs'`, `bin/rails test`, and `bin/rubocop`.
   - Commit the single fix (`git commit`).
   - Re-verify in a real browser against `http://127.0.0.1:<port>` and record `clips/<ID>-after.mp4`.
   - Update the issue: `bin/virtual-user-qa log-issue --run-id=<id> --id=<ID> --status=fixed --commit=<SHA> --after=...`.
3. **Uncertain issues (ambiguous UX/design call, product trade-off, architectural risk):**
   - Do **not** guess or implement an arbitrary change.
   - Ensure `clips/<ID>-before.mp4` shows the issue.
   - Update the issue with `--status=question --question="..." --options="Option A||Option B"` so it lands in both `log.md` and `questions.md` (and `report.html`).

### Phase 3 — Re-Verify All 6 Shipped & Strict Exit Gate
If any virtual user was blocked from shipping before a fix landed, resume that subagent until all 6 have completed shipping and `verify-ship` passes. Then run:
```bash
bin/virtual-user-qa gallery --run-id=<id>
bin/virtual-user-qa status --run-id=<id> --strict
bin/virtual-user-qa prune --run-id=<id>
```

### Phase 4 — Cleanup, Stop Server, & Final Verification
1. Run `bin/virtual-user-qa cleanup` (deletes throwaway `dev!vuser-*@example.test` DB records and synchronously purges their ActiveStorage MP4 blobs; leaves `tmp/virtual-user-qa/<id>/` reports and clips intact).
2. Stop ONLY your own QA dev server PID (never touch servers on other ports).
3. Run `node --import ./test/js/register.mjs --test 'test/js/**/*_test.mjs'`, `bin/rails test`, `bin/rubocop`, and `bin/transition-audit check --changed --boot-server --fail-on=high`.
4. Confirm `git status` is clean (nothing in `tmp/` committed) and check `df -h .`.
5. In your final response, report all 6 shipped puzzle videos, all fixed issues (commit SHA + before/after video paths + `report.html` path), and present every open question from `questions.md`.

## 6-Subagent Brief Template

Pass each subagent its persona JSON from `run.json` and this brief:

> You are `<persona.id>` (`<persona.email>`, HCA ID `<persona.hcaId>`) running an end-to-end virtual-user QA session against `<baseUrl>` (always `127.0.0.1`, never `localhost`).
> - Viewport: `<persona.viewport>` (`desktop` 1440×900 / `laptop` 1280×800 / `mobile` 390×844 touch).
> - Start path: `<persona.startPath>`.
> - Assigned puzzle: `<persona.puzzle.slug>` (`<persona.puzzle.area>`) — "<persona.puzzle.question>".
> - Workflow focus: `<persona.focus>`.
>
> Rules:
> 1. **Never edit repo source files or run `git commit`.** Put scripts/notes under `tmp/virtual-user-qa/<run-id>/users/<persona.id>/` and clips under `tmp/virtual-user-qa/<run-id>/clips/`.
> 2. Wrap browser work inside `withQaBrowserSlot(fn, { maxSlots: 2 })` from `script/virtual_user_qa/browser.mjs` and reuse its helpers (`openIsolatedContext`, `recordClip`, `createActivityTracker`, `walkOnboardingToEditor`, `setEditorCode`, `verifyShipGateBlocked`, `exportAndShipViaUI`).
> 3. Use real pointer/touch input (never synthetic `.click()` on timeline elements or `story__hold`).
> 4. Author a real, clean ~8–15s Manim animation answering your puzzle (read `config/demos/<slug>.yml`, `config/proofs.yml`, and supported primitives in `app/assets/python/manim.py`).
> 5. Thoroughly exercise your workflow focus and evaluate every screen against `docs/ui-ux-principles.md` and `docs/engineering-principles.md`. Record console/page errors, HTTP ≥400 responses, layout clipping/overflow, UX friction, transition glitches, and copy defects.
> 6. For every bug or design issue discovered, record a compact H.264 before clip (`tmp/virtual-user-qa/<run-id>/clips/<persona.id>-bug-<n>-before.mp4`) reproducing it.
> 7. Verify the **3-hour ship gate** first (UI button disabled + direct `POST /scenes/:id/ship` HTTP 422), then run `bin/virtual-user-qa seed-hours --hca-id=<persona.hcaId> --scene-id=<id>`, export a real WebCodecs MP4 (`720p`/`30fps`) and ship via the UI, verify `Shipped · in review` + locked UI, and run `bin/virtual-user-qa verify-ship --hca-id=<persona.hcaId> --scene-id=<id>`.
> 8. Flush `activity.json` and `activity.md`, and return a structured summary (scene ID, gate check, verify-ship output, and every bug/issue with severity, category, repro, clip path, and whether the fix is clear or uncertain).

## Strict Exit Criteria & Constraints

Do **not** declare a run complete until `bin/virtual-user-qa status --run-id=<id> --strict` exits `0`:
1. All **6 virtual users** shipped real exported WebCodecs MP4s, passed the pre-3h gate check, and passed `verify-ship` (`in_review`, valid H.264 MP4 attached, `shipped_seconds >= 10800`, immutable).
2. Zero issues remain `open`.
3. Every `fixed` issue has a commit SHA plus existing H.264 `before` and `after` `.mp4` clips.
4. Every `question` issue has an existing H.264 `before` `.mp4` clip and explicit open question(s)/options.

Additional constraints:
- Never weaken `Scene#ship!` or `Scene::MIN_SHIP_SECONDS`; always seed real `Heartbeat` rows for throwaway `dev!vuser-*@example.test` scenes after checking the gate.
- Never touch `dev!local`, `dev!ui-transitions`, or any non-`vuser` user.
- Delete raw screencast frame directories immediately and run `cleanup` to synchronously purge ActiveStorage MP4 blobs so disk space stays healthy.
- Never commit anything inside `tmp/`.
- Always write **"Hack Club"** with that exact capitalization.
