# ADR-0070: Put the inspector in the timeline's rows, one light band on what it's about

- **Status:** accepted (supersedes [ADR-0043](0043-docked-inspector-bar.md); amends [ADR-0041](0041-in-place-object-selector.md); amended by [ADR-0086](0086-floating-pill-inspector.md))
- **Date:** 2026-12-22
- **Deciders:** the maintainer (the design), manimator maintainers (the open cases below)

## Context

Editing had two homes. A bar docked under the plays bar held an animation's or a thing's values
([ADR-0043](0043-docked-inspector-bar.md)), far from what had been pressed. A light band that slid over a row held the
category selector ([ADR-0041](0041-in-place-object-selector.md)), right on what it was about. A row's label was also two
buttons side by side, an icon for the type and a name for everything else, and both sat over the clips.

The maintainer asked for one of these: the light band takes over all the bar did and is called **the inspector**; a row's label
becomes one button that opens it; the type and the name move onto it as things to click. (Originally placed behind timeline
elements, the label pills, `+` buttons, and vertical scrollbar were later lifted above them so they stay readable and
clickable over scrolled clips, while still sitting under the inspector.)

## Decision

There is one **inspector**: a light band a row tall, in the timeline, with everything that edits something in it. The docked
bar is gone. *(Amended by [ADR-0086](0086-floating-pill-inspector.md): `under` and `top` inspectors now render as floating,
content-sized pills with a top pip and parallax shadow rather than pushing rows down, and cross-anchor switches cascade at
`SWITCH_CASCADE = 0.5`; `over` row inspectors remain full-width sliding bands.)*

**Where it is says what it's about** (its *anchor*, `editor/inspector_band.js`):

| Anchor | For | How it comes |
| --- | --- | --- |
| `over` a row | the row's own thing (its label pressed) | slides in from the left, over the row |
| `under` a row | something in the row: a clip, a picked spot, an `add`, a group (under its last row) | out from under the row, the rows below making room |
| `top` | a play or a wait, or a new one | out from under the plays bar, every row making room |

Under rather than over for a clip, because the clip is what's being edited and must stay in sight.

**The inspector never covers the left tab column (`.app__rail`).** On desktop, fixed inspector bands mount inside a
clipped host (`.tl__band-clip`, starting at the timeline frame's left edge), so they stay clear of the rail both at rest
and while sliding in or out.

**What's in it, left to right:** on a **row inspector** (`at: "over"`), the type (icon and name, always shown, keeping the
chosen-type blue glow) and the name come first, then the properties. Every **timeline element inspector** (`at: "under"`
or `at: "top"` — clips, `self.add()`, empty spots, groups, plays, waits, new plays) shows **only that element's own
properties**, never the row's type or name pills. After the properties come **Done** (with a checkmark) and **Delete**
(red trash-can glyph by default; first click expands to `"Delete?"`, second click deletes; blur or clicking outside
disarms), grouped right after with a little extra margin (not pushed to the far right). No descriptive sentences sit in
the bar (only refusal warnings when a Delete would break another line; descriptions live in tooltips).

- **The name** pressed is a field, with the checks a rename always had, and the reason said under it when a name won't do.
- **The type** pressed expands in a cascade in its usual `INSERTABLE` order (it isn't moved to the front): the sibling
  category pills slide out from underneath it to the left and right while the inspector's other values fade away in a
  staggered right-to-left opacity transition (far right first, ending on the far left), and halfway through (`CASCADE`),
  the category's drawer starts opening upward. Choosing a type, pressing Escape, or clicking outside reverses it back to
  the row's normal inspector (the drawer closes first, then halfway through the siblings slide back underneath and the
  values fade back in left-to-right). Committing a type keeps the closing drawer alive through its full reverse animation
  before removing the selector.
