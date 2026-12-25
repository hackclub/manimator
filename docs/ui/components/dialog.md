<!-- sources: app/javascript/controllers/editor_controller.js, app/javascript/controllers/sound_options_controller.js, app/views/editors/show.html.erb, app/assets/stylesheets/app.css -->
# Dialog (`dialog` — extract-pending)

## What it is

The editor has three modal surfaces that all do the same thing: dim the page, hold focus, show a centred panel, close on Escape, and give focus back to the trigger. Each is a native `<dialog class="ship …">` opened with `showModal()`, so the browser supplies all of that. Each is hand-wired as an open/close pair:

| Surface | Controller | Open | Close |
|---|---|---|---|
| Export | `editor_controller.js` | `openExport` | `closeExport` |
| Ship | `editor_controller.js` | `openShip` | `closeShip` |
| Sound | `sound_options_controller.js` | `open` | `close` |

They share the `.ship` look — including CSS `@starting-style` open/backdrop fade-and-scale transitions (disabled under `prefers-reduced-motion: reduce`) — though only Sound closes on a backdrop click (`pressed` / `closeOutside`). This is the same family as the [docked menu](docked-menu.md), minus the anchor: a dialog is centred on the viewport, a menu docks to an element.

## The plan (decided: low-risk extract first)

Per Q2 (*low-risk extracts first*), `dialog.js` is in the **first batch** — it's low-risk because the surfaces are few, self-contained, and already structurally alike:

```
dialog({ title, body, variant, sound }) → { el, open(), close(), dispose() }
```

- Wraps the native `<dialog>` (backdrop, focus-trap, Escape, focus-restore) and adds the enter/leave transition, backdrop dismiss, and the [motion](motion.md) reduced-motion path (instant appear/vanish).
- `openExport`/`openShip` and the Sound dialog's `open` become thin callers that supply content and wire their own buttons.
- Shares the dismiss/outside-click logic conceptually with `menu.js`; where practical they draw on the same small outside-dismiss helper rather than two copies.

Interface context: the [export & ship guide](/kb/ui/editor/export-and-ship/README).
