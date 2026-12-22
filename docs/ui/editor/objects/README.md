<!-- sources: app/javascript/controllers/editor_controller.js, app/javascript/editor/parts.js -->
# The object column & the in-place object/type selector

The timeline's far-left label column is not a passive legend — it **is** the object
selector. Each row's label carries the mobject's type-icon and name; the gaps between
labels are where new objects are born; and both "make a new object" and "change an
object's type" expand **in place**, out of the column itself, rather than opening a
separate panel. This document covers how that column is built and how the selector's
choreography works.

![The object column: one row per mobject, each a type-icon plus a name, down the left edge of the timeline.](images/column.png)

## The column is derived, never authored

The column (`.tl__names`, the `laneNames` target) is rebuilt by `renderTimeline()`
from the result of actually running the scene — one row per mobject the engine
reported, in source order. It is never a parallel model. Each row is a
`nameButton({ name, line, ... })`: a `.tl__name` button holding a `.tl__name-typeicon`
(an `iconEl` drawn from `madeOf(lane).fn`, the mobject's constructor name) and a
`.tl__name-text`. The icon is rendered in `currentColor`, so it rides the label's
state — `var(--ink-faint)` at rest, ink on hover, blue once its pill opens.

Rows carry derived affordances: a mobject that nothing ever puts on screen gets
`.tl__name--unseen` (a dashed underline) via `unusedAfter(name, line)`; an unnamed row
(a copy no variable holds, e.g. from `TransformFromCopy`) drops the icon and shows the
name alone in italic, because there is no variable to rename or re-type.

## Two clicks, two jobs, on one label

A `.tl__name` button does double duty, split by where you click:

- **The name** → rename / select the row (the label's own click handlers).
- **The type-icon** → `openObjectEditor(b)`, turning the element into the selector to
  change its type.

The icon's listener is bound in the capture phase and calls
`e.stopImmediatePropagation()` so the type-click never also fires the name-click. Its
`pointerdown` is swallowed too (`e.stopPropagation()`), so grabbing the icon can't
start a names-column drag-scrub — the same capture discipline every interactive child
of the timeline track needs (see [ADR-0039](/kb/decisions/0039-pointer-capture-scrubbing)).

## Adding a row: the "+" gaps

`placePluses()` lays a `.tl__gap` button (a heavy CSS-drawn "+") into every gap
between labels — above the first, below the last, centred in the column as an overlay
so **nothing moves** when one appears. They sit at `opacity: 0` until you point at a
name, when the two gaps around it fade in; around a row being renamed they stand apart,
bigger and brighter (`.tl__gap--up` / `.tl__gap--down`). The "+" is pinned to a fixed
pixel offset, not `left: 50%`, so a hovering name widening the column can't drag it
sideways.

Clicking a "+" calls `openCategorySelector(j, gap)`. While the selector is up,
`placePluses()` bails (`if (this.picking) return`) — the selector stands *in place of*
the pluses, which return when it closes.

![Pointing at a row fades in a "+" in the gaps above and below it, centred in the column as an overlay.](images/gap.png)

## The selector: a category pill grown in place

An earlier design floated a separate category selector inside the lanes track with a
detached drawer that clipped over it; it was rejected across several iterations. The
accepted model — [ADR-0041](/kb/decisions/0041-in-place-object-selector) — is that the
drawer **is the category pill, expanded in place**. New-row creation and
type-editing share one component and one choreography.

Opening the selector (`openCategorySelector` for a new row, `openObjectEditor` for an
existing one) sets `this.picking` — a single state object that holds the mode
(`"new"` | `"edit"`), the anchor row, the built catsel, and every in-flight animation
handle. While `picking` is set, the handlers that pair rows to engine data by index
(fold, peek, spot) are held off, because the provisional row isn't real lane data.

`buildCatsel()` builds the category strip: five `.tl__catsel-cat` elements
(Shapes, Lines, Text & math, Graphs, Groups & values — the top level of the
`INSERTABLE` table), each a `.tl__pill` behind a `.tl__category-label`. They are
`role="button"` divs, **not** `<button>`s, deliberately: when a drawer opens, its type
rows (`role="menuitem"` buttons) become descendants, and a `<button>` may not contain
interactive descendants.

The whole catsel is `position: fixed`, portalled onto the controller element so it
clears the names/body scroll clips and the code pane's stacking context.
`startPickingPlacement()` then keeps it glued to the anchor row's live position as the
timeline scrolls (`placePicking`), and a wheel or drag on it scrolls the timeline
sideways — so the detached overlay still *feels* welded to the column.

![The in-place selector: the object element has become a row of category pills — Shapes, Lines, Text & math, Graphs, Groups & values — anchored where the label was.](images/catsel.png)

## The drawer: category label on top, types below

Clicking a category pill calls `openTypeSelector(category, catEl)`. The clicked pill
**rises up out of the row**: the category's label ends at the **top** of a drawer, its
types listed below it down to the row — one continuous surface. The slab
(`.tl__typesel-inner`, `role="menu"`) lives behind an overflow clip
(`.tl__typesel-body`) appended *inside* the pill, so it is a child of the already-placed
catsel and rides with it for free — no second panel, no second placement. While open,
the pill is an invisible widened spacer that pushes the other categories aside; the
risen slab covers it.

The drawer defaults to opening **upward** (the timeline sits in a fixed bottom band,
so there's room above over the code pane), flipping **downward** only when there's
genuinely more room below — a top row in a tall timeline — so it can never clip
off-screen unreachable. Either way the category label is the top row.

The open and close are one reusable motion, `AxisReveal`: the clip grows from showing
just the **selected** row to the full list, every row riding at one shared eased
velocity and parking as it reaches its slot (selected first, then the near rows, then
the far rows last — so nothing ever changes speed and the motion reads as seamless).
It's pure size + transform, no opacity. The same class runs the close in reverse, and
is reused for commit choreography.

### Calm until you move

A type must not light up or preview just because the drawer opened under a still
cursor. The drawer opens `calm`: the `.tl__typesel-body--calm` class gates the hover
highlight off in CSS, and `hoverType()` bails while calm. `wakeDrawer()` clears it on
the first pointer move *after* the drawer has fully opened (`openSettled`), or on
keyboard focus of a type — intentional input, so it wakes directly. This is the
editor's house rule that feedback is immediate but never startling
([ADR-0045 et al.](/kb/decisions/0045-style-tab-two-pane-auto-apply)).

![A type drawer open from a category pill: the category label sits at the top, each type listed below with its icon; the pointed-at type lights blue, and its options dock into the inspector.](images/drawer.png)

## Selection handoff & the type inspector

As the pointer moves over the drawer, `hoverType(item, b)` lights the row blue (CSS
`:hover`, gated on `--calm`), names it in the inspector, and previews it. The hovered
type's options — `color`, a shape's `fill_opacity` — dock into the timeline inspector
(`.tl__inspector`) via `openTypeInspector()` as the same scrub-or-type chips
(`argPanel`) the edit bars use. The options are per-category, so the bar holds steady
as you move between a category's types; each change folds into `typeCode(item)` and
re-previews. Pointing off the drawer back onto the timeline (`restoreCategories`)
slides the selection back to its resting state — the current type in edit mode, else
the bare category label.

(The inspector docking is `editor_controller`'s own `menuShell` / `dockMenu` /
`argPanel`; it is unrelated to `menu_controller.js`, which is only the narrow-screen
nav, and to `field_controller.js`, the footer's vector field.)

Keyboard support mirrors this: ↑/↓ walk the type rows (↑ off the top returns to the
category handle, which toggles the drawer shut), Enter picks, Escape steps out (drawer
first, then the whole selector). ←/→ are swallowed so they don't leak to the
frame-stepping shortcut.

## Committing: the code is the write path

Picking a type (`chooseType`) branches by mode, and in both the code remains the
single source of truth — the selector only ever **rewrites source text**, the same
principle behind editing timing by dragging a clip edge to rewrite `run_time=`
([ADR-0040](/kb/decisions/0040-direct-manipulation-rewrites-source)).

- **New row — `commitNewType(item)`**: the commit plays as a sequence —
  `playCommitClose` fades the non-chosen drawer rows in a staggered cascade and
  collapses the drawer with the chosen type riding down to the category row, the other
  categories fading; then the whole row-band slides left off-screen (its right edge
  pill-rounded) to reveal the real new row underneath. `revealNewRow` writes a fresh
  `name = Type(...)` statement into the code just after the row above (or first in
  `construct()`), then drops into renaming the generic name for an immediate rename.

- **Existing element — `commitEditType(item)`**: `editor.change({ from: made.base.from,
  to: made.base.to, insert: newCode })` rewrites **only the constructor call** in place,
  in one undoable edit, carrying over `color`/`fill`/… args the new type also accepts.
  Re-picking the current type is a no-op (exact args and chained methods are kept). The
  next bake redraws the row's type-icon from the new code.

`openObjectEditor` is the exact reverse of a new row's reveal: an opaque row-band
sweeps in from the left to cover the row, the catsel riding in on top, with the
element's own category put **first** (so its drawer sits at the column's left edge) and
its pill already showing the current type via `markCatPillTyped`. `openTypeSelector`
is opened *parked* — collapsed to the current type — and `playCommitOpen` reverses the
close to expand it in place. So editing an object and the drawer it edits in are the
same surface, seen from opposite ends.

![Editing an existing object: clicking its type-icon slides a band over the row and re-opens the selector on that element's own category, its current type shown selected.](images/edit.png)

## Race handling

Because one component serves both flows and every transition is animated, reuse races
are the main hazard. `beginCommit` locks out further interaction and undocks the
inspector for the commit's duration; `flushTypeselClose()` runs any pending deferred
close before a pill is reused (so a stale timer can't collapse a reopened drawer);
opening a category while another drawer is open animates the old one shut rather than
tearing it down instantly; and a press anywhere outside the row, its "+", the catsel,
the drawer, or the inspector dismisses the whole selector with its full reverse-open
animation. The ADR flags this choreography as **evolving** —
[ADR-0041](/kb/decisions/0041-in-place-object-selector).
