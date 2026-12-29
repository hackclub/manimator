<!-- sources: app/javascript/controllers/shell_controller.js, app/javascript/controllers/bottombar_controller.js, app/javascript/controllers/editor_controller.js, app/javascript/editor/bake_session.js, app/javascript/editor/reduced_motion.js, app/assets/stylesheets/app.css -->
# The shell: filmstrip, relocation, bottom bar

The editor frame is a single shell shared by all five views. This page covers how it is built: the sliding "3a" filmstrip, how individual nodes move to new homes as the layout changes, and the bottom control bar that collects them on narrow screens. For what each view *is*, see [the editor overview](README.md).

## The sliding filmstrip

The five views are not swapped in and out — they are all present at once, laid out in a row and translated horizontally into view. `.app__stack` holds five `.app__screen` elements; each carries a fixed `--idx` (0–4), and the active one is chosen by `--active`, set from `.app[data-view]`:

```
transform: translateX(calc((var(--idx) - var(--active, 1)) * 100%));
```

So the active screen sits centred and the rest wait exactly one screen-width to either side. Changing `data-view` moves `--active`, and the whole row glides over a `.4s` ease. Only the rail is shared across views; everything else belongs to its own screen. The off-screen screens are `inert` (set in `shell#set`), so they cost nothing to the keyboard or a screen reader even though they stay in the DOM. [ADR-0042](/kb/decisions/0042-sliding-filmstrip-shell) records why a persistent filmstrip beats mount/unmount here: the code view keeps its editor, baked frames, and playback state alive while you visit docs or style.

`prefers-reduced-motion` drops the slide to an instant cut (`@media (prefers-reduced-motion: reduce)`).