- **Grouping a play** (2+ animations side by side in `openPlayMenu`) uses a **Group** pill that opens a portalled
  vertical `AxisReveal` drawer (matching the type selector) with `LaggedStart` (defaulting to `lag_ratio=0.5`),
  `AnimationGroup`, and `Succession`, and moves the selection and inspector to the new group bracket under its last row.
- **Animation choices** (both adding a new animation on an empty spot and replacing an existing clip's animation via
  its chip) use the same portalled category pills and vertical `AxisReveal` drawers as the row type selector, with the
  exact cascaded fan-out/drawer open and reverse-cascade close animations (`openAnimAdder`, `openAnimChooser`). For
  2+ chained `.animate` clips and `self.camera.frame`, clicking a method chip instead opens a single vertical
  `AxisReveal` drawer (`Change It` / `Remove`) directly via `menuDrawerButton` ([ADR-0083](0083-chained-animate-inspector.md)).
- **Scrubbing `run_time`** (or any numeric argument) tracks pointer movement/release/cancel/blur on `window`, captures
  directly on the pressed element, skips rebuilding the active argument during refresh, and pauses `followLanes` and
  `foldLanes` while retiming so the timeline neither scrolls vertically nor gets stuck dragging after mouse release.
- **Closing an inspector at the bottom of the timeline** hides moving `+` gaps with `display: none` and, on mobile
  (`inside`), shifts the leaving under-row band up by its height before animating `translateY(100%) → 0%`, preventing
  `scrollHeight` from shrinking after the closing animation completes.
- **A new row** ("+") still starts with the category selector, deselecting everything else on the timeline. Once a type is chosen the inspector is open on the new
  row, its name ready to type over, so the options a type showed while it was only pointed at are gone: the same
  properties are there a moment later.
- **A new play** (`+` in the ruler) immediately inserts an empty `self.play()` into the code (no placeholder gap) and
  selects that real column once baked. The `play | wait` switch appears only when a column is empty (`self.play()` or
  `self.wait()` with no animations), flipping between the two in place while keeping its duration; once the column has
  animations, the switch hides.
- **Centering timeline elements:** selecting any timeline element (clip, `self.add()`, picked spot, group, or play/wait)
  scrolls that element to the horizontal center of the visible tracks (within scroll bounds) and centers the
  inspector's properties right underneath it (clamped inside the timeline frame). While looping playback fits inside the
  view, `keepHead` holds the timeline still so the inspector never jumps around.
- **Switching selections** completes the first inspector's closing animation before starting the next inspector's opening
  animation (`InspectorBand` queues the next open until leaving bands end) whenever the visual row changes — including
  switching between a row inspector (`at: "over"`) and an element inspector (`at: "under"`) on the same row. Switching
  between two elements on the **same visual row** (`under` ↔ `under` on the same row, or `top` ↔ `top` on the plays bar)
  keeps the band open and slides the content horizontally inside it: selecting something to the right slides everything
  left, selecting something to the left slides everything right (crossfading when positions match or are unknown). Only
  in-place refreshes (`enter: "none"`, e.g. changing type) and reduced motion swap immediately.
- **Row inspector slide and rounded right end:** a row inspector (`at: "over"`) wears a rounded pill cap on its right
  edge that sits just past the viewport at rest (invisible once slid in) and reappears as it slides on or off screen. Open
  and close are exact physical reverses (`overEnterFrames` / `overLeaveFrames`): on open, the pills enter flush behind
  the rounded cap, park once they reach their resting position, and let the cap sweep off-screen right; on close, the cap
  sweeps left until it contacts the rightmost property pill, then carries the pills off with it consistently from any
  horizontal scroll position.
- **Selecting in the timeline** scrolls to and highlights the line in the code (`cm-line-picked`) without moving the
  text cursor or taking focus, so Space still plays/pauses and clicking a clip loops its column. Exiting a loop with
  Space blurs the menu without refocusing the clicked clip or play handle, so a second Space pauses directly instead of
  reopening it (and Space ignores click-focused clips and play handles).
