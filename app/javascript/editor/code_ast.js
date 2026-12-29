// Pure CodeMirror EditorState AST & undo-selection helpers (no DOM, no audio).
// Used by editor/code_editor.js and tested directly on real @codemirror/state + @codemirror/lang-python
// in test/js/code_editor_ast_test.mjs.

import { ensureSyntaxTree } from "@codemirror/language"
import { StateEffect } from "@codemirror/state"
import { invertedEffects } from "@codemirror/commands"
import { partsOf } from "editor/parts"
import { argListOf as parseArgList, parsePlayCall } from "editor/animate_chain"

// Intentionally unmapped: each snapshot describes the document at that history point, and when
// edits coalesce ([newer, ..., older]), undo restores effs.at(-1).target while inverting stores
// { target: effs[0].opposite, opposite: effs.at(-1).target } for redo.
export const historySelEffect = StateEffect.define()

export function historySelectionExtension(getSelection) {
  return invertedEffects.of(tr => {
    if (!tr.docChanged) return []
    const effs = tr.effects.filter(e => e.is(historySelEffect))
    if (tr.isUserEvent("undo") || tr.isUserEvent("redo")) {
      if (!effs.length) return []
      return [historySelEffect.of({ target: effs[0].value.opposite, opposite: effs.at(-1).value.target })]
    }
    if (effs.length) return effs
    const sel = getSelection?.() ?? { kind: "none" }
    return [historySelEffect.of({ target: sel, opposite: sel })]
  })
}

// A call's arguments and where they are: { open, close, items: [{ name (null: positional), nameFrom, from, to, text }] }
export function argListOf(state, node) {
  return parseArgList((from, to) => state.sliceDoc(from, to), node)
}

// A scene's named parts (editor/parts.js) fold from the end of their heading down to their last line.
export function partRanges(state) {
  const texts = []
  for (let i = 1; i <= state.doc.lines; i++) texts.push(state.doc.line(i).text)
  return partsOf(texts).filter(p => p.lines > 0).map(p => ({
    name: p.name, lines: p.lines, from: state.doc.line(p.heading + 1).to, to: state.doc.line(p.end + 1).to,
  }))
}

export function animationsAt(state, line) {
  const doc = state.doc
  if (!(line >= 1 && line <= doc.lines)) return null
  const tree = ensureSyntaxTree(state, doc.length, 500)
  if (!tree) return null
  const l = doc.line(line)
  const at = l.from + l.text.length - l.text.trimStart().length
  let stmt = null
  for (let n = tree.resolveInner(at, 1); n; n = n.parent) if (n.name === "ExpressionStatement") { stmt = n; break }
  const parsed = parsePlayCall(stmt, (from, to) => state.sliceDoc(from, to))
  return parsed ? { ...parsed, line: doc.lineAt(stmt.from).number } : null
}

// How a thing is made, on the line it's made on (name = Text("Hi", font_size=56).to_edge(UP)).
export function madeAt(state, line, name) {
  const doc = state.doc
  if (!(line >= 1 && line <= doc.lines)) return null
  const tree = ensureSyntaxTree(state, doc.length, 500)
  if (!tree) return null
  const l = doc.line(line)
  const at = l.from + l.text.length - l.text.trimStart().length
  let stmt = null
  for (let n = tree.resolveInner(at, 1); n; n = n.parent) if (n.name === "AssignStatement") { stmt = n; break }
  const target = stmt?.firstChild
  if (!target || state.sliceDoc(target.from, target.to) !== name) return null
  let value = stmt.getChild("AssignOp")?.nextSibling
  const end = value?.to, methods = []
  while (value?.name === "CallExpression") {
    const head = value.firstChild, args = value.getChild("ArgList")
    if (head?.name === "VariableName" && args) return { fn: state.sliceDoc(head.from, head.to), args: argListOf(state, args), methods: methods.reverse(), end, base: { from: value.from, to: value.to } }
    if (head?.name === "MemberExpression" && args) {
      const prop = head.getChild("PropertyName")
      methods.push({ name: prop ? state.sliceDoc(prop.from, prop.to) : "", args: argListOf(state, args), from: head.firstChild.to, to: value.to })
    }
    value = head?.name === "MemberExpression" ? head.firstChild : null
  }
  return null
}

// Compute the minimal edit ({ from, to, insert }) rewriting the duration of play()/wait() on `line`.
// Returns null if the line can't be rewritten, or { noop: true } if it already matches.
export function computeRunTimeEdit(doc, line, seconds) {
  if (line < 1 || line > doc.lines) return null
  const l = doc.line(line)
  const value = Number.isInteger(seconds) ? String(seconds) : seconds.toFixed(1)
  let text = l.text
  if (/run_time\s*=\s*[\d.]+/.test(text)) text = text.replace(/(run_time\s*=\s*)[\d.]+/, `$1${value}`)
  else if (/\.wait\(\s*\)/.test(text)) text = text.replace(/\.wait\(\s*\)/, `.wait(${value})`)
  else if (/\.wait\(\s*[\d.]+/.test(text)) text = text.replace(/(\.wait\(\s*)[\d.]+/, `$1${value}`)
  else if (/\.play\(\s*\)\s*$/.test(text)) text = text.replace(/\(\s*\)\s*$/, `(run_time=${value})`)
  else if (/\.play\(.*\)\s*$/.test(text)) text = text.replace(/\)\s*$/, `, run_time=${value})`)
  else return null
  if (text === l.text) return { noop: true }
  let head = 0, tail = 0
  while (head < text.length && head < l.text.length && text[head] === l.text[head]) head++
  while (tail < text.length - head && tail < l.text.length - head && text.at(-1 - tail) === l.text.at(-1 - tail)) tail++
  return { from: l.from + head, to: l.to - tail, insert: text.slice(head, text.length - tail) }
}
