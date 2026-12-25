// An animation's arguments, as the timeline's menus edit them: what kind of value each named argument takes, reading
// and writing manim's way of writing those values (PI / 2, 2 * RIGHT + UP, YELLOW), and a small control for each kind.
// Values are kept as the code that's written (null: not written, manim's own default).

import { el } from "editor/el"
import { stringValue, stringCode, oneLine, manyLines } from "editor/python_string"
import { detent, play as sound } from "editor/sounds"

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

// What each argument is called on its chip: its own name, as it's written in the code (run_time, not "duration"), so
// what's learnt in the bar is what's typed
export const labelOf = name => name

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

// ---------------------------------------------------------------------------
// Reading a value: a number, or a 2D vector (x, y), from the arithmetic manim code writes (PI / 2, 2 * RIGHT + UP,
// [1, 2, 0], np.array([1, 2, 0])). Null if it's anything else.
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Writing a value the way a person would
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Saying a value (the short form beside an argument's name, and in the menu's description)
// ---------------------------------------------------------------------------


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

// ---------------------------------------------------------------------------
// The change to an argument list ({ open, close, items: [{ name, nameFrom, from, to }] }, positions in the code)
// that sets name=code, or takes it out (code null). Null if there's nothing to change.
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// A value beside its argument's name, written so it can be changed in place: each number in it scrubs (drag it
// sideways, or the up and down arrows when it's focused), a color steps through manim's colors the same way, and a
// click types the code itself (Enter keeps it, Escape doesn't; nothing at all goes back to manim's default).
// scrubValue(name, code, start, { set(code, live), done() }): code is what's written (null: nothing), start what's
// shown and scrubbed from when nothing is (manim's default, greyed). live: mid-drag. done: put it back as it was.
// ---------------------------------------------------------------------------

const NAMES = Object.keys(COLORS)

