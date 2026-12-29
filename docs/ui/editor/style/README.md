<!-- sources: app/assets/python/manim.py, app/javascript/editor/renderer.js, app/javascript/controllers/style_controller.js, app/javascript/editor/style_fonts.js, app/javascript/editor/python_worker_host.js, app/javascript/editor/reel.js, app/javascript/editor/segswitch.js, app/views/editors/_style.html.erb, app/controllers/styles_controller.rb, app/models/style.rb -->
# The Style tab

The Style tab is where a scene gets its *look* — a font plus a named-colour palette, together a **Style**. It is one of the editor's rail views (`/editor?view=style`), rendered by `_style.html.erb` and driven by `style_controller.js`. It runs its *own* second Pyodide worker so it can bake a live, scrubbable preview of the chosen look without stalling the main editor.

The design goal is immediacy: you click a style and your video *is* that style — on this tab's preview, on the main stage, and in the exported MP4. There is no "apply" button. See [ADR-0045](/kb/decisions/0045-style-tab-two-pane-auto-apply) for the decision, and [the code view](../code-and-docs/README.md) and [the editor overview](../README.md) for the surfaces that follow the choice live.

![The Style tab: the selector grid on the left, the live preview that resizes to fit on the right.](images/overview.png)

## Two panes, both always in view

The body (`.style__body`) is a two-column grid: a **selector** on the left (`.style__left`) and a **preview** on the right (`.style__preview`). Neither is a modal and neither scrolls the other away — the whole point is that you see the catalogue and the result of your choice at the same time. Below 960px the grid stacks and the preview sits under the selector; `fitCanvas()` caps the stacked screen at half the area so both stay usable.

The preview **resizes to fit and never scrolls**. `fitCanvas()` / `fitInto()` compute the largest 16:9 box for the current layout and size the canvases to it; a `resize` listener and the rail's `shell:changed` event re-fit, because a fit measured while the pane was hidden would read a zero-height box.

## The selector: built-ins as templates, plus your own

The grid (`.style__cards`, built by `renderCards()`) holds the **ten seeded built-in styles**, then any styles you have made, then a dashed `+ New style` card. Each `.style-card` shows a swatch — `Aa` in the style's font and ink over its background, with four accent dots — and its name. The style your video currently uses is ringed and checked (`.style-card--on`, kept in sync by `markCards()` without rebuilding the grid).

Each card carries two controls:
- The **swatch/name button** (`.style-card__pick` → `pick()`) *uses* that style for the video.
- The **pencil** (`.style-card__edit` → `editStyle()`) opens the editor for it.

Built-in styles and **styles used by a shipped scene** are **read-only templates**. You cannot overwrite or delete them — `StylesController#update` and `#destroy` return `403` for any `built_in?` or `locked_by_ship?` row (`Style#locked_by_ship?` enforces the same lock in the model, and `Scene#stays_as_shipped` seals `style_id` and `ship_note`). Editing one instead stages a *draft* that you commit with **Save as New Style** (below). Your own unlocked styles edit in place. This keeps one user's tweak from corrupting everyone's shared templates ([ADR-0045](/kb/decisions/0045-style-tab-two-pane-auto-apply)) or retroactively altering a shipped video ([ADR-0052](/kb/decisions/0052-ship-gate-and-seal)).

![The style catalogue: ten built-in templates plus a dashed “New style” card; the in-use style is ringed and checked.](images/selector-grid.png)

## Auto-apply: clicking a style uses it

`pick()` calls `applyStyle()`, which: sets `appliedId`, re-rings the cards, **persists the choice on the open scene** (`persistSceneStyle()` PATCHes `scene.style_id`; on a scene not saved yet, the pick is kept and sent once its first edit makes it), and dispatches a `style:changed` event that the main stage and exporter listen for — so the editor and export follow the look at once (WYSIWYG, [ADR-0036](/kb/decisions/0036-style-via-engine-globals)). When the open scene is **shipped** (`this.sceneShipped`), `applyStyle()` only previews the clicked look inside the Style tab: `.style-card--on` and its `✓` check stay anchored on the shipped scene's sealed `sceneStyleId`, the clicked card gets `.style-card--preview`, and neither `persistSceneStyle()` nor `style:changed` runs so the locked stage is never re-baked or mutated. The tab follows the editor when you open another scene without a reload (`editor:switched` → `sceneSwitched()`), so the ring and the next pick are that scene's. The write is outside the editor's save guard, on purpose ([ADR-0074](/kb/decisions/0074-scene-style-outside-the-concurrency-guard)). There is deliberately no separate commit step; the earlier modal-with-apply design was rejected as friction.

