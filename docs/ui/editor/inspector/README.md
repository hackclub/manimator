<!-- sources: app/javascript/editor/inspector_band.js, app/javascript/editor/pan.js, app/javascript/controllers/editor_controller.js, app/javascript/editor/args.js, app/javascript/editor/python_string.js, app/javascript/editor/parts.js -->
# The inspector

The **inspector** is where everything in [the timeline](../timeline/README.md) is edited: a light band, a row
tall, that comes in on the thing you pressed. It holds what that is, what it's called and its values, each a dark pill
you can change in place. There's one at a time, and none until you press something.

Why it's in the rows and not a bar of its own: [ADR-0070](/kb/decisions/0070-inspector-in-the-row).

![A row's label pressed: the inspector over the row, with its type, its name, its properties, Delete and Done](images/row.png)

## Where it opens

| You press… | It opens… | Opener |
| --- | --- | --- |
| a row's label | over the row, in from the left | `nameClick` → `openMakeMenu()` |
| a clip | under its row | `openEditMenu()` |
| an `add` clip | under its row, on the thing it adds | `openAddClipMenu()` |
| an empty spot in a play | under its row, with what can go there | `openAddMenu()` |
| a group's tab (`LaggedStart`…) | under the group's last row | `openGroupMenu()` |
| a play or a wait | under the plays bar | `openPlayMenu()` |
| a `+` in the ruler | under the plays bar (opens a new column with `play`/`wait` and duration) | `openNewPlayMenu()` |

Over a row, it stands in for the row. Under one, the rows below move down to make room, so the clip you're editing
stays in sight. If the row is near an edge of the timeline, the timeline scrolls until both show (`seeBand`).

It's one line, the height of a row, at every width and on a phone, and it's [part of the timeline](#moving-with-the-timeline).

![A clip pressed: its inspector under its row, the rows below moved down](images/edit.png)

## What's in it

Left to right:

1. **The type**: shows both its icon and name at all times. Press it to [change what the thing is](#changing-the-type).
2. **The name.** Press it and it's a text field; Enter renames it everywhere in the code. A name that won't do stays in the
   field, with the reason under it.
3. **What's chosen and what can be**: an animation with an x to swap it, then the values. A value can be scrubbed, typed
   or stepped with the arrow keys (`argPanel`, `args.js`).
4. **What there is to say**, then **Delete** (or **Ungroup**) and **Done**, grouped right after the properties with a little extra margin rather than pushed to the far right.

Type and name come first in every inspector about a named row (`leadInspector`), not just the one its label opens, so you
can edit the object from either its label or a clip on its row. A play, a wait and a group have neither.

A refusal, such as deleting something another line uses, is shown whole and brought into view (`warnMenu`). What there is to
say about a clip or a thing is otherwise its tooltip, unless there's nothing to change: then it says why.

![An empty spot pressed: what can go there, in the inspector under the row](images/animate.png)

### Words in a value

A string is typed without its quotes and written back the way it was quoted (`python_string.js`). A line break shows
as ↵ in the one-line field and is a break again in the code. A field you open and leave writes nothing.

## Changing the type

Press the type and its pill expands in place into its category's drawer in the usual category order. The other category
pills slide out from underneath it to the left and right while the other inspector values fade away in a staggered opacity
transition from far right to far left at the same time. Choose a type, or press Escape, and the active category pill
collapses back onto the type button while the siblings slide back underneath it and the values fade back in left-to-right.
The selector and drawer are [the objects guide's](../objects/README.md).

![The type pressed: the category selector on the band, its drawer open on the current type](images/type.png)

## Going from one thing to another

Press something else while it's open and the first inspector finishes its closing animation before the next one opens
(`InspectorBand` queues the pending open until leaving animations end). In-place refreshes (`enter: "none"`, e.g. changing a
thing's type) and reduced motion replace directly.

Done, Escape, or a press on anything bare closes it (a finger scrolling the rows doesn't: `unlessScrolling`). Escape goes back to what opened it, or to the row's label if
that's gone, so the keyboard keeps its place. Tab past either end of the inspector goes there too, and leaves it open.
Going to another view closes it at once, and so does its row going from the code (`closeRowless`).

## How it's put together

- `InspectorBand` owns the element, where it is, and how it comes, goes and changes hands. It knows nothing about scenes. It's given
  `rect(anchor)` (where the row is now) and `slot(anchor, height)` (make the room), both the controller's.
- What's in it is a menu: `menuShell()` builds it, an opener fills it, `dockMenu()` puts it in the band and `undockMenu()`
  takes it out.
- On a wide screen the band is on the page, not in the timeline, so it can be as wide as the window and over the code pane. Each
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
- [ADR-0041 — The in-place object selector](/kb/decisions/0041-in-place-object-selector)
- [ADR-0040 — Direct manipulation rewrites the source](/kb/decisions/0040-direct-manipulation-rewrites-source)
- [The objects guide](../objects/README.md) and [the timeline guide](../timeline/README.md)