- **Play-block progress fill clipping:** `.tl__playblock--picked` keeps `overflow: hidden` so the playback progress
  fill never spills left over preceding plays (and `.tl__playblock--tiny` hides `::before`).
- **Expand/Collapse toggle (`.tl__fold`)** never clears or changes the active selection.
- **Undo and redo restore selection state** (`historySelEffect` via CodeMirror `invertedEffects`): every edit records
  the timeline selection before and after it, so pressing Undo (`⌘/Ctrl+Z`, toast, or stacked Undo button) or Redo
  (`⌘/Ctrl+⇧+Z`, `Ctrl+Y`, or stacked Redo button) moves the selection and inspector back to the exact state when that
  edit was made (immediately when the target is already drawn, or once its bake lands).
- **Editing a row** in the inspector selects only that row (deselecting any plays or clips).

**Labels, `+` buttons, and the vertical scrollbar sit above the timeline elements** (clips, groups, and playhead) and
under the inspector, in a darker far-left column (`--tl-col: #060708`) that separates it from the top ruler strip
(`--bg`). Empty space in the label column passes clicks through to clips underneath. A covered label focused with Tab
still lights its whole row so focus isn't lost.

**The cases the design left open**

- *More than fits, and narrow screens:* it's always **one line, a row tall**, as the category selector is. The pills go along as you
  scroll the timeline sideways, which brings the rest. Dragging, swiping or wheeling on the inspector scrolls the
  timeline. (It first wrapped onto a second line on narrow screens and scrolled inside itself; the maintainer tried it on a
  phone and asked for this.) A refusal ("dot is also used on line 12…") is never cut short, and is brought into view.
- *The timeline moving by itself:* the pills go along with it too, except when it moves for the inspector's own sake (gliding to
  the clip it's opened on, following the playhead round that clip's loop or a preview) or to fit a window that's changed size.
  The value being scrubbed would otherwise slide away.
- *On a phone it moves with the rows, not after them:* there the browser scrolls the rows itself, without waiting for a script, so
  a band placed over them each frame trailed behind, juddering. Narrow, a band on a row is in the scroller among the rows
  (`InspectorBand.inside`), and the browser carries both. One under the plays bar stays outside, as that bar does.
- *Touch:* the row is no taller: each pill takes a finger over the row's whole height. A swipe on a property's name scrolls
  the timeline; only its number scrubs.
- *A finger scrolling the timeline* closes neither the inspector nor the category selector. A press outside closes them, but a
  finger on the rows is only a press once it lifts where it landed; one that travels is scrolling (`unlessScrolling`). The
  scrollbars never close them. (Any touch used to; the maintainer, on a phone, asked for this.) With the selector open the
  rows scroll up and down only as far as keeps it in view, and it can't be in the scroller itself (its drawer opens past the
  timeline). So there the editor does all the scrolling, with a coast of its own (`editor/pan`), and the selector and the rows move
  in the same frame. A touch that stops a coast does only that: it isn't a press on what it landed on.
- *A row near an edge:* opening scrolls the timeline until the row and the inspector are both in view. Scrolled away after that,
  the inspector goes with its row, cut off at the edge as the row is.
- *A row nothing names* (a copy made inside an animation) has no name or type to edit. Its label opens its first animation.
- *Its row gone* (its line deleted in the code): once a bake without the row lands, the inspector closes. Left open, it would
  sit over whichever row moved up.
- *The keyboard past its ends:* Tab from Done, or Shift+Tab from the type, goes to what it was opened from. It's last on the
  page, so left alone Tab would leave the page.
- *A "+" pressed while it's open:* it stays until the click, then gives way to the new row. Closing it on the press moved the rows,
  and the "+" with them, from under the pointer.
- *The wheel over it* scrolls the timeline: as anywhere on the rows, or sideways when there's more in it than fits.
- *Another view:* the inspector belongs to the code view and closes with it.

## Alternatives considered

