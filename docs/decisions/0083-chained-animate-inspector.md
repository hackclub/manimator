# ADR-0083: Edit chained `.animate` methods inline as paired steps in the inspector

- **Status:** accepted
- **Date:** 2026-12-24
- **Deciders:** manimator maintainers

## Context

In Manim, `.animate` lets users chain several method calls into one simultaneous animation — for example
`circle.animate.shift(DOWN * 1.5).set_color(TEAL)` or `self.camera.frame.animate.scale(0.5).move_to(dot)`.
`code_editor.js` already parsed chained `.animate` calls into `{ kind: "animate", target, methods: [...] }`, and
`openEditMenu` joined their names into a single chip (`Move + Color`) with argument pills beside it. Clicking that chip,
however, opened the single-animation chooser and replaced the entire chain — there was no UI to chain another method onto
a single or chained `.animate` call, swap one link in place, or remove one link without rewriting the whole expression.

At the same time, the inspector had already settled on strict conventions
([ADR-0070](0070-inspector-in-the-row.md)): one light row-height band (`.tl__inspector`), element-only properties on
clips, no `×` buttons on type/animation chips (`×` stays on removable written argument pills), vertical `AxisReveal`
drawers for multi-option menus, live CodeMirror previews, horizontal clamping past the tab rail (`.tl__band-clip`),
reduced-motion instant paths, and `historySel` undo/redo selection restoration.

## Decision

We will render `.animate` clips in the one-row inspector as **inline paired steps** — each method chip directly beside its
own argument pill(s), joined by quiet `+` separators, followed by a compact `+` pill to chain another change and the
shared `run_time` pill:

- **Single `.animate`** (e.g. `circle.animate.shift(UP * 1.5)`):
  `[ Move ] [ vector (0, 1.5) ]  [ + ]   [ run_time 1s ]   [ ✓ Done ] [ 🗑 ]`
- **Chained `.animate`** (e.g. `circle.animate.shift(DOWN * 1.5).set_color(TEAL)`):
  `[ Move ] [ vector (0, -1.5) ]  +  [ Color ] [ color ● teal ]  [ + ]   [ run_time 1s ]   [ ✓ Done ] [ 🗑 ]`

And we will support the full chain lifecycle using the inspector's existing primitives:

1. **No `×` on method chips.** Removal of an individual link lives inside that link's vertical `AxisReveal` drawer as a
   red-tinted **`Remove`** option (top hairline divider + trash icon), shown only when `methods.length >= 2`. Keeping `×`
   exclusively on removable written argument pills (`.tl__arg-x`, e.g. `run_time`) keeps chips clean and consistent with
   the rest of the inspector.
