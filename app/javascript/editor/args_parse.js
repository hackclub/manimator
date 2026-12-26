// Pure expression & argument parsing/rewriting for Manim Python code (no DOM, no audio).
// Re-exported from editor/args.js alongside the scrubValue DOM control. Tested on Node in test/js/args_parse_test.mjs.

import { stringValue, oneLine } from "editor/python_string"

const VECTORS = {
  ORIGIN: [0, 0], UP: [0, 1], DOWN: [0, -1], LEFT: [-1, 0], RIGHT: [1, 0], UL: [-1, 1], UR: [1, 1], DL: [-1, -1], DR: [1, -1], OUT: [0, 0], IN: [0, 0],
}
const NUMBERS = { PI: Math.PI, TAU: 2 * Math.PI, DEGREES: Math.PI / 180 }

export const COLORS = {
  YELLOW: "#FFFF00", GOLD: "#F0AC5F", ORANGE: "#FF862F", RED: "#FC6255", PINK: "#D147BD", PURPLE: "#9A72AC",
  BLUE: "#58C4DD", TEAL: "#5CD0B3", GREEN: "#83C167", WHITE: "#FFFFFF", GRAY: "#888888",
}

// What kind of value an argument takes, by its name. Anything else is edited as text.
const KINDS = {
  run_time: { kind: "duration" },
  duration: { kind: "duration" }, // self.wait(duration), written without its name: self.wait(2)
  color: { kind: "color" },
  angle: { kind: "angle" },
  path_arc: { kind: "angle" },
  shift: { kind: "vector" },
  vector: { kind: "vector" },
  point_or_mobject: { kind: "point" },
  scale_factor: { kind: "number", min: 0.1, max: 4, step: 0.1 },
  scale: { kind: "number", min: 0.1, max: 4, step: 0.1 },
  fill_opacity: { kind: "number", min: 0, max: 1, step: 0.05 },
  opacity: { kind: "number", min: 0, max: 1, step: 0.05 },
  stroke_width: { kind: "number", min: 0, max: 20, step: 1 },
  lag_ratio: { kind: "number", min: 0, max: 1, step: 0.05 },
  radius: { kind: "number", min: 0.1, max: 4, step: 0.1 },
  text: { kind: "string" },
  tex_strings: { kind: "string" },
  side_length: { kind: "number", min: 0.1, max: 8, step: 0.1 },
  width: { kind: "number", min: 0.1, max: 14, step: 0.1 },
  height: { kind: "number", min: 0.1, max: 8, step: 0.1 },
  outer_radius: { kind: "number", min: 0.1, max: 4, step: 0.1 },
  inner_radius: { kind: "number", min: 0.1, max: 4, step: 0.1 },
  font_size: { kind: "number", min: 8, max: 200, step: 1 },
  n: { kind: "number", min: 3, max: 16, step: 1 },
  buff: { kind: "number", min: 0, max: 2, step: 0.05 },
  start: { kind: "vector" },
  end: { kind: "vector" },
  point: { kind: "vector" },
  position: { kind: "point" }, // where a thing starts: a .move_to() chained on what makes it
}
export const kindOf = name => KINDS[name] ?? { kind: "text" }

