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
