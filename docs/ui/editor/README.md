<!-- sources: app/javascript/controllers/editor_controller.js, app/javascript/controllers/shell_controller.js, app/javascript/editor/examples.js, app/javascript/editor/renderer.js, app/helpers/friends_helper.rb, app/views/editors/show.html.erb, app/views/editors/_shroud.html.erb, config/proofs.yml -->
# The editor

The editor is the whole making surface: a code pane, a live preview, a timeline, and the full-screen panels around them. You reach it at `/editor`; the narrative [onboarding story](/start) hands off into it, and the [public homepage](/) links in. A scene opens with `/editor?view=VIEW&scene=ID` — `view` picks which panel shows first, so the first paint is already the right screen.

Everything that matters runs in the browser. The Rails server stores the scene JSON, serves content, and measures time; it never runs the user's Python or renders video. The editor is one big Stimulus controller (`editor_controller.js`) over a server-rendered shell, chosen deliberately over a SPA framework — see [ADR-0028](/kb/decisions/0028-editor-on-stimulus).

![The editor on load, code view: code on the left, the live preview top-right, the timeline across the bottom.](images/editor-code.png)

## The five views

One rail on the left (`.app__rail`) switches between five full-screen views. Each view is π or one of its friends, drawn as a glyph (`friend_glyph`, `FriendsHelper`). You meet them in the story, all but Φ (style):

- **home** — pick up where you left off: a resume card with a self-playing preview and your other scenes (recent scenes, with example scenes like `FeatureDemo` always kept available).
- **code** — the editor proper: resizable code / preview / timeline.
- **docs** — the recipe and reference pane. See [code & docs](code-and-docs/README.md).
- **proof** — what your video is about, step by step (`config/proofs.yml`).
- **style** — pick a font and colours, with a scrubbable preview. See [style](style/README.md).

`shell_controller.js` owns the switch: `show()` is wired to each rail button, `set(view)` writes `data-view` on `.app`, flips `aria-current`, marks the off-screen views `inert` (so the keyboard and screen readers skip them), remembers the view in `localStorage`, and rewrites `?view=` with `history.replaceState` so a reload or a shared link reopens there. `buddy`, `board`, and `examples` panes still exist in the markup but are hidden for now; a `?view=` pointing at one falls back to the view you last had open, or `home`.

The views are laid out side by side and slide horizontally between them — the "filmstrip" shell, documented in [the shell](shell.md) — rather than swapping content in place. [ADR-0042](/kb/decisions/0042-sliding-filmstrip-shell) explains why.

![The rail: five friend glyphs, the open view marked with a blue edge; the signed-in avatar sits at the bottom.](images/rail.png)

## Moving between views

A view opens from more than the rail: **New scene** and the home resume card jump to `code`, a recipe insert can pull you to `code`, and each entry point carries its own `data-shell-view-param`. The rail click also plays a small per-view sound (`shell#show` calls `sound("whisper", … tick)`). Because the address always reflects the current view, the back button and reloads stay honest.

Switching is not free of side effects: `editor#viewChanged` listens for `shell:changed` and closes any open timeline menus, re-lays the code view's `+` pluses when you return to `code`, stops playback and re-renders the card when you land on `home`, and ends the proof tab's one-time aura. The same event also pings the heartbeat and relays the bottom bar.

## The first-bake shroud

Views that overlay the editor on their own — `home` and `style` — paint immediately. Every other first load waits behind a shroud. The `.app` starts with `app--loading`; `_shroud.html.erb` renders a full-cover `.app-intro` with a drifting aurora, the Manimator mark, and a status line filled at random by `editor#muse` (`MUSINGS`). While it is up, `.app__bar` and `.app__main` are `inert` — nothing underneath can be clicked, focused, or typed into, and nothing moves (`still()`), so the user never interacts with a half-baked scene.

The shroud lifts only once the scene's **first bake is in and drawn** (`revealPending` → `liftShroud`), not on a timer — though a 30s fallback lifts it regardless so a stuck worker never traps you. `liftShroud` clears `app--loading`, bursts the mark in a flash, and opens the editor like an iris with a rainbow rim as the panes rise into place (`app--revealing`). Opening another scene later re-raises the same shroud over just that scene (`editor#shroud`). Preload is scoped so only the editor entrypoint is fetched up front — [ADR-0026](/kb/decisions/0026-editor-preload-scoping).

![The first-bake shroud: the Manimator mark over a drifting aurora with a random status line, shown until the scene's first frames are baked and drawn.](images/shroud.png)

## Narrow screens

Below 960px the whole frame restacks: the rail becomes a row of browser-style tabs across the top, the code view stacks code / timeline / preview down the screen, and the top bar disappears — its pieces relocate into the preview's bottom control bar (or, on home, into the home content). That relocation and the bottom bar are covered in [the shell](shell.md).

![The editor on a phone: the rail becomes top tabs and the code view stacks vertically.](images/mobile.png)

## Sub-guides

- [The shell](shell.md) — the sliding filmstrip, node relocation across layouts, the bottom bar.
- [The timeline](timeline/README.md)
- [Objects](objects/README.md)
- [The inspector](inspector/README.md)
- [Style](style/README.md)
- [Code & docs](code-and-docs/README.md)
- [Export & ship](export-and-ship/README.md)
- [Sound](sound/README.md)

## Purpose

The `/editor` workspace is the primary making surface where makers write Python, watch baked Manim frames live, edit timing and objects on the timeline, browse recipes, follow proof steps, style their video, and ship an MP4. It pairs a persistent sliding filmstrip shell over a single Stimulus controller with browser-side Pyodide execution so every edit feels immediate and server cost stays minimal.

## Expected User Interactions

- **Rail navigation:** click or tab through the five active views (`home`, `code`, `docs`, `proof`, `style`) to slide horizontally without losing code, baked frames, or playback state; `?view=` and `localStorage` keep the active view across reloads.
- **First-bake shroud:** `code`, `docs`, and `proof` wait behind an `inert` aurora shroud until the first real frame draws (or a 30s safety fallback); `home` and `style` paint immediately.
- **Cross-view actions:** **New scene** and **Open the editor →** slide to `code`; recipe inserts pull you to `code`; switching away closes open timeline menus and updates the Proof aura and heartbeat.
- **Responsive layout:** below `960px`, the rail becomes top tabs, `code` stacks vertically, and top-bar controls relocate into the bottom bar (or `home` header).
- **Scope boundaries:** public marketing and pre-sign-in narrative live on `/` and `/start`; all heavy rendering, editing, and WebCodecs export stay in the browser on `/editor`.

## Decision Log

- **2026-12-26:** Build the editor on Stimulus and buildless importmap ESM modules over a server-rendered shell instead of a SPA framework ([ADR-0024](/kb/decisions/0024-buildless-importmap), [ADR-0028](/kb/decisions/0028-editor-on-stimulus), [ADR-0026](/kb/decisions/0026-editor-preload-scoping)).
- **2026-12-26:** Keep all five views mounted side by side in a sliding filmstrip so state survives tab switches ([ADR-0042](/kb/decisions/0042-sliding-filmstrip-shell)).
- **2026-12-26:** Run Python and MP4 encoding strictly in the browser via Pyodide + `SharedArrayBuffer` + WebCodecs ([ADR-0029](/kb/decisions/0029-pyodide-in-browser-python), [ADR-0032](/kb/decisions/0032-cross-origin-isolation-sab), [ADR-0035](/kb/decisions/0035-webcodecs-mp4-export)).
- **2026-12-26:** Added standardized `Purpose`, `Expected User Interactions`, and `Decision Log` sections per the `spec` Standard Base Spec.
