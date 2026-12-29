# ADR-0082: Keep automatic code-row folding disabled (`CODE_FOLDS = false`)

- **Status:** accepted
- **Date:** 2026-12-24
- **Deciders:** manimator maintainers

## Context

`code_editor.js` supports two kinds of folding: manual `# ──` section-heading folds (`partFolding`) and automatic
row-linked folding (`setRowFolds`), which collapses code statements belonging to timeline rows scrolled out of view into
`⋯ N lines` strips. In practice, automatic row folding caused distracting reflows, height-measurement churn, and surprise
line collapses while editing or clicking between the timeline and code.

## Decision

We keep `const CODE_FOLDS = false` at the top of `app/javascript/controllers/editor_controller.js` so automatic
code-row folding stays disabled while leaving the user's manual `# ──` part folding and the timeline's own row-fold
toggle intact. The underlying `setRowFolds` machinery stays in `code_editor.js` behind that single flag rather than
being deleted prematurely.

## Alternatives considered

- **Keep automatic code-row folding on by default** — trades code stability for cleverness; users lose their visual
  anchor in the Python buffer whenever scrolling the timeline.
- **Delete `setRowFolds` outright** — premature while the design may be revisited once the timeline stabilizes.

## Consequences

- Code lines stay put vertically when scrolling the timeline.
- Docs and reviews must be clear that only manual `# ──` heading folds and timeline row folds are currently active;
  re-enabling `CODE_FOLDS` requires verifying zero scroll jump or height drift against wrapped lines and undo/redo.

## Evidence

- `app/javascript/controllers/editor_controller.js` (`const CODE_FOLDS = false`)
- `app/javascript/editor/code_editor.js` (`setRowFolds`, `FOLD_MS`)
- Related: [ADR-0050](0050-section-comment-folding.md)