// The arguments each animation takes (the ones worth offering), and manim's defaults for them (shown when unwritten)
export const CALL_ARGS = {
  Create: ["run_time"], Uncreate: ["run_time"], Write: ["run_time"], Unwrite: ["run_time"], DrawBorderThenFill: ["run_time"],
  FadeIn: ["shift", "scale", "run_time"], FadeOut: ["shift", "scale", "run_time"],
  GrowFromCenter: ["run_time"], SpinInFromNothing: ["run_time"], Rotate: ["angle", "run_time"],
  Indicate: ["color", "scale_factor", "run_time"], Circumscribe: ["color", "run_time"], Wiggle: ["run_time"], Flash: ["color", "run_time"],
  Transform: ["path_arc", "run_time"], ReplacementTransform: ["path_arc", "run_time"], TransformMatchingShapes: ["run_time"],
}
// An animation's values that can be given in their place, after the thing it animates (Rotate(star, TAU): angle), by
// name in order, as manim's own signatures have them
export const CALL_POSITIONAL = { Rotate: ["angle"], Indicate: ["scale_factor", "color"], Circumscribe: ["shape"] }
// The value an animation call has for name: given by name, or in its place (CALL_POSITIONAL), or none
export const callItem = (call, name) => {
  const k = (CALL_POSITIONAL[call.fn] ?? []).indexOf(name)
  return call.args.items.find(i => i.name === name) ?? (k >= 0 ? call.args.items.filter(i => !i.name)[k + 1] : null) ?? null
}
export const DEFAULTS = {
  run_time: "1", color: "YELLOW", angle: "PI", path_arc: "0", shift: "ORIGIN", scale: "1", scale_factor: "1.2",
  "Write.run_time": "auto", "Wiggle.run_time": "2", "FocusOn.run_time": "2", "ApplyWave.run_time": "2", "Broadcast.run_time": "3", "Rotate.angle": "PI",
}
export const defaultOf = (fn, name) => DEFAULTS[`${fn}.${name}`] ?? DEFAULTS[name] ?? null
// What a thing is made with, by what makes it: its positional arguments' names (in order), and the arguments worth
// offering when it's edited (any others written are offered too)
export const MAKE_POSITIONAL = {
  Text: ["text"], MarkupText: ["text"], Paragraph: ["text"], Title: ["text"], Tex: ["tex_strings"], MathTex: ["tex_strings"],
  Arrow: ["start", "end"], Line: ["start", "end"], DashedLine: ["start", "end"], DoubleArrow: ["start", "end"], Dot: ["point"],
  RegularPolygon: ["n"],
}
export const MAKE_ARGS = {
  Circle: ["radius", "color", "fill_opacity"], Square: ["side_length", "color", "fill_opacity"],
  Rectangle: ["width", "height", "color", "fill_opacity"], Triangle: ["color", "fill_opacity"],
  RegularPolygon: ["n", "color", "fill_opacity"], Star: ["n", "outer_radius", "color", "fill_opacity"],
  Ellipse: ["width", "height", "color", "fill_opacity"], Dot: ["point", "radius", "color"],
  Arrow: ["start", "end", "color", "buff"], Line: ["start", "end", "color"], DashedLine: ["start", "end", "color"], DoubleArrow: ["start", "end", "color"],
  Text: ["text", "font_size", "color"], MarkupText: ["text", "font_size", "color"], Tex: ["tex_strings", "font_size", "color"],
  MathTex: ["tex_strings", "font_size", "color"],
}
const MAKE_DEFAULTS = {
  "Circle.radius": "1", "Circle.color": "RED", "Square.side_length": "2", "Rectangle.width": "4", "Rectangle.height": "2",
  "Ellipse.width": "2", "Ellipse.height": "1", "RegularPolygon.n": "6", "Star.n": "5", "Star.outer_radius": "1",
  "Dot.point": "ORIGIN", "Dot.radius": "0.08", "Arrow.start": "LEFT", "Arrow.end": "RIGHT", "Arrow.buff": "0.25",
  "Line.start": "LEFT", "Line.end": "RIGHT", "DashedLine.start": "LEFT", "DashedLine.end": "RIGHT",
  "DoubleArrow.start": "LEFT", "DoubleArrow.end": "RIGHT", "Text.font_size": "48", "MarkupText.font_size": "48",
  "Tex.font_size": "48", "MathTex.font_size": "48",
}
// A made thing's default: its own (a Circle is red unless told), else white and unfilled
export const makeDefaultOf = (fn, name) => MAKE_DEFAULTS[`${fn}.${name}`] ?? { color: "WHITE", fill_opacity: "0" }[name] ?? null

// The words a text object shows, by manim's name for its first argument: Text("Hi") is text, MathTex(r"x^2") tex_strings
export const TEXT_ARG = { Text: "text", MarkupText: "text", Paragraph: "text", Title: "text", Tex: "tex_strings", MathTex: "tex_strings" }

// x.animate.<method>(value): the method's argument, by manim's name for it
export const METHOD_ARG = {
  shift: "vector", move_to: "point_or_mobject", scale: "scale_factor", set_color: "color", rotate: "angle", set_opacity: "opacity",
  set_fill: "color", set_stroke: "color",
}

// Reading a value: a number, or a 2D vector (x, y), from the arithmetic manim code writes (PI / 2, 2 * RIGHT + UP,
// [1, 2, 0], np.array([1, 2, 0])). Null if it's anything else.
export function evaluate(code) {
  if (code == null) return null
  const tokens = String(code).match(/\d*\.?\d+(?:e-?\d+)?|[A-Za-z_][\w.]*|\*\*|[-+*/()[\],]/g)
  if (!tokens || tokens.join("") !== String(code).replace(/\s+/g, "")) return null
  let i = 0
  const peek = () => tokens[i], take = () => tokens[i++]
  const isVec = v => Array.isArray(v)
  const op = (a, b, o) => {
    if (a == null || b == null) throw 0
    if (o === "+" || o === "-") {
      if (isVec(a) !== isVec(b)) throw 0
      const s = o === "+" ? 1 : -1
      return isVec(a) ? [a[0] + s * b[0], a[1] + s * b[1]] : a + s * b
    }
    if (o === "*") {
      if (isVec(a) && isVec(b)) throw 0
      if (isVec(a)) return [a[0] * b, a[1] * b]
      if (isVec(b)) return [b[0] * a, b[1] * a]
      return a * b
    }
    if (isVec(b) || b === 0) throw 0
    return isVec(a) ? [a[0] / b, a[1] / b] : a / b
  }
  const list = close => {
    const items = []
    while (peek() !== close) { items.push(expr()); if (peek() === ",") take() }
    take()
    if (items.length < 2 || items.some(isVec)) throw 0
    return [items[0], items[1]]
  }
  const primary = () => {
    const t = take()
    if (t === "(") { const v = expr(); if (take() !== ")") throw 0; return v }
    if (t === "[") return list("]")
    if (t === "np.array" && take() === "(" && take() === "[") { const v = list("]"); if (take() !== ")") throw 0; return v }
    if (/^[\d.]/.test(t)) return Number(t)
    if (t in VECTORS) return [...VECTORS[t]]
    if (t in NUMBERS) return NUMBERS[t]
    throw 0
  }
  const unary = () => (peek() === "-" ? (take(), op(-1, unary(), "*")) : peek() === "+" ? (take(), unary()) : primary())
  const term = () => { let v = unary(); while (peek() === "*" || peek() === "/") { const o = take(); v = op(v, unary(), o) } return v }
  const expr = () => { let v = term(); while (peek() === "+" || peek() === "-") { const o = take(); v = op(v, term(), o) } return v }
  try {
    const v = expr()
    return i === tokens.length ? v : null
  } catch { return null }
}

