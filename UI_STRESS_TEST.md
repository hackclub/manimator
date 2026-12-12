# UI stress test: editor

Branch `ui-stress-test` (from `editor-experience`), run on 2026-12-12 from 05:49 UTC. This log is updated as the test goes.

How it was run: the real UI in headless Chromium (Playwright), signed in with `/dev/sign_in`, at
`/editor?view=code`, 1440×900 unless noted, with Pixel 7 emulation for touch and the stacked layout. This
environment's network policy blocks cdn.jsdelivr.net, so Pyodide 314.0.7 (core and numpy) came from its GitHub
release and was served to the worker through a Playwright route. Everything else was the app as it is. Before each
run the dev user's scene copy was reset to its example (`Scene#reset!`), so the seeded examples weren't changed.
Baseline `bin/rails test`: 166 runs, 0 failures; still 166/0 after each fix.

## 1. Tested, works

Playback and the timeline
- [x] The loading shroud lifts after the first bake (about 6.5 s with Pyodide served locally)
- [x] Space plays and pauses. From the stage it's a preview play; with focus in a bar it loops the play being worked on
- [x] ← / → step a frame, Shift steps ten; both stop at 0 and at the last frame. Home / End go to the first and last frame
- [x] Space or the play button at the end starts again from 0 (but see U3)
- [x] A click on the ruler glides there; with reduced motion it jumps straight there (no glide)
- [x] Zoom slider at 0, 50 and 100, and End on it from the keyboard; Space on the slider doesn't play
- [x] Splitters from the keyboard: ←/→ (+24 px), Shift (+96 px), Home/End (clamped to 280 px … all but 320 px), Enter resets; ↑ ×40 on the timeline's splitter stops at its maximum
- [x] Shrinking the window to 1000×600 keeps the pane sizes in bounds; a drag carried on across a resize into the stacked layout ends cleanly (no stuck cursor or `--resizing` class)
- [x] Fold toggle: rows with nothing in view are folded and the code folds to match (strips show as "Reveal N lines ⋯" when the timeline is mid-scene; no strip at the very end of the code, as intended by `notAtEnds`)

Clips, plays and the inspector
- [x] A click on a clip opens its inspector bar (Delete, Done, its args); Escape and Done close it
- [x] Typed values: `abc` and empty are ignored; `-5` → 8 and `99999` → 200 (clamped); `1e2` → 100; Escape keeps the old value; `color=#ff0000` → `"#FF0000"`
- [x] Scrubbing `font_size` by dragging its number (+400 px → 179)
- [x] A run_time handle dragged, dragged far left (→ 0.1), and from the keyboard: ←/→ ×12 fast, Shift+↑, Home (0.1), ← at the minimum; focus stays on the handle across bakes
- [x] The plays bar: a click on a block opens the play's bar (run_time, Delete, Done)
- [x] Empty cell → a provisional "Create" clip and an entrance picker; a second click on it commits (`self.play(Write(caption), Create(title))`); a click elsewhere cancels with the code unchanged
- [x] The ruler's + pips: a click opens "A new play before line N"; a second click closes it; Escape closes it; 5 fast clicks leave it open with the code unchanged
- [x] Delete key with a clip's bar open takes the animation out, and focus goes to the Undo toast
- [x] The inspector wraps onto two rows and grows (`--ins-grow`) as a long value is typed; Escape while typing words puts the old text back; the bar keeps its height through window resizes (1000×700, 970, 1440, 1000×400)
- [x] Clicking clips and lane names while playing, and while a bake is running (6 clicks during a re-bake): one bar, no errors
- [x] 7 fast clicks and a double-click on play; 8 different clips clicked fast end with one bar open
- [x] Timeline loop vs preview play: a clip's bar loops its play (↻ on the button); Space or ↻ lets go and plays straight on; the preview's play button plays the whole video; a ruler press then Space loops the play under the playhead
- [x] Arrow keys: a name → its first clip, ←/→ along a row, ↑/↓ to the nearest clip in the next row, ← off the first clip back to the name; stops at the last clip and the last row

Lanes
- [x] A press on a lane name picks the row (`tl__name--picked` + `tl__lane--picked`); a second press opens the rename field with the name selected (mouse and touch)
- [x] Rename checks: `self`, `Scene`, `construct`, `np`, `DOWN`, `subtitle` ("already used"), `print` (Python's), `math` (manim's), `True`, `lambda`, `x y` refused; `_` accepted; trailing spaces trimmed
- [x] A 73-character variable name: cut off with a fade in the names column, the whole name in its tooltip, the rename field widening the column
- [x] Invalid names are refused with a reason under the field (`9bad`, `class`); Enter does nothing while invalid; Escape keeps the old name; an 80-character name can be typed
- [x] Rename + Enter renames it everywhere (9 places); a second rename straight after works (after fix F1)

