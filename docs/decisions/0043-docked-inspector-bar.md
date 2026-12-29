# ADR-0043: Dock contextual menus into one fixed inspector bar

- **Status:** superseded by [ADR-0070](0070-inspector-in-the-row.md)
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

Picking something in the timeline (a clip, a spot, an edit target) needs to surface its options
and values without reflowing the timeline or covering the video unpredictably.

## Decision

There is one always-present, fixed-size **inspector bar** (`.tl__inspector`). Each contextual
menu (add/insert/edit) is built then `dockMenu()`'d into that bar; `undockMenu` tears it down.
On stacked/narrow layouts an open menu instead drops down from the preview's top and the video
is re-fit into the remaining height (`fitStage` measures the docked menu). An empty inspector
shows a hint.

## Alternatives considered

- **Floating popovers anchored to each picked element** — rejected for layout stability.

## Consequences

Menus have a single predictable home and don't shift the timeline; but stacked mode must
continuously refit the video around whatever is docked, and presses that close a docked menu
must not also move the video under them (`undockMenu` guards a press-in-progress).

## Evidence

- `app/views/editors/show.html.erb` (`.tl__inspector` "one bar, always there... each menu docks into it")
- `app/javascript/controllers/editor_controller.js` (`dockMenu`/`undockMenu`; stacked: menu drops from preview top, `fitStage`)
