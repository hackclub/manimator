---
name: kb-audit
description: >-
  Use this skill whenever asked to audit, verify, reconcile, or keep manimator's
  knowledge base (docs/) aligned with the codebase and vice-versa (sources headers,
  ADR index/supersede symmetry/evidence paths, screenshot manifest, kb_comments.jsonl,
  and architectural invariants). Remote-first with up to 6 parallel subagents scaled
  to change size and risk.
---

# Bidirectional KB ↔ Codebase Alignment Audit

Runbook for keeping manimator's knowledge base (`docs/`, ADRs, UI guides, screenshot
manifest, and `AGENTS.md`) and its codebase aligned in **both directions**:
- **KB → Codebase:** every declared `<!-- sources: -->` file, ADR index link, ADR
  `## Evidence` path, relative `.md` link, `screenshots.manifest.json` entry, and
  open `tmp/kb_comments.jsonl` note matches reality.
- **Codebase → KB:** accepted invariants (fat models / no `app/services`, no
  `ActionMailer`, `Owned` concern, scoped surface stylesheets without global `:root`,
  `reduced_motion.js`, `spawnPythonWorker`, exact **"Hack Club"** capitalization)
  hold in code, and every consequential change updates its ADR / UI guide.

## Remote-First Execution (Mandatory Default)

- `bin/kb-audit scope` and `bin/kb-audit check` are fast zero-browser static checks
  safe to run anywhere.
- **Any multi-subagent alignment audit, live `/kb` viewer check, or
  `docs/ui/screenshots.manifest.json` screenshot re-capture always executes on the
  linked remote machine** (e.g., `manimator-codespace`), **never on the user's laptop**,
  unless the user explicitly requests a local run:
  1. Call `t3_environment_links` first.
  2. Dispatch via `delegate_task` (`target.environmentId = <remote-id>`) or
     `t3_thread_handoff`.
  3. If unlinked and browser/multi-agent work is needed, call `t3_environment_link`
     (e.g., `hint: "manimator-codespace"`) rather than launching local Chromium.

## Non-Blocking Workflow & `docs/` Topological Sink

- **Never block active work:** Audits run asynchronously (`Audit Thread: indy-audit` via `bin/audit-indy-main` hooks on `indy-main` → `Main Thread` → `Audit Thread: indy-audit`) and never stall edits or merges.
- **2-Wave `--changed=<S₀>` convergence (`bin/audit-all`):** Run `bin/audit-all scope --changed=<ref> --json` for Wave 1 and `bin/audit-all plan-wave --since=<S₀> --json` for Wave 2. Land all `docs/` updates last as a topological sink — `bin/audit-all` emits `sinkOnly: true` for docs-only diffs (skipping browser audits) and seals with `bin/kb-audit check --fail-on=med` (0 high, 0 med).

## Read First

- `AGENTS.md`
- `docs/engineering-principles.md`
- `docs/ui-ux-principles.md`
- `docs/ui/MAINTAINING.md`
- `docs/decisions/README.md`
- `docs/decisions/0001-record-architecture-decisions.md`
- `docs/decisions/0069-kb-viewer-file-inbox.md`
- `docs/decisions/0089-remote-first-risk-scaled-audits.md`
- `docs/decisions/0090-bidirectional-kb-codebase-audit.md`
- `tmp/kb_comments.jsonl` (if present)

## Change-Focused, Risk-Scaled Intensity

Always classify the diff that spawned the audit first:

```bash
bin/kb-audit scope --changed --json
# Optional explicit base ref, override, tunable agent cap (1..6), or focus hint:
bin/kb-audit scope --changed=indy-main --intensity=auto --max-agents=4 --focus="style lock docs" --json
```

`script/audit_scope.mjs` maps changed files to up to **6 parallel alignment domains**,
`needsScreenshots`, `maxAgents`, `focusHints`, and one of four intensity tiers:

