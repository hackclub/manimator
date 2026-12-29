# ADR-0044: Relocate the same DOM nodes between layouts instead of duplicating markup

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

Narrow/vertical screens have no top bar, so the scene name, play/time, sound button, goal dial,
and Ship must appear in the preview's bottom control bar instead; home has no preview bar, so
sound moves into the home content. Rendering two copies would duplicate state.

## Decision

`bottombar_controller` keeps a list of **movable nodes**, each with a stable anchor comment left
at its home position and a `dest(narrow, home)` function returning which slot it belongs in. On
a `matchMedia('(max-width: 960px)')` change it **physically moves the single DOM node** into the
right slot (or back to its anchor), so **each element exists once** and keeps its state and
listeners across layouts. On narrow screens with motion enabled, switching between home and
editing defers the reparent until `.app__screen--home`'s `transform` transition ends (or a
`420ms` fallback) so controls don't snap before the filmstrip finishes sliding.

## Alternatives considered

- **Render both a wide and a narrow copy and toggle with CSS `display`** — rejected: state
  duplication and divergence between the two copies.

## Consequences

No duplicated markup and no divergence; element identity (and CodeMirror/goal state) is
preserved. Cost: imperative reparenting logic and anchor-comment bookkeeping to restore order.
(The scene name no longer moves: narrow screens don't show it, and sound has its place at the
left of the bar.) Relates to the sliding-shell layout ([ADR-0042](0042-sliding-filmstrip-shell.md)).

## Evidence

- `app/javascript/controllers/bottombar_controller.js` (movables with anchor comments, `dest(narrow, home)`, `matchMedia` 960px)
- `app/views/editors/show.html.erb` (`.app__cbar` left/right slots, `data-bottombar-target`)
