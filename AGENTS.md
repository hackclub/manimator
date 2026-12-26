# manimator — agent guide

An in-browser animation editor for teenagers: a Rails app wrapped around a
reimplemented Manim engine, a Pyodide Python worker, and a WebCodecs exporter, plus
a narrative onboarding "story" and a public homepage. A Hack Club project — always
write "**Hack Club**", never "Hackclub" / "hack club" / "HackClub".

## Read the knowledge base before you touch a subsystem

`docs/` is this project's reasoning, not loose notes. It's where the *why* lives, and
it's your context — **read the relevant part before changing code, not after.** Browse
it rendered at **`/kb`** (dev-only viewer) or read the markdown directly:

- **`docs/engineering-principles.md`** — how the system is built, plus the contributor
  do/don't rules. Read this first.
- **`docs/ui-ux-principles.md`** — how the interface should look, move, and feel
  (look like Manim, transition everything, physicality, juice, …). Read before any UI work.
- **`docs/decisions/`** — the ADR log, one file per consequential choice. Start at
  `0001`; index + status at `docs/decisions/README.md`.
- **`docs/ui/`** — per-surface UI guides with real screenshots; **`docs/ui/components/`**
  documents the shared UI primitives.
- **`docs/refactoring-notes.md`** — known duplication and architecture findings.

## The rule that keeps this repo from rotting (non-negotiable)

**When you make a consequential change, update the docs in the _same_ change** — the
codebase's main failure mode is drift between code and its recorded intent.

- **Add or supersede an ADR** (copy `docs/decisions/template.md`, link it from
  `docs/decisions/README.md`) for any architectural or design decision. Supersede, don't
  rewrite.
- **Update the relevant `docs/ui/` guide and re-shoot its screenshots** if you changed a
  surface. See `docs/ui/MAINTAINING.md` for the reproducible-screenshot manifest.
- **Keep each guide's `<!-- sources: … -->` line correct** when you move or rename files —
  the footer shows it as missing otherwise.

The freshness footers and "screenshot pending" placeholders make drift *visible*; they
can't fix it for you. If you add a new principle or primitive, document it here too.

## The KB comment inbox is a worklist

The `/kb` viewer is commentable (dev only): selecting text leaves a note in
`tmp/kb_comments.jsonl`. **Check that file at the start of a session** — "this is stale"
/ "this is wrong now" notes are queued work. (`docs/decisions/0069`.)

## Running it

- **Ruby 3.4.13** (`.ruby-version`). Make sure your Ruby manager's shims are on `PATH`
  before `bin/rails` / `bundle` (a stale system Ruby will fail to boot).
- **Dev server:** `bin/rails server`. The KB is at `/kb`; the editor at `/editor` — sign
  in first with `GET /dev/sign_in` (dev only).
- Several worktrees may run at once — **don't assume port 3000**; give each its own port.

## Testing & verifying

- `bin/ci` runs the full local CI pipeline (Ruby, JS, RuboCop, Brakeman, audits).
- `bin/rails test` runs the Minitest suite. **There are no Rails system tests.**
- `node --import ./test/js/register.mjs --test 'test/js/**/*_test.mjs'` runs the Node tests over pure `app/javascript/` modules.
- The editor's pointer-capture + frame-clock bug class is **invisible to synthetic
  `.click()`** — verify editor interactions with a real pointer via
  `node script/verify_editor_browser.mjs [http://127.0.0.1:3027]` (or the `?rec=1`
  recorder). See `docs/decisions/0039` and `0051`.
- **Transition / animation integrity audit (remote-first, non-blocking — never block other work, up to 6 parallel subagents):** Audits must **never** stall edits, merges, user requests, or other work; allow new changes to go in freely while an audit runs (cancelling or letting stale runs finish in the background). Whenever your change
  touches `app/javascript/controllers/editor_controller.js`,
  `app/javascript/editor/*`, `app/assets/stylesheets/app.css`, or
  `app/views/editors/*`, run `bin/transition-audit scope --changed --json` to
  pick the focus hints and risk-scaled intensity (`skip` / `smoke` / `targeted` / `full`),
  then execute on the linked remote machine (e.g., `manimator-codespace`,
  `--max-slots=6`) — up to **6 parallel shards** (`--shard=1/6` .. `--shard=6/6`)
  at `full` intensity. Each shard isolates its own `dev!ui-transitions-shard-<k>@example.test`
  `FeatureDemo` scene (`bin/transition-audit cleanup` purges shard rows) and shares the
  fast-lane `/tmp/manimator-audit-browser-slots` pool at `priority: "high"`. `bin/ci` runs
  `bin/transition-audit check --changed --boot-server --fail-on=high` (exits in
  <100ms when no UI transition files changed). When adding a new interactive
  timeline or inspector transition, add a scenario to
  `script/transition_audit/scenarios.mjs` in the same change. See
  `docs/decisions/0085`, `docs/decisions/0086`, `docs/decisions/0087`, `docs/decisions/0089`, and
  `.agents/skills/transition-audit/SKILL.md`.
