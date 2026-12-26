// An animation's arguments, as the timeline's menus edit them: pure parsing/rewriting lives in editor/args_parse.js
// (re-exported here so existing callers keep one import); this file owns the scrubValue DOM control.

import { el } from "editor/el"
import { stringValue, stringCode, oneLine, manyLines } from "editor/python_string"
import { detent, play as sound } from "editor/sounds"
import { COLORS, kindOf, evaluate, num, angleCode, vectorCode } from "editor/args_parse"

export {
  COLORS, kindOf, CALL_ARGS, CALL_POSITIONAL, callItem, DEFAULTS, defaultOf,
  MAKE_POSITIONAL, MAKE_ARGS, makeDefaultOf, TEXT_ARG, METHOD_ARG,
  evaluate, num, angleCode, vectorCode, summary, coords, turnWords, kwargChange,
} from "editor/args_parse"

// ---------------------------------------------------------------------------
// A value beside its argument's name, written so it can be changed in place: each number in it scrubs (drag it
// sideways, or the up and down arrows when it's focused), a color steps through manim's colors the same way, and a
// click types the code itself (Enter keeps it, Escape doesn't; nothing at all goes back to manim's default).
// scrubValue(name, code, start, { set(code, live), done() }): code is what's written (null: nothing), start what's
// shown and scrubbed from when nothing is (manim's default, greyed). live: mid-drag. done: put it back as it was.
// ---------------------------------------------------------------------------

const NAMES = Object.keys(COLORS)

export function scrubValue(name, code, start, { set, done, readOnly = false }) {
  const spec = kindOf(name), v = evaluate(start)
  const wrap = el("span", `tl__arg-val${code == null ? " tl__arg-val--unset" : ""}`)
  const nums = []
  const values = []
  let write = null
  // A number that scrubs: step a drag of px pixels changes it by, kept within min and max
  const scrub = (value, { step, px, min = -Infinity, max = Infinity, fmt = num }) => {
    const i = values.push(value) - 1
    const s = el("span", "tl__arg-num", fmt(value))
    if (!readOnly) s.tabIndex = 0
    // A spin button to a screen reader: what it is, what it says (and its number, and how far it goes), and that
    // ↑/↓ change it (with Shift, or Page Up/Down, ten steps at a time; Home/End to either end)
    s.setAttribute("role", "spinbutton")
    s.setAttribute("aria-label", name)
    s.setAttribute("aria-valuetext", s.textContent)
    s.setAttribute("aria-valuenow", String(value))
    if (readOnly) s.setAttribute("aria-readonly", "true")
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
  if (readOnly) return wrap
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
