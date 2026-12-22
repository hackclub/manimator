<!-- sources: app/javascript/controllers/editor_controller.js, app/javascript/controllers/sound_options_controller.js -->
# Docked menu (`menu` — extract-pending)

## What it is

The **docked menu** is a de-facto primitive that is currently *trapped inside the god-object*. It is the ~600-line cluster in `editor_controller.js` that builds a floating panel which **docks to an anchor**, slides open from that anchor's edge, traps focus, closes on outside-pointer / Escape, and slides back into the anchor on close. It is the thing that opens when you press **＋ add** or **animate** in the timeline.

Key symbols (verified in `editor_controller.js`):

| Symbol | Line | Role |
|---|---|---|
| `menuShell` | 1656, 1970, 2072 | builds/returns the panel shell |
| `dockMenu` | 1720, 2005, 2189 | positions + opens the panel against its anchor |
| `undockMenu` | 2208 | reverses it — slides back and tears down |
| `choiceTo` | ~2734 | the [pill-thumb](segswitch-and-pill-thumb.md) motion for choice rows inside the menu |

A **second, smaller implementation** of the same pattern lives in `sound_options_controller.js` (`open` 81, `downOutside` 99, `closeOutside` 102–104) — the soundtrack options popover. It re-implements outside-dismiss and the open/close glide independently.

## The plan (decided: extract `menu.js` first, then build the drawer on it)

This is the keystone extraction. Per the decided answers, the order is:

1. **Extract `menu.js`** — pull `menuShell`/`dockMenu`/`undockMenu` out of `editor_controller.js` into a dependency-free primitive under `app/javascript/editor/`, following the ADR-0047 house rule (plain-DOM factory, injected `onChange`/`sound`, `--variant` look, baked-in a11y + outside-dismiss + reduced-motion).
2. Fold the `sound_options_controller.js` popover onto the extracted `menu.js` so there's one dismiss/glide implementation.
3. **Build the [drawer selector](drawer-selector.md) on top of `menu.js`** — the drawer is "a docked menu whose body is a category list that compacts into a pill," so it should not re-derive docking; it extends the extracted primitive.

Until step 1 lands this stays documented-but-not-extracted; the god-object line numbers above are the current source of truth.

See it in the [timeline guide](/kb/ui/editor/timeline/README) (the add/animate menu) and the [sound guide](/kb/ui/editor/sound/README) (the options popover).
