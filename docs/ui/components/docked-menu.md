<!-- sources: app/javascript/controllers/editor_controller.js, app/javascript/editor/menu_dock.js, app/javascript/controllers/sound_options_controller.js -->
# Docked menu (`menu` — extract-pending)

## What it is

The **docked menu** is a de-facto primitive that is currently *trapped inside the god-object*. It is the ~600-line cluster in `editor_controller.js` that builds a panel and **docks it** where there is always room: wide, into the inspector bar; stacked, at the preview's top, with the video shrinking under it. Arrow keys walk its items, an outside press or Escape closes it, and focus goes back to what opened it. It is the thing that opens when you press **＋ add** or **animate** in the timeline.

Key symbols (verified in `editor_controller.js`):

| Symbol | Role |
|---|---|
| `menuShell` | builds/returns the panel shell |
| `dockMenu` | docks the panel and wires its keys: into an empty bar it fades in, taking another menu's place the two rows slide past each other (`swapRows`) |
| `undockMenu` | reverses it — fades or hands over to the next menu, and tears down |
| `choiceTo` | the [pill-thumb](segswitch-and-pill-thumb.md) motion for choice rows inside the menu |

The outside-press half is already out: `OutsideDock` in `editor/menu_dock.js` keeps one document listener per slot (`insert`, `add`, `edit`, `make`), so reopening a menu can't leave an old listener behind. It is tested in `test/js/menu_dock_test.mjs`.

`sound_options_controller.js` has its own outside-dismiss (`pressed` / `closeOutside`), but for a native modal `<dialog>`: it belongs to the [dialog](dialog.md) family.

## The plan (decided: extract `menu.js` first, then build the drawer on it)

This is the keystone extraction. Per the decided answers, the order is:

1. **Extract `menu.js`** — pull `menuShell`/`dockMenu`/`undockMenu` out of `editor_controller.js` into a dependency-free primitive under `app/javascript/editor/`, following the ADR-0047 house rule (plain-DOM factory, injected `onChange`/`sound`, `--variant` look, baked-in a11y + outside-dismiss + reduced-motion).
2. Fold the `sound_options_controller.js` popover onto the extracted `menu.js` so there's one dismiss/glide implementation.
3. **Build the [drawer selector](drawer-selector.md) on top of `menu.js`** — the drawer is "a docked menu whose body is a category list that compacts into a pill," so it should not re-derive docking; it extends the extracted primitive.

Until step 1 lands this stays documented-but-not-extracted.

See it in the [timeline guide](/kb/ui/editor/timeline/README) (the add/animate menu) and the [sound guide](/kb/ui/editor/sound/README) (the options dialog).
