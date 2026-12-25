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
- **Transition integrity audit (required on UI edits):** Whenever your change
  touches `app/javascript/controllers/editor_controller.js`,
  `app/javascript/editor/*`, `app/assets/stylesheets/app.css`, or
  `app/views/editor/*`, run
  `bin/transition-audit check --changed --boot-server --fail-on=high` before
  finishing or merging (skips in <100ms when no UI transition files changed,
  and boots/stops its own ephemeral server). When adding a new interactive
  timeline or inspector transition, add a scenario to
  `script/transition_audit/scenarios.mjs` in the same change. See
  `docs/decisions/0085` and `.agents/skills/transition-audit/SKILL.md` for
  `record --phase=before|after`, `gallery --open`, and the `<= 6` shard cap
  (`--shard=k/6`).
- Pure JS unit tests: `node --import ./test/js/register.mjs --test 'test/js/**/*_test.mjs'`.
- **Virtual-user end-to-end QA (on demand):** `bin/virtual-user-qa` and
  `.agents/skills/virtual-user-qa/SKILL.md` orchestrate 6 isolated virtual users
  (`dev!vuser-1@example.test` .. `dev!vuser-6@example.test`) across desktop and
  mobile viewports from onboarding through puzzle creation, 3h ship-gate checks,
  real WebCodecs MP4 export, shipping, before/after H.264 clip evidence, and
  open-question logging. See `docs/decisions/0086-virtual-user-qa-skill.md`.