Switching styles animates. `applyStyle()` runs `slideStyle()`, a vertical filmstrip (`slideSwap` from `editor/reel`) that carries the outgoing look up or down out of frame as the new one rides in — "up" for a style later in the list, "down" for an earlier one, so the motion tracks scrolling through the catalogue. Reduced-motion users get an instant swap.

## How a style actually changes the picture

The tab never recolours frames in JS. A Style travels to the worker as a **JSON string** (`styleKey()` → `renderPayload(s)`) and `manim.py` applies it *inside* the bake: it resets config to Manim's plain look, then `_apply_style` sets the background, default ink and body font **and remaps Manim's colour-name globals** (`BLUE`, `RED`, …) onto the palette roles, with a `restore()` run in a `finally` so the next bake starts clean. This is why a style can recolour constants used inside the user's own code, and why "no style" renders exactly Manim's defaults. The font family alone is applied JS-side at draw time (`Renderer.setBodyFont`), from the shared `editor/style_fonts` map used by preview, stage and export alike. Full rationale: [ADR-0036](/kb/decisions/0036-style-via-engine-globals).

## The preview: its own worker, coalesced bakes, an LRU cache

The preview runs a **second Pyodide worker**, booted **lazily** the first time the tab opens (`ensureStarted()`) — not at page load, and not shared with the editor's worker, so previewing never stalls the main editor. Like every worker here it is spawned by `spawnPythonWorker` (`editor/python_worker_host.js`), through a blob wrapper with absolute asset URLs, required under the editor's cross-origin isolation.

Two sources share the preview: **your scene** (`mine`), as its code is now (`editor:changed` → `codeChanged()`, baked when the tab is next in view), and a built-in **feature demo**. Each has its own canvas in a horizontal reel (`.style__reel`); a `segswitch` (`buildSourceSwitch()`) flips between them and slides the reel in the switch's own direction. The selected source auto-plays and loops (`syncPlay()`, `wantPlay`); the pause button and scrubbing (`scrub()` on `.style__timeline`) take manual control and hold on a frame.

Baking is expensive, so it is **coalesced and cached** ([ADR-0046](/kb/decisions/0046-style-preview-lru-cache)):
- **One bake in flight.** `pump()` bakes one stale channel at a time — the active source first — and never queues a backlog behind the single-threaded worker. `bake()` debounces requests. Nothing bakes while another tab is in view.
- **Python not loading isn't final.** A worker that failed to load answers nothing afterwards, so the tab shows the error, drops that worker, and starts another for the next bake (another style, or coming back to the tab).
- **Bounded per-source LRU cache.** `this.cache = { mine, demo }` keeps up to `STYLE_CACHE_MAX = 12` rendered styles each, as insertion-ordered Maps; `serveFromCache()` promotes a hit to most-recent and `cacheStore()` evicts the oldest past the cap. The key is the look *and* the source's code (`keyFor()`), so an edit never shows old frames. Flipping back to a style you have already seen is **instant** and plays immediately — no re-bake. Only committed styles are cached; a live colour edit churns a new key per keystroke and is deliberately not stored.

While a source has no fresh frame for the current style, the preview shows a **stand-in** rather than a black screen: the previewed style's `Aa` and four bouncing accent dots (`.style__placeholder`, painted by `paintPlaceholder()`), which cross-fades to the real render once the bake `land()`s. During a style-change slide the slide *owns* the reveal, so the strip settles onto the matching stand-in and then cross-fades, never popping to a finished frame mid-transition.

## Keeping the playhead when styles change

Scrubbing or playback position is not reset by a style change. Each channel keeps its own `frame`, and both `serveFromCache()` and the bake's `done` handler clamp it to the new store's length (`chan.frame = Math.min(chan.frame, …)`) rather than zeroing it — so flipping styles mid-scene re-renders the *same moment* in the new look. Only a deliberate source switch (`setSource()`) rewinds, because the newly selected preview plays from the start.

## The editor: a drawer that slides in