export function scrubValue(name, code, start, { set, done }) {
  const spec = kindOf(name), v = evaluate(start)
  const wrap = el("span", `tl__arg-val${code == null ? " tl__arg-val--unset" : ""}`)
  const nums = []
  const values = []
  let write = null
  // A number that scrubs: step a drag of px pixels changes it by, kept within min and max
  const scrub = (value, { step, px, min = -Infinity, max = Infinity, fmt = num }) => {
    const i = values.push(value) - 1
    const s = el("span", "tl__arg-num", fmt(value))
    s.tabIndex = 0
    // A spin button to a screen reader: what it is, what it says (and its number, and how far it goes), and that
    // ↑/↓ change it (with Shift, or Page Up/Down, ten steps at a time; Home/End to either end)
    s.setAttribute("role", "spinbutton")
    s.setAttribute("aria-label", name)
    s.setAttribute("aria-valuetext", s.textContent)
    s.setAttribute("aria-valuenow", String(value))
    if (Number.isFinite(min)) s.setAttribute("aria-valuemin", String(min))
    if (Number.isFinite(max)) s.setAttribute("aria-valuemax", String(max))
    nums.push({ s, step, px, min, max, fmt, i })
    return s
  }
  const deg = typeof v === "number" ? Math.round((v * 180) / Math.PI * 10) / 10 : null
  if ((spec.kind === "duration" || spec.kind === "number") && typeof v === "number") {
    const d = spec.kind === "duration"
    wrap.append(scrub(v, d ? { step: 0.1, px: 4, min: 0.1, max: 60 } : { step: spec.step, px: 5, min: spec.min, max: spec.max }))
    if (d) wrap.append(el("span", "tl__arg-unit", "s"))
    write = ([n]) => num(n)
  } else if (spec.kind === "angle" && deg != null) {
    wrap.append(scrub(deg, { step: 5, px: 4, min: -720, max: 720 }), el("span", "tl__arg-unit", "°"))
    write = ([d]) => angleCode(d)
  } else if ((spec.kind === "vector" || spec.kind === "point") && Array.isArray(v)) {
    // Fine steps: the thing glides as it's dragged. A point (where a thing goes) stays inside the frame, which is
    // about 14 across and 8 high; a vector (a shift) can reach across it.
    const o = { step: 0.1, px: 3, min: -14, max: 14 }
    const [ox, oy] = spec.kind === "point" ? [{ ...o, min: -7, max: 7 }, { ...o, min: -4, max: 4 }] : [o, o]
    const [sx, sy] = [scrub(v[0], ox), scrub(v[1], oy)]
    sx.setAttribute("aria-label", `${name} x`)
    sy.setAttribute("aria-label", `${name} y`)
    wrap.append("(", sx, ", ", sy, ")")
    write = ([x, y]) => vectorCode([x, y])
  } else if (spec.kind === "color" && NAMES.includes(start)) {
    const swatch = el("span", "tl__arg-swatch")
    swatch.style.setProperty("--sw", COLORS[start])
    wrap.append(swatch, scrub(NAMES.indexOf(start), {
      step: 1, px: 14, min: 0, max: NAMES.length - 1,
      fmt: i => { swatch.style.setProperty("--sw", COLORS[NAMES[i]]); return NAMES[i].toLowerCase() },
    }))
    write = ([i]) => NAMES[i]
  } else if (spec.kind === "string" && stringValue(start)) {
    // Words: shown in quotes, typed without them (written back quoted the way they were)
    const t = oneLine(stringValue(start).text)
    wrap.append(el("span", "tl__arg-code", `"${t.length > 30 ? `${t.slice(0, 29)}…` : t}"`))
  } else {
    // Anything else (a name, a call): typed
    wrap.append(el("span", "tl__arg-code", start == null ? "default" : start.length > 24 ? `${start.slice(0, 23)}…` : start))
  }

  const change = (n, value, live, tick = true) => {
    value = Math.min(n.max, Math.max(n.min, Math.round(value / n.step) * n.step))
    if (value === values[n.i]) return
    values[n.i] = value
    n.s.textContent = n.fmt(value)
    n.s.setAttribute("aria-valuetext", n.s.textContent)
    n.s.setAttribute("aria-valuenow", String(value))
    wrap.classList.remove("tl__arg-val--unset")
    if (tick) detent(value / n.step) // (a key's step; a drag says nothing on the way: picked up, let go)
    set(write(values), live)
  }
  const startScrub = (n, e, captureEl = n.s) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const pid = e.pointerId
    try { captureEl.setPointerCapture(pid) } catch { /* not a live pointer */ }
    const x0 = e.clientX, from = values[n.i]
    let moved = false, ended = false
    document.documentElement.classList.add("scrubbing-value")
    const move = ev => {
      if (ev.pointerId !== pid) return
      if (ev.pointerType === "mouse" && !(ev.buttons & 1)) return up({ type: "pointerup", pointerId: pid })
      if (!moved && Math.abs(ev.clientX - x0) < 3) return
      if (!moved) sound("whisper", s => s.grab()) // (picked up)
      moved = true
      change(n, from + Math.round((ev.clientX - x0) / n.px) * n.step, true, false)
    }
    const up = ev => {
      if (ev && "pointerId" in ev && ev.pointerId !== pid) return
      if (ended) return
      ended = true
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      window.removeEventListener("pointercancel", up)
      window.removeEventListener("blur", up)
      try { if (captureEl?.hasPointerCapture?.(pid)) captureEl.releasePointerCapture(pid) } catch {}
      document.documentElement.classList.remove("scrubbing-value")
      if (moved && ev?.type === "pointerup") sound("whisper", s => s.release()) // let go: the press's own pluck
      if (moved) done()
      else if (ev?.type === "pointerup") type(n)
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", up)
    window.addEventListener("blur", up)
  }
  for (const n of nums) {
    n.s.addEventListener("pointerdown", e => startScrub(n, e, n.s))
    n.s._startScrub = (e, captureEl = n.s) => startScrub(n, e, captureEl)
    n.s.addEventListener("keydown", e => {
      const d = { ArrowUp: 1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key]
      const end = { Home: n.min, End: n.max }[e.key]
      if (d) { e.preventDefault(); e.stopPropagation(); change(n, values[n.i] + d * (e.shiftKey ? 10 : 1) * n.step, false) }
      else if (end !== undefined && Number.isFinite(end)) { e.preventDefault(); e.stopPropagation(); change(n, end, false) }
      else if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); type(n) }
    })
  }
  // Typing the code itself, in place; or, clicking one of its numbers (an x, an angle's degrees), just that number,
  // written back the way scrubbing it would be (the rest of the value kept)
  const str = spec.kind === "string" ? stringValue(code ?? start) : null
  const type = (n = null) => {
    const one = n && n.fmt === num ? n : null
    if (one) {
      const input = Object.assign(el("input", "tl__arg-input"), { type: "text", value: num(values[one.i]) })
      input.setAttribute("aria-label", one.s.getAttribute("aria-label")) // (the number's name: "run_time", "shift x")
      input.size = Math.max(3, input.value.length + 1)
      let finished = false, entered = false
      const finish = keep => {
        if (finished) return
        finished = true
        const t = Number(input.value.trim())
        if (keep && input.value.trim() !== "" && Number.isFinite(t) && t !== values[one.i]) {
          values[one.i] = Math.min(one.max, Math.max(one.min, t))
          if (entered) sound("whisper", s => s.tick(3)) // typed in (by Enter: a blur onto Done says Done's)
          set(write(values), false)
        } else done()
      }
      input.addEventListener("keydown", e => {
        e.stopPropagation()
        if (e.key === "Enter") { e.preventDefault(); entered = true; finish(true) }
        else if (e.key === "Escape") { e.preventDefault(); finish(false) }
      })
      input.addEventListener("input", () => { input.size = Math.max(3, input.value.length + 1) })
      input.addEventListener("blur", () => finish(true))
      input.addEventListener("pointerdown", e => e.stopPropagation())
      one.s.replaceWith(input)
      input.focus({ preventScroll: true })
      input.select()
      return
    }
    // A color is shown as its chip shows it (red), and typed any way: a name in any case, or a hex with or without quotes
    const asColor = t => {
      if (t.toUpperCase() in COLORS) return t.toUpperCase()
      const hex = t.replace(/^["']|["']$/g, "")
      return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex) ? `"${hex.toUpperCase()}"` : t
    }
    const isColor = spec.kind === "color"
    const shown = str ? oneLine(str.text) : isColor && code in COLORS ? code.toLowerCase() : code ?? ""
    const input = Object.assign(el("input", "tl__arg-input"), { type: "text", value: shown, spellcheck: !!str, placeholder: str ? "" : start ?? "default" })
    input.setAttribute("aria-label", name)
    input.size = Math.max(4, shown.length + 1)
    const untouched = input.value // (as the field holds it: code over several lines comes out on one)
    let finished = false, entered = false, sent = shown // words go in as they're typed: what the code has now
    const finish = keep => {
      if (finished) return
      finished = true
      if (str) { // words: kept as typed (spaces too), quoted back; Escape puts back what was there
        const want = keep ? input.value : shown
        if (keep && entered && want !== shown) sound("whisper", s => s.tick(3))
        if (want !== shown || sent !== shown) set(stringCode(manyLines(want), str), false)
        else done()
        return
      }
      const typed = input.value.trim(), t = isColor && typed ? asColor(typed) : typed
      if (keep && input.value !== untouched && t !== (code ?? "")) { if (entered) sound("whisper", s => s.tick(3)); set(t || null, false) }
      else done()
    }
    input.addEventListener("keydown", e => {
      e.stopPropagation() // the menu's keys (Enter adds, arrows move) aren't this field's
      if (e.key === "Enter") { e.preventDefault(); entered = true; finish(true) }
      else if (e.key === "Escape") { e.preventDefault(); finish(false) }
    })
    input.addEventListener("input", () => {
      input.size = Math.max(4, input.value.length + 1)
      if (str && input.value !== sent) { sent = input.value; set(stringCode(manyLines(sent), str), true) } // the preview follows
    })
    input.addEventListener("blur", () => finish(true))
    input.addEventListener("pointerdown", e => e.stopPropagation())
    wrap.replaceChildren(input)
    wrap.classList.remove("tl__arg-val--unset")
    input.focus({ preventScroll: true })
    input.select()
  }
  wrap.addEventListener("click", e => { if (!e.target.closest(".tl__arg-num, .tl__arg-input")) type() })
  // No number to step (words, a name, a call): the value itself takes focus, and Enter or space types it, so the
  // keyboard can change it as a click can
  const typed = !nums.length && wrap.querySelector(".tl__arg-code")
  if (typed) {
    typed.tabIndex = 0
    typed.setAttribute("role", "button")
    typed.setAttribute("aria-label", `${name}: ${str ? str.text : code ?? `default${start == null ? "" : ` (${start})`}`}. Press Enter to type it`)
    typed.addEventListener("keydown", e => {
      if (e.key !== "Enter" && e.key !== " ") return
      e.preventDefault()
      e.stopPropagation()
      type()
    })
  }
  return wrap
}
