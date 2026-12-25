# ADR-0070: Put the inspector in the timeline's rows, one light band on what it's about

- **Status:** accepted (supersedes [ADR-0043](0043-docked-inspector-bar.md); amends [ADR-0041](0041-in-place-object-selector.md))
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
bar is gone.

**Where it is says what it's about** (its *anchor*, `editor/inspector_band.js`):

| Anchor | For | How it comes |
| --- | --- | --- |
| `over` a row | the row's own thing (its label pressed) | slides in from the left, over the row |
| `under` a row | something in the row: a clip, a picked spot, an `add`, a group (under its last row) | out from under the row, the rows below making room |
| `top` | a play or a wait, or a new one | out from under the plays bar, every row making room |

Under rather than over for a clip, because the clip is what's being edited and must stay in sight.

**What's in it, left to right:** the type (icon and name, always shown), the name,
then the properties; then what there is to say, and Delete and Done grouped right after with a little extra margin (not pushed
to the far right). Everything about a named row starts with the type and name, a clip's and a spot's inspector too.

- **The name** pressed is a field, with the checks a rename always had, and the reason said under it when a name won't do.
- **The type** pressed expands in place into its category's drawer in the usual `INSERTABLE` order (it isn't moved to the
  front): the sibling category pills slide out from underneath it to the left and right while the inspector's other values
  fade away in a staggered right-to-left opacity transition (far right first, ending on the far left) at the same time.
  Choosing a type, or Escape, collapses the active category pill back onto the type button while the siblings slide back
  underneath it and the values fade back in left-to-right.
- **A new row** ("+") still starts with the category selector, deselecting everything else on the timeline. Once a type is chosen the inspector is open on the new
  row, its name ready to type over, so the options a type showed while it was only pointed at are gone: the same
  properties are there a moment later.
- **Switching selections** completes the first inspector's closing animation before starting the next inspector's opening
  animation (`InspectorBand` queues the next open until leaving bands finish). Only in-place refreshes (`enter: "none"`, e.g.
  changing type) and reduced motion swap immediately.
- **Editing a row** in the inspector selects only that row (deselecting any plays or clips).

**Labels, `+` buttons, and the vertical scrollbar sit above the timeline elements** (clips, groups, and playhead) and
under the inspector, in a darker far-left column (`--tl-col: #060708`) that separates it from the top ruler strip
(`--bg-footer`). Empty space in the label column passes clicks through to clips underneath. A covered label focused with Tab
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
  again each frame, `renderTimeline` gives fresh rows their room before anything measures them, and the "+"s between labels are
  placed again once the rows have stopped.
- A row's height and margins belong to the fold, which sets them outright each frame. They ease only on a row making room
  (`.tl__row--room`), and only while it does.
- A bake can land between an edit here and the rows that show it, so what the inspector says is read again when the rows are
  drawn (`refreshLead`), and what it knew stands until then.
- On a wide screen the band is on the page (`position: fixed`), outside the timeline's scrolling, so it can be the window's width
  and pass over the code pane. It has to follow its row itself, so whatever scrolls the timeline in a frame of its own places it
  again there (`placeBand`), or it's a frame behind.
- Narrow, it's inside the scroller: the browser scrolls it to what's focused, and it's as long as the rows, so it slides in by its
  end being uncovered (`slides`). The up-and-down scrollbar sits sticky inside the scroller above the clips and playhead, and
  under the inspector, so the inspector always passes over it while the scrollbar stays reachable over scrolled clips.
- `openTypeChooser` (`expandChooser`) and `backToInspector` (`collapseChooser`) are one motion both ways, keeping the usual
  category order. Reduced motion skips it, so whatever a choice writes must not depend on when the drawer is taken down.

## Evidence

- `app/javascript/editor/inspector_band.js` (`InspectorBand`, `bandPlace`, `carry`), `test/js/inspector_band_test.mjs`
- `app/javascript/editor/pan.js` (`Pan`), `test/js/pan_test.mjs`
- `app/javascript/controllers/editor_controller.js` (`dockMenu`, `leadInspector`, `nameClick`, `openTypeChooser`, `expandChooser`, `collapseChooser`, `fadeMenu`, `trade`,
  `backToInspector`, `bandRect`, `bandSlot`, `seeBand`, `carryBand`, `placeBand`, `showInBand`, `armRowScroll`, `startPan`, `stopCoast`, `closeRowless`)
- `app/assets/stylesheets/app.css` (`.tl__inspector`, `.tl__row--under`, `.tl__row--room`, `.tl__frame--top`)
- Commits `ae93690`, `ea324a5`, `acde807`, `6a357e9`, `df0eb87`
