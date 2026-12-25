<!-- sources: app/javascript/editor/segswitch.js, app/javascript/controllers/style_controller.js, app/javascript/controllers/editor_controller.js -->
# Segmented switch & the pill-thumb core

## `segswitch` — the exemplar

`app/javascript/editor/segswitch.js` is the reference shared primitive: a two-or-more-option **segmented pill** with a single thumb that *slides and resizes* to hug the active option's label. It is the model every other extraction should follow.

```
segswitch(options, { value, onChange, ariaLabel, sound, variant, preview, onPreview, onLeave, allowReselect }) → { el, set(v, {silent}), value(), dispose() }
```

It owns everything that makes the control correct, so callers don't:

- **Structure + motion** — the pill track and the moving thumb.
- **Keyboard + a11y** — a `radiogroup` with arrow / Home / End navigation and `aria-checked`.
- **Layout robustness** — a `ResizeObserver` lays out the thumb once mounted and keeps it correct as labels reflow (web-font load) or the row resizes. An `is-ready` class gates the slide transition so the *first* placement snaps into position instead of animating from the corner.
- **Sound, injected** — the optional `sound` hook fires only on a user-initiated change, so the component never touches app audio.

### Adopters (all four through the one module)

| Site | Variant | Sound | Options |
|---|---|---|---|
| `editor_controller.js` `playWaitSwitch()` | `tl` (blue, inset ring) | `s.tick` | play \| wait |
| `editor_controller.js` `openAddMenu()` (`!on` Bring-in) | `tl` (`preview: true`, `allowReselect: true`) | `s.place` | Create \| Fade in \| … |
| `editor_controller.js` `openEditMenu()` (`isBringIn`) | `tl` | `s.tick` | Create \| Write \| FadeIn \| GrowFromCenter \| SpinIn |
| `style_controller.js` `buildSourceSwitch()` | `light` (grey thumb on footer) | `s.tick` | Your video \| Feature demo |

> **The "slider-switch" is this.** The control that picks the style preview video *is* `segswitch` variant `light` — not a slider, and not a separate component. The only thing that *slides* when you flip it is the preview itself, a persistent two-cell CSS strip (`.style__reel`); changing the *style* is what uses the [filmstrip](filmstrip.md) (`reel.js`). No hand-rolled segmented pills remain anywhere else; binary on/off buttons (`sound__all`, `toggleShip`) are correctly *not* segswitches — they have no thumb travel.

CSS: `.segswitch` base, `.segswitch--tl`, `.segswitch--tl.segswitch--preview` / `.is-committed`, `.segswitch--light`.

## Preview / commit mode (resolved)

`choiceTo()` and `.tl__choice` / `.tl__choice-thumb` have been **deleted**. `segswitch` now natively supports optional
`preview: true` (hover/focus slides the thumb and fires `onPreview(value)` without changing committed `value`; leaving
snaps back and fires `onLeave()`) and `allowReselect: true` (clicking the default option commits and fires `onChange`),
so `openAddMenu()`'s Bring-in switch runs through the exact same `segswitch` module and `ResizeObserver` lifecycle as
`play | wait` and the Style source switch.

See the segmented switch in context in the [style guide](/kb/ui/editor/style/README) (source switch) and the [timeline guide](/kb/ui/editor/timeline/README) (play\|wait).