export const num = x => String(Number(x.toFixed(3)))

export function angleCode(deg) {
  deg = Math.round(deg * 10) / 10
  if (!deg) return "0"
  if (deg === 360) return "TAU"
  if (deg === -360) return "-TAU"
  for (const q of [1, 2, 3, 4, 6, 8, 12]) {
    const p = (deg / 180) * q
    if (Math.abs(p - Math.round(p)) > 1e-9) continue
    const n = Math.round(p), sign = n < 0 ? "-" : "", a = Math.abs(n)
    const top = a === 1 ? "PI" : `${a} * PI`
    return `${sign}${q === 1 ? top : `${top} / ${q}`}`
  }
  return `${num(deg)} * DEGREES`
}

export function vectorCode([x, y]) {
  const part = (v, pos, neg) => (v ? `${Math.abs(v) === 1 ? "" : `${num(Math.abs(v))} * `}${v > 0 ? pos : neg}` : null)
  const parts = [part(x, "RIGHT", "LEFT"), part(y, "UP", "DOWN")].filter(Boolean)
  return parts.length ? parts.join(" + ") : "ORIGIN"
}

export function summary(name, code) {
  if (code == null) return null
  const { kind } = kindOf(name)
  const v = evaluate(code)
  if (kind === "duration" && typeof v === "number") return `${num(v)}s`
  if (kind === "angle" && typeof v === "number") return `${num((v * 180) / Math.PI)}°`
  if (kind === "color" && code in COLORS) return code.toLowerCase()
  if ((kind === "vector" || kind === "point") && Array.isArray(v)) return coords(v)
  if (kind === "number" && typeof v === "number") return num(v)
  if (kind === "string" && stringValue(code)) {
    const t = oneLine(stringValue(code).text)
    return `"${t.length > 30 ? `${t.slice(0, 29)}…` : t}"`
  }
  return code.length > 18 ? `${code.slice(0, 17)}…` : code
}

// A vector or point as its x and y: (2, 1)
export const coords = ([x, y]) => `(${num(x)}, ${num(y)})`

export function turnWords(code) {
  const v = evaluate(code)
  if (typeof v !== "number") return `by ${code}`
  const deg = Math.round((v * 180) / Math.PI * 10) / 10
  return `${num(Math.abs(deg))}° ${deg < 0 ? "clockwise" : "anticlockwise"}`
}

// The change to an argument list ({ open, close, items: [{ name, nameFrom, from, to }] }, positions in the code)
// that sets name=code, or takes it out (code null). Null if there's nothing to change.
export function kwargChange(list, name, code) {
  const items = list.items, i = items.findIndex(a => a.name === name)
  const it = items[i]
  if (it && code != null) return { from: it.from, to: it.to, insert: code }
  if (it) {
    if (i > 0) return { from: items[i - 1].to, to: it.to, insert: "" }
    if (items.length > 1) return { from: it.nameFrom, to: items[1].nameFrom, insert: "" }
    return { from: list.open, to: list.close, insert: "" }
  }
  if (code == null) return null
  return items.length ? { from: items.at(-1).to, to: items.at(-1).to, insert: `, ${name}=${code}` } : { from: list.open, to: list.open, insert: `${name}=${code}` }
}

// Minimal single-range replacement { from, to, insert } turning `before` into `after` (null when unchanged).
// Used to collapse a continuous scrub drag into a single CodeMirror undo step.
export function minimalTextChange(before, after) {
  if (before === after) return null
  let start = 0
  const minLen = Math.min(before.length, after.length)
  while (start < minLen && before.charCodeAt(start) === after.charCodeAt(start)) start++
  let endB = before.length, endA = after.length
  while (endB > start && endA > start && before.charCodeAt(endB - 1) === after.charCodeAt(endA - 1)) {
    endB--
    endA--
  }
  return { from: start, to: endB, insert: after.slice(start, endA) }
}