| Intensity | Trigger (auto) | Parallel Subagents (up to 6) | Screenshots |
| --- | --- | --- | --- |
| `skip` | 0 KB/codebase-relevant files changed | 0 (static check only or skip) | no |
| `smoke` | 1–2 targeted files, ≤ 60 lines, no broad architectural docs | 1–2 matched domains | no |
| `targeted` | 2–4 files, 61–250 lines, 1 broad file ≤ 120 lines, or 2–3 domains | 2–4 matched domains | if visual surface touched |
| `full` | ≥ 5 files, > 250 lines, ≥ 2 broad files, 1 broad file > 120 lines, ≥ 4 domains, or principles / ADR index / `db/schema.rb` / `script/kb_audit/` changed | up to **6 parallel domain subagents** (capped by `--max-agents=1..6`) | if visual surface or `docs/ui/` touched |

Inspect the 6 domains with `bin/kb-audit domains`:
1. `homepage-onboarding`
2. `editor-shell-timeline`
3. `style-docs-sound-ship`
4. `components-principles`
5. `platform-growth-backend`
6. `engine-tooling-meta`

## Quick CLI Reference

```bash
bin/kb-audit scope --changed --max-agents=6 --json
bin/kb-audit domains
bin/kb-audit check --changed --fail-on=high
bin/kb-audit check --git-freshness --fail-on=med --out=tmp/kb-audit/report.json
bin/kb-audit inbox
```

## Bidirectional Alignment Contract (How to Resolve Drift)

For every finding surfaced by `bin/kb-audit check` or domain subagents:

1. **Code unintentionally drifted from an accepted ADR or principle** → **Fix the code**
   (one commit per root cause + unit/Rails tests).
2. **Code evolved intentionally and the KB lagged behind** → **Update the KB** in the
   same discipline as `AGENTS.md`:
   - Add or supersede an ADR (copy `docs/decisions/template.md`, link in
     `docs/decisions/README.md`; supersede, don't rewrite).
   - Update the relevant `docs/ui/` guide and its `<!-- sources: ... -->` comment.
   - If `needsScreenshots` is `true`, re-shoot affected figures on the **remote host**
     and refresh `docs/ui/screenshots.manifest.json` (`captured`, `captured_count`,
     `total_count`).
   - Update `docs/refactoring-notes.md` if duplication/architecture findings changed,
     and resolve acted-upon notes in `tmp/kb_comments.jsonl`.
3. **Ambiguous intent (unclear whether code or KB should win)** → Do **not** guess.
   Log the finding in `tmp/kb-audit/<run-id>/questions.md` with exact file/ADR refs,
   both interpretations, and concrete options for the user to decide.

## Subagent Brief Template (Up to 6 Parallel Domains)

> You are KB-audit subagent for domain **`<domain>`** (`<intensity>`, remote host).
> - **Change focus hints:** `<focusHints>`
> - Changed files relevant to this domain: `<matchedFiles>`
> - Static checker findings (`bin/kb-audit check`): `<findings for domain>`
> - Read the docs and code files owned by `<domain>` side-by-side. Look for:
>   1. Claims in `docs/` that no longer match code (names, flags, routes, defaults, thresholds, UX behavior, removed files).
>   2. Consequential code behaviors, conventions, or tradeoffs undocumented in any ADR, principle, or `docs/ui/` guide.
>   3. Stale `<!-- sources: -->`, missing/stale screenshots (`screenshots.manifest.json`), or open `tmp/kb_comments.jsonl` notes.
> - Do **not** edit repo files during discovery; return structured findings categorized as `fix-code`, `update-kb`, or `question` (with exact file:line references and proposed wording/fix).

## Strict Exit Criteria & Constraints

1. `bin/kb-audit check --changed --fail-on=high` exits `0`.
2. Every clear drift item is resolved one commit per root cause (code fix or KB update)
   and verified with relevant tests (`node --import ./test/js/register.mjs --test 'test/js/**/*_test.mjs'`,
   `bin/rails test`, `bin/rubocop`).
3. Every uncertain item is logged with options in `tmp/kb-audit/<run-id>/questions.md`.
4. Never commit anything inside `tmp/`.
5. Always write **"Hack Club"** with that exact capitalization.
