<!-- sources: app/javascript/controllers/editor_controller.js, app/javascript/editor/inspector_band.js, app/javascript/editor/menu_dock.js, app/javascript/controllers/sound_options_controller.js, docs/decisions/0086-floating-pill-inspector.md -->
# Docked menu (`menu` — half extracted)

## What it is

The **docked menu** is what [the inspector](/kb/ui/editor/inspector/README) holds: a row of choices and values about one thing, with the words and buttons that finish it. It comes in two parts, one extracted and one not.

**The band it sits in is a primitive:** `InspectorBand` (`app/javascript/editor/inspector_band.js`). It owns the element, its place on the page, how it slides in and out (full-width sliding band for `at: "over"` row inspectors; floating content-sized pill with top pip, parallax shadow, and stagger fades for `at: "under"` / `at: "top"` element and play inspectors per [ADR-0086](/kb/decisions/0086-floating-pill-inspector)), and how one menu gives way to another ([ADR-0070](/kb/decisions/0070-inspector-in-the-row)). It's told where rows are and makes no assumptions about scenes, so where it goes is tested on its own (`test/js/inspector_band_test.mjs`).

**What goes in it is still in the god-object**, `editor_controller.js`:

| Symbol | Role |
|---|---|
| `menuShell` | builds the row: the trail, the choices, the words, Done and Delete |
| `dockMenu` | puts it in the band at an anchor (with the row's type and name first via `leadInspector` on `at: "over"` row inspectors only), its keys, stagger-fade hooks (`menu.collapseExpanded`), and its focus |
| `undockMenu` | takes it out; focus goes back to what opened it |

The outside-press half is already out: `OutsideDock` in `editor/menu_dock.js` keeps one document listener per slot (`insert`, `add`, `edit`, `make`), so reopening a menu can't leave an old listener behind. It is tested in `test/js/menu_dock_test.mjs`.

`sound_options_controller.js` has its own outside-dismiss (`pressed` / `closeOutside`), but for a native modal `<dialog>`: it belongs to the [dialog](dialog.md) family.

## The plan (decided: extract `menu.js` first, then build the drawer on it)

This is the keystone extraction. Per the decided answers, the order is:

1. **Extract `menu.js`** — with the band out, pull what's left (`menuShell`/`dockMenu`/`undockMenu`) out of `editor_controller.js` into a dependency-free primitive under `app/javascript/editor/`, following the ADR-0047 house rule (plain-DOM factory, injected `onChange`/`sound`, `--variant` look, baked-in a11y + outside-dismiss + reduced-motion).
2. Keep the native `<dialog>` Sound options controller (`sound_options_controller.js`) aligned with the [dialog](dialog.md) family rather than a docked band.
3. The [drawer selector](drawer-selector.md) (`AxisReveal` + `TimelinePicker` / `menuDrawerButton`) is already extracted in `editor/axis_reveal.js` and `editor/picking.js` and mounts inside `menu`'s band host.

Until step 1 lands, the methods above are the current source of truth.

See it in the [timeline guide](/kb/ui/editor/timeline/README) (the add/animate menu) and the [sound guide](/kb/ui/editor/sound/README) (the options dialog).

## Purpose

Provides the reusable contextual band and outside-press lifecycle that hosts every timeline inspector in `/editor` — full-width sliding bands for row inspectors and floating content-sized pills with a top pip and parallax shadow for element/play inspectors — decoupled from scene state so geometry and transitions are unit-testable.

## Expected User Interactions

- **Open, swap, close:** opens docked to an anchor row or target element; swaps content smoothly on same-row target changes or staggers across different rows; restores focus to the opener on close.
- **Outside press (`OutsideDock`):** registers one listener per slot (`insert`, `add`, `edit`, `make`) and ignores touch scrolling so dragging lanes never accidentally closes an open inspector.
- **Reduced motion & tracking:** tracks scroll position and target midpoint every frame (holding steady while scrubbing an arg); snaps immediately under `prefers-reduced-motion`.
- **Scope boundaries:** centered modal dialogs belong to [dialog.md](dialog.md); drawer lists belong to [drawer-selector.md](drawer-selector.md).

## Decision Log

- **2026-12-26:** Extract `InspectorBand` (`inspector_band.js`) and `OutsideDock` (`menu_dock.js`) out of `editor_controller.js` per the shared-primitive house rule ([ADR-0047](/kb/decisions/0047-shared-ui-primitives), [ADR-0070](/kb/decisions/0070-inspector-in-the-row)).
- **2026-12-26:** Support floating content-sized pills (`at: "under"` / `"top"`) with top pip and 3D parallax shadow without shifting timeline rows ([ADR-0086](/kb/decisions/0086-floating-pill-inspector)).
- **2026-12-26:** Keep `menu.js` extraction planned for the remaining `menuShell`/`dockMenu`/`undockMenu` glue.
