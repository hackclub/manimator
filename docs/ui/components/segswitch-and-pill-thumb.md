<!-- sources: app/javascript/editor/segswitch.js, app/javascript/controllers/style_controller.js, app/javascript/controllers/editor_controller.js -->
# Segmented switch & the pill-thumb core

## `segswitch` — the exemplar

`app/javascript/editor/segswitch.js` is the reference shared primitive: a two-or-more-option **segmented pill** with a single thumb that *slides and resizes* to hug the active option's label. It is the model every other extraction should follow.

```
segswitch(options, { value, onChange, ariaLabel, sound, variant }) → { el, set(v, {silent}), value(), dispose() }
```

It owns everything that makes the control correct, so callers don't:

- **Structure + motion** — the pill track and the moving thumb.
- **Keyboard + a11y** — a `radiogroup` with arrow / Home / End navigation and `aria-checked`.
- **Layout robustness** — a `ResizeObserver` lays out the thumb once mounted and keeps it correct as labels reflow (web-font load) or the row resizes. An `is-ready` class gates the slide transition so the *first* placement snaps into position instead of animating from the corner.
- **Sound, injected** — the optional `sound` hook fires only on a user-initiated change, so the component never touches app audio.

### Adopters (both through the one module)

| Site | Variant | Sound | Options |
|---|---|---|---|
| `editor_controller.js` `playWaitSwitch()` | `tl` (blue, inset ring) | `s.tick` | play \| wait |
| `style_controller.js` `buildSourceSwitch()` | `light` (grey thumb on footer) | none | Your video \| Feature demo |

> **The "slider-switch" is this.** The control that picks the style preview video *is* `segswitch` variant `light` — not a slider, and not a separate component. The only thing that *slides* when you flip it is the preview itself, a persistent two-cell CSS strip (`.style__reel`); changing the *style* is what uses the [filmstrip](filmstrip.md) (`reel.js`). No hand-rolled segmented pills remain anywhere else; binary on/off buttons (`sound__all`, `toggleShip`) are correctly *not* segswitches — they have no thumb travel.

CSS: `.segswitch` base, `.segswitch--tl`, `.segswitch--light`.

## The `pillThumb` core (extract-pending)

There is a **second, independent implementation** of the exact "thumb slides and resizes to hug the active cell" motion: `choiceTo()` in `editor_controller.js` (with `.tl__choice-thumb`), used by the add/animate menu's choice groups. It overlaps `segswitch`'s `moveThumb` by ~70% — the same placement math, the same first-vs-slide gating, the same not-yet-laid-out retry — but adds two things segswitch doesn't need: a **2-D** thumb (x *and* y) and **tri-state** selection with a "perk" scale.

The decided merge extracts the shared placement core so both build on it:

```
pillThumb(container, { axes: 'x' | 'xy' }) → moveTo(cell, { quiet })
```

- `pillThumb` owns `offsetLeft`/`offsetWidth` placement, the `is-ready` first-vs-slide gate, the layout-retry (`ResizeObserver`/rAF), and the `still()` reduced-motion guard.
- `segswitch` keeps `radiogroup` + keyboard + sound on top (1-D).
- The add-menu choice groups keep tri-state + perk (2-D).
- `choiceTo` is **deleted** in favour of the core.

**Why it matters beyond dedup:** this "slide a thumb to hug a shrinking set of cells" is precisely the motion the [drawer selector](drawer-selector.md) needs to **compact a row of categories into a single pill**. Extracting `pillThumb` is the highest-leverage concrete merge available today — it kills a real twin *and* supplies a piece the drawer is specced to need.

See the segmented switch in context in the [style guide](/kb/ui/editor/style/README) (source switch) and the [timeline guide](/kb/ui/editor/timeline/README) (play\|wait).