2. **Single `.animate` vs 2+ chain chooser split.** On a 1-method non-camera `.animate`, clicking the method chip still
   opens the full 4-category cascading chooser (`Change It`, `Highlight It`, `Transform It`, `Remove It`) so the user can
   still replace `Move` with `Rotate`, `Indicate`, `Transform`, or `FadeOut`. On a 2+ method chain (and on
   `self.camera.frame`, which only accepts camera methods), clicking any method chip opens a vertical `AxisReveal` drawer
   (`Change It`, parked on that link's current method with the blue glow) to swap that single link in place or `Remove`
   it.
3. **Adding a change (`+` → `Add change`).** The compact `+` pill opens a vertical `AxisReveal` drawer offering
   `Move`, `Move to`, `Rotate`, `Scale`, `Color`, and `Opacity` (added to `CHANGE` as `set_opacity`). Camera frames filter
   to `Move`, `Move to`, `Rotate`, and `Scale`; `ValueTracker` lanes hide `+`.
4. **Live previews and minimal reversible edits.** Hovering or focusing options in `Add change` or a link's drawer shows
   CodeMirror ghost text (`.scale(1.5)`) or strikethrough deletion (`.set_opacity(0.3)`, with empty `PreviewWidget`
   suppressed in `previewField`) and runs the canvas preview bake without stopping the clip's playback loop (`endPreview`).
   All parsing (`argListOf`, `parsePlayCall` recording `from`, `dotFrom`, and `to` on each method) and edit planning
   (`appendChainMethod`, `replaceChainMethod`, `removeChainMethod`, `animateRunTimeChange`, `methodArgSpecs`,
   `methodArgChange`, `kwargChange`) live in a zero-DOM pure module, `app/javascript/editor/animate_chain.js`, tested
   directly on Node ([ADR-0073](0073-node-tests-for-pure-modules.md)). Replacing uses `dotFrom..to` so multiline
   indentation stays intact; removing uses `from..to` so preceding whitespace, newlines, or backslash continuations are
   dropped cleanly; clearing the sole `run_time` kwarg drops empty `()`.
5. **Timeline clip labels.** Chained `.animate` clips render `method1 + method2` (e.g. `shift + set_color`) via
   `formatClipChainLabel` while retaining canonical `shift.set_color` in `entry.name` for `animTests`/`ownAnimation`
   matching and optimistic updates (`syncClipLabel`) before the bake lands. `animTests` also maps the `camera` lane to
   `self.camera.frame`.
6. **Shared drawer & keyboard polish.** `menuDrawerButton` now supports dynamic `options()` functions, `current` parking,
   `danger` styling, calm-gated hover/focus previews, horizontal band alignment clamping for both `top` and `under`
   anchors (staying clear of `.app__rail` on desktop and inside `[0, 390]` on mobile), two-step Escape (closing the drawer
   before the inspector), and guarding global Backspace/Delete while a drawer is open. Vertical drawer top labels
   (`.tl__typesel-head`) render bold and non-selectable with the same background and muted text color as standard
   options (`role="presentation"`, `cursor: default`, `user-select: none`, subtle horizontal `text-shadow` reinforcing
   synthetic bold on `Computer Modern Typewriter`, excluded from hover/focus highlights). Switching between `menuDrawerButton` drawers animates the previous drawer shut
   while staggering the next drawer's open by 50% (`CASCADE = 0.5` of `REVEAL_CLOSE_MS`), tracking closing portals in
   lockstep via `closingDrawers` and cancelling any stale `AxisReveal` `onfinish` callback.

## Alternatives considered

- **Put `×` buttons on each method chip.** Rejected: conflicts with our chip convention (no `×` on type/animation chips)
  and adds visual noise and accidental-delete targets in a 20px-tall row. Putting `Remove` inside the link's drawer is
  one extra click, keeps the chip uniform, and lets hovering `Remove` preview the strikethrough diff in the code before
  committing.
- **Keep one joined `Move + Color` chip on the left and all arguments grouped on the right.** Rejected: makes it unclear
  which argument belongs to which method once a chain reaches 2–3 links, and gives no natural click target for swapping
  or removing a single link.
- **Open a multi-row modal popover to edit chains.** Rejected: breaks the single-row in-the-timeline inspector model
  ([ADR-0070](0070-inspector-in-the-row.md)) and hides neighboring lanes.
- **Offer `+` on standalone call animations like `Rotate(...)`.** Rejected: Manim cannot chain `.animate` methods onto
  `Rotate(...)`, `Create(...)`, or `Indicate(...)` directly without changing the animation's semantic form. Only
  `.animate` calls expose `+`, while single `.animate` chips still reach those standalone animations via the full
  4-category chooser.
- **Filter out already-used methods from `Add change`.** Rejected: chaining two `shift` or `scale` calls is occasionally
  intentional in Manim, and keeping the list stable matches the type selector's predictability.

## Consequences

- Chained `.animate` inspectors are slightly wider than the old joined chip, especially on phones; as with every other
  inspector ([ADR-0070](0070-inspector-in-the-row.md)), it stays one row tall and pans sideways with the timeline, with
  `menuDrawerButton` clamping open drawers inside the viewport.
- Single `.animate` and 2+ chained `.animate` clips intentionally have different chip click targets (full 4-category
  chooser vs single-link `Change It` / `Remove` drawer). Users can always turn a 1-step `.animate` into a chain via `+`
  and drop a 2-step chain back to 1 step via `Remove`, regaining the 4-category chooser automatically.
- `animate_chain.js` gives `code_editor.js` and `editor_controller.js` one tested source of truth for `.animate` parsing
  and range math, and `test/js/loader.mjs` now resolves `@lezer/*` from `vendor/javascript/` so Node tests can run the
  exact vendored Python parser with no new dependencies.
- `editor_controller.js` shares `buildArgChip` between `argPanel` and `renderChain`; note that `buildArgChip` takes
  zero-arg `get()` and `(code, live)` `set(c, live)` callbacks (unlike `argPanel`'s `name`-prefixed callbacks).

## Evidence

- `app/javascript/editor/animate_chain.js`, `app/javascript/editor/animate_chain_inspector.js`, `test/js/animate_chain_test.mjs`, `test/js/loader.mjs`
- `app/javascript/editor/args_parse.js`, `app/javascript/editor/args.js` (re-exporting `kwargChange`)
- `app/javascript/editor/code_ast.js` (`argListOf`, `animationsAt`), `app/javascript/editor/code_editor.js` (`previewField`)
- `app/javascript/editor/axis_reveal.js` (`_run`, `cancel`), `app/javascript/editor/timeline_ops.js` (`CHANGE` `Opacity`)
- `app/javascript/editor/picking.js` (`menuDrawerButton`, `cancelPendingMenuDrawer`, `finishMenuDrawer`, `placeMenuDrawer`, `closeMenuDrawer`, `hasClosingDrawersFor`, `openTypeSelector`, `menuFadeItems`, `openAnimChooser`, `commitEditAnim`, `collapseChooser`, `backToInspector`)
- `app/javascript/controllers/editor_controller.js` (`openEditMenu` `a.kind === "animate"` branch, `buildArgChip`, `previewChange`, `endPreview`, `animTests`, `lanes`, `renderTimeline`, `sizeClip`, `clipProps`, `dockMenu`, `placeBand`, `pressedAway`, `undockMenu`, `keydown`)
- `app/assets/stylesheets/app.css` (`.tl__chain`, `.tl__chain-step`, `.tl__chain-sep`, `.tl__chain-add`, `.tl__chain-time`, `.tl__typesel-head`, `.tl__typesel-opt--danger`)
- `docs/ui/editor/inspector/README.md`, `docs/ui/editor/inspector/images/chained.png`, `docs/ui/editor/timeline/README.md`
