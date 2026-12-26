# ADR-0079: Put the zoom and the fold on the timeline, before 0s, and let them scroll with it

- **Status:** accepted
- **Date:** 2026-12-22
- **Deciders:** the maintainer (the design), manimator maintainers (what the zoom does then)

## Context

The zoom slider and the fold toggle had a corner of their own above the row labels, outside anything that scrolls. The labels
are pinned **above** the scrolling clips ([ADR-0070](0070-inspector-in-the-row.md)), so sideways everything moved but that
corner, and the ruler was cut off at its edge while the clips passed under it. The maintainer asked for the two to move with
the timeline, as part of the same structure as the ruler and the plays bar.

## Decision

The corner (`.tl__corner`) is the first column of the ruler's row (`.tl__rulerbox`), as wide as the labels, with a bottom
border matching the plays bar to visually separate it from the pinned labels below; the ruler and the plays
(`.tl__strip`) are the second. That's how the rows below are laid out, so one `scrollLeft` moves both. Up and down, the whole
row stays, as before.

**The zoom keeps the view still while its slider is in sight.** It used to zoom about the playhead. A slider that's on what it
scales can't: the scroll that keeps the playhead in place would carry the slider out from under the pointer, and each move would
make the next one bigger. So 0s stays put, and what's right of it grows or shrinks. For the same reason the view doesn't
follow the playhead from the moment the slider's pressed until it's let go.

**The keyboard can always reach them.** Tab to either from further along brings the timeline back to the start. Playing,
it stays there until focus moves on. The arrow keys on
the slider once it's scrolled away still zoom about the playhead.

## Alternatives considered

- **The ruler's row inside the scroller, stuck to its top.** One scroller rather than two kept level, and on a phone the ruler
  would never trail a flick by a frame. But whatever measures the rows' view (the fold, the scrollbars, the inspector's
  place, the fade at the bottom) takes it to start at the scroller's top. Worth doing by itself if the trailing shows.
- **Keep zooming about the playhead, and pin the corner while the slider is held.** The slider would come loose from the timeline
  and snap back when let go.

## Consequences

- Further along than the labels' width, the zoom and the fold are out of sight; scroll back to the start for them. A pinch
  or Ctrl-wheel zoom would answer that; there isn't one yet.
- The ruler shows over the labels' width too (the clips scroll **under** the pinned `.tl__names` pills, `z-index: 4`, per [ADR-0070](0070-inspector-in-the-row.md)), and at 0s the playhead's knob is whole.
- A press on the ruler is a press in `.tl__strip`, not in `.tl__rulerbox`: the corner is in that as well, and a press there isn't a scrub.
- Focus can scroll the ruler's row by itself (the browser does it, in Safari a little after), so whatever scrolls that row but
  `levelRuler` takes the lanes with it (`rulerScrolled`).
- A play's length handle can be reached over the labels, so a drag on one stops at the timeline's own left edge, not the labels'. Grabbing one
  doesn't select it or move the cursor to it, so nothing glides out from under the pointer.

## Evidence

- `app/views/editors/show.html.erb` (`.tl__rulerbox`), `app/assets/stylesheets/app.css` (`.tl__rulerbox`, `.tl__corner`, `.tl__strip`)
- `app/javascript/controllers/editor_controller.js` (`zoom`, `holdForZoom`, `keepHead`, `rulerFocused`, `rulerScrolled`, `levelRuler`)
