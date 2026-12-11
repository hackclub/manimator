import { basicSetup, EditorView } from "codemirror"
import { localCompletionSource, pythonLanguage } from "@codemirror/lang-python"
import { completeFromList } from "@codemirror/autocomplete"
import { codeFolding, ensureSyntaxTree, LanguageSupport, syntaxTree, foldEffect, foldService, HighlightStyle, indentUnit, syntaxHighlighting } from "@codemirror/language"
import { tags as t } from "@lezer/highlight"
import { EditorState, Prec, RangeSet, StateEffect, StateField } from "@codemirror/state"
import { Decoration, GutterMarker, gutterLineClass, keymap, ViewPlugin, WidgetType } from "@codemirror/view"
import { PART, partsOf } from "editor/parts"
import { indentWithTab, redo, undo } from "@codemirror/commands"

// The landing page's look: raised panel, Computer Modern Typewriter, 3Blue1Brown colors.
const theme = EditorView.theme({
  "&": { height: "100%", color: "var(--ink)", backgroundColor: "var(--bg-raised)" },
  ".cm-scroller": { fontFamily: "var(--mono)", fontSize: "15px", lineHeight: "1.55" },
  ".cm-content": { caretColor: "var(--yellow)", padding: "14px 0" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--yellow)", borderLeftWidth: "2px" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": { backgroundColor: "rgba(88, 196, 221, .22)" },
  ".cm-gutters": { backgroundColor: "var(--bg-raised)", color: "var(--ink-faint)", border: "none", paddingLeft: "6px" },
  ".cm-activeLine": { backgroundColor: "rgba(255, 255, 255, .025)" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--ink)" },
  ".cm-matchingBracket, &.cm-focused .cm-matchingBracket": { backgroundColor: "rgba(244, 211, 69, .16)", outline: "none" },
  ".cm-foldPlaceholder": { backgroundColor: "var(--line)", border: "none", color: "var(--ink-muted)" },
  // A part's heading (editor/parts.js) as the story's code pane draws it: a row you open, its size beside it.
  ".cm-part": { backgroundColor: "var(--bg)", boxShadow: "inset 0 0 0 1px var(--line)", borderRadius: "8px" },
  ".cm-part .cm-foldPlaceholder": { marginLeft: "12px", padding: "0 8px", borderRadius: "999px", backgroundColor: "transparent", color: "var(--ink-faint)", fontSize: "13px", cursor: "pointer" },
  ".cm-tooltip": { backgroundColor: "var(--bg)", border: "1px solid var(--line-hover)", borderRadius: "8px" },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: "var(--line-strong)", color: "var(--ink)" },
  ".cm-panels": { backgroundColor: "var(--bg)", color: "var(--ink)" },
  // Find and replace (⌘F) in the editor's own dark look, not CodeMirror's light grey buttons
  ".cm-panels-bottom": { borderTop: "1px solid var(--line-strong)" },
  ".cm-search": { padding: "6px 10px 8px", fontFamily: "var(--mono)", fontSize: "12px" },
  ".cm-search .cm-textfield": { backgroundColor: "var(--bg-raised)", color: "var(--ink)", border: "1px solid var(--line-hover)",
    borderRadius: "4px", padding: "3px 6px", font: "inherit" },
  ".cm-search .cm-textfield:focus": { outline: "none", borderColor: "var(--blue)" },
  ".cm-search .cm-button": { backgroundImage: "none", backgroundColor: "transparent", color: "var(--ink-muted)",
    border: "1px solid var(--line-hover)", borderRadius: "4px", padding: "2px 8px", font: "inherit", cursor: "pointer" },
  ".cm-search .cm-button:hover": { color: "var(--ink)", borderColor: "var(--ink-faint)" },
  ".cm-search label": { color: "var(--ink-muted)", fontSize: "inherit" },
  ".cm-search input[type=checkbox]": { accentColor: "var(--blue)" },
  ".cm-search [name=close]": { color: "var(--ink-faint)", fontSize: "16px", cursor: "pointer" },
  ".cm-searchMatch": { backgroundColor: "rgba(244, 211, 69, .18)", outline: "1px solid rgba(244, 211, 69, .35)" },
  ".cm-searchMatch-selected": { backgroundColor: "rgba(244, 211, 69, .4)" },
  // An edit a timeline menu is pointing at, not made yet (previewField)
  ".cm-preview": { color: "var(--blue)", backgroundColor: "rgba(88, 196, 221, .12)", borderRadius: "3px", boxShadow: "0 0 0 1px rgba(88, 196, 221, .35)" },
  ".cm-replaced": { textDecoration: "line-through", opacity: ".45" },
  ".cm-preview--line": { display: "block", width: "fit-content", whiteSpace: "pre", padding: "0 4px 0 6px", marginLeft: "-6px" },
}, { dark: true })

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword, t.operatorKeyword], color: "var(--yellow)" },
  { tag: [t.string, t.special(t.string)], color: "var(--green)" },
  { tag: [t.number, t.bool, t.null], color: "var(--blue)" },
  { tag: [t.className, t.definition(t.className)], color: "var(--teal)" },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: "var(--blue)" },
  { tag: t.definition(t.variableName), color: "var(--ink)" },
  { tag: t.self, color: "var(--purple)", fontStyle: "italic" },
  { tag: t.comment, color: "var(--ink-faint)", fontStyle: "italic" },
  { tag: [t.operator, t.punctuation, t.bracket], color: "var(--ink-muted)" },
  { tag: t.invalid, color: "var(--red)" },
])

const setMarks = StateEffect.define()

const marksField = StateField.define({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes)
    for (const e of tr.effects) {
      if (!e.is(setMarks)) continue
      const ranges = []
      const add = (line, cls) => {
        if (line && line >= 1 && line <= tr.state.doc.lines) {
          ranges.push(Decoration.line({ class: cls }).range(tr.state.doc.line(line).from))
        }
      }
      add(e.value.error, "cm-line-error")
      add(e.value.playing, "cm-line-playing")
      add(e.value.hover, "cm-line-hover")
      const v = e.value.value // a number being changed from outside the code (a clip's duration handle)
      if (v && v.to <= tr.state.doc.length && v.from < v.to) ranges.push(Decoration.mark({ class: "cm-value-scrub" }).range(v.from, v.to))
      ranges.sort((a, b) => a.from - b.from)
      deco = Decoration.set(ranges, true)
    }
    return deco
  },
  provide: (f) => EditorView.decorations.from(f),
})

