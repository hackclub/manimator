<!-- sources: app/javascript/controllers/editor_controller.js, app/javascript/editor/args.js, app/javascript/editor/parts.js -->
# The inspector bar

The **inspector** is a single, fixed, always-present bar pinned to the top edge of the
timeline (`.tl__inspector`, `data-editor-target="inspector"` in
`app/views/editors/show.html.erb`). It is the one home for every contextual menu the
editor opens: pick something in [the timeline](../timeline/README.md) and its options and
values appear here — never as a popover floating over the thing you picked.

This is the decision recorded in [ADR-0043](/kb/decisions/0043-docked-inspector-bar): one
docked bar instead of anchored floating popovers, chosen for **layout stability**.

![The inspector collapsed to a hairline when nothing is selected](images/empty.png)

## One bar, not floating popovers

A floating popover anchored to each picked element has to be positioned, can cover the
video unpredictably, and shifts as the timeline scrolls or reflows. The inspector trades
that away: there is exactly one slot, in one place, at a predictable size, and its presence
never reflows the timeline rows beneath it.

Every contextual menu is built by `menuShell()` as a `.tl__menu--dock` element, then handed
to `dockMenu()`, which appends it into `.tl__inspector`. Tearing it down is `undockMenu()`.
Because there is only ever one bar, opening a second menu does not stack — the old one is
closed and the new one takes its place (see [Swapping](#swapping-one-menu-for-another)).

## Empty by default

With nothing selected the bar carries the `tl__inspector--empty` class, which collapses it
to zero height (`height: 0; border-bottom-width: 0`). What remains is the hairline between
the panes above and the timeline below — ADR-0043 calls this the "hint" state. The bar
grows back in the moment a menu docks (`ins.classList.remove("tl__inspector--empty")`) and
collapses again, with a `.3s` height transition, when the last menu fades out
(`fadeRow`).

## What populates it, per selection

The bar's contents are entirely a function of what you picked in the timeline. Each menu
gets a heading (`.tl__menu-title`) that names its subject in words, with the object's own
name rendered bright in a `.tl__menu-subject`.

| You pick… | Opener | Heading | Variant |
| --- | --- | --- | --- |
| An empty spot on a lane (an object at a moment) | `openAddMenu()` | *Animate ‹name›* | `.tl__menu--add` |
| An existing clip (an animation already there) | `openEditMenu()` | *Edit ‹title›* | `.tl__menu--edit` |
| A `+` gap in a lane (a new object) or a ruler pip (a new play/wait) | `openInsertMenu()` | *Add to the scene* / *New play or wait…* | — |
| A lane/row name, a group tab, or a function call on a line | `openMakeMenu()` | *Edit ‹name›* / *Edit the ‹fn› on line N* | `.tl__menu--edit` |

Each of these ends in `dockMenu(menu, close)`. Only one is ever open — every opener first
calls `closeAddMenu(true)` (or its siblings) so the inspector holds a single menu at a time.

![The inspector populated with a clip's edit bar — its values on the left, Delete and Done on the right](images/edit.png)

## Inside a docked menu

A docked menu lays out as one horizontal row, clipped to the bar:

- `.tl__menu-body` on the left holds the **trail** (`.tl__menu-trail`, each choice already
  made shown as a `.tl__menu-chip` with an x to take it back) and the **stage**
  (`.tl__menu-stage`, the choices or values available at the current step, which fade out
  and in between steps via `menuStage`).
- `.tl__menu-title` on the right holds the live-updating sentence (`.tl__menu-words`) and,
  once something is chosen, the blue **Add**/**Done** button (`.tl__menu-confirm`). Edit
  bars also show a quiet `.tl__menu-delete` that turns red on hover.

Pointing at a choice previews it (`menuOption` → `look`/`pick`): the heading rewrites to
describe it, and the change is drawn back onto the preview and the timeline
(`focusOn`, `markMode`) before any commit. This keeps the "the code is the source of
truth, editing is direct manipulation" model of
[ADR-0040](/kb/decisions/0040-direct-manipulation-rewrites-source) — the bar is just where
you aim the edit; committing rewrites the user's source and re-bakes.

![The Animate add menu open for a picked spot, offering the animations that can go there](images/animate.png)

## Swapping one menu for another

Selecting a second thing while the bar is open does not blink the old content away. The
closer leaves the outgoing row for ~150ms (`undockMenu` records a `barHandoff`); when the
new menu docks within that window, `swapRows()` slides the two past each other instead of
crossfading. The direction comes from `noteAnchor()`, which records *where in the timeline*
the press landed (its on-screen rect and row index): same row → the rows slide sideways,
different rows → up or down, each in the direction of the new subject relative to the old.
A lone menu with no successor just fades (`fadeRow`). The effect is that the bar feels like
one surface being re-aimed, matching the sliding-shell motion of
[ADR-0042](/kb/decisions/0042-sliding-filmstrip-shell).

## How it sizes, and its effect on the timeline

The bar's height is not fixed to one line. `sizeInspector()` measures the docked menu's
`scrollHeight`; content that wraps onto more lines grows the bar up to a third of the
timeline area (taller than that, the menu scrolls). The extra height is taken **half from
the panes above and half from the lanes below** — it publishes the overflow as the
`--ins-grow` custom property on `.app__main`, which the grid's timeline row and the drag
handles read, and nudges the picked clip or spot back into view (`keepPickInView`). A
`MutationObserver` and a `ResizeObserver` (`insSizer`) re-run `sizeInspector` whenever the
bar's contents or the timeline's row change size. The bar opening or closing also toggles
`pane--focus` on the timeline (`showTimelineFocus`), so the surface with an active selection
reads as focused.

## Narrow layouts: it moves to the preview

Under `max-width: 960px` the inspector is `display: none` and `dockMenu` instead prepends
the menu to the top of the preview (`this.wrapTarget.prepend(menu)`); the video is re-fit
into the height left under it by `fitStage`, which measures the docked menu and sets a
`--top` offset. This keeps the same single-home model on phones while never letting a menu
cover the video. Because the menu then sits over tappable video, `undockMenu` guards a
press-in-progress: a tap that *closes* the menu must land before the video reclaims the
space, so what you tapped does not move out from under your finger
(`this.pointerHeld` → settle on the next `pointerup`). Switching layouts closes any open
menu (`placeOut`) so it re-docks where the new layout has room.

## Related

- [ADR-0043 — Dock contextual menus into one fixed inspector bar](/kb/decisions/0043-docked-inspector-bar)
- [ADR-0042 — The sliding filmstrip shell](/kb/decisions/0042-sliding-filmstrip-shell)
- [ADR-0041 — The in-place object selector](/kb/decisions/0041-in-place-object-selector)
- [ADR-0040 — Direct manipulation rewrites the source](/kb/decisions/0040-direct-manipulation-rewrites-source)
- [ADR-0039 — Pointer-capture scrubbing](/kb/decisions/0039-pointer-capture-scrubbing)
- Sibling surface: [the timeline](../timeline/README.md)
