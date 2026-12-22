<!-- sources: app/javascript/controllers/editor_controller.js -->
# Dialog (`dialog` — extract-pending)

## What it is

The editor has several modal surfaces that all do the same thing: dim the page, trap focus, animate a panel in, close on Escape / backdrop-click, animate out, and restore focus to the trigger. Each is currently hand-wired in `editor_controller.js` as an `open…`/`close…` pair:

| Surface | Open | Close |
|---|---|---|
| Export | `openExport` (7462) | `closeExport` (7468) |
| Ship | `openShip` (7559) | `closeShip` (7568) |

They share the backdrop, the focus-trap, the enter/leave transition, and the Escape/backdrop dismiss — but each re-implements it. This is the same family as the [docked menu](docked-menu.md), minus the anchor: a dialog is centred on the viewport, a menu docks to an element.

## The plan (decided: low-risk extract first)

Per Q2 (*low-risk extracts first*), `dialog.js` is in the **first batch** — it's low-risk because the surfaces are few, self-contained, and already structurally identical:

```
dialog({ title, body, variant, sound }) → { el, open(), close(), dispose() }
```

- Owns backdrop, focus-trap, enter/leave transition, Escape + backdrop dismiss, focus-restore, and the [motion](motion.md) reduced-motion path (instant appear/vanish).
- `openExport`/`openShip` become thin callers that supply content and wire their own buttons.
- Shares the dismiss/outside-click logic conceptually with `menu.js`; where practical they draw on the same small outside-dismiss helper rather than two copies.

Interface context: the [export & ship guide](/kb/ui/editor/export-and-ship/README).
