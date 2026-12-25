// Pure CodeMirror EditorState AST & undo-selection helpers (no DOM, no audio).
// Used by editor/code_editor.js and tested directly on real @codemirror/state + @codemirror/lang-python
// in test/js/code_editor_ast_test.mjs.

import { ensureSyntaxTree } from "@codemirror/language"
import { StateEffect } from "@codemirror/state"
import { invertedEffects } from "@codemirror/commands"
import { partsOf } from "editor/parts"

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
  const text = n => state.sliceDoc(n.from, n.to)
  const close = node.lastChild?.name === ")" ? node.lastChild.from : node.to
  const items = []
  for (let c = node.firstChild; c; c = c.nextSibling) {
    if (["(", ")", ","].includes(c.name)) continue
    if (c.name === "VariableName" && c.nextSibling?.name === "AssignOp") {
      const value = c.nextSibling.nextSibling
      if (!value) break
      items.push({ name: text(c), nameFrom: c.from, from: value.from, to: value.to, text: text(value) })
      c = value
      continue
    }
    items.push({ name: null, nameFrom: c.from, from: c.from, to: c.to, text: text(c), node: c })
  }
  return { open: node.from + 1, close, items }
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
  const call = stmt?.firstChild
  const callee = call?.name === "CallExpression" ? call.firstChild : null
  if (!callee || state.sliceDoc(callee.from, callee.to).replace(/\s/g, "") !== "self.play") return null
  const text = n => state.sliceDoc(n.from, n.to)
  const argList = node => argListOf(state, node)
  const member = n => (n?.name === "MemberExpression" ? { object: n.firstChild, prop: n.lastChild?.name === "PropertyName" ? text(n.lastChild) : null } : null)
  const parse = node => {
    const base = { from: node.from, to: node.to, text: text(node) }
    if (node.name !== "CallExpression") return { ...base, kind: "other" }
    const head = node.firstChild, args = node.getChild("ArgList")
    if (!args) return { ...base, kind: "other" }
    if (head.name === "VariableName") {
      const list = argList(args)
      return { ...base, kind: "call", fn: text(head), target: list.items.find(i => !i.name)?.text ?? null, args: list }
    }
    // x.animate....method(...): the methods, from the last back to .animate
    const methods = []
    for (let cur = node; ;) {
      const m = member(cur.firstChild)
      if (!m || !m.prop) return { ...base, kind: "other" }
      methods.unshift({ name: m.prop, args: argList(cur.getChild("ArgList")) })
      const obj = m.object
      const om = member(obj)
      if (om?.prop === "animate") return { ...base, kind: "animate", target: text(om.object), methods, animateEnd: obj.to }
      if (obj?.name === "CallExpression") {
        const im = member(obj.firstChild)
        if (im?.prop === "animate" && obj.getChild("ArgList")) return { ...base, kind: "animate", target: text(im.object), methods, animateArgs: argList(obj.getChild("ArgList")) }
        cur = obj
        continue
      }
      return { ...base, kind: "other" }
    }
  }
  const GROUPS = ["LaggedStart", "AnimationGroup", "Succession"]
  const groups = []
  const flat = (node, group = null) => {
    const head = node.name === "CallExpression" ? node.firstChild : null, args = node.getChild?.("ArgList")
    if (head?.name === "VariableName" && GROUPS.includes(text(head)) && args) {
      const g = { from: node.from, to: node.to, fn: text(head), args: argList(args), group, index: groups.length }
      groups.push(g)
      return g.args.items.filter(i => !i.name).flatMap(i => flat(i.node, g))
    }
    if (head?.name === "VariableName" && text(head) === "LaggedStartMap" && args) {
      const g = { from: node.from, to: node.to, fn: "LaggedStartMap", args: argList(args), group, index: groups.length, map: true }
      groups.push(g)
      return [{ from: node.from, to: node.to, text: text(node), kind: "other", group: g }]
    }
    const a = parse(node)
    return [group ? { ...a, group } : a]
  }
  const play = argList(call.getChild("ArgList"))
  const anims = play.items.filter(i => !i.name).flatMap(i => flat(i.node))
  return { anims, groups, play, line: doc.lineAt(stmt.from).number }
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