// Peeking at a line that's out of view (peekFold): rather than scrolling there, the lines between it and the one you're
// at fold away, leaving a thin "⋯ 41 lines" strip where they were. Three steps, each a setFold: the drawn lines
// shrink to nothing ("shrink", lines: [[number, height]]), then the strip takes their place ("gap", from–to), and on
// the way back the lines nearest grow back in ("grow"). null: nothing folded. An edit unfolds it all at once.
const setFold = StateEffect.define()
const FOLD_MS = 180 // app.css's cm-peek-shrink and cm-peek-grow animations take this long
class FoldGapWidget extends WidgetType {
  constructor(count) { super(); this.count = count }
  eq(o) { return o.count === this.count }
  toDOM() {
    const e = document.createElement("div")
    e.className = "cm-peek-gap"
    e.setAttribute("aria-label", `${this.count} lines folded away for now`)
    const dots = document.createElement("span")
    dots.className = "cm-peek-gap__dots"
    dots.textContent = "⋯"
    e.append(dots, `${this.count} lines`)
    return e
  }
  get estimatedHeight() { return 22 }
  ignoreEvent() { return true }
}
class GutterClass extends GutterMarker {
  constructor(elementClass) { super(); this.elementClass = elementClass }
  eq(o) { return o.elementClass === this.elementClass }
}
const NO_FOLD = { deco: Decoration.none, gutter: RangeSet.empty }
function foldDecos(doc, v) {
  if (!v) return NO_FOLD
  if (v.mode === "gap") {
    const block = Decoration.replace({ widget: new FoldGapWidget(v.to - v.from + 1), block: true })
    return { deco: Decoration.set([block.range(doc.line(v.from).from, doc.line(v.to).to)]), gutter: RangeSet.empty }
  }
  // Each line, and its line number beside it, animates its height to nothing (or back up from it)
  const cls = v.mode === "shrink" ? "cm-peek-shrink" : "cm-peek-grow", marker = new GutterClass(cls)
  const deco = [], gutter = []
  for (const [n, h] of v.lines) {
    if (n < 1 || n > doc.lines) continue
    const from = doc.line(n).from
    deco.push(Decoration.line({ class: cls, attributes: { style: `--peek-h: ${h}px` } }).range(from))
    gutter.push(marker.range(from))
  }
  return { deco: Decoration.set(deco, true), gutter: RangeSet.of(gutter, true) }
}
const foldField = StateField.define({
  create: () => NO_FOLD,
  update(value, tr) {
    if (tr.docChanged) value = NO_FOLD
    for (const e of tr.effects) if (e.is(setFold)) value = foldDecos(tr.state.doc, e.value)
    return value
  },
  provide: f => [EditorView.decorations.from(f, v => v.deco), gutterLineClass.from(f, v => v.gutter)],
})

// An edit being considered (a timeline menu's choice, pointed at): shown as ghost text where it would go, the code
// itself unchanged. Text that starts or ends a line of its own shows as a line of its own.
const setPreview = StateEffect.define()
class PreviewWidget extends WidgetType {
  constructor(text, block) { super(); this.text = text; this.block = block }
  eq(o) { return o.text === this.text && o.block === this.block }
  toDOM() {
    const e = document.createElement(this.block ? "div" : "span")
    e.className = this.block ? "cm-preview cm-preview--line" : "cm-preview"
    e.textContent = this.text
    return e
  }
  ignoreEvent() { return true }
}
const previewField = StateField.define({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes)
    for (const e of tr.effects) {
      if (!e.is(setPreview)) continue
      const p = e.value
      if (!p) { deco = Decoration.none; continue }
      const before = p.insert.startsWith("\n"), after = p.insert.endsWith("\n")
      const block = before || after
      const text = block ? p.insert.replace(/^\n|\n$/g, "") : p.insert
      const ghost = Decoration.widget({ widget: new PreviewWidget(text, block), block, side: before ? 1 : -1 }).range(p.from)
      // A plan that replaces (p.to): what it replaces struck through, the new text before it
      deco = Decoration.set(p.to > p.from ? [ghost, Decoration.mark({ class: "cm-replaced" }).range(p.from, p.to)] : [ghost])
    }
    return deco
  },
  provide: (f) => EditorView.decorations.from(f),
})

// A number literal: not part of an identifier like BLUE_E or x2.
const NUMBER = /(?<![\w.])-?\d+(?:\.\d+)?(?![\w])/g

// Sideways glides and a held width, per editor
const sideways = new WeakMap()
const sidewaysOf = view => sideways.get(view) ?? sideways.set(view, { raf: 0, to: null, held: false }).get(view)

// A quick ease-out glide of the code sideways (as scrollTo glides it up and down); then done(), if given
function glideLeft(view, to, done) {
  const s = view.scrollDOM, g = sidewaysOf(view)
  cancelAnimationFrame(g.raf)
  g.to = null
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || Math.abs(to - s.scrollLeft) < 1) {
    s.scrollLeft = to
    done?.()
    return
  }
  const from = s.scrollLeft, t0 = performance.now()
  g.to = to
  const step = now => {
    const t = Math.min(1, (now - t0) / GLIDE_MS)
    s.scrollLeft = from + (to - from) * (1 - (1 - t) ** 3)
    if (t < 1) g.raf = requestAnimationFrame(step)
    else { g.to = null; done?.() }
  }
  g.raf = requestAnimationFrame(step)
}

// While a number is being scrubbed, the code never gets narrower: on the longest line, a value going from 10.5 to
// 9.5 would otherwise shrink how far the code can scroll sideways, and the browser would snap it left mid-drag.
// Call before each change; the width it had is kept as a floor (and raised if the line grows).
function holdWidth(view) {
  const c = view.contentDOM, g = sidewaysOf(view)
  const w = c.getBoundingClientRect().width
  if (!g.held || w > parseFloat(c.style.minWidth || 0)) c.style.minWidth = `${w}px`
  g.held = true
}

// Done scrubbing: let the code be its own width again. If that would cut off where it's scrolled to, it glides back
// to the new right edge first, so nothing snaps.
function releaseWidth(view) {
  const c = view.contentDOM, s = view.scrollDOM, g = sidewaysOf(view)
  if (!g.held) return
  g.held = false
  const held = c.style.minWidth, keep = s.scrollLeft
  c.style.minWidth = ""
  const max = Math.max(0, s.scrollWidth - s.clientWidth) // measured in one go: nothing is drawn in between
  c.style.minWidth = held
  s.scrollLeft = keep
  if (keep <= max + 0.5) {
    c.style.minWidth = ""
    s.scrollLeft = keep
    return
  }
  glideLeft(view, max, () => { if (!g.held) c.style.minWidth = "" })
}

function numberAt(view, pos) {
  const line = view.state.doc.lineAt(pos)
  for (const m of line.text.matchAll(NUMBER)) {
    const from = line.from + m.index
    const to = from + m[0].length
    if (pos >= from && pos <= to) return { from, to, text: m[0] }
  }
  return null
}

