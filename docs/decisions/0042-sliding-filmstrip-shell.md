# ADR-0042: Lay the editor out as one shell with horizontally-sliding full-screen tabs (the "3a" design)

- **Status:** evolving
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

The editor needed home, code, docs/proof, board, examples, and style to feel like **one app**
rather than separate pages, reached from a left rail, and to work on a phone. Earlier the top
row of controls didn't fit narrow screens.

## Decision

All tab panes are rendered as side-by-side `.app__screen` sections inside `.app__stack`, each
with an `--idx`. The shell controller sets `data-view` on the root, which drives an `--active`
CSS variable that **horizontally translates the strip** to the chosen screen. Only the left rail
is shared chrome; switching tabs is a pure CSS slide and panes keep their state. Home and Style
overlay the editor (so they don't wait behind the first-bake shroud). The server pre-selects the
opening view from `?view=`. The pi creature's eyes track the cursor across a 180° field via a
dedicated `gaze_controller`, and the resume card is preview-forward (auto-playing scrubbable
preview). On narrow layouts the top row collapses into one unified bottom bar
([ADR-0044](0044-node-relocation-across-layouts.md)).

## Alternatives considered

- **Turbo-frame / route-per-tab navigation**, or **show/hide with `display:none`** — rejected in
  favor of a persistent sliding stack that animates with no re-render and preserves pane state.
- **A conventional top toolbar on mobile** — rejected: didn't fit, collapsed into a bottom bar.

## Consequences

Tab switches animate smoothly and panes keep their state, but **all panes' markup is present at
once** (heavier initial DOM), and narrow vs wide layouts diverge, doubling some layout logic.
The creature gaze adds a persistent cursor listener. Status **evolving** (the "3a" design and
creature gaze landed recently, PR #24).

## Evidence

- Commits `c514bd7` ("Build the 3a design: home and the editor in one shell"), `dc0e42d` (creature gaze, full-screen tabs, home card), PR #24
- `app/views/editors/show.html.erb` (`.app__screen` sections with `--idx`; shell sets `data-view` → `--active`)