The pencil opens the editor (`.style__editor`), which **slides in over the selector from the right** (`.style__left.is-editing` swaps the two transforms; the hidden pane is `inert`). It has a name field, a font `<select>`, and a colour row per palette role (`renderRoles()` → Background, Text & ink, Accent 1–4, Muted), each a native colour picker paired with a hex input that validate against `HEX6`.

Editing behaves differently for the two kinds of style:
- **Your own unlocked style** edits in place and **auto-saves** — a debounced PATCH (`save()` / `flush()`, 500ms), flushed immediately (`flushNow()`) if you back out within the window so a quick exit can't drop the edit.
- **A built-in or ship-locked style** (`style.built_in || style.locked`) stages a *draft* (with a hint explaining that built-ins and styles used by a shipped video save as a new style). The first colour/font change auto-renames it `“<Base> (Variant N)”` (`variantName()`), slides in the **Save as New Style** button (`.style__savenew.is-shown`), and previews the draft live — including on the main stage only if the open scene is unlocked and wearing that style. The built-in or locked row itself is never touched (and the server also enforces `403` in `StylesController#update`/`#destroy`); `saveAsNew()` POSTs a brand-new style, then uses it (or previews it if the open scene is shipped). Leaving a dirty draft (back arrow, or clicking another rail tab — `onNav`) asks to discard first.

![Editing a built-in: the editor drawer slid in over the selector, with a per-role colour picker and the “Save as New Style” button.](images/editor-drawer.png)

## Where the state lives

Styles are per-user rows, scoped like scenes (`StylesController` is all JSON, behind `require_sign_in`). Everyone is seeded their own copy of `Style::BUILT_INS` once (`seed_for!`); deleting a style you made nulls it out on any scene that wore it (`dependent: :nullify`), which falls the scene back to Manim's plain default. The scene you have open switches to one of the remaining styles instead. The scene's current choice is the single source of truth — `scene.style_id` — and the tab is just a live editor over it.

## Purpose

The Style tab (`/editor?view=style`) lets makers choose or customize a video's visual identity — font plus named color palette — with zero friction: clicking a style immediately previews and applies it across the preview, main stage, and exported MP4 without a modal commit step. Its side-by-side two-pane layout keeps the catalogue and live 16:9 result visible together.

## Expected User Interactions

- **Pick a style:** click any `.style-card__pick` swatch to apply immediately (on shipped scenes, previews only inside Style tab without mutating `scene.style_id`); a vertical filmstrip slides the preview in the catalogue direction.
- **Preview controls:** switch between **your scene** and **feature demo** via the `segswitch`; play/pause or scrub `.style__timeline` while keeping the playhead clamped to the same moment across style switches.
- **Edit or fork:** click the pencil (`.style-card__edit`) to slide in `.style__editor` with name, Google Font `<select>`, and per-role color picker + `HEX6` input. Unlocked user styles auto-save (`500ms` debounce, flushed on exit); built-in and ship-locked styles stage a draft renamed `"(Variant N)"` with **Save as New Style** (confirming discard if leaving dirty).
- **Responsive & error states:** stacks selector over preview below `960px`; failed Pyodide workers display an error and respawn on the next bake.
- **Scope boundaries:** scene Python code and timeline timing stay in the `code` tab; Style owns only font and palette mappings.

## Decision Log

- **2026-12-26:** Use a two-pane auto-apply layout with built-in/ship-locked styles protected as read-only templates ([ADR-0045](/kb/decisions/0045-style-tab-two-pane-auto-apply), [ADR-0052](/kb/decisions/0052-ship-gate-and-seal)).
- **2026-12-26:** Mutate engine globals inside a dedicated lazy Pyodide worker with a bounded 12-entry per-source LRU cache and Google Fonts loaded JS-side ([ADR-0036](/kb/decisions/0036-style-via-engine-globals), [ADR-0046](/kb/decisions/0046-style-preview-lru-cache), [ADR-0076](/kb/decisions/0076-style-fonts-from-google)).
- **2026-12-26:** Keep `scene.style_id` patches outside the code optimistic-concurrency guard until the editor is the sole writer ([ADR-0074](/kb/decisions/0074-scene-style-outside-the-concurrency-guard)).
- **2026-12-26:** Added standardized `Purpose`, `Expected User Interactions`, and `Decision Log` sections per the `spec` Standard Base Spec.