Code editor
- [x] A click in a line selects its clip and keeps the cursor and focus there; in a play with two animations, a click on each picks that one; a click on a comment picks nothing
- [x] Gutter pips: a clip's line opens its clip, a wait's opens the play, a "made here" line (`title = Text(...)`) opens the row's bar
- [x] Folded-code strips: a click opens one; 5 fast clicks open them one after another with no errors
- [x] Deleting plays one by one down to an empty scene (`c = Circle()` only): End, Space and the ruler stay at frame 0; Ctrl+Z ×2 and Ctrl+Shift+Z from the timeline undo and redo
- [x] Code errors: a syntax error, a runtime error after a play, `self.wait(0)`, an empty `construct()`; each shows its message and clears on the next good bake. `while True: pass` shows "Still running … A loop that never ends?" with Stop after 5 s

Scenes and views
- [x] Home view: Space does nothing; a "start a new scene" double-click makes one Scene2 (not two), not saved until edited; the first edit saves it (`?scene=2`)
- [x] Opening a scene from home: the shroud comes back, then lifts; no autoplay; the play button's aura is on
- [x] Docs view and back to code
- [x] Docs recipe added twice (`addRecipe`): names already taken get numbers (`dot2`, `dot3`, `label2`) but strings (`Text("dot")`) don't; an open clip bar closes as the code view comes back
- [x] Export dialog: opens, Escape closes it, focus goes back to the Export button
- [x] Switching scenes while renaming (the rename is kept) and while playing (it stops; no autoplay in the new one); Space under the shroud does nothing
- [x] Reset this Example: the first click arms it ("Reset? Click again"); the second resets the code (and works again after fix F4)

Stacked layout, touch, reduced motion (Pixel 7, 412 px wide)
- [x] Stacked layout, no horizontal page scroll; a tap on a clip opens its bar docked at the bottom; tapping a lane name twice renames
- [x] Swiping sideways on the track scrolls the timeline (the playhead pushed along to stay in view); a swipe on the ruler scrubs
- [x] Crossing 960 px with a clip's, row's or play's bar open closes it (after fix F5)

## 2. Bugs fixed

