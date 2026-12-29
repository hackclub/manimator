<!-- sources: app/javascript/editor/reel.js, app/javascript/controllers/style_controller.js, app/assets/stylesheets/app.css -->
# Filmstrip (`reel`)

## What it is

`app/javascript/editor/reel.js` is a **one-shot sliding swap**: two cells, each the size of the frame, slid as a single strip so the old view leaves exactly as the new one arrives. It is one of the mechanisms that make the [“transition everything” principle](../../ui-ux-principles.md) literally true.

```
slideSwap(frame, outgoing, incoming, { from = "bottom", ms = 400, gap = 0 }) → Promise
```

- It builds a transient strip (`.style__slidereel`) inside `frame`, slides it, removes it, and resolves when the slide ends.
- `from` is the edge the incoming view enters from (`"top"`, `"bottom"`, `"left"`, `"right"`); `outgoing` may be null.
- There is no instant option: the caller checks reduced motion and skips the slide.

## Adopters

| Site | What slides |
|---|---|
| `style_controller.js` `slideStyle` | the style preview, from the old style's look to the new one's |

Two other filmstrips look the same but are plain CSS, not `reel.js`:

- **The editor shell**: the five `.app__screen` panes, moved by `--active` ([the shell](../editor/shell.md), [ADR-0042](/kb/decisions/0042-sliding-filmstrip-shell)).
- **The style source switch**: `.style__reel`, a persistent two-cell strip toggled with a class by the [segswitch](segswitch-and-pill-thumb.md).

## Status

Already shared (`reel.js`), with one caller. No extraction pending — this page is reference, not a to-do.

See it in motion in the [style guide](/kb/ui/editor/style/README).

## Purpose

Provides a tiny, dependency-free one-shot directional slide swap (`slideSwap`) so replacing one visual frame with another conveys spatial continuity (old leaves exactly as new arrives) without keeping permanent off-screen tracks when only a transition is needed.

## Expected User Interactions

- **Triggered transitions:** callers invoke `slideSwap(frame, outgoing, incoming, { from, ms, gap })`, which slides a temporary two-cell strip (`.style__slidereel`), cleans up on completion, and resolves a Promise.
- **Directional cues:** `from` (`"top"`, `"bottom"`, `"left"`, `"right"`) lets callers match catalogue order or switch direction.
- **Reduced motion:** callers check `reduced_motion.js` before calling and perform an instant swap when reduced motion is requested.
- **Scope boundaries:** persistent multi-screen navigation belongs to the CSS filmstrip in [editor/shell.md](../editor/shell.md) (`--idx`/`--active`).

## Decision Log

- **2026-12-26:** Keep `reel.js` as a clean plain-DOM factory with zero app/audio imports following the shared primitive house rule ([ADR-0047](/kb/decisions/0047-shared-ui-primitives)).
- **2026-12-26:** Keep the persistent `/editor` shell filmstrip in CSS rather than merging it into `reel.js` ([ADR-0042](/kb/decisions/0042-sliding-filmstrip-shell)).
- **2026-12-26:** Added standardized `Purpose`, `Expected User Interactions`, and `Decision Log` sections per the `spec` Standard Base Spec.