- **Virtual-user end-to-end QA (remote-first, non-blocking, up to 6 parallel subagents):** `bin/virtual-user-qa` and
  `.agents/skills/virtual-user-qa/SKILL.md` run on the linked remote machine
  (sharing `/tmp/manimator-audit-browser-slots` at `priority: "normal"` so fast-lane
  transition shards never starve), scaling via `bin/virtual-user-qa scope --changed --json`
  (`skip` / `smoke` / `targeted` / `full`) from 1–2 focused virtual users on
  small low-risk diffs up to **6 parallel virtual users** (tunable via `--max-agents=1..6`)
  (`dev!vuser-1@example.test` .. `dev!vuser-6@example.test`) shipping real
  WebCodecs MP4s with 3h gate checks, before/after H.264 clips, and open-question
  logging. See `docs/decisions/0088` and `docs/decisions/0089`.
- **KB ↔ codebase alignment audit (remote-first, non-blocking, up to 6 parallel subagents):** `bin/kb-audit` and
  `.agents/skills/kb-audit/SKILL.md` verify bidirectional drift (KB → code:
  `<!-- sources: -->`, ADR index/supersede symmetry/evidence paths, relative links,
  `screenshots.manifest.json`, `tmp/kb_comments.jsonl`, `"Hack Club"` spelling;
  code → KB: ADRs 0064/0066/0072, scoped stylesheets, `reduced_motion.js`,
  `spawnPythonWorker`). Run `bin/kb-audit scope --changed --json` and
  `bin/kb-audit check --changed --fail-on=high` (or `--fail-on=med` for the final `docs/`
  topological sink seal); multi-subagent reviews and screenshot re-shoots run on the linked
  remote host, tunable via `--max-agents=1..6`. See `docs/decisions/0090`.
- **3-Audit 2-Wave convergence & `indy-main` → `indy-audit` auto-audit handoff:** Use
  `bin/audit-all scope --changed=<ref> --json` and `bin/audit-all plan-wave --since=<S0> --json`
  to coordinate all three audits without stalling active work (Wave 1 parallel audits + code
  fixes → Wave 2 delta cross-check → `docs/` topological sink sealed by
  `bin/kb-audit check --fail-on=med`; docs-only diffs emit `sinkOnly: true` and skip browser
  audits). Install non-blocking `indy-main` git hooks with `bin/audit-indy-main install-hooks`
  to notify `Main Thread` to hand deltas off to `Audit Thread: indy-audit` asynchronously
  (bypassable via `MANIMATOR_SKIP_AUTO_AUDIT=1`). See `docs/decisions/0089`.
- **Read-only live audit dashboard:** `bin/audit-dashboard serve` (default `127.0.0.1:4100`,
  optional `AUDIT_DASHBOARD_AUTH="user:pass"`) aggregates `indy-main`/`indy-audit` hook state,
  browser slot occupancy, all three audit suites, unified open questions, and MP4 byte-range
  galleries without external dependencies or write routes. See `docs/decisions/0091`.

<!-- spec:managed:start -->
## spec Knowledgebase & Personal Tools (Hack Club Manimator)

- Read `docs/README.md`, `docs/engineering-principles.md`, `docs/ui-ux-principles.md`, and `docs/decisions/README.md` before changing a subsystem.
- Update relevant docs/ADRs in the same change as consequential behavior or architecture changes.
- Check `tmp/kb_comments.jsonl` for open human review notes from the KB UI.
- Enabled personal tools: `spec`. Keep them up to date with `./bin/spec-sync` (cooldown-throttled, fail-open; pointer bumps stay unstaged until committed or `./bin/spec-sync --commit`).
- Theme policy: `project-custom` (Hack Club repository; do not force personal palette).
- Always write "Hack Club" with that exact capitalization.
<!-- spec:managed:end -->
