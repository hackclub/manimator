<!-- sources: app/javascript/controllers/editor_controller.js, app/javascript/editor/picking.js, app/javascript/editor/axis_reveal.js, app/javascript/editor/inspector_band.js, app/javascript/editor/code_ast.js, app/javascript/editor/parts.js, app/assets/stylesheets/app.css, docs/decisions/0086-floating-pill-inspector.md -->
# The object column & the in-place object/type selector

The timeline's far-left column names every object in the scene. A row's label opens [the
inspector](../inspector/README.md) on its object, and the gaps between labels are where new objects are born. Making an
object and changing what one is use the same selector, which comes in on the row itself rather than in a panel of its own.
This page covers how the column is built and how the selector works.

![The object column: one row per mobject, each a type-icon plus a name, down the left edge of the timeline.](images/column.png)

## The column is derived, never authored

The column (`.tl__names`, the `laneNames` target) is rebuilt by `renderTimeline()`
from the result of actually running the scene — one row per mobject the engine
reported, in source order. It is never a parallel model. Each row is a
`nameButton({ name, line, ... })`: one `.tl__name` button holding the type's icon
(an `iconEl` drawn from `madeOf(lane).fn`, the mobject's constructor name) and a
`.tl__name-text`. The icon is rendered in `currentColor`, so it follows the label.
Labels are small and faint at rest (`--label`, 10px: smaller than the clips' words), each set inside a subtle,
vertically narrow dark pill matching the darker far-left column (`--tl-col: #060708`, darker than the top ruler corner's
`--bg`) so it stays legible over scrolled lanes and waits; one pointed at, or its row being worked on, lights up. The
column grows to fit the longest name (`fitNames`) and never shrinks to hide long names.

Rows carry derived affordances: a mobject that nothing ever puts on screen gets
`.tl__name--unseen` (a dashed underline) via `unusedAfter(name, line)`; an unnamed row
(a copy no variable holds, e.g. from `TransformFromCopy`) drops the icon and shows the
name alone in italic, because there is no variable to rename or re-type.

## One label, one button

Pressing a label, anywhere on it, selects the row (deselecting any plays or clips) and opens the inspector over its row (`nameClick`). The type and the name are changed there.
An unnamed row's label opens its first animation instead.

Label pills and `+` buttons sit **over** the timeline elements (clips, groups, and playhead) and **under** the inspector, so
they stay legible and clickable even when a clip scrolls behind them. Empty space between pills lets clicks pass through to
clips underneath. Reached with Tab, a label lights its whole row (`tl__lane--named`), and → goes from it to the row's first
clip.

## Adding a row: the "+" gaps

`placePluses()` lays a `.tl__gap` button (a heavy CSS-drawn "+") into every gap
between labels — above the first, below the last, centred in the column as an overlay
so **nothing moves** when one brightens. They stay subtly visible at rest and brighten
when you point at an adjacent name or at the "+" itself (folded runs hide redundant
gaps so they never stack). Under [ADR-0086](/kb/decisions/0086-floating-pill-inspector), element and play inspectors float as pills without pushing rows down; row and gap layout stays still unless rows themselves fold or resize, and when rows glide the "+" tracks smoothly. The "+" is pinned to a fixed
pixel offset, not `left: 50%`, so it always stays centred down the column.

Clicking a "+" deselects everything else on the timeline and calls `openCategorySelector(j, gap)`. While the selector is up,
`placePluses()` bails (`if (this.picking) return`) — the selector stands *in place of*
the pluses, which return when it closes.

![The "+" gap buttons sit subtly visible between rows and brighten around the pointed-at row.](images/gap.png)

## The selector: a category pill grown in place

An earlier design floated a separate category selector inside the lanes track with a
detached drawer that clipped over it; it was rejected across several iterations. The
accepted model — [ADR-0041](/kb/decisions/0041-in-place-object-selector) — is that the
drawer **is the category pill, expanded in place**. New-row creation and
type-editing share one component and one choreography.

Opening the selector (`openCategorySelector` for a new row, `openTypeChooser` for an
existing thing, from its type on the inspector) sets `this.picking` — a single state object that holds the mode
(`"new"` | `"edit"`), the anchor row, the built catsel, and every in-flight animation
handle. While `picking` is set, the handlers that pair rows to engine data by index
(fold, peek, spot) are held off, because the provisional row isn't real lane data.

`buildCatsel()` builds the category strip: five `.tl__catsel-cat` elements
(Shapes, Lines, Text & math, Graphs, Groups & values — the top level of the
`INSERTABLE` table), each a `.tl__pill` behind a `.tl__category-label`. They are
`role="button"` divs, **not** `<button>`s, deliberately: when a drawer opens, its type
rows (`role="menuitem"` buttons) become descendants, and a `<button>` may not contain
interactive descendants.

The whole catsel is `position: fixed`, portalled onto `.tl__band-clip` (aligned with
`.tl__frame`'s left edge) so it clears the names/body scroll clips and the code pane's
stacking context without ever covering `.app__rail`.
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

The open and close are one reusable motion, `AxisReveal`
([ADR-0087](/kb/decisions/0087-axis-reveal-emerge-then-lift)): the clip grows smoothly
from the collapsed **selected** pill to the full list at one shared eased velocity.
While `selected` and the rows below it stay parked on the pill, the rows above emerge
cleanly from `selected`'s top seam (the category header pinned flush to the rising rim);
the instant the row directly above `selected` clears it, `selected` and the rows below
latch on and rise together as one rigid slab. Closing and commit-close run the exact
reverse — dropping as one rigid slab until the chosen row lands on the pill, then
telescoping the rows above cleanly behind it. It's pure size + transform + `clip-path`,
no opacity.

### Calm until you move

A type must not light up or preview just because the drawer opened under a still
cursor. The drawer opens `calm`: the `.tl__typesel-body--calm` class gates the hover
highlight off in CSS, and `hoverType()` bails while calm. `wakeDrawer()` clears it on
the first pointer move *after* the drawer has fully opened (`openSettled`), or on
keyboard focus of a type — intentional input, so it wakes directly. This is the
editor's house rule that feedback is immediate but never startling
([ADR-0045 et al.](/kb/decisions/0045-style-tab-two-pane-auto-apply)).

![A type drawer open from a category pill: the category label sits at the top, each type listed below with its icon; and the pointed-at type lights blue.](images/drawer.png)

## Pointing at a type

As the pointer moves over the drawer, `hoverType(item, b)` lights the row blue (CSS
`:hover`, gated on `--calm`) and previews it in the scene and the code. Each type's one-line description is its tooltip.
Pointing off the drawer (`restoreCategories`) ends the preview and leaves the current type lit, or the bare category
label for a new row.

A type's properties aren't offered while it's only pointed at: once it's chosen, the inspector is open on it with all of
them.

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
  categories fading. `revealNewRow` then writes a fresh `name = Type(...)` statement into the code just after the row
  above (or first in `construct()`), and the selector gives way to the inspector on the new row, its generic name
  already a field to type over. Text goes from there straight to its words.

- **Existing element — `commitEditType(item)`**: `editor.change({ from: made.base.from,
  to: made.base.to, insert: newCode })` rewrites **only the constructor call** in place,
  in one undoable edit, carrying over `color`/`fill`/… args the new type also accepts.
  Re-picking the current type is a no-op (exact args and chained methods are kept). The
  next bake redraws the row's type-icon from the new code.

`openTypeChooser` cascades the edit flow in usual `INSERTABLE` order (`expandChooser`): sibling category pills slide out
from underneath the type pill (left and right) while the rest of the inspector's values fade away in a staggered
right-to-left opacity transition (`fadeMenu`, far right first, ending on the far left), and halfway through (`CASCADE`) the
category's drawer starts opening upward (`markCatPillTyped`). `backToInspector` (`collapseChooser`) reverses the cascade
whether a type was chosen, Escape was pressed, or the user clicked outside: the drawer closes first, then halfway through
the active category pill collapses back onto the type button while siblings slide back underneath it and the values fade
back in left-to-right. Cancelling while browsing another category always collapses back onto the row's own typed pill.

![Changing what an object is: the selector in place of the inspector's contents, the object's own category in its usual slot showing its current type.](images/edit.png)

## Race handling

Because one component serves both flows and every transition is animated, reuse races
are the main hazard. `beginCommit` locks out further interaction for the commit's duration;
`flushTypeselClose()` runs any pending deferred close before a pill is reused (so a stale timer can't collapse a reopened drawer);
opening a category while another drawer is open animates the old one shut rather than
tearing it down instantly; and a press anywhere outside the catsel or drawer (`dismissPicking`) in edit mode reverses back
to the row's normal inspector without closing it (while in new-row mode it still dismisses in two steps). A finger scrolling
the rows isn't such a press; a tap on them is (`unlessScrolling`). The ADR flags this choreography as **evolving** —
[ADR-0041](/kb/decisions/0041-in-place-object-selector).

## Purpose

The left-hand object column lists every baked mobject in source order, lets makers open a row's inspector, insert new objects between rows with `+` gaps, and pick or swap types through one unified in-place category/type selector whose drawer physically grows out of its category pill.

## Expected User Interactions

- **Row labels (`.tl__name`):** click to select the row and open the full-width row inspector (unnamed rows open their first animation); Tab lights the row and `→` jumps to its first clip.
- **`+` gaps (`.tl__gap`):** hover brightens adjacent gaps; click replaces the gap with the 5-category in-place strip (`Shapes`, `Lines`, `Text & math`, `Graphs`, `Groups & values`).
- **Category drawers (`AxisReveal`):** click a category pill to reveal types upward (flipping downward only if cramped above). Opens calm until pointer moves after settle or keyboard focus arrives; hover/focus previews live in scene and code.
- **Keyboard & commit:** `↑`/`↓` navigate rows, `Enter` commits (inserting `name = Type(...)` for new rows or swapping the constructor in place while keeping shared args for edits), `Escape` closes drawer then selector, `←`/`→` are swallowed. Touch scrolling never accidentally dismisses.
- **Scope boundaries:** property values, renaming, chained `.animate` edits, and delete live in [the inspector](../inspector/README.md).

## Decision Log

- **2026-12-26:** Grow the type drawer directly out of the clicked category pill and unify new-object and edit-type flows into one component ([ADR-0041](/kb/decisions/0041-in-place-object-selector)).
- **2026-12-26:** Use `AxisReveal` emerge-then-lift geometry (and exact reverse on close) with zero opacity pops ([ADR-0087](/kb/decisions/0087-axis-reveal-emerge-then-lift)).
- **2026-12-26:** Rewrite constructor calls directly in Python source as one undoable edit ([ADR-0040](/kb/decisions/0040-direct-manipulation-rewrites-source)).
- **2026-12-26:** Added standardized `Purpose`, `Expected User Interactions`, and `Decision Log` sections per the `spec` Standard Base Spec.
