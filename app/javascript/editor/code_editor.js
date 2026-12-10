import { basicSetup, EditorView } from "codemirror"
import { python } from "@codemirror/lang-python"
import { codeFolding, ensureSyntaxTree, foldEffect, foldService, HighlightStyle, indentUnit, syntaxHighlighting } from "@codemirror/language"
import { tags as t } from "@lezer/highlight"
import { Annotation, EditorState, StateEffect, StateField } from "@codemirror/state"
import { Decoration, keymap, ViewPlugin } from "@codemirror/view"
import { PART, partsOf } from "editor/parts"
import { indentWithTab } from "@codemirror/commands"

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

// How long scrollTo takes to glide the code to a line and back
const GLIDE_MS = 200

// A whole new file (setDoc): the only change a locked editor takes
const wholeFile = Annotation.define()

export function createEditor(parent, doc, hooks) {
  // A shipped video's code stays as it shipped: no typing, no scrubbing a number, no dragging a clip
  let locked = false
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc,
      extensions: [
        basicSetup,
        keymap.of([indentWithTab]),
        python(),
        // Python's four spaces. CodeMirror's default unit is two, so a new line under a def or a for came out short.
        indentUnit.of("    "),
        EditorState.tabSize.of(4),
        theme,
        syntaxHighlighting(highlight),
        marksField,
        partFolding,
        EditorState.transactionFilter.of(tr => (locked && tr.docChanged && !tr.annotation(wholeFile) ? [] : tr)),
        numberScrubber(hooks.onScrub, () => locked),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) hooks.onChange(u.state.doc.toString())
          if (u.selectionSet || u.docChanged) {
            hooks.onCursorLine(u.state.doc.lineAt(u.state.selection.main.head).number)
          }
        }),
      ],
    }),
  })

  let marks = { playing: null, hover: null, error: null, value: null }
  let glide = null // a scrollTo in progress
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
      const range = line ? this.durationAt(line) : null
      const value = range && { ...range }
      if (JSON.stringify(value) !== JSON.stringify(marks.value)) {
        marks = { ...marks, value }
        view.dispatch({ effects: setMarks.of(marks) })
      }
      if (!range) return
      const s = view.scrollDOM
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
    addToConstruct(lines) {
      const doc = view.state.doc
      const indentOf = text => text.match(/^[ \t]*/)[0].length
      let def = 0
      for (let i = 1; i <= doc.lines; i++) if (/^[ \t]*def construct\s*\(/.test(doc.line(i).text)) def = i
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
      const start = before ? from : from + 1
      view.dispatch({
        changes: { from, insert: before ? text + "\n" : "\n" + text },
        selection: { anchor: start + indent, head: start + text.length },
        effects: EditorView.scrollIntoView(start, { y: "center" }),
        userEvent: "input",
      })
      return before ? last : last + 1
    },
    // Folds the scene's named parts, all but the ones named in `open`: how a scene from the story arrives, folded as
    // you left it there.
    foldParts(open = []) {
      const effects = partRanges(view.state).filter(r => !open.includes(r.name)).map(({ from, to }) => foldEffect.of({ from, to }))
      if (effects.length) view.dispatch({ effects })
    },
    setDoc(text) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, annotations: wholeFile.of(true) })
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
