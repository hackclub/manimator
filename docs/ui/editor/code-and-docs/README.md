<!-- sources: app/assets/python/manim.py, app/javascript/controllers/editor_controller.js, app/javascript/editor/clip_kind.js, app/javascript/editor/animate_chain.js, app/javascript/editor/code_editor.js, app/javascript/editor/code_ast.js, app/javascript/editor/parts.js -->
# The code view

The **code** view is the editor proper: a Python code pane on the left, the playing video on the right, the timeline below. This page is about the code pane itself and the section-comment convention that gives a scene its shape. Its companion, [the Docs pane](docs.md), is the reference you pull recipes from; together they are how you get Python into a scene.

The code pane is a CodeMirror 6 editor mounted into `.app__code` (`data-editor-target="code"`) and built by `createEditor` in `editor/code_editor.js`. Because there is no bundler, CodeMirror's ~500 KB tree is preloaded only on the editor page — see [ADR-0026](/kb/decisions/0026-editor-preload-scoping). The editor itself runs on Stimulus ([ADR-0028](/kb/decisions/0028-editor-on-stimulus)); the `editor` controller owns the view and wires it to the baking worker and the timeline.

![The code pane: Python with 3Blue1Brown syntax colours, line numbers, and a baking video beside it.](images/code-pane.png)

## It looks like the landing page

The theme (`EditorView.theme` at the top of `code_editor.js`) is deliberate, not default: a raised panel (`--bg-raised`), Computer Modern Typewriter for the mono font, a yellow caret, and 3Blue1Brown token colours (keywords yellow, strings green, numbers/functions blue, classes teal, `self` purple italic). The same palette colours the frozen code in the docs examples, so a recipe reads the same whether you are looking at it in Docs or after you have pasted it in.

Long lines **wrap** rather than scroll off a hidden right edge: `wrapIndented` turns on `EditorView.lineWrapping` and hangs the wrapped rows four columns in, so a wrapped statement still reads as one line at its own depth.

## The gutter pips tie code to the timeline

Every line number keeps room for a small pip to its right (`.cm-tl-line`, driven by the `timelineLinesField` state field). A line that makes or animates something shown in the timeline gets a coloured dot matching the timeline's semantic clip colors (`editor/clip_kind.js`, [ADR-0084](/kb/decisions/0084-semantic-timeline-colors), amended by [ADR-0093](/kb/decisions/0093-yellow-timeline-appear-clips)): yellow for appearances, blue for animations, red for departures, grey for a `wait` or empty `play()`, and white where a row's object is created. A multi-clip `self.play(...)` takes the kind of its first animation in source order. Pointing at a pip enlarges it and, on click, selects that thing in the timeline. The room is always reserved so the numbers never shift as pips come and go. This is the quiet link between the two halves of the editor: the code is the source of truth, and the timeline is a view onto it.

## Section comments give a scene its shape

A scene is not meant to read as a wall of Python. A line of the exact form

```python
# ── The court and the hoop
```

names the **part** below it, down to the next such comment. The marker is an ordinary comment — `PART` is `/^\s*# ── (.+?)\s*$/` in `editor/parts.js`, and `partsOf()` turns a list of lines into `{name, heading, start, end, lines}` spans. Because headings are plain comments they read fine anywhere and survive copy/paste; there is no sidecar structure file and no custom syntax. The same convention feeds the onboarding story's folded code pane, the timeline's section grouping, and the editor's folding. See [ADR-0050](/kb/decisions/0050-section-comment-folding).

The code editor folds on these headings. `partFolding` registers a `foldService` that, on a `# ──` line, returns the range from the end of the heading down to the part's last non-blank line; `codeFolding` collapses it to a `N lines` placeholder whose tooltip reads "Open this part". Heading lines also carry a `.cm-part` line decoration so they stand out. A newcomer can therefore collapse a scene to a short list of named parts and open one at a time.

![A part folded to a "N lines" placeholder; the other `# ──` headings read as a table of contents.](images/code-folded.png)

## Two kinds of fold, one pane

