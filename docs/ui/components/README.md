<!-- sources: app/javascript/editor/segswitch.js, app/javascript/editor/reel.js, docs/decisions/0047-shared-ui-primitives.md -->
# Reusable components

The custom UI primitives Manimator shares across surfaces — and the ones it *should* share but hasn't extracted yet. This section is for the components complex or unusual enough that a file-top comment can't carry the whole story: the choreography, the cross-file coupling, the millisecond handoffs. Simpler shared helpers stay documented at the top of their own file.

## The house rule for a primitive

Set by [ADR-0047](/kb/decisions/0047-shared-ui-primitives), every shared UI primitive follows the same shape — `segswitch` and `reel` are the reference implementations:

1. **Dependency-free, plain-DOM factory.** A function under `app/javascript/editor/` (or `app/javascript/`) that builds and returns DOM + a small control API. No framework, droppable into any Stimulus controller.
2. **Inject hooks, don't reach into globals.** The component never imports the app's `audio`/`sounds`. Callers pass `onChange` and an optional `sound` hook; the component calls them. The injection boundary is drawn at the reusable-UI layer specifically — non-UI helpers (`args.js`, `code_editor.js`) may import `sounds` directly.
3. **Look varies by a `--variant` class, not forked JS.** One code path; `component--tl`, `component--light`, etc. carry the visual differences.
4. **A11y and layout robustness live inside.** Keyboard/`radiogroup` semantics, a `ResizeObserver` for reflow, and the `still()`/reduced-motion guard are the primitive's job, not the caller's.

## Status of each candidate

| Component | Module | Status | Adopters |
|---|---|---|---|
| [Segmented switch](segswitch-and-pill-thumb.md) | `editor/segswitch.js` | **shared** | editor play\|wait, style source switch |
| [Filmstrip](filmstrip.md) `slideSwap` | `editor/reel.js` | **shared** (1 caller) | style change transition |
| [Pill-thumb core](segswitch-and-pill-thumb.md) | `editor/segswitch.js` (planned split) | **extract-pending** | segswitch + the add-menu `choiceTo` twin |
| [Docked menu](docked-menu.md) | `menu.js` (planned; outside-press part already in `editor/menu_dock.js`) | **extract-pending** | 7 editor `open*Menu` callers |
| [Drawer selector](drawer-selector.md) | (planned, on docked-menu) | **net-new** | object/type selector, category pill, dropdowns |
| [Question picker / FLIP](question-picker.md) | inline in `story_controller.js` | **latent** (1 caller) | onboarding question picker |
| [Dialog](dialog.md) | `dialog.js` (planned) | **extract-pending** | Ship / Export / Sound modals |
| [Motion toolkit](motion.md) | `motion.js` (planned; clock and scrub maths already in `editor/playback.js`, `editor/scrub.js`) | **extract-pending** | editor playhead and view springs, code-pane glide, reduced-motion checks |

**Shared** = one module, multiple adopters, done. **Extract-pending** = a single de-facto component that's still duplicated or trapped in the ~8,400-line `editor_controller.js` god-object. **Net-new** = specced but unimplemented. **Latent** = real reusable-looking code with only one caller — worth knowing about, but premature to extract until a second use appears.

## The plan (decided)

- **First batch — low-risk extracts, then document:** `dialog.js`, `motion.js` (`reducedMotion`/`dragScrub`), and `revealOnce`. No editor-core churn.
- **Drawer selector is built on an extracted docked-menu, not beside it.** The ~600-line `menuShell`/`dockMenu`/`undockMenu` system comes out of the god-object into [`menu.js`](docked-menu.md) first; the [drawer](drawer-selector.md) is then one config on it. This avoids a sixth parallel menu mechanism and is the de-god-objecting [ADR-0047](/kb/decisions/0047-shared-ui-primitives) names.
- **The "slider-switch" that picks the style preview is already `segswitch`** (variant `light`); no new component. It's the hook to extract the shared [`pillThumb`](segswitch-and-pill-thumb.md) core and delete the private `choiceTo` twin.
- **There is no "magnify selector" for picking the puzzle — not yet.** What exists is the onboarding [question picker](question-picker.md), whose grow/reflow is a hand-rolled FLIP with a single caller. That FLIP is left inline as a **latent** candidate (extract only when a second FLIP site appears); the 17 `ideas_genN` galleries (`app/javascript/ideas_gen/`) stay frozen A/B experiments.

## Intentionally separate

Surfaces that look mergeable but shouldn't be — recorded so a future refactor doesn't fold them in:

- **Homepage `deck` cards** (`deck_controller.js`) — *cycle to back*, no selection or canvas. Not a picker.
- **`menu_controller.js` nav overlay** — a marketing `role="dialog"` div, no `showModal`/docking. Different a11y host than the editor menus.
- **`style__editor` slide-over** — a transform slide-in panel with a bespoke lifecycle, not a modal or a dock.
- **`ideas_genN` card galleries** — deliberately frozen A/B experiments; only the winning generation graduates into the story. Never merge them together.