### F1. A second lane rename closed as soon as it opened (`fdc2c57`)
Steps: press a lane name twice, type a new name, Enter. Press the renamed lane once more (it's still picked).
What happened: the field opened and closed straight away.
Cause: the rename field widens the names column, so the timeline gets narrower. The zoom's ResizeObserver then
called `renderTimeline()` directly whenever a bake was waiting to be drawn, which skips the "not under a name being
typed" guard that `tick` has. The redraw took the field out, and its blur ended the rename.
Fix: the observer waits while `this.renaming`, as `tick` does.

### F2. After a rename (Enter or Esc), Escape no longer closed the row's bar (`fdc2c57`)
Cause: `finish` swaps the input back for the button, so focus dropped to `<body>`. Escape on a bar is handled only
by the bar's own keydown (`dockMenu`).
Fix: when the rename ends from its own keys, focus goes back to the row's bar (or the name, if no bar is open). A
rename ended by a click elsewhere (a blur) leaves focus where that click put it.

### F3. A right-button drag on a play's run_time handle retimed it (`0a62043`)
Steps: right-press a handle in the plays bar and drag.
What happened: `run_time=2` was written into the code.
Fix: `retime` takes only the main button, as the panes' splitters do.

### F4. "Reset this Example" stayed disabled after one reset (`a8f0a17`)
Steps: edit an example scene, go home, Reset this Example (click twice). Edit again and try to reset again.
What happened: the button was greyed out until the page was reloaded.
Cause: `resetScene` disables the button while it works and only turned it back on when the reset failed. The scene
cards' buttons are drawn again (`renderOthers`), but the current scene's button is static in the view.
Fix: it's turned back on once the reset has come back.

### F5. A row's or play's bar stayed open, unseen, across a switch to the stacked layout, and Backspace still deleted (`e8998fe`)
Steps (wide window): click a play in the plays bar (its bar opens). Make the window narrower than 960 px. Press Backspace.
What happened: the bar stayed open inside the wide layout's inspector, which the stacked layout hides, so it couldn't
be seen. Backspace still clicked its hidden Delete, so the play was taken out of the code with nothing on screen.
Cause: `placeOut` (run when the layout switches) closed the insert, add and edit bars but not `makeMenu`.
Fix: it closes the make bar too, as its comment says ("Switching layouts, an open menu closes").

### F6. Space during a scrub started playing under the pointer (`b348835`)
Steps: press and drag on the ruler, and press Space before letting go.
What happened: playback started while the pointer still held the playhead, so each frame the playback moved it on
and the drag pulled it back.
Fix: Space does nothing while `this.scrubbing`, so it waits for the scrub to end.

### F7. A rename's reason was left behind when the window changed size (`ca6f221`)
Steps: open a lane's rename field, type `9` (the reason shows under the field), resize the window.
What happened: the reason stayed where it was; at 1200×700 it was 200 px below the field, off the bottom of the window.
Cause: it's `position: fixed` and was placed only on each `input` event.
Fix: it's placed again on window `resize` while the rename is open, and the listener goes when it ends.

## 3. Bugs not fixed

### U4. Just after a rename, the lane can show its old name for a second or two
Steps: rename a lane with Enter (it worked for the 2nd of two quick renames in about half the runs).
What happens: the name button shows the new name, then the old name again, then the new one once the bake lands.
Expected: the new name throughout.
Likely cause: a redraw held back while the field was open (`tick`'s `!this.renaming`) runs as soon as it closes,
from `laneData` of the bake before the rename. One fix would be to skip that redraw when the code has changed
since the bake (`store.code !== editor.code`), as `openNewClip` checks.

### U1. Escape or Done on a clip's bar drops keyboard focus to `<body>`
Steps: Tab to a clip, Enter (its bar opens with focus in it), then Escape or Done.
What happens: focus goes to `<body>`. A keyboard user has to Tab from the top of the page again to get back to the timeline.
Expected: focus goes back to the clip, or play handle, or lane name, that opened the bar.
Likely cause: `closeEditMenu` / `closeMakeMenu` / `undockMenu` remove the focused bar and don't hand focus on. The
clips are redrawn often, so the fix has to find the clip again by line and index. That's more than a one-line fix, so I left it.

### U2. A cancelled provisional clip stays drawn for about 3 s
Steps: click an empty cell (the "Create" clip appears), then Escape.
What happens: the bar closes and the code is unchanged, but the solid "Create" clip stays on the row until the
re-bake of the real code lands (about 3 s here), so for a moment it looks as if it was added.
Expected: it goes as soon as the add is cancelled.
Likely cause: `endPreview` asks for a re-bake but leaves the preview's lanes drawn until the new store comes in. One
fix would be to hide the pending clip (`isPendingClip`) at once, or redraw from the last real bake.

### U3. Space pressed right after End plays from the left edge of the view, not from 0 (minor)
Steps: End, then Space within about a frame.
What happens: playback starts at about frame 1242 of 1395.
Expected: it starts from 0.
Cause: End scrolls the timeline. Within 400 ms of a scroll, `keepHead` calls `pushHead`, which pushes the playhead
back inside the view and overrides the `setFrame(0)` from `setPlaying`. With a pause of 100 ms or more it starts from 0.

## 4. Design issues

- **"café isn't a name Python allows"** is wrong: Python allows Unicode names. Refusing them may be a good choice for
  beginners, but the message could say "use letters a–z, digits and _" instead.
- **Escape during a scrub or a run_time drag** doesn't cancel it. Suggestion: Escape puts the playhead (or the
  run_time) back where it was when the press began.

- **Tab into the code can't Tab out.** `indentWithTab` makes Tab indent, so tabbing through the page goes into the
  code and stays there, typing indents (33 Tabs edited the scene). Esc then Tab does leave the editor (CodeMirror's
  standard escape), but nothing in the UI says so. Suggestion: add it to the rotating tips, or to the editor's `aria-description`.
- **Escape on the add bar leaves the spot picked.** The first Escape closes the bar but leaves the spot picked, and
  a second Escape lets go of it. The tip on screen says "Esc lets go of what's picked", so one Escape for both would match it.
- **A double-click on an empty cell adds a Create clip straight away.** The second click commits before the preview
  has even baked, so a quick double-click adds an animation the person never saw. Suggestion: ignore a commit click
  within about 300 ms of the pick, or until the preview has shown.
- **Dragging the playhead past the left edge doesn't scroll the timeline**, so it stops at the edge of the view.
  Suggestion: scroll the timeline when a scrub reaches its edge.
- **Zoom direction:** the slider zooms *in* to the left (0 = 2 s in view, 100 = 50 s). Most timeline zoom
  sliders zoom in to the right. The comment above `savedZoom` also says the left end is "the whole video in view",
  which no longer matches the constants (`ZOOM_IN`/`ZOOM_OUT`).
- **Gutter pips move the cursor in some cases and not others.** On a wait's or a made-here line the cursor goes
  to that line; on a clip's line it stays where it was.
- **Typed values that aren't valid code are written in as they are**, for example `color=notacolor`, which shows a
  NameError. That's fine as feedback, but the color chip could refuse names it doesn't know, as the rename field does.
- **Many Tab stops in the timeline:** every play's run_time handle is a Tab stop (about 38 in FeatureDemo) before
  the first clip. Suggestion: one Tab stop for the plays bar, with arrow keys moving between handles, as the clips already do.

## 5. Blocking questions for the owner

1. **Escape on the add bar:** should one Escape close the bar *and* let go of the picked spot (as the tip says), or
   is keeping the spot (and its ghost) after the first Escape intended? (a) one Escape for both, (b) keep two steps.
2. **Focus after a bar closes:** when a clip's or row's bar closes from the keyboard (Escape, Done, Delete), should
   focus go back to (a) the clip/name that opened it, (b) the code, or (c) stay as now (`<body>`)?
3. **Wheeling lines out of a folded strip:** with the pointer on the code just above a strip, wheeling *down* scrolls
   the code (nothing comes out), and wheeling *up* then draws lines out of that strip (5 → 3 → 2). Is that the
   intended direction? (a) yes, (b) wheeling down should draw lines out of the strip below.
4. **Commit by double-click:** is a fast second click on a provisional clip meant to commit it, even before its
   preview has baked? (a) yes, keep it, (b) wait until the preview has shown.
