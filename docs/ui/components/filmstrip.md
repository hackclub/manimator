<!-- sources: app/javascript/editor/reel.js, app/javascript/controllers/editor_controller.js -->
# Filmstrip (`reel`)

## What it is

`app/javascript/editor/reel.js` is the **sliding-track primitive** behind the editor's shell: a strip of panes laid side by side, with exactly one in view, that *slides* between them instead of swapping in place. It is the mechanism that makes the [“transition everything” principle](../../ui-ux-principles.md)'s "views slide between side-by-side panes" literally true.

```
reel(panes, { index, onSettle, variant }) → { el, to(i, {instant}), index(), add(pane), dispose() }
```

- The panes live in one long flex track; `to(i)` translates the track by `-i * 100%` on an eased transition.
- `instant: true` (first paint, reduced-motion, story fast-forward) jumps without animating — the shared [motion](motion.md) escape hatch.
- `onSettle` fires at the end of the transition, after the slide, so callers can defer expensive work (bake, focus) until the destination is actually on screen.

## Adopters

| Site | What slides |
|---|---|
| `editor_controller.js` shell | the main editor views (style ↔ build ↔ proof) — the filmstrip "home" |
| style source switch preview | the two preview videos behind the [segswitch](segswitch-and-pill-thumb.md) |

> **The persistent-reel fix.** An earlier bug recreated the reel's track on each view change, which threw away the in-flight slide and re-triggered the first-paint `instant` snap — so views *cut* instead of sliding on the second visit. The fix keeps **one** persistent reel instance and only calls `to()`; the track is never rebuilt. This is why navigating the editor by rail click preserves bake state (ADR-0042) while a full `preview_navigate` page load does not: the reel survives across view changes, a reload destroys it.

## Status

Already shared (`reel.js`). No extraction pending — this page is reference, not a to-do. The one open item is a **comment/impl mismatch** noted in the survey (the module's header comment describes an older rebuild-per-change behaviour that the persistent-reel fix removed); the low-risk-extracts pass will correct the comment to match the code.

See it in motion in the [interface map](/kb/ui/README) (shell overview) and the [style guide](/kb/ui/editor/style/README).