Don't confuse part folding with the timeline's **row folding**. The part folds above are yours, made from the gutter. Automatic code-row folding (`setRowFolds` in `code_editor.js`) is currently disabled via `CODE_FOLDS = false` ([ADR-0082](/kb/decisions/0082-code-row-folding-disabled)) so scrolling the timeline never jumps lines in the Python buffer; only manual `# ──` heading folds and the timeline's own row-fold toggle (`.tl__fold`) are active.

## How recipes arrive here

You rarely type a whole shape from memory — you add it from [the Docs pane](docs.md). "Add to my scene" dispatches `docs-live:insert`, which the `editor` controller catches as `addRecipe`. It appends the recipe's lines to the end of `construct()` under a fresh `# ── <recipe title>` heading, renames any variable that would clash (a second `circle` becomes `circle2`, but never inside a string), focuses the editor, then — once the new part has baked — moves the playhead to its first `play`, scrolls the timeline to it, and plays, so you see what you just added instead of it landing silently off-screen (`showAddedPart`). Recipes only insert while the scene is still editable (`scene.status === "making"`).

The code the editor runs is pure-Python Manim-compatible source: the baking engine is a hand-written subset of the Manim CE API that produces vector frames rather than rasterizing — see [ADR-0030](/kb/decisions/0030-manim-compatible-engine) and [ADR-0031](/kb/decisions/0031-vector-frame-baking). What you can write in the pane is bounded by what that engine implements.

## See also

- [The Docs pane](docs.md) — the recipe reference this pane pulls from.
- [The timeline](../timeline/README.md) — the view the gutter pips and section grouping feed into.

## Purpose

The `code` tab (`/editor?view=code`) is the primary authoring surface pairing a Manim-themed CodeMirror 6 Python editor with the live preview and timeline. Its visual palette mirrors the landing page and Docs recipes so code feels familiar everywhere, while `# ──` section folds and semantic gutter pips keep beginner scenes readable and linked directly to the timeline.

## Expected User Interactions

- **Editing & syntax:** write Python with 3Blue1Brown syntax colors, hanging wrapped lines (`wrapIndented`), undo/redo (`⌘/Ctrl+Z`, `⌘/Ctrl+⇧+Z`), and `⌘/Ctrl+Enter` to run/play.
- **Gutter pips:** colored dots next to line numbers match semantic timeline clip colors (yellow appear, blue animate, red depart, grey wait/empty, white object creation); clicking a pip selects the corresponding item on the timeline.
- **Part folding:** toggle `# ── <title>` comment sections from the gutter (`N lines` placeholder) to collapse/expand logical parts; automatic scroll-driven row folding remains off.
- **Recipe insertion:** clicking **Add to my scene** in Docs inserts under a fresh `# ──` heading (renaming conflicting variables), focuses the editor, re-bakes, and jumps/plays the new part (blocked on shipped scenes).
- **Scope boundaries:** timeline scrubbing, visual argument editing, and recipe browsing live in [timeline](../timeline/README.md), [inspector](../inspector/README.md), and [Docs](docs.md).

## Decision Log

- **2026-12-26:** Use CodeMirror 6 with scoped editor preloads and Manim-compatible Python running in Pyodide ([ADR-0026](/kb/decisions/0026-editor-preload-scoping), [ADR-0030](/kb/decisions/0030-manim-compatible-engine), [ADR-0031](/kb/decisions/0031-vector-frame-baking)).
- **2026-12-26:** Drive manual section folds from plain `# ──` Python comments and keep automatic code-row folding disabled (`CODE_FOLDS = false`) ([ADR-0050](/kb/decisions/0050-section-comment-folding), [ADR-0082](/kb/decisions/0082-code-row-folding-disabled)).
- **2026-12-26:** Match gutter pip hues to semantic timeline lifecycle colors ([ADR-0084](/kb/decisions/0084-semantic-timeline-colors)).
- **2026-12-26:** Added standardized `Purpose`, `Expected User Interactions`, and `Decision Log` sections per the `spec` Standard Base Spec.
- **2026-12-28:** Updated appearance gutter pips (`.cm-tl-line--appear`) from `--green` to `--yellow` (`#F4D345`) to match timeline clips ([ADR-0093](/kb/decisions/0093-yellow-timeline-appear-clips)).
