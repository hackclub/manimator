import { basicSetup, EditorView } from "codemirror"
import { localCompletionSource, pythonLanguage } from "@codemirror/lang-python"
import { completeFromList } from "@codemirror/autocomplete"
import { codeFolding, ensureSyntaxTree, LanguageSupport, syntaxTree, foldEffect, foldService, HighlightStyle, indentUnit, syntaxHighlighting } from "@codemirror/language"
import { tags as t } from "@lezer/highlight"
import { EditorState, Prec, RangeSet, StateEffect, StateField } from "@codemirror/state"
import { BlockType, Decoration, GutterMarker, gutterLineClass, gutterWidgetClass, keymap, ViewPlugin, WidgetType } from "@codemirror/view"
import { PART, partsOf } from "editor/parts"
import { detent, historyStep, play as sound } from "editor/sounds"
import { indentWithTab, invertedEffects, isolateHistory, redo, redoDepth, undo, undoDepth } from "@codemirror/commands"

// The landing page's look: raised panel, Computer Modern Typewriter, 3Blue1Brown colors.
const theme = EditorView.theme({
  "&": { height: "100%", color: "var(--ink)", backgroundColor: "var(--bg-raised)" },
  ".cm-scroller": { fontFamily: "var(--mono)", fontSize: "15px", lineHeight: "1.55" },
  ".cm-content": { caretColor: "var(--yellow)", padding: "14px 0" },
  // (folded, little code may be left below a line: room for nearly a screen under the last, so a line near the end
  // can still be followed up near the top (bringNear), and a strip at the very end can come three lines up off the
  // bottom; --view-h: the scroller's height, kept by createEditor)
  "&.cm-folds-on .cm-content": { paddingBottom: "max(calc(14px + 4.65em), calc(var(--view-h, 0px) - 3.1em))" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--yellow)", borderLeftWidth: "2px" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": { backgroundColor: "rgba(88, 196, 221, .22)" },
  // A shade darker than the code: the line numbers a column of their own
  ".cm-gutters": { backgroundColor: "color-mix(in srgb, var(--bg-raised) 72%, #000)", color: "var(--ink-faint)", border: "none", paddingLeft: "0" },
  ".cm-gutter:first-child .cm-gutterElement": { paddingLeft: "6px" }, // (on the elements, so a strip's runs to the edge)
  ".cm-activeLine": { backgroundColor: "rgba(255, 255, 255, .025)" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--ink)" },
  // A pip just right of the number of each line with something in the timeline (timelineLinesField): room is kept for
  // it on every line, so the numbers don't shift as pips come and go. Brighter on the cursor's line.
  ".cm-lineNumbers .cm-gutterElement": { position: "relative", paddingRight: "13px" },
  ".cm-lineNumbers .cm-gutterElement.cm-tl-line::after": {
    content: '""', position: "absolute", right: "4px", top: "calc(0.775em - 2.5px)", width: "5px", height: "5px",
    borderRadius: "50%", backgroundColor: "color-mix(in srgb, var(--blue) 55%, transparent)", transition: "background-color .15s",
  },
  ".cm-lineNumbers .cm-activeLineGutter.cm-tl-line::after": { backgroundColor: "var(--blue)" },
  // Coloured as what it's for in the timeline is (its clip's colour; a wait's grey; where a row's thing is made, white).
  // Pointed at: bigger, full colour, a ring, a pointer (it picks that thing in the timeline: hooks.onPipClick).
  ".cm-lineNumbers .cm-gutterElement.cm-tl-line--blue::after": { backgroundColor: "color-mix(in srgb, var(--blue) 60%, transparent)" },
  ".cm-lineNumbers .cm-gutterElement.cm-tl-line--teal::after": { backgroundColor: "color-mix(in srgb, var(--teal) 60%, transparent)" },
  ".cm-lineNumbers .cm-gutterElement.cm-tl-line--purple::after": { backgroundColor: "color-mix(in srgb, var(--purple) 60%, transparent)" },
  ".cm-lineNumbers .cm-gutterElement.cm-tl-line--yellow::after": { backgroundColor: "color-mix(in srgb, var(--yellow) 60%, transparent)" },
  ".cm-lineNumbers .cm-gutterElement.cm-tl-line--muted::after": { backgroundColor: "color-mix(in srgb, var(--ink-muted) 60%, transparent)" },
  ".cm-lineNumbers .cm-gutterElement.cm-tl-line--ink::after": { backgroundColor: "color-mix(in srgb, var(--ink) 55%, transparent)" },
  ".cm-lineNumbers .cm-activeLineGutter.cm-tl-line--blue::after, .cm-lineNumbers .cm-gutterElement.cm-tl-line--blue.cm-tl-line--hot::after": { backgroundColor: "var(--blue)" },
  ".cm-lineNumbers .cm-activeLineGutter.cm-tl-line--teal::after, .cm-lineNumbers .cm-gutterElement.cm-tl-line--teal.cm-tl-line--hot::after": { backgroundColor: "var(--teal)" },
  ".cm-lineNumbers .cm-activeLineGutter.cm-tl-line--purple::after, .cm-lineNumbers .cm-gutterElement.cm-tl-line--purple.cm-tl-line--hot::after": { backgroundColor: "var(--purple)" },
  ".cm-lineNumbers .cm-activeLineGutter.cm-tl-line--yellow::after, .cm-lineNumbers .cm-gutterElement.cm-tl-line--yellow.cm-tl-line--hot::after": { backgroundColor: "var(--yellow)" },
  ".cm-lineNumbers .cm-activeLineGutter.cm-tl-line--muted::after, .cm-lineNumbers .cm-gutterElement.cm-tl-line--muted.cm-tl-line--hot::after": { backgroundColor: "var(--ink-muted)" },
  ".cm-lineNumbers .cm-activeLineGutter.cm-tl-line--ink::after, .cm-lineNumbers .cm-gutterElement.cm-tl-line--ink.cm-tl-line--hot::after": { backgroundColor: "var(--ink)" },
  ".cm-lineNumbers .cm-gutterElement.cm-tl-line::after ": { transition: "background-color .15s, transform .15s, box-shadow .15s" },
  ".cm-lineNumbers .cm-gutterElement.cm-tl-line--hot": { cursor: "pointer" },
  ".cm-lineNumbers .cm-gutterElement.cm-tl-line--hot::after": { transform: "scale(1.6)", boxShadow: "0 0 0 2px rgba(255, 255, 255, .12)" },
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

// What's left to see of an argument just taken out of the code (erase): not in the code any more, only shown where
// it was, struck through, a character shorter each moment
class EraseWidget extends WidgetType {
  constructor(text) { super(); this.text = text }
  eq(other) { return other.text === this.text }
  toDOM() {
    const span = document.createElement("span")
    span.className = "cm-value-erase"
    span.textContent = this.text
    span.setAttribute("aria-hidden", "true")
    return span
  }
  ignoreEvent() { return true }
}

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
      add(e.value.picked, "cm-line-picked")
      add(e.value.hover, "cm-line-hover")
      const v = e.value.value // a number being changed from outside the code (a clip's duration handle)
      if (v && v.to <= tr.state.doc.length && v.from < v.to) ranges.push(Decoration.mark({ class: "cm-value-scrub" }).range(v.from, v.to))
      const x = e.value.erase // an argument just taken out, what's left of it to see (erase)
      if (x && x.text && x.pos >= 0 && x.pos <= tr.state.doc.length) ranges.push(Decoration.widget({ widget: new EraseWidget(x.text), side: 1 }).range(x.pos))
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
// A strip, one bar across the line numbers and the code (app.css .cm-peek-gap): its count at the left, where the
// numbers are ("Reveal" slid in before it when the pointer rests on a row's, createEditor), its ⋯ at the right.
// Fading in only when it's just been folded, not each time scrolling draws it again (stripsBornAt)
let stripsBornAt = 0
const linesWord = n => `${n} ${n === 1 ? "line" : "lines"}`
function stripDOM(cls, words, reveal = false) {
  const e = document.createElement("div")
  e.className = `cm-peek-gap ${cls}`.trim()
  if (performance.now() - stripsBornAt < 300) e.classList.add("cm-peek-gap--in")
  const label = document.createElement("span")
  label.className = "cm-peek-gap__label"
  if (reveal) {
    const verb = document.createElement("span")
    verb.className = "cm-peek-gap__verb"
    verb.textContent = "Reveal "
    label.append(verb)
  }
  const count = document.createElement("span")
  count.className = "cm-peek-gap__count"
  count.textContent = words
  label.append(count)
  const dots = document.createElement("span")
  dots.className = "cm-peek-gap__dots"
  dots.textContent = "⋯"
  e.append(label, dots)
  return e
}
class FoldGapWidget extends WidgetType {
  constructor(count) { super(); this.count = count }
  eq(o) { return o.count === this.count }
  toDOM() {
    const e = stripDOM("", linesWord(this.count))
    e.setAttribute("aria-label", `${this.count} lines folded away for now`)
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
// The lines left either side of a peek's strip (fade: [first folded, last folded, how many above, below]), fading towards
// it, as the strips folding the code to the timeline did (app.css .cm-row-fade): the nearest most
const FADES = { down: ["cm-row-fade cm-row-fade--down1", "cm-row-fade cm-row-fade--down2"], up: ["cm-row-fade cm-row-fade--up1", "cm-row-fade cm-row-fade--up2"] }
const FADE_GUTTER = new Map()
function fadeAround(doc, fade, deco, gutter) {
  if (!fade) return
  const [a, b, above, below] = fade
  const put = (n, cls) => {
    if (n < 1 || n > doc.lines) return
    const from = doc.line(n).from
    if (!FADE_GUTTER.has(cls)) FADE_GUTTER.set(cls, new GutterClass(cls))
    deco.push(Decoration.line({ class: cls }).range(from))
    gutter.push(FADE_GUTTER.get(cls).range(from))
  }
  for (let k = 0; k < above; k++) put(a - 1 - k, FADES.down[k])
  for (let k = 0; k < below; k++) put(b + 1 + k, FADES.up[k])
}
function foldDecos(doc, v) {
  if (!v) return NO_FOLD
  if (v.mode === "gap") {
    const block = Decoration.replace({ widget: new FoldGapWidget(v.to - v.from + 1), block: true })
    const deco = [block.range(doc.line(v.from).from, doc.line(v.to).to)], gutter = []
    fadeAround(doc, v.fade, deco, gutter)
    return { deco: Decoration.set(deco, true), gutter: RangeSet.of(gutter, true) }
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
  if (v.mode === "shrink") fadeAround(doc, v.fade, deco, gutter) // (fading as the lines between go)
  return { deco: Decoration.set(deco, true), gutter: RangeSet.of(gutter, true) }
}
const foldField = StateField.define({
  create: () => NO_FOLD,
  update(value, tr) {
    if (tr.docChanged) value = NO_FOLD
    for (const e of tr.effects) if (e.is(setFold)) {
      if (e.value?.mode === "gap") stripsBornAt = performance.now()
      value = foldDecos(tr.state.doc, e.value)
    }
    return value
  },
  provide: f => [EditorView.decorations.from(f, v => v.deco), gutterLineClass.from(f, v => v.gutter)],
})

// The lines with something in the timeline (a play or wait, a clip, a row's thing made there): a pip by each one's
// number. Kept in place through edits until the next run says again.
const setTimelineLines = StateEffect.define()
const TL_LINE = new GutterClass("cm-tl-line")
const timelineLinesField = StateField.define({
  create: () => RangeSet.empty,
  update(value, tr) {
    value = value.map(tr.changes)
    for (const e of tr.effects) if (e.is(setTimelineLines)) value = e.value
    return value
  },
  provide: f => gutterLineClass.from(f),
})

// The timeline's rows folded to what's in view (its fold toggle on): the code's lines that are only about rows folded
// away fold too, each whole statement (a play over several lines, all of it), as "⋯ N lines" strips like a peek's.
// Statements side by side fold as one, the blank lines and comments between them with them. The cursor's statement
// never folds. Kept as the lines' places, moved along by edits, until the timeline says again.
const setRowFolds = StateEffect.define()
// h: a strip being opened (clicked: createEditor openStrip), as tall as it's got left, its words gone
class RowGapWidget extends WidgetType {
  constructor(count, h = null) { super(); this.count = count; this.h = h }
  eq(o) { return o.count === this.count && o.h === this.h }
  toDOM() { return this.dress(stripDOM("cm-row-gap", linesWord(this.count), true)) }
  // The same strip with another count (lines scrolled out of it) or opening: changed as it is, so it doesn't fade in
  // again and what's moving in it (the words going) carries on
  updateDOM(dom) {
    const count = dom.classList.contains("cm-row-gap") && dom.querySelector(".cm-peek-gap__count")
    if (!count) return false
    count.textContent = linesWord(this.count)
    this.dress(dom)
    return true
  }
  dress(e) {
    e.setAttribute("aria-label", `${linesWord(this.count)} about timeline rows folded away`)
    e.classList.toggle("cm-row-gap--leaving", this.h != null)
    e.style.height = this.h == null ? "" : `${this.h}px`
    e.style.opacity = this.h == null ? "" : String(Math.min(1, this.h / STRIP_H))
    return e
  }
  get estimatedHeight() { return this.h ?? STRIP_H }
  ignoreEvent() { return true } // (pressed: it opens, createEditor; not a place for the cursor)
}
// What's left of a strip while its last line comes out (rowFoldDraw): shrinking as the line grows, so the code
// around them moves smoothly instead of the whole strip going at once
const STRIP_H = 22 // (app.css .cm-peek-gap)
const stubHeight = p => STRIP_H * Math.max(0, 1 - p[1] / (p[3] ?? p[1]))
class RowStubWidget extends WidgetType {
  constructor(h, leaving = false) { super(); this.h = h; this.leaving = leaving }
  eq(o) { return o.h === this.h && o.leaving === this.leaving }
  toDOM() {
    const e = stripDOM("cm-row-stub", "1 line")
    e.classList.remove("cm-peek-gap--in")
    e.setAttribute("aria-hidden", "true")
    return this.size(e)
  }
  size(e) {
    e.style.height = `${this.h}px`
    e.style.opacity = String(Math.min(1, this.h / STRIP_H))
    e.classList.toggle("cm-row-gap--leaving", this.leaving) // (a strip opening: its words already gone)
    return e
  }
  updateDOM(dom) { if (!dom.classList.contains("cm-row-stub")) return false; this.size(dom); return true }
  get estimatedHeight() { return this.h }
  ignoreEvent() { return false }
}
// The strips' height in all (rows folded, lines scrolled out of them so far): what scrolling into one changes, the
// lines aside, for the code to be kept still across
function stripsHeight(spans, opened, partial) {
  let t = 0
  for (const [a, b] of spans) {
    let left = false
    for (let n = a; n <= b && !left; n++) left = !opened.has(n) && n !== partial?.[0]
    if (left) t += STRIP_H
    else if (partial && partial[0] >= a && partial[0] <= b) t += stubHeight(partial)
  }
  return t
}
// A strip's place in the line numbers' column: the strip carried on across it (app.css .cm-gap-gutter)
const GAP_GUTTER = new GutterClass("cm-gap-gutter")
const STUB_GUTTER = new GutterClass("cm-gap-gutter cm-gap-gutter--stub")
const gapGutter = gutterWidgetClass.of((view, widget) => (widget instanceof RowGapWidget || widget instanceof FoldGapWidget ? GAP_GUTTER : widget instanceof RowStubWidget ? STUB_GUTTER : null))
// Lines scrolled out of the strips (the wheel over the code: revealRows): opened, all of each, and partly, a line
// coming out ([line, height, "down" | "up"]: the strip below it, or above it)
const revealRows = StateEffect.define()
function openUp(spans, opened, partial) {
  if (!opened.size && !partial) return spans
  const out = []
  for (const [a, b] of spans) {
    let start = null
    for (let n = a; n <= b + 1; n++) {
      const shut = n <= b && !opened.has(n) && n !== partial?.[0]
      if (shut && start == null) start = n
      if (!shut && start != null) { out.push([start, n - 1]); start = null }
    }
  }
  out.own = spans.own
  return out
}
// The innermost function definition around a place in the code (a method of the scene), and what it is
// (tree: the one ensureSyntaxTree parsed whole, so a helper far down is in it)
function fnNodeAt(tree, at) {
  for (let n = tree.resolveInner(at, 1); n; n = n.parent) if (n.name === "FunctionDefinition") return n
  return null
}
function fnInfo(state, fn) {
  const doc = state.doc, name = fn.getChild("VariableName")
  let end = fn.to
  while (end > fn.from && /\s/.test(state.sliceDoc(end - 1, end))) end--
  return { name: name ? state.sliceDoc(name.from, name.to) : "", from: doc.lineAt(fn.from).number, to: doc.lineAt(end).number }
}
// The statement a line starts: its first and last line numbers
function statementLines(state, n) {
  const line = state.doc.line(n)
  const at = line.from + (line.text.length - line.text.trimStart().length)
  let node = syntaxTree(state).resolveInner(at, 1)
  while (node.parent && !["Body", "Script"].includes(node.parent.name)) node = node.parent
  if (!node.parent) return [n, n]
  return [state.doc.lineAt(node.from).number, state.doc.lineAt(Math.max(node.from, node.to - 1)).number]
}
// A run at the very top or bottom of the code, nothing but blank lines past it, isn't folded: a strip there would
// part nothing from nothing, so its lines just stay
function notAtEnds(doc, spans) {
  const blank = n => !doc.line(n).text.trim()
  const edge = ([a, b]) => {
    let top = true, bottom = true
    for (let n = 1; n < a && top; n++) top = blank(n)
    for (let n = b + 1; n <= doc.lines && bottom; n++) bottom = blank(n)
    return top || bottom
  }
  const out = spans.filter(s => !edge(s))
  out.own = spans.own
  return out
}
// keep: the other way about (the preview playing): every line folds but the statements given. The runs of lines
// folded, [first, last], in order.
function rowFoldSpans(state, starts, keep = false) {
  const doc = state.doc
  if (!starts.length && !keep) return []
  const cursor = doc.lineAt(state.selection.main.head).number
  let spans
  if (keep) {
    // Each statement kept, with two lines more above and below it for context (faded: fade). A gap of one line
    // stays open: its strip would be as tall as the line, hiding it and saving nothing.
    const kept = starts.map(p => statementLines(state, doc.lineAt(p).number)).sort((x, y) => x[0] - y[0])
    const own = new Set(kept.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i)))
    spans = []
    let next = 1
    for (const [a, b] of kept) { if (a - 3 > next) spans.push([next, a - 3]); next = Math.max(next, b + 3) }
    if (next < doc.lines) spans.push([next, doc.lines])
    spans.own = own // (rowFoldDraw: the context lines fade, these don't)
    return notAtEnds(doc, spans)
  } else {
    spans = starts.map(p => statementLines(state, doc.lineAt(p).number))
      .filter(([a, b]) => cursor < a || cursor > b)
      .sort((x, y) => x[0] - y[0])
  }
  const quiet = n => { const t = doc.line(n).text.trim(); return !t || t.startsWith("#") }
  const merged = []
  for (const [a, b] of spans) {
    const last = merged[merged.length - 1]
    let between = true
    if (last) for (let n = last[1] + 1; n < a && between; n++) between = quiet(n) && n !== cursor
    if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b)
    else if (last && between) last[1] = Math.max(last[1], b)
    else merged.push([a, b])
  }
  return notAtEnds(doc, merged)
}
// The folds drawn: a strip over each run. Mid-change (anim: { shrink, grow }, [line, height] each), the lines going
// shrink away where they are and the lines coming back grow in, as a peek's do (app.css), the strips over the rest.
const ROW_SHRINK = new GutterClass("cm-peek-shrink"), ROW_GROW = new GutterClass("cm-peek-grow")
// k lines folding into a strip that isn't there yet (or opening out of one that goes): each goes to (or comes from) a
// k-th of the strip's height, not nothing, so the strip taking their place (or leaving it) moves nothing. Gone to
// nothing, the strip then came in whole in one frame, the code past it jumping its height. (A class, so the line
// numbers' column, which takes only classes, goes the same.)
const peekRest = new Map()
function peekOf(k) {
  if (!peekRest.has(k)) {
    const cls = `cm-peek-of-${k}`
    const sheet = document.head.appendChild(document.createElement("style"))
    sheet.textContent = `.app .${cls} { --peek-rest: ${(STRIP_H / k).toFixed(3)}px; }`
    peekRest.set(k, cls)
  }
  return peekRest.get(k)
}
const peekGutter = new Map()
function rowFoldDraw(doc, spans, anim = null, partial = null, stub = 0, opening = null) {
  const moving = new Map()
  for (const [n, h] of anim?.shrink ?? []) moving.set(n, ["cm-peek-shrink", h])
  for (const [n, h] of anim?.grow ?? []) moving.set(n, ["cm-peek-grow", h])
  // (which go to or from a share of a strip: a strip all of whose lines are folding; a run of lines opening, no strip
  // left beside it)
  const share = new Map()
  if (moving.size) {
    const shut = n => spans.some(([a, b]) => n >= a && n <= b)
    for (const [a, b] of spans) {
      let all = true
      for (let n = a; n <= b && all; n++) all = moving.get(n)?.[0] === "cm-peek-shrink"
      if (all) for (let n = a; n <= b; n++) share.set(n, b - a + 1)
    }
    const grows = [...moving].filter(([, [c]]) => c === "cm-peek-grow").map(([n]) => n).sort((x, y) => x - y)
    for (let i = 0; i < grows.length;) {
      let j = i
      while (j + 1 < grows.length && grows[j + 1] === grows[j] + 1) j++
      if (!shut(grows[i] - 1) && !shut(grows[j] + 1)) for (let k = i; k <= j; k++) share.set(grows[k], j - i + 1)
      i = j + 1
    }
  }
  const runs = []
  for (const [a, b] of spans) {
    let start = null
    for (let n = a; n <= b + 1; n++) {
      const still = n <= b && !moving.has(n)
      if (still && start == null) start = n
      if (!still && start != null) { runs.push([start, n - 1]); start = null }
    }
  }
  const inOpening = (a, b) => opening && a >= opening.from && b <= opening.to
  const deco = runs.map(([a, b]) => Decoration.replace({ widget: new RowGapWidget(b - a + 1, inOpening(a, b) ? opening.h : null), block: true }).range(doc.line(a).from, doc.line(b).to))
  const gutter = []
  // The context lines either side of what's kept, fading towards the strips (app.css .cm-row-fade)
  if (spans.own) {
    const shut = new Set(spans.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i)))
    const faded = new Map()
    const fade = (n, cls) => { if (n >= 1 && n <= doc.lines && !spans.own.has(n) && !shut.has(n) && !faded.has(n)) faded.set(n, cls) }
    for (const [a, b] of spans) { fade(a - 1, "cm-row-fade cm-row-fade--down1"); fade(b + 1, "cm-row-fade cm-row-fade--up1") }
    for (const [a, b] of spans) { fade(a - 2, "cm-row-fade cm-row-fade--down2"); fade(b + 2, "cm-row-fade cm-row-fade--up2") }
    for (const [n, cls] of faded) {
      if (moving.has(n)) continue
      const from = doc.line(n).from
      deco.push(Decoration.line({ class: cls }).range(from))
      gutter.push(new GutterClass(cls).range(from))
    }
  }
  // A line partly scrolled out of a strip: just as tall as it's come out so far, the rest of it still behind the strip
  if (partial && partial[0] <= doc.lines && !moving.has(partial[0])) {
    const [n, h, dir, full = h] = partial, from = doc.line(n).from, cls = `cm-row-reveal cm-row-reveal--${dir}`
    // (coming out upwards, its top's the part still in the strip: the line's own box scrolled to its bottom, showReveal)
    deco.push(Decoration.line({ class: cls, attributes: { style: `height: ${h}px` } }).range(from))
    gutter.push(new GutterClass(cls).range(from))
    // (the strip's last line: what's left of the strip, on the side it's coming out of)
    if (stub > 0.5) deco.push(Decoration.widget({ widget: new RowStubWidget(stub, !!inOpening(n, n)), block: true, side: dir === "down" ? 1 : -1 }).range(dir === "down" ? doc.line(n).to : from))
  }
  for (const [n, [cls, h]] of moving) {
    if (n < 1 || n > doc.lines) continue
    const from = doc.line(n).from, k = share.get(n)
    const full = k ? `${cls} ${peekOf(k)}` : cls
    deco.push(Decoration.line({ class: full, attributes: { style: `--peek-h: ${h}px` } }).range(from))
    if (k && !peekGutter.has(full)) peekGutter.set(full, new GutterClass(full))
    gutter.push((k ? peekGutter.get(full) : cls === "cm-peek-shrink" ? ROW_SHRINK : ROW_GROW).range(from))
  }
  return { deco: Decoration.set(deco, true), gutter: RangeSet.of(gutter, true) }
}
// spans: the runs folded, before any lines were scrolled out of them; shut: after (what's drawn as strips)
const rowFoldField = StateField.define({
  // (opening: a strip clicked open, { from, to, h, tag }: createEditor openStrip)
  create: () => ({ starts: [], keep: false, spans: [], shut: [], opened: new Set(), partial: null, opening: null, deco: Decoration.none, gutter: RangeSet.empty }),
  update(value, tr) {
    let { starts, keep, opened, partial, opening } = value
    let again = false, anim = null
    if (tr.docChanged) { starts = starts.map(p => tr.changes.mapPos(p)); opened = new Set(); partial = null; opening = null; again = true }
    for (const e of tr.effects) {
      if (e.is(setRowFolds)) {
        ({ starts, keep } = e.value)
        anim = e.value.anim ?? null
        if (!e.value.anim && !e.value.same) { opened = new Set(); partial = null; opening = null; stripsBornAt = performance.now() } // (new folds: what was scrolled out goes back)
        again = true
      }
      if (e.is(revealRows)) { ({ opened, partial } = e.value); opening = e.value.opening ?? null; again = true }
    }
    if (!keep && tr.selection && tr.startState.doc.lineAt(tr.startState.selection.main.head).number !== tr.state.doc.lineAt(tr.state.selection.main.head).number) again = true
    if (!again) return value
    const spans = rowFoldSpans(tr.state, starts, keep)
    if (partial && !spans.some(([a, b]) => partial[0] >= a && partial[0] <= b)) partial = null // (no longer folded)
    const shut = openUp(spans, opened, partial)
    // (the line coming out the last of its strip: what's left of the strip drawn beside it, shrinking)
    const home = partial && spans.find(([a, b]) => partial[0] >= a && partial[0] <= b)
    // (or, a strip being opened, what it's got left)
    const opens = opening && partial && partial[0] >= opening.from && partial[0] <= opening.to
    const stub = home && !shut.some(([a, b]) => a <= home[1] && b >= home[0]) ? (opens ? opening.h : stubHeight(partial)) : 0
    return { starts, keep, spans, shut, opened, partial, opening, ...rowFoldDraw(tr.state.doc, shut, tr.docChanged ? null : anim, partial, stub, opening) }
  },
  // (folded: room under the last line for three more, so a strip at the very end can still come three lines up off
  // the bottom before scrolling into it reveals lines, as one with code below it does)
  provide: f => [EditorView.decorations.from(f, v => v.deco), gutterLineClass.from(f, v => v.gutter),
    EditorView.editorAttributes.from(f, v => (v.spans.length ? { class: "cm-folds-on" } : {}))],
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
    const t = Math.min(1, Math.max(0, (now - t0) / GLIDE_MS))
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

// manim's colour names, as the shim has them (manim.py), in rainbow order then the greys: a colour name in the code
// scrubs along these (a shade's, _A to _E, along the colours that have that shade)
const COLOR_HEX = {
  RED: "#FC6255", ORANGE: "#FF862F", GOLD: "#F0AC5F", YELLOW: "#FFFF00", GREEN: "#83C167", TEAL: "#5CD0B3", BLUE: "#58C4DD",
  DARK_BLUE: "#236B8E", PURPLE: "#9A72AC", PINK: "#D147BD", LIGHT_PINK: "#DC75CD", MAROON: "#C55F73", LIGHT_BROWN: "#CD853F",
  DARK_BROWN: "#8B4513", WHITE: "#FFFFFF", LIGHT_GREY: "#BBBBBB", GREY: "#888888", DARK_GREY: "#444444", BLACK: "#000000",
}
const COLOR_RING = Object.keys(COLOR_HEX)
const SHADES = {
  RED: ["#F7A1A3", "#FF8080", "#FC6255", "#E65A4C", "#CF5044"], GOLD: ["#F7C797", "#F9B775", "#F0AC5F", "#E1A158", "#C78D46"],
  YELLOW: ["#FFF1B6", "#FFEA94", "#FFFF00", "#F4D345", "#E8C11C"], GREEN: ["#C9E2AE", "#A6CF8C", "#83C167", "#77B05D", "#699C52"],
  TEAL: ["#ACEAD7", "#76DDC0", "#5CD0B3", "#55C1A7", "#49A88F"], BLUE: ["#C7E9F1", "#9CDCEB", "#58C4DD", "#29ABCA", "#236B8E"],
  PURPLE: ["#CAA3E8", "#B189C6", "#9A72AC", "#715582", "#644172"], MAROON: ["#ECABC1", "#EC92AB", "#C55F73", "#A24D61", "#94424F"],
}
for (const [b, hexes] of Object.entries(SHADES)) hexes.forEach((h, i) => { COLOR_HEX[`${b}_${"ABCDE"[i]}`] = h })
// The colour name at a place: { from, to, text, ring (the names it scrubs along), index, gray (written GRAY) }
function colorAt(view, pos) {
  const line = view.state.doc.lineAt(pos)
  for (const m of line.text.matchAll(/(?<![\w.])[A-Z][A-Z_]*(?!\w)/g)) {
    const from = line.from + m.index, to = from + m[0].length
    if (pos < from || pos > to) continue
    const gray = m[0].includes("GRAY"), name = m[0].replace(/GRAY/g, "GREY")
    if (!COLOR_HEX[name]) return null
    const shade = name.match(/^([A-Z]+)_([A-E])$/)
    const ring = shade ? Object.keys(SHADES).map(b => `${b}_${shade[2]}`) : COLOR_RING
    const index = ring.indexOf(name)
    return index < 0 ? null : { from, to, text: m[0], color: true, ring, index, gray }
  }
  return null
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
      const num = numberAt(view, pos) ?? colorAt(view, pos)
      if (!num) return null
      const a = view.coordsAtPos(num.from, 1), b = view.coordsAtPos(num.to, -1)
      if (!a || !b || x < a.left - 2 || x > b.right + 2 || y < a.top - 2 || y > a.bottom + 2) return null
      return num.color ? { from: num.from, to: num.to, color: num } : { from: num.from, to: num.to }
    }

    // Right under the number, at least wide enough to grab
    place() {
      if (!this.num) return
      // A colour's handle shows the colour (app.css .cm-scrub--color)
      const c = this.num.color
      this.dom.classList.toggle("cm-scrub--color", !!c)
      if (c) this.dom.style.setProperty("--swatch", COLOR_HEX[c.ring[c.index]])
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

    // A colour name: dragged sideways, it steps along the colours (COLOR_RING, or a shade's), a step every 14px; a click
    // on a side steps once
    dragColor(e) {
      const view = this.view, c = this.num.color, x0 = e.clientX, from = this.num.from
      let to = this.num.to, moved = false, at = c.index
      const set = (i, tick = true) => {
        const k = ((i % c.ring.length) + c.ring.length) % c.ring.length
        const next = c.gray ? c.ring[k].replace(/GREY/g, "GRAY") : c.ring[k]
        at = k
        if (next === view.state.sliceDoc(from, to)) return
        holdWidth(view)
        view.dispatch({ changes: { from, to, insert: next } })
        to = from + next.length
        this.num = { from, to, color: { ...c, index: k } }
        this.place()
        if (tick) detent(k) // (a click's one step along the scale; a drag says nothing on the way: picked up, let go)
        onScrub()
      }
      const move = ev => {
        if (!moved && Math.abs(ev.clientX - x0) > 2) { moved = true; sound("whisper", s => s.grab()) } // (picked up)
        if (moved) set(c.index + Math.round((ev.clientX - x0) / 14), false)
      }
      const up = ev => {
        this.dom.removeEventListener("pointermove", move)
        this.dom.removeEventListener("pointerup", up)
        this.dom.removeEventListener("pointercancel", up)
        if (!moved && ev.type === "pointerup") {
          const r = this.dom.getBoundingClientRect()
          set(at + (ev.clientX < r.left + r.width / 2 ? -1 : 1))
        }
        if (moved && ev.type === "pointerup") sound("whisper", s => s.release())
        this.dragging = false
        releaseWidth(view)
        this.dom.classList.remove("cm-scrub--on")
        document.body.classList.remove("scrubbing")
        const over = document.elementFromPoint(ev.clientX, ev.clientY)
        if (!this.dom.contains(over) && !this.numberUnder(ev.clientX, ev.clientY)) this.hideSoon()
      }
      try { this.dom.setPointerCapture(e.pointerId) } catch { /* not a live pointer */ }
      this.dragging = true
      this.dom.classList.add("cm-scrub--on")
      document.body.classList.add("scrubbing")
      this.dom.addEventListener("pointermove", move)
      this.dom.addEventListener("pointerup", up)
      this.dom.addEventListener("pointercancel", up)
    }

    drag(e) {
      if (!this.num || isLocked() || e.button !== 0) return
      e.preventDefault()
      e.stopPropagation()
      const view = this.view
      if (this.num.color) return this.dragColor(e)
      const text = view.state.sliceDoc(this.num.from, this.num.to)
      const decimals = text.includes(".") ? text.split(".")[1].length : 0
      const step = decimals ? 10 ** -decimals : 1
      const px = decimals ? 3 : 6
      const start = parseFloat(text), x0 = e.clientX, from = this.num.from
      let to = this.num.to, moved = false
      const set = (value, tick = true) => {
        const next = value.toFixed(decimals)
        if (next === view.state.sliceDoc(from, to)) return
        holdWidth(view)
        view.dispatch({ changes: { from, to, insert: next } })
        to = from + next.length
        this.num = { from, to }
        this.place()
        if (tick) detent((value - start) / step) // (a click's one step; a drag says nothing on the way: picked up, let go)
        onScrub()
      }
      const move = ev => {
        if (!moved && Math.abs(ev.clientX - x0) > 2) { moved = true; sound("whisper", s => s.grab()) } // (picked up)
        if (moved) set(start + Math.round((ev.clientX - x0) / px) * step, false)
      }
      const up = ev => {
        this.dom.removeEventListener("pointermove", move)
        this.dom.removeEventListener("pointerup", up)
        this.dom.removeEventListener("pointercancel", up)
        if (!moved && ev.type === "pointerup") { // a click: one step, its way by the half clicked (still our own edit)
          const r = this.dom.getBoundingClientRect()
          set(start + (ev.clientX < r.left + r.width / 2 ? -step : step))
        }
        if (moved && ev.type === "pointerup") sound("whisper", s => s.release())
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
    // (a part, "# ── Name", or any other fold: a def's body, a play over several lines)
    preparePlaceholder: (state, range) => ({
      lines: state.doc.lineAt(range.to).number - state.doc.lineAt(range.from).number,
      part: PART.test(state.doc.lineAt(range.from).text),
    }),
    placeholderDOM: (view, onclick, { lines, part }) => {
      const el = document.createElement("span")
      el.className = "cm-foldPlaceholder"
      el.textContent = `${lines} lines`
      el.title = part ? "Open this part" : "Unfold these lines"
      el.setAttribute("aria-label", `${lines} lines folded away. ${part ? "Open this part" : "Unfold them"}`)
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

// Carries the timeline selection before/after an edit across CodeMirror's undo/redo history.
// Intentionally unmapped: each snapshot describes the document at that history point, and when
// edits coalesce ([newer, ..., older]), undo restores effs.at(-1).target while inverting stores
// { target: effs[0].opposite, opposite: effs.at(-1).target } for redo.
const historySelEffect = StateEffect.define()


export function createEditor(parent, doc, hooks) {
  const historyOpts = (opts = {}) => {
    const out = {}
    if (opts.historySel) out.effects = historySelEffect.of({ target: opts.historySel.before, opposite: opts.historySel.after })
    if (opts.isolate) out.annotations = isolateHistory.of("full")
    return out
  }
  // A shipped video's code stays as it shipped: no typing, no scrubbing a number, no dragging a clip
  let locked = false
  let timelineLines = { key: null, doc: null } // the pips last set, and on which text
  const pipMarkers = {} // their gutter classes, one for each colour
  let rowFolds = { key: null, doc: null } // the rows' folds last set, and on which text
  const rowAnim = { raf: 0, timer: 0, busy: false, next: null } // their change easing in (next: a change asked for meanwhile, made once it's done)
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
        timelineLinesField,
        rowFoldField,
        gapGutter,
        previewField,
        partFolding,
        wrapIndented,
        EditorState.transactionFilter.of(tr => (locked && tr.docChanged ? [] : tr)), // a new file (setDoc) is a new state, not a change
        invertedEffects.of(tr => {
          if (!tr.docChanged) return []
          const effs = tr.effects.filter(e => e.is(historySelEffect))
          if (tr.isUserEvent("undo") || tr.isUserEvent("redo")) {
            if (!effs.length) return []
            return [historySelEffect.of({ target: effs[0].value.opposite, opposite: effs.at(-1).value.target })]
          }
          if (effs.length) return effs
          const sel = hooks.getSelection?.() ?? { kind: "none" }
          return [historySelEffect.of({ target: sel, opposite: sel })]
        }),
        numberScrubber(hooks.onScrub, () => locked),
        EditorView.updateListener.of((u) => {
          // A line coming out of the strip above it: the bottom of it shown, its top still in the strip. Its own box,
          // cut short, scrolled to the end (straight after the DOM's drawn, so no frame shows its top instead). An
          // empty block above the text pushing it up did the same but took the wrapped line's hanging indent off its
          // first row, the line shifted sideways till it was all out.
          for (const el of u.view.contentDOM.querySelectorAll(".cm-line.cm-row-reveal--up")) {
            const to = el.scrollHeight - el.clientHeight
            if (Math.abs(el.scrollTop - to) > 0.5) el.scrollTop = to
          }
          // (what's seen of an argument taken out keeps its place as the code changes round it; marks: what any
          // later mark is drawn from, setMarks rebuilding them all)
          if (u.docChanged && erasing) {
            if (u.transactions.some(tr => tr.isUserEvent("undo") || tr.isUserEvent("redo"))) {
              // (undone: it's back in the code, so what was shown of it going is done with)
              clearTimeout(erasing.timer)
              erasing = null
              marks = { ...marks, erase: null }
              queueMicrotask(() => u.view.dispatch({ effects: setMarks.of(marks) }))
            } else {
              erasing.pos = u.changes.mapPos(erasing.pos, -1)
              if (marks.erase) marks = { ...marks, erase: { pos: erasing.pos, text: erasing.text } }
            }
          }
          if (u.docChanged) {
            const isHistory = u.transactions.some(tr => tr.isUserEvent("undo") || tr.isUserEvent("redo"))
            const histEffs = isHistory ? u.transactions.flatMap(tr => tr.effects.filter(e => e.is(historySelEffect))) : []
            const restoredSelection = isHistory ? (histEffs.length ? histEffs.at(-1).value.target : null) : undefined
            hooks.onChange(u.state.doc.toString(), u, restoredSelection) // (u: where each line went, for the timeline)
          }
          // Undo and redo (⌘Z, ⌘⇧Z, the timeline's keys): a plucked note, lower going back and higher going forward. The
          // Undo button on a "Took out…" note has its own three bells, and the same key keeps this one quiet then.
          const step = u.transactions.find(tr => tr.isUserEvent("undo") || tr.isUserEvent("redo"))
          if (step) {
            const back = step.isUserEvent("undo")
            // (back and forth through the history walks down and up the scale, a step each)
            const at = historyStep(back)
            sound("whisper", s => s.note(at, back ? -.2 : .2), { key: "history", gap: 70 })
          }
          if (u.docChanged || step) {
            hooks.onHistory?.({ canUndo: undoDepth(u.state) > 0, canRedo: redoDepth(u.state) > 0 })
          }
          if (u.selectionSet || u.docChanged) {
            hooks.onCursorLine(u.state.doc.lineAt(u.state.selection.main.head).number)
          }
        }),
  ]
  const view = new EditorView({ parent, state: EditorState.create({ doc, extensions }) })

  // Following what plays (bringNear) is one motion that keeps going while it plays, never stopping dead and starting
  // again. Between plays the code drifts slowly the way the next play's line is (ride.ahead), paced to get there as
  // that play starts, the line playing never going out of view. A line brought up near the top (followTo) springs
  // there from that drift, speeding up the way it's already going, aimed at where the line is each frame (so folds
  // changing on the way don't throw it off), and drifts on from there. Paused, it eases to a stop (coast). Your own
  // scroll, or a click, stops it.
  const ride = { raf: 0, n: null, seek: false, acc: 2600, vel: 0, pos: null, last: 0, ahead: null, deadline: 0, until: 0, coast: false }
  // (px from the view's edge the playing line drifts to at most; px a second; px a second, a second, at the least;
  // seconds a spring to a line takes, about, however far: the speed-up allowed grows with the way to go)
  const GLIDE_EDGE = 4, DRIFT_MAX = 24, RIDE_ACC = 2600, RIDE_S = 0.35
  const nearTop = n => (n == null || n < 1 || n > view.state.doc.lines ? 0 : lineTop(n)) - view.scrollDOM.getBoundingClientRect().top - view.defaultLineHeight * 1.5
  const driftWant = t => {
    // (kept in view: the play's own line, not the lines further up where what it plays on was made)
    const doc = view.state.doc, n = ride.from ?? ride.n, a = ride.ahead
    if (ride.coast || n == null || a == null || n > doc.lines || a > doc.lines) return 0
    const box = view.scrollDOM.getBoundingClientRect()
    const top = lineTop(n) - box.top, bottom = top + view.lineBlockAt(doc.line(n).from).height
    const dir = Math.sign(lineTop(a) - lineTop(n))
    const room = dir > 0 ? top - GLIDE_EDGE : dir < 0 ? box.height - GLIDE_EDGE - bottom : 0
    if (room <= 0) return 0
    // (as far as there's room in the time left; slowing, never stopping short, as the room runs out)
    return dir * Math.min(DRIFT_MAX, room / Math.max(0.4, (ride.deadline - t) / 1000), room * 3)
  }
  const glideStop = () => { cancelAnimationFrame(ride.raf); ride.raf = 0; ride.vel = 0; ride.seek = false; rowAnim.follow = null }
  const glideStep = t => {
    ride.raf = 0
    const sd = view.scrollDOM, dt = Math.min(0.05, Math.max(0, (t - ride.last) / 1000))
    ride.last = t
    // (its own place, to the fraction of a pixel, so a slow drift isn't rounded away; taken afresh if moved under it)
    if (ride.pos == null || Math.abs(sd.scrollTop - ride.pos) > 3) ride.pos = sd.scrollTop
    const vd = driftWant(t), max = sd.scrollHeight - sd.clientHeight
    if (ride.seek) {
      // (a spring to the line, its rest the drift: from the way it's going, critically damped)
      // (speeding up no faster than RIDE_ACC, so it builds out of the drift instead of lurching off; slowing as it must)
      const d = nearTop(ride.n), w = 12
      let acc = w * w * d + 2 * w * (vd - ride.vel)
      if (Math.sign(acc) === Math.sign(ride.vel) || Math.abs(ride.vel) < 1) acc = Math.sign(acc) * Math.min(Math.abs(acc), ride.acc)
      ride.vel += acc * dt
      const stuck = (d > 0 && ride.pos >= max) || (d < 0 && ride.pos <= 0)
      if (t > ride.until && !stuck) { ride.pos += d; ride.vel = vd }
      if ((Math.abs(d) < 3 && Math.abs(ride.vel - vd) < 30) || stuck || t > ride.until) { ride.seek = false; rowAnim.follow = null }
    } else {
      // (a spring let go of on its way, at speed (paused, or the line found in view): stopping soon, not flung on far
      // past it at the drift's gentle ease)
      const fast = Math.abs(ride.vel) > DRIFT_MAX * 4
      ride.vel += (vd - ride.vel) * Math.min(1, dt * (fast ? 14 : 3))
    }
    ride.pos = Math.max(0, Math.min(max, ride.pos + ride.vel * dt))
    sd.scrollTop = ride.pos
    if (!ride.seek && !vd && Math.abs(ride.vel) < 0.5) { glideStop(); return }
    ride.raf = requestAnimationFrame(glideStep)
  }
  const glideOn = () => { if (!ride.raf) { ride.last = performance.now(); ride.pos = null; ride.raf = requestAnimationFrame(glideStep) } }
  const followTo = n => {
    ride.n = n
    if (reduced()) { glideStop(); view.scrollDOM.scrollTop += nearTop(n); return }
    ride.seek = true
    // (speeding up enough to be there in about RIDE_S, near or far: half the way speeding up, half slowing)
    const way = Math.abs(nearTop(n))
    ride.acc = Math.max(RIDE_ACC, 4 * way / RIDE_S ** 2)
    // (time enough, with room to spare; past it, it finishes the way at once)
    ride.until = performance.now() + 1000
    rowAnim.follow = ride // (folds settling leave the code to it meanwhile: hold)
    glideOn()
  }
  const viewRO = new ResizeObserver(() => view.dom.style.setProperty("--view-h", `${view.scrollDOM.clientHeight}px`))
  viewRO.observe(view.scrollDOM)
  // (--gutter-w: how far a strip reaches left over the line numbers, to the code's edge: app.css .cm-peek-gap)
  const gutters = view.dom.querySelector(".cm-gutters")
  const gutterRO = gutters ? new ResizeObserver(() => {
    view.dom.style.setProperty("--gutter-w", `${Math.max(0, view.contentDOM.getBoundingClientRect().left - gutters.getBoundingClientRect().left)}px`)
  }) : null
  gutterRO?.observe(gutters)
  const stopFollow = glideStop
  view.scrollDOM.addEventListener("wheel", stopFollow, { passive: true })
  view.scrollDOM.addEventListener("pointerdown", stopFollow)
  // A pip by a line number: pointed at, it lights what it's for in the timeline (hooks.onPipHover, then onPipLeave);
  // pressed, it picks that (hooks.onPipClick), the cursor staying where it is. Its spot: the right of the number, where
  // the pip is drawn (the room kept for it).
  const pipAt = e => {
    const g = e.target?.closest?.(".cm-lineNumbers .cm-gutterElement.cm-tl-line")
    if (!g) return null
    const r = g.getBoundingClientRect()
    if (e.clientX < r.right - 15) return null
    const block = view.lineBlockAtHeight(r.top + Math.min(r.height / 2, 11) - view.documentTop)
    return { g, line: view.state.doc.lineAt(block.from).number }
  }
  let pipHot = null
  const pipOff = () => {
    if (!pipHot) return
    pipHot.g.classList.remove("cm-tl-line--hot")
    pipHot = null
    hooks.onPipLeave?.()
  }
  // (CodeMirror redraws its gutter as it likes, taking the class off or the element away: put back on the line's)
  const relight = () => {
    if (!pipHot || (pipHot.g.isConnected && pipHot.g.classList.contains("cm-tl-line--hot"))) return
    const doc = view.state.doc
    if (pipHot.line > doc.lines) return pipOff()
    const top = view.lineBlockAt(doc.line(pipHot.line).from).top + view.documentTop
    const g = [...view.dom.querySelectorAll(".cm-lineNumbers .cm-gutterElement.cm-tl-line")].find(x => Math.abs(x.getBoundingClientRect().top - top) < 2)
    if (!g) return pipOff()
    pipHot.g = g
    g.classList.add("cm-tl-line--hot")
  }
  const gutterMO = new MutationObserver(relight)
  gutterMO.observe(view.dom.querySelector(".cm-gutters") ?? view.dom, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] })
  view.dom.addEventListener("mousemove", e => {
    const p = pipAt(e)
    if (p && pipHot && p.line === pipHot.line) { if (p.g !== pipHot.g || !p.g.classList.contains("cm-tl-line--hot")) { pipHot.g = p.g; p.g.classList.add("cm-tl-line--hot") } return }
    pipOff()
    if (!p) return
    pipHot = p
    p.g.classList.add("cm-tl-line--hot")
    hooks.onPipHover?.(p.line)
  })
  view.dom.addEventListener("mouseleave", pipOff)
  view.dom.addEventListener("mousedown", e => {
    const p = e.button === 0 && pipAt(e)
    if (!p) return
    e.preventDefault()
    e.stopPropagation()
    hooks.onPipClick?.(p.line)
  }, true)
  // A plain click into the code (not a drag selecting, nor a strip, a pip or a modifier's): where it put the cursor,
  // for the timeline to pick that line's thing (editor_controller codeClicked)
  let press = null
  view.contentDOM.addEventListener("mousedown", e => {
    press = e.button === 0 && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && !e.target.closest?.(".cm-peek-gap") ? { x: e.clientX, y: e.clientY } : null
  })
  view.contentDOM.addEventListener("mouseup", e => {
    const p = press
    press = null
    if (!p || Math.hypot(e.clientX - p.x, e.clientY - p.y) > 4) return
    // (a frame on: CodeMirror's placed the cursor by then)
    requestAnimationFrame(() => {
      const sel = view.state.selection.main
      if (sel.empty) hooks.onCodeClick?.(view.state.doc.lineAt(sel.head).number, sel.head)
    })
  })
  // A row's strip, the pointer come to rest on it (not passing over, nor scrolling): "Reveal" slides in before its
  // count, and a press opens it (openStrip)
  const bar = { el: null, timer: 0, wheelAt: 0, x: 0, y: 0 }
  const barOff = () => {
    clearTimeout(bar.timer)
    bar.el?.classList.remove("cm-row-gap--hot")
    bar.el = null
  }
  const barAt = (x, y) => document.elementFromPoint(x, y)?.closest?.(".cm-row-gap:not(.cm-row-gap--leaving)")
  const barRest = g => {
    if (bar.el && bar.el !== g) barOff()
    if (!g || g.classList.contains("cm-row-gap--hot")) return
    bar.el = g
    clearTimeout(bar.timer)
    bar.timer = setTimeout(() => {
      if (bar.el === g && g.isConnected && barAt(bar.x, bar.y) === g) g.classList.add("cm-row-gap--hot")
    }, 140)
  }
  // (scrolling: off till it stops, then whatever's under the pointer, if it's still)
  const barCalm = e => {
    barOff()
    bar.x = e.clientX; bar.y = e.clientY
    clearTimeout(bar.calm)
    bar.calm = setTimeout(() => barRest(barAt(bar.x, bar.y)), 220)
  }
  view.dom.addEventListener("pointermove", e => {
    if (e.pointerType !== "mouse") return
    bar.x = e.clientX; bar.y = e.clientY
    const g = e.target.closest?.(".cm-row-gap:not(.cm-row-gap--leaving)")
    if (!g) return barOff()
    if (bar.el === g && g.classList.contains("cm-row-gap--hot")) return
    barRest(g)
  })
  view.dom.addEventListener("pointerleave", () => { clearTimeout(bar.calm); barOff() })
  view.dom.addEventListener("mousedown", e => {
    const g = e.button === 0 && e.target.closest?.(".cm-row-gap:not(.cm-row-gap--leaving)")
    if (!g) return
    e.preventDefault()
    e.stopPropagation()
    clearTimeout(bar.timer)
    bar.el = null
    g.classList.add("cm-row-gap--hot") // (a press before it came to rest: the words go from "Reveal …" all the same)
    openStrip(g)
  }, true)
  // The wheel over the code's open lines, with strips about: instead of scrolling past a strip, it brings the lines
  // folded in it out, one after another, as far as it's turned, the strip holding still and counting down, till it's
  // empty and the code either side of it meets. Down: the strip below the lines under the pointer; up: the one above.
  // Over a strip, or over the line numbers, it scrolls as ever. A big turn (a mouse wheel's notch) eases out over a
  // few frames; a trackpad's is followed as it goes.
  const wheel = { pending: 0, raf: 0, x: 0, y: 0 }
  // The lines scrolling has brought out of strips, in order, each with the way it came ({ line, dir }): scrolling back
  // the other way in the same block of code puts them back in, the last out first
  const run = { lines: [] }
  const allShut = () => view.state.field(rowFoldField).shut
  const lineUnder = (x, y) => {
    const pos = view.posAtCoords({ x, y }, false)
    return pos == null ? null : view.state.doc.lineAt(pos).number
  }
  const stripEl = ([a, b]) => {
    for (const g of view.dom.querySelectorAll(".cm-row-gap")) {
      try { const n = view.state.doc.lineAt(view.posAtDOM(g)).number; if (n >= a && n <= b) return g } catch { /* not drawn */ }
    }
    return null
  }
  const fullHeight = (n, guess) => {
    const el = view.contentDOM.querySelector(".cm-line.cm-row-reveal")
    if (!el) return guess
    try { if (view.state.doc.lineAt(view.posAtDOM(el)).number !== n) return guess } catch { return guess }
    // (its height cut short: what it would be, its padding with it)
    return Math.max(view.defaultLineHeight, el.scrollHeight)
  }
  const reveal = dy => {
    finishOpen() // (a strip opening: open at once, the scroll's from there)
    const doc = view.state.doc, shut = allShut(), sd = view.scrollDOM
    const n = lineUnder(wheel.x, wheel.y)
    if (n == null || shut.some(([a, b]) => n >= a && n <= b)) { sd.scrollTop += dy; return }
    const box = sd.getBoundingClientRect(), lh = view.defaultLineHeight
    const { spans, opened, partial } = view.state.field(rowFoldField)
    const down = dy > 0
    // (How much the strips' height changes going to these. A line coming out downwards pushes the code above it up as
    // far as it grows, which is the scroll, the strip shrinking under it drawing the code below up after it; one
    // coming out upwards the other way about, the scroll taking up the strip's shrinking so the code below keeps pace)
    const change = (o, p) => stripsHeight(spans, o, p) - stripsHeight(spans, opened, partial)
    // (The block of code the pointer's in: lines with no strip between them and it)
    // (a strip's last line part way out, what's left of the strip beside it still parts the code either side)
    const home = partial && spans.find(([a, b]) => partial[0] >= a && partial[0] <= b)
    const wall = home && !shut.some(([a, b]) => a <= home[1] && b >= home[0]) ? partial[0] + (partial[2] === "down" ? 0.5 : -0.5) : null
    const sameBlock = l => !shut.some(([a, b]) => b >= Math.min(l, n) && a <= Math.max(l, n)) && (wall == null || wall < Math.min(l, n) || wall > Math.max(l, n))
    // A line part way out in another block: out the rest of the way first (so it doesn't snap back in), the code
    // holding still, and taken back as this scroll's
    if (partial && !sameBlock(partial[0])) {
      const o = new Set(opened).add(partial[0]), d = change(o, null)
      view.dispatch({ effects: revealRows.of({ opened: o, partial: null }) })
      run.lines.push({ line: partial[0], dir: partial[2] })
      // (the code under the pointer held still: below the line, it moves by the line's growth and the strip's going)
      if (n > partial[0]) sd.scrollTop += (partial[3] ?? lh) - partial[1] + d
      return reveal(dy)
    }
    // Turned back with a line part way out (in this block): it goes back in first, the strip holding still
    if (partial && (partial[2] === "down") !== down && sameBlock(partial[0])) {
      const take = Math.min(Math.abs(dy), partial[1]), h = partial[1] - take
      const p = h > 0 ? [partial[0], h, partial[2], partial[3]] : null, d = change(opened, p)
      view.dispatch({ effects: revealRows.of({ opened, partial: p }) })
      sd.scrollTop += partial[2] === "down" ? -take : d
      const rest = Math.abs(dy) - take
      if (rest > 0) reveal(down ? rest : -rest)
      return
    }
    // Turned back: the lines brought out go back in, the last first, the strip holding still as they go (lines the
    // folds have since let go of, or opened afresh, aren't this scroll's to take back)
    run.lines = run.lines.filter(r => opened.has(r.line))
    // (and only one still on screen, or nearly: not one scrolled far away, which would eat the scroll unseen)
    const near = l => { const b = view.lineBlockAt(doc.line(l).from), t = sd.scrollTop; return b.bottom > t - lh * 2 && b.top < t + sd.clientHeight + lh * 2 }
    const k = run.lines.findLastIndex(r => (r.dir === "down") !== down && sameBlock(r.line) && near(r.line))
    if (k >= 0) {
      const { line: back, dir: was } = run.lines.splice(k, 1)[0], nextOpened = new Set(opened)
      nextOpened.delete(back)
      const full = Math.max(lh, view.lineBlockAt(doc.line(back).from).height)
      const take = Math.min(Math.abs(dy), full), h = full - take
      const p = h > 0 ? [back, h, was, full] : null, d = change(nextOpened, p)
      view.dispatch({ effects: revealRows.of({ opened: nextOpened, partial: p }) })
      sd.scrollTop += was === "down" ? -take : d
      const rest = Math.abs(dy) - take
      if (rest > 0) reveal(down ? rest : -rest)
      return
    }
    // The strips with the line coming out of one still counted in it
    const runs = openUp(spans, opened, null)
    // (the pointer on the line coming out, or on what's left of its strip: that strip still, not the next)
    const pr = partial && partial[0] === n && partial[2] === (down ? "down" : "up") && runs.find(([a, b]) => n >= a && n <= b)
    const at = pr ? (down ? pr[0] - 1 : pr[1] + 1) : n
    const strip = down ? runs.find(([a]) => a > at) : runs.findLast(([, b]) => b < at)
    const el = strip && stripEl(strip)
    // (its last line part way out: no strip drawn any more, but it's still coming out of it)
    const inPartial = strip && partial && partial[2] === (down ? "down" : "up") && partial[0] >= strip[0] && partial[0] <= strip[1]
    if (!el && !inPartial) { sd.scrollTop += dy; return }
    // Scrolled as ever till the strip, and three lines of the code past it, are in view (as far as it'll scroll),
    // the rest of the turn into it. A strip at the very end (or start) has no code past it: it comes to the bottom
    // (top) edge and stays there as its lines come out.
    const edge = down ? strip[1] >= doc.lines : strip[0] <= 1
    const r = el?.getBoundingClientRect()
    // (Three lines as they're drawn, a wrapped one as tall as it is: their far edge. Fewer before another strip:
    // that strip too, so the block past is all in view, to be scrolled over next instead)
    const far = () => {
      if (edge) return down ? r.bottom : r.top
      let m = down ? strip[1] : strip[0], k = 0, walled = false
      while (k < 3) {
        const next = m + (down ? 1 : -1)
        if (next < 1 || next > doc.lines) break
        if (runs.some(([a, b]) => next >= a && next <= b)) { walled = true; break }
        m = next; k++
      }
      if (!k) return down ? r.bottom : r.top
      const b = view.lineBlockAt(doc.line(m).from)
      return down ? b.bottom + view.documentTop + (walled ? STRIP_H : 0) : b.top + view.documentTop - (walled ? STRIP_H : 0)
    }
    const room = down ? sd.scrollHeight - sd.clientHeight - sd.scrollTop : sd.scrollTop
    const free = el ? Math.min(Math.max(0, room), Math.max(0, down ? far() - box.bottom : box.top - far())) : 0
    let left = Math.abs(dy)
    const plain = Math.min(left, free)
    if (plain) { sd.scrollTop += down ? plain : -plain; left -= plain }
    if (!left) return
    const dir = down ? "down" : "up"
    let line = down ? strip[0] : strip[1]
    const same = partial && partial[0] === line && partial[2] === dir
    let h = same ? partial[1] : 0
    // A line's whole height (wrapped, it's more than one): measured on the line part way out, else a line's
    let full = same ? fullHeight(line, partial[3] ?? lh) : lh
    const nextOpened = new Set(opened)
    let into = 0, rest = left
    while (rest > 0) {
      const take = Math.min(rest, full - h)
      h += take; rest -= take; into += take
      if (h < full) break
      nextOpened.add(line); run.lines.push({ line, dir }); h = 0; full = lh
      line += down ? 1 : -1
      if (line < strip[0] || line > strip[1]) break // all out: the strip's gone, the code either side met
    }
    const inStrip = line >= strip[0] && line <= strip[1]
    const p = inStrip && h > 0 ? [line, h, dir, full] : null, d = change(nextOpened, p)
    view.dispatch({ effects: revealRows.of({ opened: nextOpened, partial: p }) })
    // Down: the lines coming out push the strip down, so the code goes up as far (the strip holding still). Up: they
    // push the code under them down, which is the scroll. What's left once the strip's gone scrolls as ever.
    // (A strip at the very end short of the bottom edge rides down to it first, the lines coming out pushing it; at
    // the very start, below the top edge, it rides up to it)
    const gap = edge && r ? (down ? box.bottom - r.bottom : r.top - box.top) : 0
    if (down) sd.scrollTop += Math.max(0, into - Math.max(0, gap))
    else sd.scrollTop += d + (gap > 0 ? Math.min(into, gap) : 0)
    if (rest > 0) sd.scrollTop += down ? rest : -rest
  }
  // The line numbers drawn now, with the lines: the code's lines change height at once as they come out of a strip,
  // but the numbers' column goes by CodeMirror's heights, measured a frame later, so each frame it trailed them by
  // that frame's scroll and caught up the next (the numbers fluttering up and down). Measured straight away instead,
  // once this frame's scroll is done.
  const settleGutter = () => { if (typeof view.measure === "function") view.measure() }
  const drain = () => {
    wheel.raf = 0
    const p = wheel.pending
    const step = Math.abs(p) <= 24 ? p : p * 0.3
    wheel.pending -= step
    if (Math.abs(wheel.pending) < 0.5) wheel.pending = 0
    reveal(step)
    settleGutter()
    if (wheel.pending) wheel.raf = requestAnimationFrame(drain)
  }
  view.scrollDOM.addEventListener("wheel", e => {
    barCalm(e)
    finishOpen() // (a strip opening: open at once, the wheel's from there)
    const rf = view.state.field(rowFoldField)
    if ((!rf.shut.length && !rf.partial && !run.lines.length) || e.ctrlKey || e.target.closest?.(".cm-gutters") || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return
    const n = lineUnder(e.clientX, e.clientY)
    if (n == null || allShut().some(([a, b]) => n >= a && n <= b)) return // over a strip: as ever
    e.preventDefault()
    const dy = e.deltaY * (e.deltaMode === 1 ? view.defaultLineHeight : e.deltaMode === 2 ? view.scrollDOM.clientHeight : 1)
    if (Math.sign(dy) !== Math.sign(wheel.pending)) wheel.pending = 0
    wheel.pending += dy
    wheel.x = e.clientX; wheel.y = e.clientY
    if (!wheel.raf) wheel.raf = requestAnimationFrame(drain)
  }, { passive: false })

  let marks = { playing: null, hover: null, error: null, value: null, erase: null }
  let erasing = null // { pos, text, timer }: an argument just taken out, seen going a character at a time (erase)
  let glide = null // a scrollTo in progress
  // A peek's fold ({ anchor, target, from, to }: the line kept still, the line peeked at, the lines folded away), and
  // its animation ({ raf }) while one runs
  let fold = null, foldAnim = null
  const nowDoc = () => view.state.doc
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches || !!view.dom.closest(".app--loading") // (under the loading shroud: nothing seen moving)
  // A line's top on screen: where it's drawn, or where CodeMirror's heights put it if it isn't (yet)
  const lineTop = n => {
    const from = nowDoc().line(n).from
    return view.coordsAtPos(from, 1)?.top ?? view.documentTop + view.lineBlockAt(from).top
  }
  // A line's height as it'll be drawn, wrapped (folded away, it isn't drawn to be measured): set out unseen beside the
  // code, as wide as its lines. Opening as one line's height, a line that wraps to two or three then jumped to its
  // own once it was out, everything past it with it.
  const wrappedHeight = n => {
    const lh = view.defaultLineHeight, text = nowDoc().line(n).text
    if (!text.trim() || text.length * view.defaultCharacterWidth < view.contentDOM.clientWidth * 0.6) return lh
    const probe = document.createElement("div")
    probe.className = view.contentDOM.className
    probe.setAttribute("aria-hidden", "true")
    probe.style.cssText = `position: absolute; visibility: hidden; pointer-events: none; left: 0; top: 0; width: ${view.contentDOM.clientWidth}px; min-height: 0;`
    const line = probe.appendChild(document.createElement("div"))
    line.className = "cm-line"
    line.textContent = text
    view.scrollDOM.appendChild(probe)
    const h = line.getBoundingClientRect().height
    probe.remove()
    return h > 0 ? Math.max(lh, h) : lh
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
  // A row's strip pressed: all its lines come out over a moment, as if scrolled out of it very fast, the strip
  // shrinking away as they do and its words sliding off left. The code on one side holds still and they grow out
  // the other way: the side the cursor's on (the code in use), or else the playing line's, or else they grow into
  // the bigger part of the pane (a strip in its top half opens downwards). One at the very end opens upwards
  // only if there's code below to hold: never, so downwards.
  let opening = null
  const finishOpen = () => {
    const o = opening
    if (!o) return
    opening = null
    cancelAnimationFrame(o.raf)
    const f = view.state.field(rowFoldField)
    if (f.opening?.tag !== o.tag) return // (the folds changed under it: theirs now)
    const opened = new Set(f.opened)
    for (let k = o.a; k <= o.b; k++) opened.add(k)
    if (f.partial) opened.add(f.partial[0])
    view.dispatch({ effects: revealRows.of({ opened, partial: null }) })
    if (o.anchor) keepAt(o.anchor, o.y)
    settleGutter()
    if (o.anchor) keepAt(o.anchor, o.y)
  }
  const openStrip = g => {
    finishOpen()
    // (the wheel's last turn still easing out: done with, or it'd take the opening over half way)
    cancelAnimationFrame(wheel.raf)
    wheel.raf = 0
    wheel.pending = 0
    const doc = view.state.doc, f0 = view.state.field(rowFoldField)
    let n
    try { n = doc.lineAt(view.posAtDOM(g)).number } catch { return }
    const strip = f0.shut.find(([a, b]) => n >= a && n <= b)
    if (!strip) return
    // Opened: a harp running up, a little longer for more lines
    sound("whisper", s => s.reveal(Math.min(.6, .3 + (strip[1] - strip[0]) * .03)))
    const [a, b] = strip, sd = view.scrollDOM, box = sd.getBoundingClientRect(), r = g.getBoundingClientRect()
    const outside = l => l != null && l >= 1 && l <= doc.lines && (l < a || l > b) ? l : null
    const by = outside(view.hasFocus ? doc.lineAt(view.state.selection.main.head).number : null) ?? outside(marks.playing)
    let down = by != null ? by < a : (r.top + r.bottom) / 2 < box.top + box.height / 2
    if (b >= doc.lines) down = true
    const anchor = down ? (a > 1 ? a - 1 : null) : b + 1
    const y = anchor ? lineTop(anchor) : null
    const opened = new Set(f0.opened)
    if (f0.partial) opened.add(f0.partial[0]) // (a line part way out elsewhere: out the rest of the way first)
    const all = () => { for (let k = a; k <= b; k++) opened.add(k) }
    if (reduced()) {
      all()
      view.dispatch({ effects: revealRows.of({ opened, partial: null }) })
      if (anchor) keepAt(anchor, y)
      return
    }
    const lh = view.defaultLineHeight
    // How far they come out in the time: as far as the pane has room for on that side (the rest past its edge,
    // unseen, at once at the end); the time from that, a big strip a little longer
    const room = Math.max(lh, down ? box.bottom - r.top : r.bottom - box.top)
    const dist = Math.min((b - a + 1) * lh, room + lh)
    const ms = Math.min(520, Math.max(260, 200 + dist * 0.4))
    const order = Array.from({ length: b - a + 1 }, (_, i) => (down ? a + i : b - i))
    const hs = new Map()
    const o = opening = { a, b, anchor, y, tag: {}, raf: 0 }
    const t0 = performance.now()
    const frame = () => {
      if (opening !== o) return
      const f = view.state.field(rowFoldField)
      if (o.started && f.opening?.tag !== o.tag) { opening = null; return } // (the folds changed under it)
      const p = Math.min(1, (performance.now() - t0) / ms)
      const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2
      const want = dist * e
      if (p >= 1 || want >= room + lh) return finishOpen()
      const now = new Set(opened)
      let acc = 0, i = 0
      while (i < order.length && acc + (hs.get(order[i]) ?? lh) <= want) { acc += hs.get(order[i]) ?? lh; now.add(order[i]); i++ }
      const k = order[i], full = hs.get(k) ?? lh
      const partial = k != null && want - acc > 0.5 ? [k, want - acc, down ? "down" : "up", full] : null
      view.dispatch({ effects: revealRows.of({ opened: now, partial, opening: { from: a, to: b, h: STRIP_H * (1 - e), tag: o.tag } }) })
      if (partial && !hs.has(k)) hs.set(k, fullHeight(k, lh)) // (wrapped: taller than a line; known from now)
      o.started = true
      if (anchor) keepAt(anchor, y)
      settleGutter()
      if (anchor) keepAt(anchor, y)
      o.raf = requestAnimationFrame(frame)
    }
    frame()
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
    // Line numbers (1-based) with something in the timeline: a pip by each
    // (each a number, or [line, kind]: the colour its pip is, blue teal purple yellow muted or ink)
    setTimelineLines(lines) {
      const doc = view.state.doc
      const kinds = new Map()
      for (const x of lines) { const [n, k] = Array.isArray(x) ? x : [x, null]; if (n >= 1 && n <= doc.lines && !kinds.get(n)) kinds.set(n, k) }
      const at = [...kinds.keys()].sort((a, b) => a - b)
      const key = at.map(n => `${n}${kinds.get(n) ?? ""}`).join(",")
      if (key === timelineLines.key && doc === timelineLines.doc) return // (an edit since moves them: sent again)
      timelineLines = { key, doc }
      const marker = k => (k ? (pipMarkers[k] ??= new GutterClass(`cm-tl-line cm-tl-line--${k}`)) : TL_LINE)
      view.dispatch({ effects: setTimelineLines.of(RangeSet.of(at.map(n => marker(kinds.get(n)).range(doc.line(n).from)))) })
    },
    // The pip a pointer event is on (its line), or null: hooks.onPipHover/onPipClick
    pipAt(e) { return pipAt(e)?.line ?? null },
    // Line numbers (1-based) of statements only about timeline rows folded away: folded in the code too ([]: none).
    // keep: instead, the only statements left open (the preview playing), all else folded. As the folds change, the
    // code moves as little as it can: of the lines on screen that stay open, the one nearest the middle stays where
    // it is. follow: a line then brought into view, smoothly, if it isn't (the play playing).
    setRowFolds(lines, { keep = false, follow = null } = {}) {
      finishOpen() // (a strip opening: open first, so what changes now is measured from there)
      const doc = view.state.doc
      const at = [...new Set(lines)].filter(n => n >= 1 && n <= doc.lines).sort((a, b) => a - b)
      const key = `${keep}|${at.join(",")}`
      // One easing in already: this one waits for it (the latest asked for), not cutting it short, which snapped the
      // lines it was moving to where they'd end, the code jumping. The same as it's going to: nothing to wait for.
      if (rowAnim.busy && doc === rowFolds.doc) { rowAnim.next = key === rowFolds.key ? null : [lines, { keep, follow }]; return }
      rowAnim.next = null
      if (key === rowFolds.key && doc === rowFolds.doc) return
      rowFolds = { key, doc }
      clearTimeout(rowAnim.timer)
      cancelAnimationFrame(rowAnim.raf)
      rowAnim.busy = false
      // Where each line on screen is now
      const box = view.scrollDOM.getBoundingClientRect()
      const before = new Map()
      for (const b of view.viewportLineBlocks) {
        if (b.type !== BlockType.Text) continue
        const c = view.coordsAtPos(b.from, 1)
        if (c && c.bottom > box.top && c.top < box.bottom) before.set(doc.lineAt(b.from).number, c.top)
      }
      const starts = at.map(n => doc.line(n).from)
      // What changes: lines on screen now that fold (each shrinks from its height), and lines folded now that open
      // (those in a strip on screen, a paneful from it, grow to a line's height). The rest just change.
      const was = new Set(view.state.field(rowFoldField).shut.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i)))
      const spans = rowFoldSpans(view.state, starts, keep)
      const will = new Set(spans.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i)))
      const shrink = [], grow = []
      if (!reduced()) {
        for (const n of before.keys()) if (will.has(n) && !was.has(n)) shrink.push([n, view.lineBlockAt(doc.line(n).from).height])
        const lh = view.defaultLineHeight, room = Math.ceil(box.height / lh) + 4
        for (const g of view.dom.querySelectorAll(".cm-row-gap")) {
          const r = g.getBoundingClientRect()
          if (r.bottom < box.top || r.top > box.bottom) continue
          const first = doc.lineAt(view.posAtDOM(g)).number
          for (let n = first, k = 0; was.has(n) && k < room; n++) if (!will.has(n)) { grow.push([n, wrappedHeight(n)]); k++ }
        }
      }
      // The one to keep still: on screen before and open after, nearest the middle; held there each frame as the
      // lines around it shrink and grow
      const mid = box.top + box.height / 2
      let anchor = null, near = Infinity
      for (const [n, y] of before) if (!will.has(n) && Math.abs(y - mid) < near) { near = Math.abs(y - mid); anchor = [n, y] }
      // (not while a line's being brought up: followTo; after, held where that left it, not snapped back to before)
      let followed = false
      const hold = () => {
        if (!anchor) return
        if (rowAnim.follow) { followed = true; return }
        if (followed) { followed = false; anchor = [anchor[0], lineTop(anchor[0])] }
        keepAt(...anchor)
      }
      const settle = () => {
        if (follow && follow <= view.state.doc.lines && !inView(follow, 24)) {
          const r = view.scrollDOM.getBoundingClientRect()
          const top = view.scrollDOM.scrollTop + (lineTop(follow) - r.top) - r.height / 3
          view.scrollDOM.scrollTo({ top: Math.max(0, top), behavior: reduced() ? "auto" : "smooth" })
        }
      }
      if (!shrink.length && !grow.length) {
        view.dispatch({ effects: setRowFolds.of({ starts, keep }) })
        hold()
        return settle()
      }
      view.dispatch({ effects: setRowFolds.of({ starts, keep, anim: { shrink, grow } }) })
      hold()
      rowAnim.busy = true
      const end = performance.now() + FOLD_MS + 20
      const frame = () => { hold(); if (performance.now() < end) rowAnim.raf = requestAnimationFrame(frame) }
      rowAnim.raf = requestAnimationFrame(frame)
      rowAnim.timer = setTimeout(() => {
        cancelAnimationFrame(rowAnim.raf)
        rowAnim.busy = false
        const next = rowAnim.next
        rowAnim.next = null
        if (view.state.doc !== doc) { if (next) this.setRowFolds(...next); return }
        view.dispatch({ effects: setRowFolds.of({ starts, keep }) })
        hold()
        if (typeof view.measure === "function") view.measure()
        hold()
        if (next) this.setRowFolds(...next) // (the change asked for meanwhile: from here, eased in its turn)
        else settle()
      }, FOLD_MS + 20) // (on a timer: a tab not drawing still gets there)
    },
    // Stops following (bringNear): one waiting to check, and one gliding there. (The code's in use: the controller's
    // codeIn.)
    stopFollowing() {
      clearTimeout(rowAnim.near)
      stopFollow()
    },
    // Not playing: the drift eases to a stop
    // (a line being brought up too: no longer aimed at, it eases out as it's going, folds changing now held still)
    coast() { ride.coast = true; ride.ahead = null; if (ride.seek) { ride.seek = false; rowAnim.follow = null } },
    // Lines (1-based) of what's playing. The one followed: the highest of them from the top of the view down (else,
    // all of them above it, the highest of all). Left where it is while it's in view and well above the bottom; once
    // it's off, or its bottom edge is getting near the bottom (a head start, three lines out), the code scrolls it up
    // near the top, so what plays after it comes up below it with no scrolling. Checked once the folds now changing
    // have settled.
    // ahead: the next play's line and how long till it starts, drifted towards meanwhile, and this play's own line
    // ({ line, ms, from })
    bringNear(lines, ahead = null) {
      clearTimeout(rowAnim.near)
      if (!lines.some(n => n >= 1 && n <= view.state.doc.lines)) return
      ride.coast = false
      ride.ahead = ahead?.line ?? null
      ride.from = ahead?.from ?? null
      ride.deadline = performance.now() + (ahead?.ms ?? 0)
      const check = () => {
        const doc = view.state.doc
        const at = [...new Set(lines.filter(n => n >= 1 && n <= doc.lines))].sort((a, b) => a - b)
        if (!at.length) return
        const box = view.scrollDOM.getBoundingClientRect(), lh = view.defaultLineHeight
        const top = n => lineTop(n) - box.top
        // (the play's own line, the one lit as playing (lines[0]); only without one, the nearest of the rest: where
        // what it animates was made. Else a play in a helper drifted to where it was called, the lit line out of view.)
        const own = lines[0] >= 1 && lines[0] <= doc.lines ? lines[0] : null
        const n = own ?? at.find(k => top(k) >= -1) ?? at[0]
        const y = top(n), bottom = y + view.lineBlockAt(doc.line(n).from).height
        ride.n = n
        // in view, well above the bottom: drifts on (a line still being brought up no longer aimed at: eases into it)
        if (y >= -1 && bottom <= box.height - lh * 3) { if (ride.seek) { ride.seek = false; rowAnim.follow = null } if (!reduced()) glideOn(); return }
        followTo(n)
      }
      // (once the folds have settled, where the line is known; but a play's own line a whole view away now is off
      // screen whatever folds: on its way at once, aimed at where it is each frame, not waiting the folds out)
      const own = lines[0] >= 1 && lines[0] <= view.state.doc.lines ? lines[0] : null
      const box = own && view.scrollDOM.getBoundingClientRect(), y = own && lineTop(own) - box.top
      if (own && (y < -box.height || y > box.height * 2) && !reduced()) check()
      else rowAnim.near = setTimeout(check, FOLD_MS + 40)
    },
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
      // The lines between it and the anchor, less two either side left in (faded, foldDecos) for what's around: fewer
      // when there are only a few between, so a strip still folds something ([from, to, how many left each side])
      // Two rows each side, a wrapped line counting as two (a line two rows or more is the side's one line); and the
      // strip still folding two lines or more ([from, to, left above, left below])
      const withContext = (a, b) => {
        const lh = view.defaultLineHeight, rows = k => Math.max(1, Math.round(wrappedHeight(k) / lh))
        const side = (k, dir) => (rows(k) >= 2 ? 1 : rows(k + dir) === 1 ? 2 : 1)
        let above = side(a, 1), below = side(b, -1)
        while (above + below > 0 && b - a + 1 - above - below < 2) { if (above >= below) above--; else below-- }
        return [a + above, b - below, above, below]
      }
      if (fold && view.state.field(foldField).deco.size === 0) fold = null // an edit unfolded it
      if (fold) {
        // Already folded: a line on screen as it is (one beside the last) is fine; else the fold reaches it instead
        if (line === fold.target || inView(line, 8)) return
        const { anchor } = fold, y = lineTop(anchor)
        const up = line < anchor, between = [up ? line + 1 : anchor + 1, up ? anchor - 1 : line - 1]
        const [from, to, above, below] = withContext(...between)
        stopFoldAnim()
        if (line === anchor || between[1] - between[0] < 1) {
          fold = null
          view.dispatch({ effects: setFold.of(null) })
          keepAt(anchor, y)
          if (!inView(line, 8)) this.peekLine(line)
          return
        }
        fold = { anchor, target: line, from, to, fade: [from, to, above, below] }
        view.dispatch({ effects: setFold.of({ mode: "gap", from, to, fade: fold.fade }) })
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
      const up = line < anchor, between = [up ? line + 1 : anchor + 1, up ? anchor - 1 : line - 1]
      if (between[1] - between[0] < 2) return this.peekLine(line) // a line or two between: just glide
      const [from, to, above, below] = withContext(...between)
      const y = lineTop(anchor)
      fold = { anchor, target: line, from, to, fade: [from, to, above, below] }
      if (reduced()) {
        view.dispatch({ effects: setFold.of({ mode: "gap", from, to, fade: fold.fade }) })
        return this.settleFold(anchor, y, line)
      }
      // The ones drawn shrink first (the rest are off screen, and simply go when the strip comes)
      const vp = view.viewport, lines = []
      for (let n = Math.max(from, nowDoc().lineAt(vp.from).number), last = Math.min(to, nowDoc().lineAt(vp.to).number); n <= last; n++) {
        lines.push([n, view.lineBlockAt(nowDoc().line(n).from).height])
      }
      view.dispatch({ effects: setFold.of({ mode: "shrink", lines, fade: fold.fade }) })
      animateFold(() => keepAt(anchor, y), () => {
        view.dispatch({ effects: setFold.of({ mode: "gap", from, to, fade: fold.fade }) })
        this.settleFold(anchor, y, line)
      })
    },
    // After the strip goes in: the anchor where it was (now, and once CodeMirror has measured), then the peeked line
    // glided the rest of the way in if it still isn't (the anchor was near the pane's edge)
    settleFold(anchor, y, target) {
      keepAt(anchor, y)
      // (CodeMirror lets its layout be read only in a measure's read, and scrolled only in its write: read in the
      // write, it throws, and the anchor wasn't held)
      view.requestMeasure({
        // (the peeked line's whole statement, every row of it wrapped: its first row only left the rest of a wrapped
        // line, or of a play over several lines, below the pane's bottom edge)
        read: () => {
          const doc = nowDoc()
          if (target > doc.lines) return { a: lineTop(anchor), c: null, r: view.scrollDOM.getBoundingClientRect() }
          const last = statementLines(view.state, target)[1], start = view.coordsAtPos(doc.line(target).from, 1)
          const end = view.lineBlockAt(doc.line(Math.max(target, last)).to)
          return { a: lineTop(anchor), c: start && { top: start.top, bottom: end.bottom + view.documentTop }, r: view.scrollDOM.getBoundingClientRect() }
        },
        write: ({ a, c, r }) => {
          const shift = a != null && Math.abs(a - y) > 0.5 ? a - y : 0
          if (shift) view.scrollDOM.scrollTop += shift
          if (!fold || !c) return
          // Where it is with the anchor back in place: glided the rest of the way in if it isn't all in view, with
          // room to spare (its top first, if it's taller than the pane)
          const top = c.top - shift, bottom = c.bottom - shift, m = Math.max(24, view.defaultLineHeight * 1.5)
          if (top >= r.top + 8 && bottom <= r.bottom - 8) return
          const by = top < r.top + m ? top - (r.top + m) : Math.min(bottom - (r.bottom - m), top - (r.top + m))
          this.scrollTo(view.scrollDOM.scrollTop + by)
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
      let from = s.scrollTop, end = to
      const t0 = performance.now()
      const step = now => {
        // Scrolled meanwhile by something else (a fold or CodeMirror's measuring holding a line still as the lines
        // around it change height): the glide goes on from there, by as much, rather than undoing it
        const moved = s.scrollTop - glide.last
        if (Math.abs(moved) > 0.5) { from += moved; end += moved; glide.to = end }
        const t = Math.min(1, Math.max(0, (now - t0) / GLIDE_MS))
        s.scrollTop = from + (end - from) * (1 - (1 - t) ** 3)
        glide.last = s.scrollTop
        if (t < 1) glide.raf = requestAnimationFrame(step)
        else glide = null
      }
      glide = { to, last: from, raf: requestAnimationFrame(step) }
    },
    // Scrolls a line into view without moving the text cursor or stealing focus (timeline selection highlights it via marks.picked).
    showLine(line, { still = false } = {}) {
      if (line < 1 || line > view.state.doc.lines) return
      if (!(still && inView(line, 24))) this.peekLine(line)
      const s = view.scrollDOM
      const l = view.state.doc.line(line)
      const block = view.lineBlockAt(l.from)
      const y = view.documentTop + s.scrollTop + block.top - this.scrollTop
      if (y < 0 || y + block.height > innerHeight) {
        const calm = matchMedia("(prefers-reduced-motion: reduce)").matches
        window.scrollTo({ top: scrollY + y - innerHeight / 3, behavior: calm ? "auto" : "smooth" })
      }
    },
    // The cursor at the start of a line's code (after its indent), with focus, and the line glided to the middle of
    // the code. Not CodeMirror's scrollIntoView, which also jumps the page itself in one go when the page scrolls (the
    // stacked layout): the page glides too, if the line would be off screen.
    // still: a line already well in view stays exactly where it is (a clip clicked: the line it lit, where you're looking)
    placeCursor(line, { still = false } = {}) {
      if (line < 1 || line > view.state.doc.lines) return
      const l = view.state.doc.line(line)
      const at = l.from + l.text.length - l.text.trimStart().length
      view.dispatch({ selection: { anchor: at } })
      view.focus()
      if (!(still && inView(line, 24))) this.peekLine(line)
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
    renameVariable(from, to, opts = {}) {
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
      if (changes.length) view.dispatch({ changes, userEvent: "rename", ...historyOpts(opts) })
      return changes.length
    },
    // The self.play(...) a line belongs to, if another animation can join it: a play in construct(), straight in it or
    // inside a loop or other block there (then an animation joined to it plays in every turn). Not one in a helper
    // function, where construct()'s names aren't there to use. { why } if it can't be joined.
    // A play in a helper method construct() calls counts too ({ helper: functionAt's }): what's joined to it there
    // has to be a name the helper has (the timeline checks: namedIn).
    playAt(line) {
      const state = view.state, doc = state.doc
      if (!(line >= 1 && line <= doc.lines)) return { why: "it isn't in a function" }
      const tree = ensureSyntaxTree(state, doc.length, 500) ?? syntaxTree(state)
      const l = doc.line(line)
      const at = l.from + l.text.length - l.text.trimStart().length
      const fn = fnNodeAt(tree, at)
      const body = fn?.getChild("Body")
      if (!body) return { why: "that play isn't in a function" }
      // The innermost statement the line starts, inside any loop or block
      let stmt = null, inLoop = false
      // (Nodes are new objects at every step up, so the function's body is known by where it is, not by identity)
      for (let n = tree.resolveInner(at, 1); n && !(n.from === body.from && n.to === body.to); n = n.parent) {
        if (!stmt && n.name === "ExpressionStatement") stmt = n
        if (n.name === "LambdaExpression") return { why: "that play is in a lambda" }
        if (stmt && (n.name === "ForStatement" || n.name === "WhileStatement")) inLoop = true
      }
      if (!stmt) return { why: "that line isn't a self.play(...)" }
      const call = stmt.firstChild
      const callee = call?.name === "CallExpression" ? call.firstChild : null
      if (!callee || state.sliceDoc(callee.from, callee.to).replace(/\s/g, "") !== "self.play") return { why: "that line isn't a self.play(...)" }
      const args = call.getChild("ArgList")
      // After the last animation (positional arguments come before run_time= and the like)
      let after = args.from + 1, any = false, hasKw = false
      for (let c = args.firstChild; c; c = c.nextSibling) {
        if (["(", ")", ","].includes(c.name)) continue
        if (c.name === "VariableName" && c.nextSibling?.name === "AssignOp") { hasKw = true; break } // the first keyword argument
        if (c.name === "AssignOp") continue
        after = c.to
        any = true
      }
      const where = fnInfo(state, fn)
      return { from: stmt.from, line: doc.lineAt(stmt.from).number, insertAt: after, any, hasKw, inLoop, helper: where.name === "construct" ? null : where }
    },
    // The function (a method: construct() or a helper) a line is in: { name, from, to } (its first and last lines), or null
    functionAt(line) {
      const state = view.state, doc = state.doc
      if (!(line >= 1 && line <= doc.lines)) return null
      const tree = ensureSyntaxTree(state, doc.length, 500) ?? syntaxTree(state)
      const l = doc.line(line)
      const fn = fnNodeAt(tree, l.from + l.text.length - l.text.trimStart().length)
      return fn ? fnInfo(state, fn) : null
    },
    // Whether a function (functionAt's) gives a name a value before a line: an assignment (one of several, too), a
    // for loop's, a with's, or a parameter
    namedIn(fn, name, before) {
      const state = view.state, doc = state.doc
      const tree = ensureSyntaxTree(state, doc.length, 500) ?? syntaxTree(state)
      const head = doc.line(fn.from)
      const root = fnNodeAt(tree, head.from + head.text.length - head.text.trimStart().length)
      if (!root) return false
      const end = before > doc.lines ? doc.length : doc.line(Math.max(1, before)).from
      // Given a value there: an assignment's target (in a tuple or list too), a for's, after an "as" (with, except),
      // or one of the function's own parameters (not a default's value)
      const target = n => {
        let c = n
        while (["TupleExpression", "ParenthesizedExpression", "ArrayExpression"].includes(c.parent?.name)) c = c.parent
        const p = c.parent
        if (!p) return false
        if (c.prevSibling?.name === "as") return true
        const before = stop => { for (let x = c.nextSibling; x; x = x.nextSibling) if (stop.includes(x.name)) return true; return false }
        if (p.name === "AssignStatement") return before(["AssignOp", "TypeDef"])
        if (p.name === "ForStatement") return before(["in"])
        if (p.name === "ParamList" && p.parent?.from === root.from) return c.prevSibling?.name !== "AssignOp"
        return false
      }
      let found = false
      tree.iterate({
        from: root.from, to: Math.min(root.to, end),
        enter: node => {
          if (found || node.from >= end) return false
          const inner = node.from >= root.from && node.to <= root.to && (node.from > root.from || node.to < root.to)
          // (a def, class or lambda inside it has names of its own, not the helper's)
          if (inner && ["FunctionDefinition", "ClassDefinition", "LambdaExpression"].includes(node.name)) return false
          if (inner && node.name === "VariableName" && state.sliceDoc(node.from, node.to) === name && target(node.node)) found = true
        },
      })
      return found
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
        if (head?.name === "VariableName" && args) return { fn: state.sliceDoc(head.from, head.to), args: argListOf(state, args), methods: methods.reverse(), end, base: { from: value.from, to: value.to } }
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
    change(changes, opts = {}) {
      view.dispatch({ changes, userEvent: "input", ...historyOpts(opts) })
    },
    // Takes a stretch of code ({ from, to }) out, seen going a character at a time from its end: an argument seen
    // leaving, not just gone. It's out of the code at once, in one edit with any other changes given (one undo
    // brings it all back, and the code runs meanwhile); what goes a character at a time is only what's shown of it,
    // struck through where it was (EraseWidget). With motion off, it's just gone. False if nothing changed (a
    // locked scene).
    erase(range, { also = [], ms = 30, historySel = null, isolate = false } = {}) {
      this.stopErase()
      const len = view.state.doc.length
      if (!range || range.from < 0 || range.to > len || range.from >= range.to) return false
      const text = view.state.doc.sliceString(range.from, range.to)
      const tr = view.state.update({ changes: [...also, { from: range.from, to: range.to }], userEvent: "input", ...historyOpts({ historySel, isolate }) })
      const pos = tr.changes.mapPos(range.from, -1)
      const was = view.state.doc
      view.dispatch(tr)
      if (view.state.doc === was) return false
      // (an argument on a line of its own: shown without the line break before it)
      const shown = text.replace(/^\s*,\s*\n\s*/, ", ").replace(/\s*,?\s*\n\s*$/, "")
      if (reduced() || /\n/.test(shown)) return true // (an argument itself over several lines: not shown going)
      erasing = { pos, text: shown }
      const show = () => {
        marks = { ...marks, erase: erasing?.text ? { pos: erasing.pos, text: erasing.text } : null }
        view.dispatch({ effects: setMarks.of(marks) })
      }
      const step = () => {
        if (!erasing) return
        erasing.text = erasing.text.slice(0, -1)
        if (!erasing.text) return this.stopErase()
        show()
        erasing.timer = setTimeout(step, ms)
      }
      show()
      erasing.timer = setTimeout(step, ms * 5) // (seen whole for a moment first)
      return true
    },
    // What's still shown of an argument taken out, gone now
    stopErase() {
      if (!erasing) return
      clearTimeout(erasing.timer)
      erasing = null
      if (marks.erase) { marks = { ...marks, erase: null }; view.dispatch({ effects: setMarks.of(marks) }) }
    },
    // The statement a line is in, the innermost (a play in a for loop: the play, not the loop): first and last lines
    innerStatementLines(line) {
      return line >= 1 && line <= view.state.doc.lines ? statementLines(view.state, line) : null
    },
    // The first and last lines of the construct() statement a line is part of (a loop's whole block, say), or null for
    // a line outside construct() (in a helper it calls). helpers: a helper's statements count too, the helper's own.
    statementLines(line, { helpers = false } = {}) {
      const state = view.state, doc = state.doc
      if (!(line >= 1 && line <= doc.lines)) return null
      const tree = ensureSyntaxTree(state, doc.length, 500)
      let body = null
      const l = doc.line(line)
      const at = l.from + l.text.length - l.text.trimStart().length
      if (helpers) body = fnNodeAt(tree ?? syntaxTree(state), at)?.getChild("Body") ?? null
      else tree?.iterate({
        enter: node => {
          if (body) return false
          if (node.name !== "FunctionDefinition") return
          const name = node.node.getChild("VariableName")
          if (name && state.sliceDoc(name.from, name.to) === "construct") body = node.node.getChild("Body")
        },
      })
      if (!body) return null
      for (let c = body.firstChild; c; c = c.nextSibling) {
        if (c.name === ":" || c.from > at || c.to < at) continue
        let end = c.to
        while (end > c.from && /\s/.test(state.sliceDoc(end - 1, end))) end--
        return [doc.lineAt(c.from).number, doc.lineAt(end).number]
      }
      return null
    },
    // Adds an animation to a self.play(...) (playAt says if it can). Returns where its text went.
    joinPlay(line, anim, opts = {}) {
      const plan = this.planJoin(line, anim)
      if (!plan) return null
      view.dispatch({ changes: { from: plan.from, insert: plan.insert }, userEvent: "input", ...historyOpts(opts) })
      const from = plan.from + plan.animOffset
      return { from, to: from + anim.length, line: view.state.doc.lineAt(from).number }
    },
    // The change joinPlay would make, without making it: { from, insert, animOffset, line }
    planJoin(line, anim) {
      const play = this.playAt(line)
      if (play.insertAt == null) return null
      const insert = play.any ? `, ${anim}` : play.hasKw ? `${anim}, ` : anim
      const animOffset = play.any ? 2 : 0
      return { from: play.insertAt, insert, animOffset, line: view.state.doc.lineAt(play.insertAt).number }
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
    // A line's start in the document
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
    insertStatement(text, line, where = "after", opts = {}) {
      const plan = this.planStatement(text, line, where)
      if (!plan) return null
      const historySel = typeof opts.historySel === "function" ? opts.historySel(plan) : opts.historySel
      view.dispatch({ changes: { from: plan.from, insert: plan.insert }, userEvent: "input", ...historyOpts({ ...opts, historySel }) })
      return plan.line
    },
    // The change insertStatement would make, without making it: { from, insert, line (the new line's number) }
    planStatement(text, line, where = "after") {
      const state = view.state, doc = state.doc
      const tree = ensureSyntaxTree(state, doc.length, 500)
      let body = null
      // (A line in a helper method: its statements, and its end, not construct()'s)
      if (tree && line >= 1 && line <= doc.lines) {
        const l = doc.line(line)
        body = fnNodeAt(tree, l.from + l.text.length - l.text.trimStart().length)?.getChild("Body") ?? null
      }
      if (!body) tree?.iterate({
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
      text = text.replace(/\n/g, "\n" + indent) // (several lines: each at the statement's indent)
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
      else if (/\.play\(\s*\)\s*$/.test(text)) text = text.replace(/\(\s*\)\s*$/, `(run_time=${value})`)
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
    addToConstruct(lines, scene = null, opts = {}) {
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
        ...historyOpts(opts),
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
    canUndo() { return undoDepth(view.state) > 0 },
    canRedo() { return redoDepth(view.state) > 0 },
    setDoc(text) {
      stopFoldAnim()
      fold = null // went with the old state
      view.setState(EditorState.create({ doc: text, extensions }))
      marks = { playing: null, picked: null, hover: null, error: null, value: null, erase: null } // the marks went with the old state
      if (erasing) { clearTimeout(erasing.timer); erasing = null } // (and what was going from it: it's another file's now)
      hooks.onChange(text)
      hooks.onHistory?.({ canUndo: false, canRedo: false })
      hooks.onCursorLine(1)
    },
    setLocked(on) {
      locked = on
      view.contentDOM.setAttribute("aria-readonly", String(on))
    },
    destroy() {
      stopFoldAnim()
      glideStop()
      clearTimeout(bar.timer)
      clearTimeout(bar.calm)
      cancelAnimationFrame(wheel.raf); wheel.raf = 0
      cancelAnimationFrame(opening?.raf); opening = null
      cancelAnimationFrame(rowAnim.raf); clearTimeout(rowAnim.timer); clearTimeout(rowAnim.near)
      if (erasing) { clearTimeout(erasing.timer); erasing = null }
      if (glide) { cancelAnimationFrame(glide.raf); glide = null }
      const sw = sideways.get(view)
      if (sw) cancelAnimationFrame(sw.raf)
      viewRO.disconnect()
      gutterRO?.disconnect()
      gutterMO.disconnect()
      view.destroy()
    },
  }
}
