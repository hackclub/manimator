# ADR-0045: Style tab — two always-visible panes, instant auto-apply, built-ins as read-only templates

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

Users pick a font + palette (a Style) for their video and want to see it immediately on their
own scene.

## Decision

`_style.html.erb` renders **two always-visible panes** (selector + a preview that resizes to fit
and never scrolls), with the style editor sliding in over the selector from the right. Clicking a
style **applies it to the video at once** — no separate "use it" step — persisted on the scene;
the main stage and MP4 export follow live (WYSIWYG, [ADR-0036](0036-style-via-engine-globals.md)).
**Built-in styles are read-only templates**: editing one stages a draft (auto-named "<Base>
(Variant N)"), previews live, and only becomes a real style via "Save as New Style"; your own
styles edit in place and auto-save (debounced). Styles are per-user copies of the
built-ins, seeded once and backfilled for pre-styles users.

## Alternatives considered

- **A modal style picker with an explicit apply/commit step** — rejected (friction).
- **Editing built-ins directly** / **global shared built-ins** — rejected: one user's edit would
  corrupt everyone's templates.

## Consequences

Immediate feedback and no accidental edits to shared built-ins, at the cost of a **draft/fork
state machine** (dirty-draft leave confirmation, save-as-new). Styles used by a shipped scene are
likewise locked (`Style#locked_by_ship?`, `StylesController` returns `403`, editing forks as a new
style), and when a shipped scene is open the Style tab enters **preview-only mode** (`sceneShipped`):
clicking cards previews looks inside the Style tab (`"Preview …"` / `.style-card--preview`) without
changing the sealed `sceneStyleId` (`"In use: …"`). Every user carries ~10 seeded style rows;
seeding must stay idempotent. The preview runs its own second Pyodide worker, booted only when the
tab opens ([ADR-0046](0046-style-preview-lru-cache.md)).

## Evidence

- Commits `44991e0` (two-pane redesign, slide-in editor, auto-apply, draft/fork), `d8a59eb` (per-user seeded built-ins), `f3f453e` (stage + export follow), `811f7f5` (shipped-scene preview-only mode & ship-locked styles)
- `app/javascript/controllers/style_controller.js`; `app/views/editors/_style.html.erb`; `app/models/style.rb` (`BUILT_INS`, `seed_for!`)