- **Keep the bar, and only move type and name to the band.** Two places to look, again.
- **The band over the row for clips too.** It would hide the clip being changed, and the playhead crossing it.
- **Keep the type pinned at the left while the selector comes in.** The selector's first pill already says the current type;
  both would say it twice, and the row would no longer be the one people know.
- **Wrap onto more lines when there's too much.** Tried on narrow screens: it no longer looked like a row, and covered its neighbours.
- **Keep Delete and Done pinned in view.** On a phone they'd take a third of the row, and the inspector would no longer be one
  thing that moves. A press on anything bare closes it from anywhere.

## Consequences

- One place to look, on what was pressed. The panes above never resize for it, on a phone either.
- Rows move while something in one is open. Anything that measures rows must do it now, not remember it: the band is placed
  again each frame, `renderTimeline` gives fresh rows their room before anything measures them, and the "+"s between labels track
  the row gaps smoothly per frame (hiding around folded strips and the slot occupied by an open `under` inspector).
- A row's height and margins belong to the fold, which sets them outright each frame. They ease only on a row making room
  (`.tl__row--room`), and only while it does.
- A bake can land between an edit here and the rows that show it, so what the inspector says is read again when the rows are
  drawn (`refreshLead`), and what it knew stands until then.
- On a wide screen the band sits in `.tl__band-clip` (`position: fixed`, starting at the timeline frame's left edge so it
  never overlaps the left tab rail), outside the timeline's scrolling, so it can pass over the code pane and still stay
  clear of the rail. It has to follow its row itself, so whatever scrolls the timeline in a frame of its own places it
  again there (`placeBand`), or it's a frame behind.
- Narrow, it's inside the scroller: the browser scrolls it to what's focused, and it's as long as the rows, so it slides in by its
  end being uncovered (`slides`). The up-and-down scrollbar sits sticky inside the scroller above the clips and playhead, and
  under the inspector, so the inspector always passes over it while the scrollbar stays reachable over scrolled clips.
- `openTypeChooser` (`expandChooser`) and `backToInspector` (`collapseChooser`) cascade both ways (siblings fan out first,
  then the drawer opens halfway through; closing reverses the drawer first, then collapses siblings halfway through),
  keeping the usual category order. Reduced motion skips it, so whatever a choice writes must not depend on when the
  drawer is taken down.

## Evidence

- `app/javascript/editor/inspector_band.js` (`InspectorBand`, `bandPlace`, `carry`), `test/js/inspector_band_test.mjs`
- `app/javascript/editor/picking.js` (`TimelinePicker`), `app/javascript/editor/axis_reveal.js` (`AxisReveal`), `app/javascript/editor/segswitch.js` (`segswitch` preview/commit mode)
- `app/javascript/editor/pan.js` (`Pan`), `test/js/pan_test.mjs`
- Related: [ADR-0080](0080-optimistic-framestore-splicing.md) (optimistic `FrameStore` splicing), [ADR-0081](0081-codemirror-undo-timeline-selection.md) (undo/redo selection restoration), [ADR-0083](0083-chained-animate-inspector.md) (inline chained `.animate` inspector via `animate_chain.js` and `animate_chain_inspector.js`)
- `app/javascript/editor/picking.js` (`openTypeChooser`, `expandChooser`, `collapseChooser`, `fadeMenu`, `trade`, `backToInspector`, `menuDrawerButton`)
- `app/javascript/controllers/editor_controller.js` (`dockMenu`, `leadInspector`, `nameClick`, `bandRect`, `bandSlot`, `seeBand`, `carryBand`, `placeBand`, `showInBand`, `armRowScroll`, `startPan`, `stopCoast`, `closeRowless`)
- `app/assets/stylesheets/app.css` (`.tl__inspector`, `.tl__row--under`, `.tl__row--room`, `.tl__frame--top`)
- Commits `ae93690`, `ea324a5`, `acde807`, `6a357e9`, `df0eb87`