// Hovering a number literal puts a little scrub handle under it, Bret Victor style: drag it sideways to change the
// value (a step per few pixels, at the number's own precision), or click its left or right half to step it once.
// It never moves the cursor. A locked (shipped) editor shows none.
function numberScrubber(onScrub, isLocked) {
  return ViewPlugin.fromClass(class {
    constructor(view) {
      this.view = view
      this.num = null // the number it's under: { from, to }
      this.dragging = false
      this.dom = document.createElement("div")
      this.dom.className = "cm-scrub"
      this.dom.hidden = true
      this.dom.title = "Drag to change · click a side to step"
      this.dom.innerHTML = '<span class="cm-scrub__arrow">‹</span><span class="cm-scrub__grip"></span><span class="cm-scrub__arrow">›</span>'
      view.dom.append(this.dom)
      this.listen = [
        [view.contentDOM, "mousemove", e => this.hover(e)],
        [view.contentDOM, "mouseleave", () => this.hideSoon()],
        [this.dom, "mouseenter", () => clearTimeout(this.hideTimer)],
        [this.dom, "mouseleave", () => this.hideSoon()],
        [this.dom, "pointerdown", e => this.drag(e)],
        [view.scrollDOM, "scroll", () => { if (!this.dragging) this.hide() }],
      ]
      for (const [el, type, fn] of this.listen) el.addEventListener(type, fn)
    }

    update(u) {
      if (!this.num) return
      if (u.docChanged && !this.dragging) this.hide()
      else if (u.geometryChanged) this.view.requestMeasure({ read: () => this.place() })
    }

    destroy() {
      for (const [el, type, fn] of this.listen) el.removeEventListener(type, fn)
      clearTimeout(this.hideTimer)
      this.dom.remove()
    }

    hover(e) {
      if (this.dragging) return
      if (isLocked()) return this.hide()
      const num = this.numberUnder(e.clientX, e.clientY)
      if (!num) return this.hideSoon()
      clearTimeout(this.hideTimer)
      if (num.from === this.num?.from && num.to === this.num?.to) return
      this.num = num
      this.dom.hidden = false
      this.place()
    }

    // The number literal under a point, only if the point is on its characters (not just nearest to them)
    numberUnder(x, y) {
      const view = this.view
      const pos = view.posAtCoords({ x, y })
      if (pos == null) return null
      const num = numberAt(view, pos)
      if (!num) return null
      const a = view.coordsAtPos(num.from, 1), b = view.coordsAtPos(num.to, -1)
      if (!a || !b || x < a.left - 2 || x > b.right + 2 || y < a.top - 2 || y > a.bottom + 2) return null
      return { from: num.from, to: num.to }
    }

    // Right under the number, at least wide enough to grab
    place() {
      if (!this.num) return
      const a = this.view.coordsAtPos(this.num.from, 1), b = this.view.coordsAtPos(this.num.to, -1)
      if (!a || !b) return this.hide()
      const box = this.view.dom.getBoundingClientRect()
      const w = Math.max(40, b.right - a.left + 8)
      Object.assign(this.dom.style, { left: `${(a.left + b.right) / 2 - w / 2 - box.left}px`, top: `${a.bottom - box.top}px`, width: `${w}px` })
    }

    // A moment's grace, to cross from the number down onto the handle
    hideSoon() {
      if (this.dragging || !this.num) return
      clearTimeout(this.hideTimer)
      this.hideTimer = setTimeout(() => this.hide(), 250)
    }

    hide() {
      clearTimeout(this.hideTimer)
      this.num = null
      this.dom.hidden = true
    }

    drag(e) {
      if (!this.num || isLocked() || e.button !== 0) return
      e.preventDefault()
      e.stopPropagation()
      const view = this.view
      const text = view.state.sliceDoc(this.num.from, this.num.to)
      const decimals = text.includes(".") ? text.split(".")[1].length : 0
      const step = decimals ? 10 ** -decimals : 1
      const px = decimals ? 3 : 6
      const start = parseFloat(text), x0 = e.clientX, from = this.num.from
      let to = this.num.to, moved = false
      const set = value => {
        const next = value.toFixed(decimals)
        if (next === view.state.sliceDoc(from, to)) return
        holdWidth(view)
        view.dispatch({ changes: { from, to, insert: next } })
        to = from + next.length
        this.num = { from, to }
        this.place()
        onScrub()
      }
      const move = ev => {
        moved ||= Math.abs(ev.clientX - x0) > 2
        if (moved) set(start + Math.round((ev.clientX - x0) / px) * step)
      }
      const up = ev => {
        this.dom.removeEventListener("pointermove", move)
        this.dom.removeEventListener("pointerup", up)
        this.dom.removeEventListener("pointercancel", up)
        if (!moved && ev.type === "pointerup") { // a click: one step, its way by the half clicked (still our own edit)
          const r = this.dom.getBoundingClientRect()
          set(start + (ev.clientX < r.left + r.width / 2 ? -step : step))
        }
        this.dragging = false
        releaseWidth(view)
        this.dom.classList.remove("cm-scrub--on")
        document.body.classList.remove("scrubbing")
        const over = document.elementFromPoint(ev.clientX, ev.clientY)
        if (!this.dom.contains(over) && !this.numberUnder(ev.clientX, ev.clientY)) this.hideSoon()
      }
      try { this.dom.setPointerCapture(e.pointerId) } catch { /* not a live pointer: the moves still come while over it */ }
      this.dragging = true
      this.dom.classList.add("cm-scrub--on")
      document.body.classList.add("scrubbing")
      this.dom.addEventListener("pointermove", move)
      this.dom.addEventListener("pointerup", up)
      this.dom.addEventListener("pointercancel", up)
    }
  })
}