![The home view: the filmstrip's leftmost screen, one slide left of the code view — the whole row shifts rather than swapping content.](images/filmstrip-home.png)

## The code view is its own grid

Within the filmstrip, `.app__screen--code` is itself a grid: code column (`--left`) beside the preview, timeline across the bottom (`--tl`). Two thin handles (`.app__split--left`, `.app__split--tl`) let you drag those borders; `editor#resizeDown` writes `--left` / `--tl` onto `.app__main`, which the code grid inherits. Sizes are clamped (`clampSize`: code 280px to all-but-320px of the preview; timeline 110px to all-but-160px) and kept as a *fraction* of the space so a timeline dragged tall on a big window isn't squeezed to nothing on a small one. A double-click or Enter resets a handle; the dividers are keyboard-operable `role="separator"`s that announce their position (`sayDivider` sets `aria-valuetext`). Typing in the code triggers "writing mode" (`app--writing`), which hands the code pane most of the width and shrinks the timeline until focus leaves.

## Node relocation across layouts

The shell does not duplicate controls per layout. A single DOM node is physically moved to wherever it belongs for the current screen, then moved back — [ADR-0044](/kb/decisions/0044-node-relocation-across-layouts). `bottombar_controller.js` owns this for the top-bar pieces.

On `connect`, each movable element gets a **stable anchor comment** left at its home spot in the top bar, so it always returns in the right order no matter what else moved. A `dest(narrow, home)` function names the slot it belongs in for the current state:

- the **sound box** (`.app__sound-box`) → the bottom bar's left when editing narrow, the home content (`homeSound`) on home, the top bar when wide;
- the **goal dial** (`.goal`) and **Ship button** (`.app__ship`) → the bottom bar's right when editing narrow.

`relayout()` runs on a `matchMedia("(max-width: 960px)")` change and on each `shell:changed`; it appends each node to its slot target, or `anchor.after(node)` to send it home. When switching between home and editing on a narrow screen (with motion enabled), reparenting defers until `.app__screen--home`'s `transform` transition ends (or a `420ms` fallback timer) so nodes don't pop before the filmstrip finishes sliding. `disconnect()` clears any pending defer timer/listener, restores every node, and removes the anchors, so the DOM ends exactly as it started.

## The bottom bar

On a wide screen the preview's controls (`.app__controls`) are a quiet row under the video — play, time, and Export — and the top bar carries the scene crumb, sound, goal dial, streak, and totals. The `.app__stage--float` variant lets the controls sit in the grey gutter beside the video when there's room (`fitStage`).

Narrow, there is no top bar at all (`.app__bar { display: none }`) and no "Manimator" label. Its pieces drop into the bottom control bar: sound at the left (`.app__cbar--left`), play + time centred (`.tl__transport`), the goal dial at the right (`.app__cbar--right`). The scene's name isn't shown. Export is dropped entirely — no one exports from a phone. Every narrow screen therefore gets the same bottom bar, and the preview fits above it rather than beside it. In the empty gray space beside the 16:9 canvas sit muted **Undo** (left) and **Redo** (right) buttons — no background or border, a small label over a large glyph — shrinking smoothly to fit any squeezed screen width.

**Ship** is the one piece that stays hidden until asked for. It's tucked off the right edge (`max-width: 0`, `opacity: 0`); tapping the goal dial (a `.goal__dial` popover trigger) calls `bottombar#toggleShip`, which adds `.app__controls--ship` and slides Ship in from the right while the bar packs to fit it, its label always whole (on a phone the video's length goes while it's out, and on the narrowest the time too). Any other interaction (`pointerdown` capture on the document, `onElsewhere`) slides it back out. This keeps the always-visible bar uncluttered while shipping stays one tap away.

![Narrow editor: the bottom control bar carries the sound button, centred play/time, and the goal dial, moved down from the vanished top bar.](images/mobile-bottombar.png)

![Tapping the goal dial slides the Ship button in from the right edge; the bar packs to make room.](images/mobile-ship.png)

## The inspector docks inside the timeline, never over the preview

One more relocation lives in `editor_controller.js` + `editor/inspector_band.js`: the timeline inspector never overlays the preview ([ADR-0070](/kb/decisions/0070-inspector-in-the-row), amended by [ADR-0086](/kb/decisions/0086-floating-pill-inspector)). Wide, `InspectorBand` mounts inside `.tl__band-clip` (starting at the timeline frame's left edge so it never covers `.app__rail`) — full-width over a row for row properties, or as a floating content-sized pill under a clip/row or the plays bar without pushing rows below down. Stacked on a phone, a row-anchored band sits `inside` the `.tl__body` scroller so it scrolls with the rows rather than trailing behind them; the preview never shrinks for it. The shell's structural primitives — the segmented switch, the dialogs, the drawers — are shared across these surfaces rather than reinvented per feature, per [ADR-0047](/kb/decisions/0047-shared-ui-primitives).

## Purpose

The editor shell provides one stable structural frame across all five `/editor` tabs — sliding filmstrip transitions, resizable panes, single-node responsive relocation, and the mobile bottom bar — so switching tabs or resizing down to a phone never resets editor state or duplicates interactive controls.

## Expected User Interactions

- **Filmstrip transitions:** switching `data-view` glides screens horizontally (`.4s` ease, instant under `prefers-reduced-motion`) and marks off-screen screens `inert` so keyboard focus and screen readers skip them.
- **Pane resizing (`code` view):** drag or use arrow keys on `.app__split--left` / `.app__split--tl` (`role="separator"`) to resize code width and timeline height within clamped fractions; double-click or press `Enter` to reset.
- **Mobile bottom bar (`≤960px`):** relocates sound, goal dial, and Ship into `.app__controls` while dropping Export; tapping the goal dial slides Ship in from the right, and pressing outside dismisses it. Undo/Redo sit in the grey side gutters of the narrow 16:9 canvas.
- **Scope boundaries:** per-tab authoring controls belong in each tab's guide; the shell owns layout, relocation, and view switching only.

## Decision Log

- **2026-12-26:** Use a persistent sliding filmstrip (`--idx` / `--active`) instead of mounting/unmounting views ([ADR-0042](/kb/decisions/0042-sliding-filmstrip-shell)).
- **2026-12-26:** Physically relocate single DOM nodes with comment anchors instead of duplicating responsive controls ([ADR-0044](/kb/decisions/0044-node-relocation-across-layouts)).
- **2026-12-26:** Dock timeline inspectors inside the timeline band clip (or scroller on mobile for row bands) so they never cover the preview or left rail ([ADR-0070](/kb/decisions/0070-inspector-in-the-row), [ADR-0086](/kb/decisions/0086-floating-pill-inspector)).
- **2026-12-26:** Added standardized `Purpose`, `Expected User Interactions`, and `Decision Log` sections per the `spec` Standard Base Spec.
