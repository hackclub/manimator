<!-- sources: app/javascript/controllers/docs_live_controller.js, app/javascript/controllers/docs_filter_controller.js, app/javascript/docs/code.js, app/javascript/docs/engine.js, app/javascript/editor/highlight.js, app/javascript/editor/renderer.js, app/views/docs/_list.html.erb, app/views/docs/_pane.html.erb, app/javascript/controllers/editor_controller.js, config/docs.yml -->
# The Docs pane

The **√** rail button opens Docs: a scrolling reference of *recipes*, each a short, live Manim example you can tune, play, and drop straight into your scene. It is where most people learn what the engine can draw, so it is built to be read and borrowed from, not just skimmed.

The pane renders `docs/_pane`, which wraps the shared `docs/_list` partial. That same list and the same `config/docs.yml` also render the **public page at `/docs`** — one source, two surfaces (`DocsController#show`). The differences are deliberate and small:

- **Pane** (`layout: "pane"`, `insert: true`): fills the editor's Docs view, compact, and each example's button is **"Add to my scene"**.
- **Public page** (`layout: "side"`, `insert: false`): wider, with a sticky filter bar, and the button is **"Open in the editor"**, which saves the example as a new scene of yours.

So the same recipe either lands in the scene you have open or starts a fresh one, depending on where you met it.

![The Docs pane: recipe groups (Shapes, Text and numbers, …), each recipe a collapsible row with the API it uses.](images/docs-pane.png)

## A recipe is a live scene

Each recipe's `code` in `config/docs.yml` is the inside of `construct()`. Opening a recipe mounts a `docs-live` controller that bakes that code on the page's shared Python worker (`docs/engine`) and draws it with the editor's own `Renderer`. The scene **plays on its own** while it is on screen and pauses when it scrolls away (an `IntersectionObserver` gates playing; a wider one bakes it just before it comes into view). "replay" restarts it; the length is shown in seconds.

The yellow bits are controls, authored with inline markers in the YAML: `[[1.5:0.5:3.5]]` is a **number to drag** (start, least, most) and `[[BLUE|RED]]` is a **word to click** through. `docs/code.js` parses these into knobs; `docs_live_controller#knob` renders each as a focusable slider or button (arrow keys work, with a screen-reader label taken from the keyword or call it sits in, e.g. "radius"). Change one and the scene re-bakes. Pointing at a line of the frozen code lights up what that line draws on the canvas (`point` → `hoverLine`). Chips below swap in alternate versions of the recipe (`swap`): a circle becomes a Dot, an Ellipse, an Arc.

![A recipe opened: the scene playing beside its code, a yellow radius knob and colour word, version chips, and "Add to my scene".](images/docs-recipe-open.png)

## Filtering, with forgiveness

The filter box runs the `docs-filter` controller. Each recipe carries a `data-words` string built in `_list` from its title, the API it `uses`, its one-line `does`, its group, and its chip labels — with CamelCase names also split into words, so `GrowFromCenter` is found by `grow` or `center`, and `MathTex` by `tex`. Matching is **prefix by word** (`circ` finds `Circle`; `graph` does not find `Paragraph`), every typed word must match, and a short synonym table maps everyday words onto the API (`bigger`→`scale`, `spin`→`rotate`, `disappear`→`remove`/`hide`). Filler words like "how" and "make" are ignored unless that is all you typed.

When nothing matches, the controller offers a **did-you-mean**: it walks your words, keeps the ones some recipe has, and for the rest finds the nearest recipe vocabulary within one edit (two for longer words) using a Damerau-Levenshtein `distance`, preferring the longer candidate. So `circel`, `squre`, or `arow` come back as a one-click corrected search.

![The filter showing a "Did you mean circle?" suggestion after a misspelling.](images/docs-didyoumean.png)

## Why it is built this way

The engine is an evolving, curated subset of Manim ([ADR-0030](/kb/decisions/0030-manim-compatible-engine)), so a flat API reference would be misleading — it would list methods the browser engine does not implement. Live, baked recipes can only show what actually runs, because they run on the very same `manim.py` the editor uses ([ADR-0029](/kb/decisions/0029-pyodide-in-browser-python)). The pane is therefore both documentation and a safe sandbox: tweak a knob, see it move, add it in.

## See also

- [The code view](README.md) — where "Add to my scene" lands your recipe (`editor#addRecipe`).

## Purpose

The interactive Docs reference (`config/docs.yml`) serves both the `/editor?view=docs` recipe pane and the public `/docs` page from one source so learners only see Manim calls that actually run in the browser engine. Each recipe combines short, tweakable code with a live Pyodide canvas so exploring teaches by manipulation.

## Expected User Interactions

- **Search & forgiveness:** type in the filter box (`docs-filter`) for CamelCase-aware word-prefix matching with everyday synonyms (`bigger` → `scale`, `spin` → `rotate`). Zero matches trigger one-click *Did you mean …?* suggestions via Damerau-Levenshtein distance.
- **Live recipes (`docs-live`):** expanding a row lazy-bakes it on screen (auto-playing while visible, pausing off-screen). Drag yellow numeric knobs or click yellow word knobs (keyboard arrow keys supported) to re-bake immediately; hover code lines to highlight matching shapes; click variant chips to swap related classes; click **replay** to restart.
- **Surface action:** inside `/editor`, **Add to my scene** inserts into the open editable scene (disabled with tooltip on shipped scenes). On public `/docs`, **Open in the editor** starts a new scene from the recipe.
- **Scope boundaries:** full problem-question demos live at `/demos`; long-form developer docs live at `/kb` and `/~spec/`.

## Decision Log

- **2026-12-26:** Author recipes in `config/docs.yml` and bake them live on the shared Pyodide worker rather than maintaining static API docs ([ADR-0009](/kb/decisions/0009-authored-content-in-files), [ADR-0029](/kb/decisions/0029-pyodide-in-browser-python), [ADR-0030](/kb/decisions/0030-manim-compatible-engine)).
- **2026-12-26:** Share `docs/_list` across both `/editor?view=docs` and public `/docs`, varying only layout and the insert vs open-new CTA.
- **2026-12-26:** Added standardized `Purpose`, `Expected User Interactions`, and `Decision Log` sections per the `spec` Standard Base Spec.
