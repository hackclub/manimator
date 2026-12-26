# ADR-0081: Mirror timeline selection into CodeMirror undo/redo via invertedEffects

- **Status:** accepted
- **Date:** 2026-12-24
- **Deciders:** manimator maintainers

## Context

Every timeline action (adding a clip, deleting a row, renaming, retiming, grouping, inserting a play) rewrites Python in
CodeMirror so `⌘/Ctrl+Z` undoes it cleanly. Before this decision, undoing or redoing reverted the code and re-baked,
but left the timeline selection and inspector stranded on whatever happened to be open — sometimes a row or clip that no
longer existed.

## Decision

We attach a CodeMirror `historySelectionExtension()` (in `app/javascript/editor/code_ast.js`) using `StateEffect`
(`historySelEffect`) and `invertedEffects` from `@codemirror/commands`. - Each timeline-initiated edit records `{ before, after }` selection snapshots (`clip`, `row`, `add`, `play`, `group`, or `none`). Scrub drags coalesce live previews into a single undo entry via `beginScrubGroup()` / `endScrubGroup()` and `minimalTextChange()` (from `editor/args_parse.js`). On undo or redo, the inverted effect carries the exact prior selection snapshot back to `editor_controller.js`, which restores it immediately if the target is already drawn, or queues it in `this.pendingRestore` until the matching bake lands.

## Alternatives considered

- **Maintain a separate JS undo stack in `editor_controller.js`** — splits history into two stacks that drift whenever
  the user mixes typing in CodeMirror with clicking in the timeline.
- **Close the inspector on every undo/redo** — loses context and forces users to re-click what they were tweaking.

## Consequences

- Code and timeline selection share one atomic undo/redo stack.
- The extension and inversion logic live in `editor/code_ast.js` (zero DOM/audio) and are tested directly against real
  `@codemirror/state` and `@codemirror/commands` in `test/js/code_editor_ast_test.mjs`.
- If a restored target fails to bake or disappears on a manual edit, `clearInertMenus()` tears down any waiting inert
  inspector so nothing gets stuck.

## Evidence

- `app/javascript/editor/code_ast.js` (`historySelEffect`, `historySelectionExtension`)
- `app/javascript/editor/code_editor.js` (`beginScrubGroup`, `endScrubGroup`), `app/javascript/editor/args_parse.js` (`minimalTextChange`)
- `app/javascript/controllers/editor_controller.js` (`applyPendingRestore`, `clearInertMenus`)
- `test/js/code_editor_ast_test.mjs`