// A scene's named parts (editor/parts.js) fold from the end of their heading down to their last line.
// A call's arguments and where they are: { open, close, items: [{ name (null: positional), nameFrom, from, to, text }] }
function argListOf(state, node) {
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

function partRanges(state) {
  const texts = []
  for (let i = 1; i <= state.doc.lines; i++) texts.push(state.doc.line(i).text)
  return partsOf(texts).filter(p => p.lines > 0).map(p => ({
    name: p.name, lines: p.lines, from: state.doc.line(p.heading + 1).to, to: state.doc.line(p.end + 1).to,
  }))
}

const partFolding = [
  foldService.of((state, from) => {
    const line = state.doc.lineAt(from)
    if (!PART.test(line.text)) return null
    return partRanges(state).find(r => r.from === line.to) ?? null
  }),
  codeFolding({
    preparePlaceholder: (state, range) => state.doc.lineAt(range.to).number - state.doc.lineAt(range.from).number,
    placeholderDOM: (view, onclick, lines) => {
      const el = document.createElement("span")
      el.className = "cm-foldPlaceholder"
      el.textContent = `${lines} lines`
      el.title = "Open this part"
      el.onclick = onclick
      return el
    },
  }),
  ViewPlugin.fromClass(class {
    constructor(view) { this.decorations = this.build(view) }
    update(u) { if (u.docChanged || u.viewportChanged) this.decorations = this.build(u.view) }
    build(view) {
      const marks = []
      for (const { from, to } of view.visibleRanges) {
        for (let pos = from; pos <= to;) {
          const line = view.state.doc.lineAt(pos)
          if (PART.test(line.text)) marks.push(Decoration.line({ class: "cm-part" }).range(line.from))
          pos = line.to + 1
        }
      }
      return Decoration.set(marks)
    }
  }, { decorations: v => v.decorations }),
]

// Long lines wrap, rather than running off the pane's edge with no scrollbar to show there's more (a third of a
// scene's lines, in a code pane half the window). What wraps hangs under its line, four in from where it starts, so
// a wrapped line still reads as one, at its own depth: padding pushes the whole line in, and text-indent takes the
// first row back out to where it was
const wrapIndented = [
  EditorView.lineWrapping,
  ViewPlugin.fromClass(class {
    constructor(view) { this.decorations = this.build(view) }
    update(u) { if (u.docChanged || u.viewportChanged) this.decorations = this.build(u.view) }
    build(view) {
      const marks = []
      for (const { from, to } of view.visibleRanges) {
        for (let pos = from; pos <= to;) {
          const line = view.state.doc.lineAt(pos)
          const lead = line.text.match(/^[ \t]*/)[0].replace(/\t/g, "    ").length
          if (line.length) {
            const n = lead + 4
            // Not capped to leave a narrow screen more room: past the line's own indent, its rows would read as a
            // statement of their own, less indented, which in Python is a different thing
            marks.push(Decoration.line({ attributes: { style: `padding-left: calc(${n}ch + 6px); text-indent: -${n}ch` } }).range(line.from))
          }
          pos = line.to + 1
        }
      }
      return Decoration.set(marks)
    }
  }, { decorations: v => v.decorations }),
]

// Completing a name as it's typed: the scene's own (circle, title), and manim's (Square, Create, BLUE) once
// setManimNames has them, where Python's own would offer every exception class there is (Cir → ConnectionError).
// A few builtins a scene uses, and self. → what a Scene does.
let manimOptions = []
const BUILTINS = ["range", "len", "list", "enumerate", "zip", "abs", "min", "max", "round", "int", "float", "str",
  "print", "sum", "sorted", "reversed", "True", "False", "None", "lambda", "for", "in", "def", "return", "import"]
  .map(label => ({ label, type: /^[A-Z]|^[a-z]+$/.test(label) && label.length > 4 ? "function" : "keyword", boost: -1 }))
const SCENE_METHODS = ["play", "wait", "add", "remove", "clear", "bring_to_front", "bring_to_back", "next_section"]
  .map(label => ({ label, type: "method", detail: "Scene" }))
// thing. (or thing.animate.) → what a thing does, the common ones first
const THING_METHODS = ["animate", "shift", "move_to", "next_to", "to_edge", "to_corner", "scale", "rotate", "set_color",
  "set_fill", "set_stroke", "set_opacity", "copy", "arrange", "align_to", "get_center", "get_top", "get_bottom",
  "get_left", "get_right", "width", "height", "flip", "stretch", "become", "add", "match_height", "match_width"]
  .map((label, i) => ({ label, type: label === "animate" || label === "width" || label === "height" ? "property" : "method", boost: -i / 100 }))
export function setManimNames(names) {
  manimOptions = [...names].map(label => ({
    label,
    type: /^[A-Z][A-Z0-9_]+$/.test(label) ? "constant" : /^[A-Z]/.test(label) ? "class" : /^[a-z]/.test(label) ? "function" : "variable",
    detail: "manim",
  }))
}
const fromManim = ctx => completeFromList([...manimOptions, ...BUILTINS])(ctx)
function manimCompletions(ctx) {
  const node = syntaxTree(ctx.state).resolveInner(ctx.pos, -1)
  if (/String|Comment/.test(node.name)) return null
  const member = ctx.matchBefore(/\bself\.\w*/)
  if (member) return { from: member.from + 5, options: SCENE_METHODS, validFor: /^\w*$/ }
  const thing = ctx.matchBefore(/\b[a-z_]\w*\.\w*/)
  if (thing && !/^(np|math|random|rate_functions)\./.test(thing.text)) {
    const dot = thing.text.lastIndexOf(".")
    return { from: thing.from + dot + 1, options: THING_METHODS.filter(o => !(/^animate\.$/.test(thing.text.slice(0, dot + 1)) && o.label === "animate")), validFor: /^\w*$/ }
  }
  if (ctx.matchBefore(/\.\w*/)) return null // a method of a module, or a call's result: not guessed
  return fromManim(ctx)
}
const pythonForManim = new LanguageSupport(pythonLanguage, [
  pythonLanguage.data.of({ autocomplete: localCompletionSource }),
  pythonLanguage.data.of({ autocomplete: manimCompletions }),
])

// How long scrollTo takes to glide the code to a line and back
const GLIDE_MS = 200


export function createEditor(parent, doc, hooks) {
  // A shipped video's code stays as it shipped: no typing, no scrubbing a number, no dragging a clip
  let locked = false
  const extensions = [
        basicSetup,
        keymap.of([indentWithTab]),
        // Play and pause from the code (where Space types a space): ahead of CodeMirror's own Mod-Enter, a blank line
        Prec.high(keymap.of([{ key: "Mod-Enter", run: () => { hooks.onPlayKey?.(); return !!hooks.onPlayKey } }])),
        pythonForManim,
        // Its name to a screen reader (else just "edit text")
        EditorView.contentAttributes.of({ "aria-label": "Scene code, Python" }),
        // Python's four spaces. CodeMirror's default unit is two, so a new line under a def or a for came out short.
        indentUnit.of("    "),
        EditorState.tabSize.of(4),
        theme,
        syntaxHighlighting(highlight),
        marksField,
        foldField,
        previewField,
        partFolding,
        wrapIndented,
        EditorState.transactionFilter.of(tr => (locked && tr.docChanged ? [] : tr)), // a new file (setDoc) is a new state, not a change
        numberScrubber(hooks.onScrub, () => locked),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) hooks.onChange(u.state.doc.toString())
          if (u.selectionSet || u.docChanged) {
            hooks.onCursorLine(u.state.doc.lineAt(u.state.selection.main.head).number)
          }
        }),
  ]
  const view = new EditorView({ parent, state: EditorState.create({ doc, extensions }) })

  let marks = { playing: null, hover: null, error: null, value: null }
  let glide = null // a scrollTo in progress
  // A peek's fold ({ anchor, target, from, to }: the line kept still, the line peeked at, the lines folded away), and
  // its animation ({ raf }) while one runs
  let fold = null, foldAnim = null
  const nowDoc = () => view.state.doc
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches
  // A line's top on screen: where it's drawn, or where CodeMirror's heights put it if it isn't (yet)
  const lineTop = n => {
    const from = nowDoc().line(n).from
    return view.coordsAtPos(from, 1)?.top ?? view.documentTop + view.lineBlockAt(from).top
  }
  // Wholly inside the code's pane, m pixels in from its edges
  const inView = (n, m = 0) => {
    const c = view.coordsAtPos(nowDoc().line(n).from, 1)
    if (!c) return false
    const r = view.scrollDOM.getBoundingClientRect()
    return c.top >= r.top + m && c.bottom <= r.bottom - m
  }
  // Scrolls so a line's top is at y on screen again, wherever the lines around it have gone
  const keepAt = (n, y) => {
    const now = y == null ? null : lineTop(n)
    if (now != null && Math.abs(now - y) > 0.5) view.scrollDOM.scrollTop += now - y
  }
  const stopFoldAnim = () => {
    if (foldAnim) { cancelAnimationFrame(foldAnim.raf); clearTimeout(foldAnim.timer) }
    foldAnim = null
  }
  // frame() every frame while the CSS animation runs (FOLD_MS), then done(): on a timer, so a tab that isn't drawing
  // frames still gets there
  const animateFold = (frame, done) => {
    stopFoldAnim()
    const anim = {}
    const step = () => { frame(); anim.raf = requestAnimationFrame(step) }
    anim.raf = requestAnimationFrame(step)
    anim.timer = setTimeout(() => {
      cancelAnimationFrame(anim.raf)
      if (foldAnim !== anim) return
      foldAnim = null
      frame()
      done()
    }, FOLD_MS + 20)
    foldAnim = anim
  }
  return {
    view,
    get code() {
      return view.state.doc.toString()
    },
    setMarks(patch) {
      const next = { ...marks, ...patch }
      if (Object.keys(next).every(k => next[k] === marks[k])) return
      marks = next
      view.dispatch({ effects: setMarks.of(marks) })
    },
    revealLine(line) {
      if (line < 1 || line > view.state.doc.lines) return
      const l = view.state.doc.line(line)
      const indent = l.text.length - l.text.trimStart().length
      view.dispatch({
        selection: { anchor: l.from + indent, head: l.to },
        effects: EditorView.scrollIntoView(l.from, { y: "center" }),
      })
      view.focus()
    },
    // Brings a line to the middle of the view with a smooth scroll, leaving the cursor and focus where they are
    peekLine(line) {
      if (line < 1 || line > view.state.doc.lines) return
      const s = view.scrollDOM
      const block = view.lineBlockAt(view.state.doc.line(line).from)
      const docTop = view.documentTop - s.getBoundingClientRect().top + s.scrollTop
      this.scrollTo(docTop + block.top + block.height / 2 - s.clientHeight / 2)
    },
    // Brings a line that's out of view into it by folding away the lines between it and the line you're at: the
    // selection's line, if there is one in view, else the one in the middle of the pane. That line stays still, the lines
    // past it shrink to nothing, and the line peeked at comes up (or down) beside it, a "⋯ N lines" strip between.
    // A line already in view, or only a line or two away, is left alone or glided to. unpeekFold() puts it back.
    peekFold(line) {
      if (line < 1 || line > nowDoc().lines) return
      if (fold && view.state.field(foldField).deco.size === 0) fold = null // an edit unfolded it
      if (fold) {
        // Already folded: a line on screen as it is (one beside the last) is fine; else the fold reaches it instead
        if (line === fold.target || inView(line, 8)) return
        const { anchor } = fold, y = lineTop(anchor)
        const up = line < anchor, from = up ? line + 1 : anchor + 1, to = up ? anchor - 1 : line - 1
        stopFoldAnim()
        if (line === anchor || to - from < 1) {
          fold = null
          view.dispatch({ effects: setFold.of(null) })
          keepAt(anchor, y)
          if (!inView(line, 8)) this.peekLine(line)
          return
        }
        fold = { anchor, target: line, from, to }
        view.dispatch({ effects: setFold.of({ mode: "gap", from, to }) })
        this.settleFold(anchor, y, line)
        return
      }
      if (foldAnim) { stopFoldAnim(); view.dispatch({ effects: setFold.of(null) }) } // still growing back from the last
      if (inView(line, 8)) return
      const s = view.scrollDOM
      const head = nowDoc().lineAt(view.state.selection.main.head).number
      const mid = () => nowDoc().lineAt(view.lineBlockAtHeight(s.getBoundingClientRect().top + s.clientHeight / 2 - view.documentTop).from).number
      // The selection's line only when there is one to see: text selected, or the cursor's line lit up while you're in
      // the code. A cursor merely left somewhere (line 1, untouched) isn't, and folding from the top would take every
      // line on screen with it.
      const sel = view.state.selection.main
      const selected = (!sel.empty || view.hasFocus) && head !== line && inView(head)
      const anchor = selected ? head : mid()
      const up = line < anchor, from = up ? line + 1 : anchor + 1, to = up ? anchor - 1 : line - 1
      if (to - from < 2) return this.peekLine(line) // a line or two between: just glide
      const y = lineTop(anchor)
      fold = { anchor, target: line, from, to }
      if (reduced()) {
        view.dispatch({ effects: setFold.of({ mode: "gap", from, to }) })
        return this.settleFold(anchor, y, line)
      }
      // The ones drawn shrink first (the rest are off screen, and simply go when the strip comes)
      const vp = view.viewport, lines = []
      for (let n = Math.max(from, nowDoc().lineAt(vp.from).number), last = Math.min(to, nowDoc().lineAt(vp.to).number); n <= last; n++) {
        lines.push([n, view.lineBlockAt(nowDoc().line(n).from).height])
      }
      view.dispatch({ effects: setFold.of({ mode: "shrink", lines }) })
      animateFold(() => keepAt(anchor, y), () => {
        view.dispatch({ effects: setFold.of({ mode: "gap", from, to }) })
        this.settleFold(anchor, y, line)
      })
    },
    // After the strip goes in: the anchor where it was (now, and once CodeMirror has measured), then the peeked line
    // glided the rest of the way in if it still isn't (the anchor was near the pane's edge)
    settleFold(anchor, y, target) {
      keepAt(anchor, y)
      view.requestMeasure({
        read: () => null,
        write: () => {
          keepAt(anchor, y)
          if (!fold || inView(target, 8)) return
          const c = view.coordsAtPos(nowDoc().line(target).from, 1)
          if (!c) return
          const r = view.scrollDOM.getBoundingClientRect(), m = 24
          this.scrollTo(view.scrollDOM.scrollTop + (c.top < r.top + m ? c.top - (r.top + m) : c.bottom - (r.bottom - m)))
        },
      })
    },
    // The folded lines back. keep "anchor": they grow back in around the line that stayed still, and then the code
    // glides to restore (where it was scrolled before the peek), if given. keep "target": all back at once with the
    // peeked line held where it is, for a click that goes to it.
    unpeekFold({ keep = "anchor", restore = null } = {}) {
      if (fold && view.state.field(foldField).deco.size === 0) fold = null
      if (!fold) {
        if (foldAnim) return // already growing back
        if (restore != null) this.scrollTo(restore)
        return
      }
      const f = fold
      fold = null
      stopFoldAnim()
      const pin = keep === "target" ? f.target : f.anchor, y = lineTop(pin)
      if (keep === "target" || reduced()) {
        view.dispatch({ effects: setFold.of(null) })
        // Held by CodeMirror's estimate of the lines now back, then drawn and measured there (its own measure, which it
        // would do next frame), and held again by where it really is: wrapped lines make the estimate a line or more out
        keepAt(pin, y)
        if (typeof view.measure === "function") view.measure()
        keepAt(pin, y)
        if (keep !== "target" && restore != null) this.scrollTo(restore)
        return
      }
      // The lines nearest the anchor, a paneful, grow back; past them they're off screen and come back as they are
      const lh = view.defaultLineHeight, n = Math.ceil(view.scrollDOM.clientHeight / lh) + 4
      const up = f.target < f.anchor, lines = []
      for (let k = up ? Math.max(f.from, f.to - n) : f.from, last = up ? f.to : Math.min(f.to, f.from + n); k <= last; k++) lines.push([k, lh])
      view.dispatch({ effects: setFold.of({ mode: "grow", lines }) })
      keepAt(pin, y)
      animateFold(() => keepAt(pin, y), () => {
        view.dispatch({ effects: setFold.of(null) })
        keepAt(pin, y)
        if (restore != null) this.scrollTo(restore)
      })
    },
    // Where the code is scrolled to, or headed if it's gliding there
    get scrollTop() {
      return glide?.to ?? view.scrollDOM.scrollTop
    },
    // A quick ease-out glide (the browser's own smooth scroll takes half a second or more over a long way)
    scrollTo(top) {
      const s = view.scrollDOM
      const to = Math.max(0, Math.min(top, s.scrollHeight - s.clientHeight))
      if (glide) cancelAnimationFrame(glide.raf)
      glide = null
      if (matchMedia("(prefers-reduced-motion: reduce)").matches || Math.abs(to - s.scrollTop) < 1) {
        s.scrollTop = to
        return
      }
      const from = s.scrollTop, t0 = performance.now()
      const step = now => {
        const t = Math.min(1, (now - t0) / GLIDE_MS)
        s.scrollTop = from + (to - from) * (1 - (1 - t) ** 3)
        if (t < 1) glide.raf = requestAnimationFrame(step)
        else glide = null
      }
      glide = { to, raf: requestAnimationFrame(step) }
    },
    // The cursor at the start of a line's code (after its indent), with focus, and the line glided to the middle of
    // the code. Not CodeMirror's scrollIntoView, which also jumps the page itself in one go when the page scrolls (the
    // stacked layout): the page glides too, if the line would be off screen.
    placeCursor(line) {
      if (line < 1 || line > view.state.doc.lines) return
      const l = view.state.doc.line(line)
      const at = l.from + l.text.length - l.text.trimStart().length
      view.dispatch({ selection: { anchor: at } })
      view.focus()
      this.peekLine(line)
      const s = view.scrollDOM
      const block = view.lineBlockAt(l.from)
      const y = view.documentTop + s.scrollTop + block.top - this.scrollTop // the line's top on screen, once glided
      if (y < 0 || y + block.height > innerHeight) {
        const still = matchMedia("(prefers-reduced-motion: reduce)").matches
        window.scrollTo({ top: scrollY + y - innerHeight / 3, behavior: still ? "auto" : "smooth" })
      }
    },
    // The duration on a play()/wait() line: run_time's value, or wait's. Null if the line has none written yet.
    durationAt(line) {
      if (line < 1 || line > view.state.doc.lines) return null
      const l = view.state.doc.line(line)
      const m = /(run_time\s*=\s*)([\d.]+)/.exec(l.text) ?? /(\.wait\(\s*)([\d.]+)/.exec(l.text)
      if (!m) return null
      const from = l.from + m.index + m[1].length
      return { from, to: from + m[2].length }
    },
    // Lights up the duration on a line and glides the code sideways to bring it into view, if it's off to the
    // right (or left) of a long line. showValue(null) puts the light out.
    showValue(line) {
      this.showRange(line ? this.durationAt(line) : null, { peek: false })
    },
    // Lights up a stretch of code ({ from, to }: a value a timeline menu is changing) and glides the code to it, up or
    // down only if its line is off toward an edge, sideways if it's off to the side. null puts the light out.
    showRange(range, { peek = true } = {}) {
      if (range && (range.from < 0 || range.to > view.state.doc.length || range.from > range.to)) range = null
      const value = range && range.to > range.from ? { from: range.from, to: range.to } : null
      if (JSON.stringify(value) !== JSON.stringify(marks.value)) {
        marks = { ...marks, value }
        view.dispatch({ effects: setMarks.of(marks) })
      }
      if (!range) return
      const s = view.scrollDOM
      if (peek) {
        const block = view.lineBlockAt(range.from)
        const docTop = view.documentTop - s.getBoundingClientRect().top + s.scrollTop
        const top = docTop + block.top - this.scrollTop, edge = Math.min(48, s.clientHeight / 4)
        if (top < edge || top + block.height > s.clientHeight - edge) this.peekLine(view.state.doc.lineAt(range.from).number)
      }
      if (s.scrollWidth <= s.clientWidth) return
      // Monospace: the value's columns, measured without needing the line drawn yet (it may still be gliding in)
      const l = view.state.doc.lineAt(range.from)
      const gutter = view.contentDOM.offsetLeft
      const pad = parseFloat(getComputedStyle(view.contentDOM.querySelector(".cm-line") ?? view.contentDOM).paddingLeft) || 0
      const cw = view.defaultCharacterWidth
      const left = gutter + pad + (range.from - l.from) * cw, right = gutter + pad + (range.to - l.from) * cw
      const margin = 6 * cw
      const at = sidewaysOf(view).to ?? s.scrollLeft
      const shownFrom = at + gutter, shownTo = at + s.clientWidth
      let to = at
      if (right + margin > shownTo) to += right + margin - shownTo
      else if (left - margin < shownFrom) to -= shownFrom - (left - margin)
      else return
      glideLeft(view, Math.max(0, Math.min(to, s.scrollWidth - s.clientWidth)))
    },
    // A clip's duration handle is a scrub too: the code keeps its width while it's held (see holdWidth)
    releaseWidth() {
      releaseWidth(view)
    },
    // Renames a variable wherever the code uses it: where it's made and every reference, but not a keyword argument
    // that happens to share its name (circle=...) or an attribute (self.circle). One edit, so one undo puts it back.
    // Returns how many places changed.
    renameVariable(from, to) {
      const state = view.state
      const tree = ensureSyntaxTree(state, state.doc.length, 500)
      if (!tree) return 0
      const changes = []
      tree.iterate({
        enter: node => {
          if (node.name !== "VariableName" || state.sliceDoc(node.from, node.to) !== from) return
          const next = node.node.nextSibling
          if (node.node.parent?.name === "ArgList" && next?.name === "AssignOp") return // f(circle=...)
          changes.push({ from: node.from, to: node.to, insert: to })
        },
      })
      if (changes.length) view.dispatch({ changes, userEvent: "rename" })
      return changes.length
    },
    // The self.play(...) a line belongs to, if another animation can join it: a play in construct(), straight in it or
    // inside a loop or other block there (then an animation joined to it plays in every turn). Not one in a helper
    // function, where construct()'s names aren't there to use. { why } if it can't be joined.
    playAt(line) {
      const state = view.state, doc = state.doc
      if (!(line >= 1 && line <= doc.lines)) return { why: "it isn't in construct()" }
      const tree = ensureSyntaxTree(state, doc.length, 500)
      let body = null
      tree?.iterate({
        enter: node => {
          if (body) return false
          if (node.name !== "FunctionDefinition") return
          const name = node.node.getChild("VariableName")
          if (name && state.sliceDoc(name.from, name.to) === "construct") body = node.node.getChild("Body")
        },
      })
      if (!body) return { why: "there's no construct()" }
      const l = doc.line(line)
      const at = l.from + l.text.length - l.text.trimStart().length
      if (at < body.from || at > body.to) return { why: "that play is in a helper, not in construct()" }
      // The innermost statement the line starts, inside any loop or block; not one in a function defined in construct()
      let stmt = null, inLoop = false
      // (Nodes are new objects at every step up, so construct()'s body is known by where it is, not by identity)
      for (let n = tree.resolveInner(at, 1); n && !(n.from === body.from && n.to === body.to); n = n.parent) {
        if (!stmt && n.name === "ExpressionStatement") stmt = n
        if (n.name === "FunctionDefinition" || n.name === "LambdaExpression") return { why: "that play is in a helper, not in construct()" }
        if (stmt && (n.name === "ForStatement" || n.name === "WhileStatement")) inLoop = true
      }
      if (!stmt) return { why: "that line isn't a self.play(...)" }
      const call = stmt.firstChild
      const callee = call?.name === "CallExpression" ? call.firstChild : null
      if (!callee || state.sliceDoc(callee.from, callee.to).replace(/\s/g, "") !== "self.play") return { why: "that line isn't a self.play(...)" }
      const args = call.getChild("ArgList")
      // After the last animation (positional arguments come before run_time= and the like)
      let after = args.from + 1, any = false
      for (let c = args.firstChild; c; c = c.nextSibling) {
        if (["(", ")", ","].includes(c.name)) continue
        if (c.name === "VariableName" && c.nextSibling?.name === "AssignOp") break // the first keyword argument
        if (c.name === "AssignOp") continue
        after = c.to
        any = true
      }
      return { from: stmt.from, line: doc.lineAt(stmt.from).number, insertAt: after, any, inLoop }
    },
    // The animations in the self.play(...) on a line, each with its arguments and where they are in the code, so the
    // timeline's editor can change one argument without touching the rest: { anims, play } (play: the play's own
    // argument list, for its run_time), or null if the line isn't a play. An animation is
    //   { kind: "call", fn, target, args }                          Rotate(circle, angle=PI / 2)
    //   { kind: "animate", target, methods: [{ name, args }], animateArgs | animateEnd }   sq.animate(run_time=2).shift(UP)
    //   { kind: "other" }                                           anything else (a variable, a list)
    // (the animations inside a LaggedStart / AnimationGroup / Succession are listed each as its own, with group; and
    // groups: every group call in the play, a group before what's in it, as the scene's run reports them. A
    // LaggedStartMap(FadeIn, dots) is a group whose animations aren't written out: it's "other" in anims)
    // where args is { open, close, items: [{ name (null for a positional one), nameFrom, from, to, text }] }.
    animationsAt(line) {
      const state = view.state, doc = state.doc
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
      // A group (LaggedStart(Create(a), Create(b), lag_ratio=0.3)) stands for the animations in it, each its own,
      // with group: the group's call ({ from, to, fn, args }) it sits in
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
    },
    // How a thing is made, on the line it's made on (name = Text("Hi", font_size=56).to_edge(UP)): the call that makes
    // it, { fn, args } (args as animationsAt's), past any methods chained after it. Null if it isn't made by a call.
    madeAt(line, name) {
      const state = view.state, doc = state.doc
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
      // The methods chained after it (.move_to(UP), in order), each from its dot to its end; end: the whole value's
      const end = value?.to, methods = []
      while (value?.name === "CallExpression") {
        const head = value.firstChild, args = value.getChild("ArgList")
        if (head?.name === "VariableName" && args) return { fn: state.sliceDoc(head.from, head.to), args: argListOf(state, args), methods: methods.reverse(), end }
        if (head?.name === "MemberExpression" && args) {
          const prop = head.getChild("PropertyName")
          methods.push({ name: prop ? state.sliceDoc(prop.from, prop.to) : "", args: argListOf(state, args), from: head.firstChild.to, to: value.to })
        }
        value = head?.name === "MemberExpression" ? head.firstChild : null // .to_edge(UP) and the like: the call before it
      }
      return null
    },
    // Undo and redo from outside the code (the timeline's edits are edits to it): true if there was one to do
    undo() { return undo(view) },
    redo() { return redo(view) },
    // Makes changes ({ from, to, insert }, one or several) as one edit, which one undo takes back
    change(changes) {
      view.dispatch({ changes, userEvent: "input" })
    },
    // The first and last lines of the construct() statement a line is part of (a loop's whole block, say), or null for
    // a line outside construct() (in a helper it calls)
    statementLines(line) {
      const state = view.state, doc = state.doc
      if (!(line >= 1 && line <= doc.lines)) return null
      const tree = ensureSyntaxTree(state, doc.length, 500)
      let body = null
      tree?.iterate({
        enter: node => {
          if (body) return false
          if (node.name !== "FunctionDefinition") return
          const name = node.node.getChild("VariableName")
          if (name && state.sliceDoc(name.from, name.to) === "construct") body = node.node.getChild("Body")
        },
      })
      if (!body) return null
      const l = doc.line(line)
      const at = l.from + l.text.length - l.text.trimStart().length
      for (let c = body.firstChild; c; c = c.nextSibling) {
        if (c.name === ":" || c.from > at || c.to < at) continue
        let end = c.to
        while (end > c.from && /\s/.test(state.sliceDoc(end - 1, end))) end--
        return [doc.lineAt(c.from).number, doc.lineAt(end).number]
      }
      return null
    },
    // Adds an animation to a self.play(...) (playAt says if it can). Returns where its text went.
    joinPlay(line, anim) {
      const plan = this.planJoin(line, anim)
      if (!plan) return null
      view.dispatch({ changes: { from: plan.from, insert: plan.insert }, userEvent: "input" })
      const from = plan.from + plan.insert.length - anim.length
      return { from, to: from + anim.length, line: view.state.doc.lineAt(from).number }
    },
    // The change joinPlay would make, without making it: { from, insert, line }
    planJoin(line, anim) {
      const play = this.playAt(line)
      if (play.insertAt == null) return null
      return { from: play.insertAt, insert: play.any ? `, ${anim}` : anim, line: view.state.doc.lineAt(play.insertAt).number }
    },
    // Shows a planned change as ghost text (null takes it away), and brings it into view. A plan with a `to` replaces
    // from..to instead of inserting
    showPreview(plan) {
      const effects = [setPreview.of(plan)]
      if (plan) effects.push(EditorView.scrollIntoView(plan.from, { y: "nearest", yMargin: 48 }))
      view.dispatch({ effects })
    },
    // The code as it would be with a planned change made
    codeWith(plan) {
      const code = view.state.doc.toString()
      return code.slice(0, plan.from) + plan.insert + code.slice(plan.to ?? plan.from)
    },
    // The text of a line, from the editor's own copy, and its start in the document
    lineStart(line) {
      return view.state.doc.line(line).from
    },
    // Puts the cursor (or a selection) somewhere and glides the code to it, as clicking a clip does
    select(from, to = from) {
      const line = view.state.doc.lineAt(from).number
      this.placeCursor(line)
      view.dispatch({ selection: { anchor: from, head: to } })
    },
    // Puts a new statement in construct(), just after (or before) the statement that holds a line: the whole
    // statement, so one written over several lines isn't split. With no such line, at the end of construct(). Returns
    // the new line's number, or null if there's no construct() to put it in.
    insertStatement(text, line, where = "after") {
      const plan = this.planStatement(text, line, where)
      if (!plan) return null
      view.dispatch({ changes: { from: plan.from, insert: plan.insert }, userEvent: "input" })
      return plan.line
    },
    // The change insertStatement would make, without making it: { from, insert, line (the new line's number) }
    planStatement(text, line, where = "after") {
      const state = view.state, doc = state.doc
      const tree = ensureSyntaxTree(state, doc.length, 500)
      let body = null
      tree?.iterate({
        enter: node => {
          if (body) return false
          if (node.name !== "FunctionDefinition") return
          const name = node.node.getChild("VariableName")
          if (name && state.sliceDoc(name.from, name.to) === "construct") body = node.node.getChild("Body")
        },
      })
      if (!body) return null
      let stmt = null
      if (line === -1) {
        // The top of construct(): before its first statement
        for (let c = body.firstChild; c; c = c.nextSibling) if (c.name !== ":" && c.name !== "Comment") { stmt = c; where = "before"; break }
      } else if (line >= 1 && line <= doc.lines) {
        const l = doc.line(line)
        const at = l.from + l.text.length - l.text.trimStart().length
        for (let c = body.firstChild; c; c = c.nextSibling) {
          if (c.name === ":" || c.from > at || c.to < at) continue
          stmt = c
          break
        }
      }
      if (!stmt) {
        // The end of construct(): after its last statement
        for (let c = body.lastChild; c; c = c.prevSibling) if (c.name !== ":" && c.name !== "Comment") { stmt = c; where = "after"; break }
        if (!stmt) return null
      }
      const first = doc.lineAt(stmt.from)
      const indent = first.text.match(/^[ \t]*/)[0]
      let end = stmt.to // a block (for, with) ends past its newline: its last line is the last with code on it
      while (end > stmt.from && /\s/.test(state.sliceDoc(end - 1, end))) end--
      const last = doc.lineAt(end)
      const at = where === "before" ? first.from : last.to
      const insert = where === "before" ? indent + text + "\n" : "\n" + indent + text
      const newLine = where === "before" ? first.number : last.number + 1
      return { from: at, insert, line: newLine }
    },
    // Whether the code already uses a name: a variable, a function or class, or something it uses from manim
    usesName(name) {
      const state = view.state
      const tree = ensureSyntaxTree(state, state.doc.length, 500)
      let used = false
      tree?.iterate({
        enter: node => {
          if (used) return false
          if (node.name === "VariableName" && state.sliceDoc(node.from, node.to) === name) used = true
        },
      })
      return used
    },
    lineText(line) {
      return view.state.doc.line(Math.min(line, view.state.doc.lines)).text
    },
    // Rewrites the duration of the play()/wait() call on a line. Returns false if it can't.
    setRunTime(line, seconds) {
      if (line < 1 || line > view.state.doc.lines) return false
      const l = view.state.doc.line(line)
      const value = Number.isInteger(seconds) ? String(seconds) : seconds.toFixed(1)
      let text = l.text
      if (/run_time\s*=\s*[\d.]+/.test(text)) text = text.replace(/(run_time\s*=\s*)[\d.]+/, `$1${value}`)
      else if (/\.wait\(\s*\)/.test(text)) text = text.replace(/\.wait\(\s*\)/, `.wait(${value})`)
      else if (/\.wait\(\s*[\d.]+/.test(text)) text = text.replace(/(\.wait\(\s*)[\d.]+/, `$1${value}`)
      else if (/\.play\(.*\)\s*$/.test(text)) text = text.replace(/\)\s*$/, `, run_time=${value})`)
      else return false
      if (text === l.text) return true
      holdWidth(view)
      // Only the characters that differ, so a cursor on the line keeps its place
      let head = 0, tail = 0
      while (head < text.length && head < l.text.length && text[head] === l.text[head]) head++
      while (tail < text.length - head && tail < l.text.length - head && text.at(-1 - tail) === l.text.at(-1 - tail)) tail++
      view.dispatch({ changes: { from: l.from + head, to: l.to - tail, insert: text.slice(head, text.length - tail) } })
      return true
    },
    // Adds lines to the end of construct() (the last one in the file, which is the scene that renders), indented to
    // match, and selects them. They go before a closing self.wait(), so the scene still ends on its pause. Returns the
    // first new line's number, or null if there's no construct() to add to.
    // To `scene`'s construct (the class the video is of, when a file has more than one), else the file's last one
    addToConstruct(lines, scene = null) {
      const doc = view.state.doc
      const indentOf = text => text.match(/^[ \t]*/)[0].length
      let def = 0, inScene = false, found = 0
      for (let i = 1; i <= doc.lines; i++) {
        const text = doc.line(i).text, cls = /^class\s+(\w+)/.exec(text)
        if (cls) inScene = cls[1] === scene
        if (/^[ \t]*def construct\s*\(/.test(text)) { def = i; if (inScene && !found) found = i }
      }
      if (found) def = found
      if (!def) return null
      const indent = indentOf(doc.line(def).text) + 4
      let last = def
      for (let i = def + 1; i <= doc.lines; i++) {
        const text = doc.line(i).text
        if (!text.trim()) continue
        if (indentOf(text) < indent) break
        last = i
      }
      const end = doc.line(last)
      const before = last > def && indentOf(end.text) === indent && /^\s*self\.wait\(\s*\)\s*$/.test(end.text)
      const text = lines.map(line => " ".repeat(indent) + line).join("\n")
      const from = before ? end.from : end.to
      // A blank line between it and what's above, unless that's already a blank line or the def itself
      const gap = !before && last > def ? "\n" : ""
      const start = before ? from : from + 1 + gap.length
      view.dispatch({
        changes: { from, insert: before ? text + "\n" : gap + "\n" + text },
        selection: { anchor: start + indent, head: start + text.length },
        effects: EditorView.scrollIntoView(start, { y: "center" }),
        userEvent: "input",
      })
      return before ? last : last + 1 + gap.length
    },
    // Folds the scene's named parts, all but the ones named in `open`: how a scene from the story arrives, folded as
    // you left it there.
    foldParts(open = []) {
      const effects = partRanges(view.state).filter(r => !open.includes(r.name)).map(({ from, to }) => foldEffect.of({ from, to }))
      if (effects.length) view.dispatch({ effects })
    },
    // Another file (a scene opened, a new one): a fresh state, so its undo history starts here. As one edit, a Cmd+Z
    // right after opening a scene put the last scene's code back in this one, and saved it over this one
    setDoc(text) {
      stopFoldAnim()
      fold = null // went with the old state
      view.setState(EditorState.create({ doc: text, extensions }))
      marks = { playing: null, hover: null, error: null, value: null } // the marks went with the old state
      hooks.onChange(text)
      hooks.onCursorLine(1)
    },
    setLocked(on) {
      locked = on
      view.contentDOM.setAttribute("aria-readonly", String(on))
    },
    destroy() {
      view.destroy()
    },
  }
}
