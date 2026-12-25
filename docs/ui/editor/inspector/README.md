<!-- sources: app/javascript/editor/inspector_band.js, app/javascript/editor/picking.js, app/javascript/editor/axis_reveal.js, app/javascript/editor/segswitch.js, app/javascript/editor/animate_chain.js, app/javascript/editor/animate_chain_inspector.js, app/javascript/editor/timeline_ops.js, app/javascript/editor/code_ast.js, app/javascript/editor/code_editor.js, app/javascript/editor/menu_dock.js, app/javascript/editor/pan.js, app/javascript/controllers/editor_controller.js, app/javascript/editor/args.js, app/javascript/editor/args_parse.js, app/javascript/editor/python_string.js, app/javascript/editor/parts.js, app/assets/stylesheets/app.css -->
# The inspector

The **inspector** is where everything in [the timeline](../timeline/README.md) is edited: a light band, a row
tall, that comes in on the thing you pressed. It holds what that is, what it's called and its values, each a dark pill
you can change in place. There's one at a time, and none until you press something.

Why it's in the rows and not a bar of its own: [ADR-0070](/kb/decisions/0070-inspector-in-the-row).

![A row's label pressed: the inspector over the row, with its type, its name, its properties, Done and Delete](images/row.png)

## Where it opens

| You press… | It opens… | Opener |
| --- | --- | --- |
| a row's label | over the row, in from the left | `nameClick` → `openMakeMenu()` |
| a clip | under its row, centered under the clip (element properties only) | `openEditMenu()` |
| an `add` clip | under its row, centered (`add` chip, Done, and Delete only) | `openAddClipMenu()` |
| an empty spot in a play | under its row, centered, with what can go there | `openAddMenu()` |
| a group's tab (`LaggedStart`…) | under the group's last row, centered | `openGroupMenu()` |
| a play or a wait | under the plays bar, centered under the play (`play`/`wait` toggle when empty; `Group` drawer when 2+ animations) | `openPlayMenu()` |
| a `+` in the ruler | inserts an empty `self.play()` immediately and selects it once baked | `newPlayClick()` → `openPlayMenu()` |

Over a row, it stands in for the row. Under one, the rows below move down to make room, so the clip you're editing
stays in sight. Selecting any timeline element scrolls it to the horizontal center of the visible tracks (within scroll
bounds) and centers its inspector properties underneath it (clamped inside the timeline frame); while a loop fits in
view, playback holds the timeline still so the inspector doesn't jump around. If the row is near a vertical edge of the
timeline, the timeline scrolls until both show (`seeBand`). On desktop, fixed inspector bands are clipped past the left
tab rail (`.tl__band-clip`) so the inspector never appears over the tabs.

It's one line, the height of a row, at every width and on a phone, and it's [part of the timeline](#moving-with-the-timeline).

![A clip pressed: its inspector under its row, the rows below moved down](images/edit.png)

## What's in it

Left to right:

1. **The type** (row inspector only): shows both its icon and name at all times, keeping the chosen-type blue glow. Press it to [change what the thing is](#changing-the-type).
2. **The name** (row inspector only). Press it and it's a text field; Enter renames it everywhere in the code. A name that won't do stays in the
   field, with the reason under it.
3. **What's chosen and what can be**: an animation chip (no `×` on type/method chips — click the pill to open vertical
   category drawers and replace the animation type in place with the same cascaded animation as the row type selector,
   preserving its target expression even inside helper functions or on unnamed/inline objects), a **Bring-in `segswitch`**
   toggle (`Create` | `Write` | `FadeIn` | `GrowFromCenter` | `SpinIn`) on Bring-in clips, a **`play | wait` switch**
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

![An empty spot pressed: what can go there, in the inspector under the row](images/animate.png)

### Chained `.animate` edits

Manim lets a single `.animate` expression chain several methods that run simultaneously, like
`circle.animate.shift(DOWN * 1.5).set_color(TEAL)`. In the inspector each link renders inline as a paired step — the
method chip tightly paired with its own argument pill(s), separated by quiet `+` markers — followed by a compact `+` pill
and the shared `run_time` pill (`animate_chain.js`).

![A chained .animate clip pressed: each method chip sits beside its own value, joined by +, with a + pill to chain another change](images/chained.png)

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
that same row) and the first inspector finishes its closing animation before the next one opens (`InspectorBand` queues
the pending open until leaving animations end). Press another element on the **same visual row** (two clips, spots, or
groups on one row, or two plays/waits on the plays bar) and the band stays open while the old content slides out and the
new content slides in horizontally: selecting something further right slides everything left; selecting something further
left slides everything right (crossfading when positions match or are unknown). In-place refreshes (`enter: "none"`, e.g.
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
  `rect(anchor)` (where the row is now) and `slot(anchor, height)` (make the room), both the controller's.
- What's in it is a menu: `menuShell()` builds it, an opener fills it, `dockMenu()` puts it in the band and `undockMenu()`
  takes it out.
- On a wide screen the band sits in `.tl__band-clip` (past the left tab rail), outside the timeline's scrolling, so it can pass over the code pane without covering the rail. Each
  frame `place()` puts it back at its row, wherever that has scrolled, folded or been pushed to.
- Narrow, a band on a row is in the scroller among the rows (`inside`), as long as they are, so the browser scrolls them all
  together. `place()` then only moves its pills when the timeline goes by itself.
- The room is a margin under the row (`.tl__row--under`), or an offset above them all (`.tl__frame--top`). Over a row it
  needs none. A bake draws the rows again, so `renderTimeline` gives them the room (`bandSlot`) before
  anything's measured. Only a row whose room is changing eases (`.tl__row--room`); the "+"s hide until it's done.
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
- [ADR-0083 — Chained `.animate` methods inline in the inspector](/kb/decisions/0083-chained-animate-inspector)
- [ADR-0041 — The in-place object selector](/kb/decisions/0041-in-place-object-selector)
- [ADR-0040 — Direct manipulation rewrites the source](/kb/decisions/0040-direct-manipulation-rewrites-source)
- [The objects guide](../objects/README.md) and [the timeline guide](../timeline/README.md)
