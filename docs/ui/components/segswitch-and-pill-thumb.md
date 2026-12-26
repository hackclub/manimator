<!-- sources: app/javascript/editor/segswitch.js, app/javascript/controllers/style_controller.js, app/javascript/controllers/editor_controller.js -->
# Segmented switch & the pill-thumb core

## `segswitch` — the exemplar

`app/javascript/editor/segswitch.js` is the reference shared primitive: a two-or-more-option **segmented pill** with a single thumb that *slides and resizes* to hug the active option's label. It is the model every other extraction should follow.

```
segswitch(options, { value, onChange, ariaLabel, sound, variant, preview, onPreview, onLeave, allowReselect, collapsible, onToggle }) → { el, set(v, {silent}), value(), expand, collapse, isExpanded, dispose }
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
| `editor_controller.js` `openEditMenu()` (`isBringIn`) | `tl` (`collapsible: true`) | `s.tick` | Create \| Write \| FadeIn \| GrowFromCenter \| SpinIn |
| `style_controller.js` `buildSourceSwitch()` | `light` (grey thumb on footer) | `s.tick` | Your video \| Feature demo |

> **The "slider-switch" is this.** The control that picks the style preview video *is* `segswitch` variant `light` — not a slider, and not a separate component. The only thing that *slides* when you flip it is the preview itself, a persistent two-cell CSS strip (`.style__reel`); changing the *style* is what uses the [filmstrip](filmstrip.md) (`reel.js`). No hand-rolled segmented pills remain anywhere else; binary on/off buttons (`sound__all`, `toggleShip`) are correctly *not* segswitches — they have no thumb travel.

CSS: `.segswitch` base, `.segswitch-track`, `.segswitch--tl`, `.segswitch--tl.segswitch--preview` / `.is-committed`, `.segswitch--collapsible` / `.is-collapsed` / `.is-expanded` / `.is-animating` / `.is-collapsing`, `.segswitch--light`.

## Collapsible mode

With `collapsible: true`, `segswitch` renders as a compact clickable property chip (`is-collapsed`, showing only the
active option with `aria-expanded="false"` and no thumb). Clicking it smoothly expands the pill horizontally out from
under the active option into the full segmented `radiogroup` (`is-expanded`, `expand()`, `collapse()`,
`isExpanded()`), firing `onToggle(expanded, { user })`. While expanded, picking another option updates the value and
stays open; clicking the active option again (when `!allowReselect`) or pressing `Escape` (via the host's
`collapseExpanded` hook) collapses it smoothly back to the chip. Arrow keys pass through to the surrounding inspector
while collapsed and step across options (with `stopPropagation()`) while expanded. `openEditMenu()` uses this for
Bring-in clips so a clip inspector starts calm and compact; `openAddMenu()` (`preview: true`) and `play | wait`
stay open immediately.

## Preview / commit mode (resolved)

`choiceTo()` and `.tl__choice` / `.tl__choice-thumb` have been **deleted**. `segswitch` now natively supports optional
`preview: true` (hover/focus slides the thumb and fires `onPreview(value)` without changing committed `value`; leaving
snaps back and fires `onLeave()`) and `allowReselect: true` (clicking the default option commits and fires `onChange`),
so `openAddMenu()`'s Bring-in switch runs through the exact same `segswitch` module and `ResizeObserver` lifecycle as
`play | wait` and the Style source switch.

See the segmented switch in context in the [style guide](/kb/ui/editor/style/README) (source switch) and the [timeline guide](/kb/ui/editor/timeline/README) (play\|wait).

## Purpose

The reference shared UI primitive (`editor/segswitch.js`) for selecting among 2+ mutually exclusive modes with a sliding/resizing pill thumb — supporting standard, live-preview/commit, and collapsible chip modes across the editor and Style tab with zero external dependencies.

## Expected User Interactions

- **Selection & keyboard:** renders a `radiogroup` with `aria-checked`, arrow/`Home`/`End` navigation, injected `sound` feedback on user changes only, and a `ResizeObserver` that snaps initial placement (`is-ready`) before animating subsequent changes.
- **Preview/commit mode (`preview: true`):** hovering/focusing previews an option (`onPreview`) without committing until clicked (`onChange`, `allowReselect: true`); leaving reverts (`onLeave`).
- **Collapsible mode (`collapsible: true`):** starts as a compact chip (`aria-expanded="false"`, no thumb); clicking expands horizontally into the full `radiogroup`; picking another option updates and stays open; clicking the active option or pressing `Escape` collapses cleanly.
- **Variants:** `--tl` (timeline/inspector dark-blue) and `--light` (Style tab footer switch).
- **Scope boundaries:** binary on/off toggles (`sound__all`, `toggleShip`) do not use `segswitch`; the old `choiceTo()` twin is deleted.

## Decision Log

- **2026-12-26:** Standardize all multi-option segmented pills on `editor/segswitch.js` with injected hooks and `--variant` styling ([ADR-0047](/kb/decisions/0047-shared-ui-primitives)).
- **2026-12-26:** Delete `choiceTo()` after adding native `preview` / `allowReselect` mode, and add `collapsible: true` so `openEditMenu`'s Bring-in switch starts compact.
- **2026-12-26:** Added standardized `Purpose`, `Expected User Interactions`, and `Decision Log` sections per the `spec` Standard Base Spec.
