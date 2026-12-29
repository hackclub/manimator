<!-- sources: app/javascript/editor/inspector_band.js, app/javascript/editor/picking.js, app/javascript/editor/axis_reveal.js, app/javascript/editor/segswitch.js, app/javascript/editor/animate_chain.js, app/javascript/editor/animate_chain_inspector.js, app/javascript/editor/timeline_ops.js, app/javascript/editor/code_ast.js, app/javascript/editor/code_editor.js, app/javascript/editor/menu_dock.js, app/javascript/editor/pan.js, app/javascript/controllers/editor_controller.js, app/javascript/editor/args.js, app/javascript/editor/args_parse.js, app/javascript/editor/python_string.js, app/javascript/editor/parts.js, app/assets/stylesheets/app.css -->
# The inspector

The **inspector** is where everything in [the timeline](../timeline/README.md) is edited: a light surface that comes in on
the thing you pressed, holding dark pills you can change in place. There's one at a time, and none until you press
something.

- **Row inspectors** (`at: "over"`, a row's label pressed) are a full-width light band, a row tall, sliding in from the
  left over the row ([ADR-0070](/kb/decisions/0070-inspector-in-the-row)).
- **Element and play inspectors** (`at: "under"` and `at: "top"` — clips, `self.add()`, empty spots, groups, plays, and
  waits) are a **floating, content-sized pill** with a small top pip pointing at the inspected target's midpoint and a
  subtle 3D parallax shadow driven by its position on screen ([ADR-0086](/kb/decisions/0086-floating-pill-inspector)).
  They hover directly over whatever sits underneath on the timeline without pushing rows down.

![A row's label pressed: the inspector over the row, with its type, its name, its properties, Done and Delete](images/row.png)

## Where it opens

| You press… | It opens… | Opener |
| --- | --- | --- |
| a row's label | full-width band over the row, in from the left | `nameClick` → `openMakeMenu()` |
| a clip | floating pill under its row, pip centered on the clip (element properties only) | `openEditMenu()` |
| an `add` clip | floating pill under its row (`add` chip, Done, and Delete only) | `openAddClipMenu()` |
| an empty spot in a play | floating pill under its row, with what can go there | `openAddMenu()` |
| a group's tab (`LaggedStart`…) | floating pill under the group's last row | `openGroupMenu()` |
| a play or a wait | floating pill under the plays bar, pip on the play (`play`/`wait` toggle when empty; `Group` drawer when 2+ animations) | `openPlayMenu()` |
| a `+` in the ruler | inserts an empty `self.play()` immediately and selects it once baked | `newPlayClick()` → `openPlayMenu()` |

Over a row, the band stands in for the row. For clips, spots, groups, and plays, the floating pill hovers directly over
whatever lies beneath it without pushing any rows down, keeping the timeline completely still. It always hugs its full
natural content width (never capped to the viewport) and moves physically 1:1 with its timeline element as you scroll
sideways — clamping only against the timeline's `0s` start wall, sliding the top pip along its flat top span when
clamped or scrubbing, and extending freely past either edge (clipped cleanly clear of `.app__rail` by `.tl__band-clip`).
A pill wider than the viewport opens aligned near the left edge so its leftmost controls are reachable first; scrolling
the timeline sideways (or dragging/wheeling on the pill itself) carries the rest into view. A subtle
`filter: drop-shadow` on `.tl__pill-shell` wraps both the pill and pip seamlessly and shifts with screen position
(`--pill-shadow-x`, `--pill-shadow-y`) relative to a soft overhead light near top-center. `.tl__body` keeps `58px` of
bottom padding so bottom-row pills scroll cleanly into view above the horizontal scrollbar (`seeBand`).

It's always one line tall at every width and on a phone, and it's [part of the timeline](#moving-with-the-timeline).

![A clip pressed: its floating inspector pill under its row, hovering over the rows below without pushing them down](images/edit.png)

## What's in it

Left to right:

1. **The type** (row inspector only): shows both its icon and name at all times, keeping the chosen-type blue glow. Press it to [change what the thing is](#changing-the-type).
2. **The name** (row inspector only). Press it and it's a text field; Enter renames it everywhere in the code. A name that won't do stays in the
   field, with the reason under it.
3. **What's chosen and what can be**: an animation chip (no `×` on type/method chips — click the pill to open vertical
   category drawers and replace the animation type in place with the same cascaded animation as the row type selector,
   preserving its target expression even inside helper functions or on unnamed/inline objects), a **collapsible Bring-in
   `segswitch`** that starts as a compact clickable property chip and expands into the slider switch (`Create` | `Write` |
   `FadeIn` | `GrowFromCenter` | `SpinIn`) when clicked (collapsing back on active-option click or `Escape`), a **`play | wait` switch**
   on empty columns only (hiding once the column has animations), a vertical **Group** drawer on plays with 2+ animations
   (`LaggedStart` with default `lag_ratio=0.5`, `AnimationGroup`, `Succession`, moving selection and the inspector down
   under the group's last row), and the values. For **`.animate` clips** (single or chained), each method chip sits beside
   its own argument pill(s) — joined by `+` — with a **`+` pill** to chain another change and the shared `run_time` pill
   after it; see [Chained `.animate` edits](#chained-animate-edits). A value can be scrubbed, typed or stepped with the
   arrow keys (`argPanel`, `args.js`); dragging a value tracks pointer release on `window` and pauses row-following and
   folding so the drag neither sticks after release nor jumps the timeline vertically.
4. **Done** (with a checkmark) and **Delete** (a red trash-can glyph that expands to `"Delete?"` on first click and
   deletes on second click; or **Ungroup**), grouped right after the properties with a little extra margin rather than
   pushed to the far right. Blur or clicking elsewhere disarms Delete.

There are no descriptive sentences in the inspector (they live in tooltips); the only text line shown is a refusal warning
such as deleting something another line uses, brought into view (`warnMenu`).

Type and name appear **only** on the row inspector (`at: "over"`, `leadInspector`). Every timeline element inspector
(clips, `self.add()`, empty spots, groups, plays, and waits) shows only that element's own properties.

![An empty spot pressed: a floating pill with compact category pills under the row](images/animate.png)

### Chained `.animate` edits

Manim lets a single `.animate` expression chain several methods that run simultaneously, like
`circle.animate.shift(DOWN * 1.5).set_color(TEAL)`. In the inspector each link renders inline as a paired step — the
method chip tightly paired with its own argument pill(s), separated by quiet `+` markers — followed by a compact `+` pill
and the shared `run_time` pill (`animate_chain.js`).

![A chained .animate clip pressed: a floating pill where each method chip sits beside its own value, joined by +, with a + pill to chain another change](images/chained.png)

- **Add a change (`+`):** Opens an `Add change` vertical `AxisReveal` drawer offering `Move`, `Move to`, `Rotate`,
  `Scale`, `Color`, and `Opacity` (`set_opacity`). Camera frames (`self.camera.frame`) offer only camera-valid methods
  (`Move`, `Move to`, `Rotate`, `Scale`); `ValueTracker` lanes hide `+`. Works on single `.animate` clips too, so you can
  start a chain directly from `Move`.
- **Swap or remove a link:** On a 2+ method chain (or `self.camera.frame`), clicking any method chip opens a `Change It`
  drawer parked on that link's current method to swap just that link in place — or pick the red **`Remove`** option at the
  bottom (when 2+ links exist) to drop only that link. Method chips carry no `×` button (`×` stays on removable written
  argument pills like `run_time`).
- **Single `.animate` chip:** On a 1-method non-camera `.animate`, clicking the method chip still opens the full
  4-category cascading chooser (`Change It`, `Highlight It`, `Transform It`, `Remove It`) to replace the entire animation.
- **Live previews & clamping:** Hovering or focusing options in `Add change` or a link's drawer shows inline CodeMirror
  ghost text (`.scale(1.5)`) or strikethrough removal (`.set_opacity(0.3)`) and runs a canvas preview without stopping
  the clip's loop. Drawer header labels (`Change It`, `Add change`) are bold and non-selectable, using the same
  background and muted text color as standard options so they never read as selected (`role="presentation"`), and
  switching from one open drawer to another animates the previous drawer shut while staggering the next drawer's open by
  50% (`CASCADE = 0.5`). Pressing Escape closes the open drawer first before dismissing the inspector, and drawers clamp
  inside the timeline frame on desktop (past `.app__rail`) and within the viewport on phones.

### Words in a value

A string is typed without its quotes and written back the way it was quoted (`python_string.js`). A line break shows
as ↵ in the one-line field and is a break again in the code. A field you open and leave writes nothing.

## Changing the type

Press the type and the sibling category pills slide out from underneath it to the left and right while the other
inspector values fade away in a staggered opacity transition from far right to far left. Halfway through (`CASCADE`), its
category's drawer starts opening upward in the usual category order. Choose a type, press Escape, or click outside and the
motion reverses back to the row's normal inspector: the drawer closes first, then halfway through the active category pill
collapses back onto the type button while the siblings slide back underneath it and the values fade back in left-to-right.
The selector and drawer are [the objects guide's](../objects/README.md).

![The type pressed: the category selector on the band, its drawer open on the current type](images/type.png)

## Going from one thing to another

Press something else on a **different visual row** (including switching between a row inspector and a clip inspector on
that same row) and the incoming inspector staggers in at **50%** of the outgoing inspector's close animation
(`SWITCH_CASCADE = 0.5`), while the leaving inspector stays `inert` with `pointer-events: none` until it finishes
closing. Floating pills open and close with a 2D `clip-path` expansion/collapse emanating from the top pip while
staggering individual property items outward on open and inward on close (`staggerFadeItems`, keeping inner text
razor-sharp). They smoothly morph their width (`widthTween`) whenever fields enter or leave — such as arming Delete,
adding or removing `.animate` links, toggling `play | wait`, clearing an arg, or showing a warning — while
`flipMenuArgs`, `menuStage`, and `animate_chain_inspector` stagger entering properties left-to-right and exiting
properties right-to-left (via an inert `.tl__menu-ghosts` layer for removed controls). Running child transitions (Delete
arming, `menuDrawerButton`) are tracked 1:1 with no double-easing.
Press another element on the **same visual row** (two clips, spots, or groups on one row, or two plays/waits on the plays
bar) and the pill stays open while sliding content horizontally with a directional property-fade wave, gliding toward
the new target midpoint, and morphing its width to hug the new controls. In-place refreshes (`enter: "none"`, e.g.
changing a thing's type) and reduced motion replace directly.

A row inspector (`at: "over"`) has a rounded pill right end visible while sliding on or off screen (tucked just past the
right edge once settled at rest). Opening and closing are exact physical reverses (`overEnterFrames` / `overLeaveFrames`):
on open, the pills ride in flush behind the cap until they reach their resting position, then park while the cap sweeps
off-screen right; on close, the cap sweeps left until it meets the rightmost property pill, then pushes the pills off
with it — starting off-screen if the row is wider than the viewport — so both look consistent at every horizontal scroll
position.

Done, Escape, or a press on anything bare closes it smoothly even when scrolled to the bottom of the timeline (a finger
scrolling the rows doesn't: `unlessScrolling`). Space exits a playing loop without refocusing the clicked clip or play
handle, so a second Space pauses directly rather than reopening it. Escape goes back to what opened it, or to the row's
label if
that's gone, so the keyboard keeps its place. Undo and redo (`⌘/Ctrl+Z`, `⌘/Ctrl+⇧+Z`, `Ctrl+Y`, the Undo toast, or
the stacked Undo/Redo buttons) restore the timeline selection and inspector from when each edit was done (immediately
when the target is already drawn, or once its bake lands). Tab past either end of the inspector goes there too, and leaves it open.
Going to another view closes it at once, and so does its row going from the code (`closeRowless`).

## How it's put together

- `InspectorBand` owns the element, where it is, and how it comes, goes and changes hands. It knows nothing about scenes. It's given
  `rect(anchor, targetFn)` (where the row and live target element are now) and `slot(anchor, height)` (no-op for pills and
  row bands; clears any stale slot classes).
- Pure pill math (`isPillAnchor`, `pillLayout`, `pillShadow`, `easeOutPill`) lives in `editor/inspector_band.js` and is
  Node-tested in `test/js/inspector_band_test.mjs`.
- What's in it is a menu: `menuShell()` builds it, an opener fills it, `dockMenu()` puts it in the band and `undockMenu()`
  takes it out.
- On a wide screen row bands and all floating pills sit in `.tl__band-clip` (past the left tab rail), outside the timeline's
  scrolling, so they clear the rail and never clip shadows or upward drawers. Each frame `place()` tracks the row and live
  target midpoint, plus updates `--pill-shadow-x` / `--pill-shadow-y` and `--pip-x`.
- Narrow, a **row** band (`at: "over"`) is in the scroller among the rows (`inside`), as long as they are, so the browser
  scrolls them all together. Floating pills stay in `.tl__band-clip` even on mobile (and sync directly in
  `timelineScrolled()`), keeping their full natural width and riding 1:1 with the timeline as you scroll sideways.
- Animation choosers inside floating pills (`openAnimChooser`, `openAnimAdder`) add `.tl__catsel--pill` and sync width
  via `band.setContentSource(...)`; scrolling the timeline reveals any overflowing pills or open `AxisReveal` drawers.
- While scrubbing a numeric argument (`r.frozen`), the pill box holds steady so controls never slide under the pointer
  while only `--pip-x` tracks the clip; releasing glides it back to center.
- With reduced motion, or while the app loads, it's simply there and simply gone.

## Moving with the timeline

The inspector goes where the timeline goes, as the category selector does:

- **Sideways**, its pills go along with your scroll (`carryBand`, `InspectorBand.carry`). That's how you reach what doesn't
  fit: on a phone, Delete and Done are usually off to the right.
- **Up and down**, it stays on its row, and is cut off at the timeline's edge as the row is (`bandPlace`).
- **A drag, a swipe or a wheel on it** scrolls the timeline (`armRowScroll`, the selector's too). A number still scrubs, and with a
  mouse so does its name. An up-and-down wheel goes sideways when there's more than fits, and otherwise scrolls the rows.
- **The keyboard** going to a pill out of view scrolls the timeline to it (`showInBand`).

It doesn't go along when the timeline moves for the inspector's own sake: gliding to the clip it's opened on, or keeping the
playhead in view while that clip loops or a choice is previewed. The value you're scrubbing would slide from under you.

## On a phone

It's the same row, inside the scrolling rows so that it can't trail behind a swipe. Each pill takes a finger over the row's whole height.

![The inspector on a phone: one row, the rest of it off to the right](images/mobile.png)

## Related

- [ADR-0070 — The inspector in the timeline's rows](/kb/decisions/0070-inspector-in-the-row)
- [ADR-0086 — Floating pill inspector for elements and plays](/kb/decisions/0086-floating-pill-inspector)
- [ADR-0083 — Chained `.animate` methods inline in the inspector](/kb/decisions/0083-chained-animate-inspector)
- [ADR-0041 — The in-place object selector](/kb/decisions/0041-in-place-object-selector)
- [ADR-0040 — Direct manipulation rewrites the source](/kb/decisions/0040-direct-manipulation-rewrites-source)
- [The objects guide](../objects/README.md) and [the timeline guide](../timeline/README.md)

## Purpose

The single contextual editor for anything clicked on the timeline — a full-width light band over a row when editing an object's label/type/properties, or a floating content-sized pill with a top pip and parallax shadow beneath clips, spots, groups, and plays/waits so rows underneath never jump.

## Expected User Interactions

- **Open & switch:** click a row label (`at: "over"`), clip, `add`, empty spot, group tab, play/wait, or ruler `+`. Switching across rows staggers at `50%` close (`SWITCH_CASCADE`); switching on the same row slides/morphs the pill smoothly in place.
- **Edit controls:** swap animation types via vertical drawers; click the collapsible Bring-in `segswitch` chip to expand/collapse (`Create`–`SpinIn`); toggle `play | wait` on empty plays; group 2+ animations; chain/swap/remove `.animate` links with inline ghost-code previews; scrub, type, or arrow-key arguments (`Enter` saves rename/values, `×` removes optional written args like `run_time`).
- **Dismiss & history:** `Done`, `Escape` (closes open drawer or collapses `segswitch` first), or clicking outside closes smoothly; Delete arms to `"Delete?"` on first click and removes on second click; undo/redo restore selection and inspector state.
- **Scrolling & touch:** pills keep natural content width, ride 1:1 with horizontal timeline scroll, hold steady while scrubbing an argument, and scroll cleanly via wheel/drag/touch.
- **Scope boundaries:** never overlays the preview canvas or left tab rail; descriptive help stays in tooltips rather than inspector prose.

## Decision Log

- **2026-12-26:** Replace the fixed bottom docked bar with an in-row band ([ADR-0070](/kb/decisions/0070-inspector-in-the-row)), then amend element and play inspectors to float as content-sized pills with a top pip and parallax shadow ([ADR-0086](/kb/decisions/0086-floating-pill-inspector)).
- **2026-12-26:** Edit chained `.animate` calls inline as paired method + argument steps with a `+` drawer ([ADR-0083](/kb/decisions/0083-chained-animate-inspector)) and sync timeline selection into CodeMirror undo/redo ([ADR-0081](/kb/decisions/0081-codemirror-undo-timeline-selection)).
- **2026-12-26:** Start `openEditMenu`'s Bring-in switch collapsed into a clickable chip using `segswitch`'s collapsible mode ([ADR-0047](/kb/decisions/0047-shared-ui-primitives)).
- **2026-12-26:** Added standardized `Purpose`, `Expected User Interactions`, and `Decision Log` sections per the `spec` Standard Base Spec.
