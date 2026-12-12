Title: UI stress test: fixes and findings

From `ui-stress-test` into `editor-experience`.

An hour of driving the editor's real UI in headless Chromium (Playwright): timeline, clips, inspector, lanes, code editor, scenes, the stacked layout, touch, reduced motion and keyboard-only use. The full log is `UI_STRESS_TEST.md`. `bin/rails test`: 166 runs, 0 failures, before and after every fix.

Note: this environment blocks cdn.jsdelivr.net, so Pyodide 314.0.7 was served to the worker from its GitHub release through a Playwright route. Nothing in the app was changed for that.

## Fixes (all in `editor_controller.js`, each small and tested in the browser)
- **F1 / F2** (`fdc2c57`): a second lane rename closed as soon as it opened. The zoom's ResizeObserver redrew the lanes under the field, skipping `tick`'s `!this.renaming` guard. Also, after a rename ended with Enter or Esc, focus dropped to `<body>`, so Escape no longer closed the row's bar; focus now goes back to the bar.
- **F3** (`0a62043`): a right-button drag on a play's run_time handle retimed it. Only the main button drags it now, as with the splitters.
- **F4** (`a8f0a17`): "Reset this Example" stayed disabled after one reset until the page was reloaded.
- **F5** (`e8998fe`): crossing into the stacked layout left a row's or play's bar open but unseen, and Backspace still deleted the play. `placeOut` now closes the make bar too, as its comment says.
- **F6** (`b348835`): Space during a scrub started playing under the pointer. It now waits for the scrub to end.
- **F7** (`ca6f221`): a rename's reason text ("…isn't a name Python allows") stayed put when the window was resized and could end up off-screen.

## Bugs not fixed (repro steps and likely causes in the log)
- **U1**: Escape or Done on a clip's bar drops keyboard focus to `<body>`. It should go back to the clip, play or name that opened the bar.
- **U2**: a cancelled provisional "Create" clip stays drawn for about 3 s, until the re-bake lands.
- **U3**: Space within a frame of End plays from the view's left edge, not from 0 (`pushHead` within 400 ms of a scroll).
- **U4**: just after a rename, the lane can show its old name for a second or two (a held-back redraw from the bake before the rename).

## Blocking questions
1. Escape on the add bar: should one Escape close it *and* let go of the picked spot, as the on-screen tip says? (a) one Escape for both, (b) keep two steps.
2. Focus after a bar closes from the keyboard: should it go to (a) the clip or name that opened it, (b) the code, or (c) stay as now?
3. Wheeling lines out of a folded strip: with the pointer above a strip, wheeling down just scrolls and wheeling up draws lines out of it. Is that the intended direction?
4. Should a fast second click on a provisional clip commit it before its preview has baked? (a) yes, (b) wait until it has shown.

Design notes in the log: Tab can't leave the code (Esc then Tab works, but nothing says so), zoom direction, many Tab stops in the plays bar, Unicode names refused with a wrong message, and more.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01VsngNc2sg9HgEKLKnrF9u1
