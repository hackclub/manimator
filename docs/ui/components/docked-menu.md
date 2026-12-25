<!-- sources: app/javascript/controllers/editor_controller.js, app/javascript/editor/inspector_band.js, app/javascript/editor/menu_dock.js, app/javascript/controllers/sound_options_controller.js -->
# Docked menu (`menu` — half extracted)

## What it is

The **docked menu** is what [the inspector](/kb/ui/editor/inspector/README) holds: a row of choices and values about one thing, with the words and buttons that finish it. It comes in two parts, one extracted and one not.

**The band it sits in is a primitive:** `InspectorBand` (`app/javascript/editor/inspector_band.js`). It owns the element, its place on the page, how it slides in and out, and how one menu gives way to another ([ADR-0070](/kb/decisions/0070-inspector-in-the-row)). It's told where rows are and makes no assumptions about scenes, so where it goes is tested on its own (`test/js/inspector_band_test.mjs`).

**What goes in it is still in the god-object**, `editor_controller.js`:

| Symbol | Role |
|---|---|
| `menuShell` | builds the row: the trail, the choices, the words, Delete and Done |
| `dockMenu` | puts it in the band at an anchor, with the row's type and name first (`leadInspector`), its keys and its focus |
| `undockMenu` | takes it out; focus goes back to what opened it |
| `choiceTo` | the [pill-thumb](segswitch-and-pill-thumb.md) motion for choice rows inside the menu |

The outside-press half is already out: `OutsideDock` in `editor/menu_dock.js` keeps one document listener per slot (`insert`, `add`, `edit`, `make`), so reopening a menu can't leave an old listener behind. It is tested in `test/js/menu_dock_test.mjs`.

`sound_options_controller.js` has its own outside-dismiss (`pressed` / `closeOutside`), but for a native modal `<dialog>`: it belongs to the [dialog](dialog.md) family.

## The plan (decided: extract `menu.js` first, then build the drawer on it)

This is the keystone extraction. Per the decided answers, the order is:

1. **Extract `menu.js`** — with the band out, pull what's left (`menuShell`/`dockMenu`/`undockMenu`) out of `editor_controller.js` into a dependency-free primitive under `app/javascript/editor/`, following the ADR-0047 house rule (plain-DOM factory, injected `onChange`/`sound`, `--variant` look, baked-in a11y + outside-dismiss + reduced-motion).
2. Fold the `sound_options_controller.js` popover onto the extracted `menu.js` so there's one dismiss/glide implementation.
3. **Build the [drawer selector](drawer-selector.md) on top of `menu.js`** — the drawer is "a docked menu whose body is a category list that compacts into a pill," so it should not re-derive docking; it extends the extracted primitive.

Until step 1 lands, the methods above are the current source of truth.

See it in the [timeline guide](/kb/ui/editor/timeline/README) (the add/animate menu) and the [sound guide](/kb/ui/editor/sound/README) (the options dialog).
