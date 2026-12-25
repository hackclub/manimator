---
name: transition-audit
description: >-
  Use this skill whenever asked to audit, verify, check, or polish UI and timeline
  transitions in manimator, or to hunt for flickers, jumps, judders, clipping,
  desyncs, or improper overlaps across FeatureDemo.
---

# Transition Integrity Audit

Runbook for enforcing Principle 2 ("Transition everything") and Principle 3
("Bias for physicality") of [`docs/ui-ux-principles.md`](../../../docs/ui-ux-principles.md)
with real-pointer Playwright + CDP telemetry and 60fps H.264 before/after clips.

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

## Quick Regression Check

For branch-scoped changes (exits in <100ms if no UI transition files changed; boots and stops its own ephemeral server):

```bash
bin/transition-audit check --changed --boot-server --fail-on=high
```

Pass `--changed=<ref>` to compare against a specific base ref (defaults to `indy-main` when present, or `HEAD~1` when the working tree is clean). Or run against an existing dev server on a free port (never assume `3000`, never kill other worktrees' servers):

```bash
bin/dev -p 3022
bin/transition-audit setup --base-url=http://127.0.0.1:3022
bin/transition-audit check --base-url=http://127.0.0.1:3022 --fail-on=high
```

`bin/ci` runs the `--changed --boot-server --fail-on=high` gate automatically (set `SKIP_TRANSITION_AUDIT=1` in environments without local Chromium). Outputs land in gitignored `tmp/transition-audit/` (`report.json`, optional `sheets/*.jpg`, `clips/*.mp4`, `log.html`). Always browse `http://127.0.0.1:<port>` (never `localhost`).

## Non-Blocking Workflow (Audits Never Block Other Work)

- Audits — whether full-suite or targeted `--ids=` / `--group=` runs — must **never** block edits, merges, user requests, or other work.
- Always allow new changes to go in immediately while an audit is running; never pause or wait for an in-flight audit to finish before editing or responding.
- Cancel or let stale background runs finish on their own; treat results collected mid-edit as stale once source files change (the dev server serves JS/CSS/ERB live). If you want fresh telemetry after edits settle, kick off a non-blocking run in the background or on demand when asked.

## Parallel Audit Runs (Memory Cap)

Partition the 53 curated `FeatureDemo` scenarios with `--shard=k/n` or `--group=<name>`:
- **Cap parallel agents at ≤ 6 shards** (`--shard=1/6` .. `--shard=6/6`) to stay within laptop memory and Puma thread limits. Never launch 12+ headless browsers at once.
- `bin/transition-audit` enforces a 2-slot cross-process browser semaphore (`tmp/transition-audit/slots`) so concurrent shards keep rAF timing clean.
- Inspect the 6 groups with `bin/transition-audit list`.

## Visual Verification Rule

DOM telemetry (`DESYNC`, `OVERLAP`, `CLIP`, `JUMP`, `FLICKER`, `CUT`, `JUDDER`) misses pure visual glitches such as color/background flashes, rounded-cap seams, border pops, text reflows, and hover-ring jumps. Always pass `--bursts` when hunting bugs and visually inspect contact sheets (`tmp/transition-audit/sheets/*.jpg`) and recorded `.mp4` clips.

## Fix-Loop Contract

For every transition bug you fix:
1. **Record `before` clip first (before editing code):**
   `bin/transition-audit record --phase=before --base-url=http://127.0.0.1:<port> --ids=<ID>`
2. **Fix one root cause per commit** — honor `still()` (`editor/reduced_motion.js`) in JS and `@media (prefers-reduced-motion: reduce)` in CSS.
3. **Verify unit & Rails suites:**
   - `node --import ./test/js/register.mjs --test 'test/js/**/*_test.mjs'`
   - `bin/rails test` (use a dedicated `DATABASE_URL` test DB if running alongside other worktrees)
4. **Re-check telemetry & record `after` clip:**
   - `bin/transition-audit check --base-url=http://127.0.0.1:<port> --ids=<ID> --bursts`
   - `bin/transition-audit record --phase=after --base-url=http://127.0.0.1:<port> --ids=<ID>`
5. **Visually compare** before/after, update `tmp/transition-audit/log.md` (findings, commit SHA, clip links, open questions), and rebuild the gallery:
   `bin/transition-audit gallery --open`
6. **Prune raw burst JPEGs** (`rm -rf tmp/transition-audit/sheets`) once diagnosed and verified so disk stays small; keep compact JSON reports, logs, and MP4 clips.

## Constraints

- Always use real pointer/touch/wheel/keyboard input (never synthetic `.click()` on timeline elements).
- Never commit anything inside `tmp/`.
- Always write **"Hack Club"** with that exact capitalization.
- Stop your own dev server daemon when finished to free memory.
