import { Controller } from "@hotwired/stimulus"
import { Renderer } from "editor/renderer"
import { highlightLine } from "editor/highlight"
import { bake, forget, whenReady } from "docs/engine"
import { parse, source, headLines, shown, lineText } from "docs/code"
import { capture } from "analytics"

const HOLD = 1.1 // seconds the last frame stays up before the scene plays again
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches

// A live example in the docs: a scene from config/docs.yml, baked on our manim in the page's shared Python worker
// (docs/engine) and drawn by the editor's renderer. Its numbers drag and its yellow words click, and it re-bakes as
// they change. Pointing at a line lights up what that line draws. On the public page "Open in the editor" saves it as
// a scene of yours; in the editor's docs pane "Add to my scene" adds its lines to the scene you have open.
export default class extends Controller {
  static targets = ["canvas", "wrap", "code", "wait", "error", "length", "try"]
  static values = { code: String, name: String, base: String, title: String, scenesUrl: String, editorUrl: String, recipe: String }

  connect() {
    this.renderer = new Renderer(this.canvasTarget)
    this.store = null
    this.clock = 0
    this.playing = !calm()
    this.visible = false
    this.near = false
    this.hoverLine = null
    this.dirty = true
    this.original = this.codeValue
    Promise.all(["100px 'Computer Modern Serif'", "italic 100px 'Computer Modern Serif'"].map(f => document.fonts?.load(f)))
      .then(() => { this.renderer.widthCache.clear(); this.dirty = true }, () => {})

    this.resizeObserver = new ResizeObserver(() => {
      const w = Math.floor(this.wrapTarget.clientWidth)
      if (!w) return
      this.renderer.resize(w, Math.floor((w * 9) / 16))
      this.dirty = true
    })
    this.resizeObserver.observe(this.wrapTarget)
    // Bakes when it's about to scroll into view, plays only while it's on screen
    this.nearObserver = new IntersectionObserver(([e]) => { this.near = e.isIntersecting; if (this.near && this.unbaked) this.bake() }, { rootMargin: "500px 0px" })
    this.nearObserver.observe(this.element)
    this.viewObserver = new IntersectionObserver(([e]) => { this.visible = e.isIntersecting; this.last = null })
    this.viewObserver.observe(this.wrapTarget)
    whenReady(() => { if (this.hasWaitTarget && this.store) this.waitTarget.hidden = true })

    this.tick = this.tick.bind(this)
    this.raf = requestAnimationFrame(this.tick)
  }

  disconnect() {
    cancelAnimationFrame(this.raf)
    this.resizeObserver.disconnect()
    this.nearObserver.disconnect()
    this.viewObserver.disconnect()
    forget(this)
  }

  // Another version of the scene was picked (swap)
  codeValueChanged() {
    this.lines = parse(this.codeValue)
    this.renderCode()
    this.restart = true
    this.unbaked = true
    if (this.near) this.bake()
  }

  get source() { return source(this.nameValue, this.lines, this.baseValue) }

  // ---------------------------------------------------------------------------
  // The code, with its knobs
  // ---------------------------------------------------------------------------

  renderCode() {
    const pre = this.codeTarget
    pre.replaceChildren()
    this.lines.forEach((line, i) => {
      const row = this.row(i + headLines + 1, line.key ? "live__line--key" : "")
      if (!line.pieces.length) row.append("\u200b")
      let before = ""
      for (const piece of line.pieces) {
        row.append(typeof piece === "string" ? highlightLine(piece) : this.knob(piece, knobName(before)))
        before += typeof piece === "string" ? piece : shown(piece) // the line so far: a second knob in a call is named by it too
      }
      pre.append(row)
    })
    // In a short box, the lines the recipe is about are the ones in view
    const key = pre.querySelector(".live__line--key")
    if (key && pre.scrollHeight > pre.clientHeight) pre.scrollTop = key.offsetTop - pre.offsetTop - pre.clientHeight / 3
  }

  row(lineNo, extra) {
    const row = document.createElement("div")
    row.className = `live__line ${extra}`
    row.dataset.line = lineNo
    return row
  }

  // A knob's name is what the code just before it sets (radius=, color=, shift(): what a screen reader says it is,
  // not only "drag to change"
  knob(k, what) {
    const el = document.createElement("span")
    el.className = `knob knob--${k.kind}`
    el.textContent = shown(k)
    el.tabIndex = 0
    const name = () => k.kind === "word" ? `${what}: ${shown(k)}` : what
    el.setAttribute("aria-label", name())
    const set = (value, how) => {
      if (value === k.value) return
      k.value = value
      el.textContent = shown(k)
      if (k.kind === "number") el.setAttribute("aria-valuenow", value)
      el.setAttribute("aria-label", name())
      this.unbaked = true
      this.bake()
      if (!this.touched) { this.touched = true; capture("docs_knob_changed", { ...this.where, how }) }
    }
    if (k.kind === "word") {
      el.setAttribute("role", "button")
      el.title = `${what}: click (or arrow keys) to change`
      const step = by => set(k.words[(k.words.indexOf(k.value) + by + k.words.length) % k.words.length], "click")
      el.addEventListener("click", () => step(1))
      el.addEventListener("keydown", e => {
        if (e.key === "Enter" || e.key === " " || e.key === "ArrowRight") { e.preventDefault(); step(1) }
        if (e.key === "ArrowLeft") { e.preventDefault(); step(-1) }
      })
      return el
    }
    el.setAttribute("role", "slider")
    el.setAttribute("aria-valuemin", k.min)
    el.setAttribute("aria-valuemax", k.max)
    el.setAttribute("aria-valuenow", k.value)
    el.title = `${what}: drag (or arrow keys) to change`
    const clamp = v => Number(Math.min(k.max, Math.max(k.min, v)).toFixed(k.decimals))
    el.addEventListener("pointerdown", e => {
      e.preventDefault()
      el.focus()
      try { el.setPointerCapture(e.pointerId) } catch {} // (throws for a pointer that's gone: the drag works without)
      const x0 = e.clientX, v0 = k.value
      // The whole range is about 240px of drag, but never finer than 3px a step
      const px = Math.max(3, 240 / ((k.max - k.min) / k.step))
      document.body.classList.add("scrubbing")
      el.classList.add("knob--held")
      const move = ev => set(clamp(v0 + Math.round((ev.clientX - x0) / px) * k.step), "drag")
      const up = () => {
        el.removeEventListener("pointermove", move)
        el.removeEventListener("pointerup", up)
        el.removeEventListener("pointercancel", up)
        document.body.classList.remove("scrubbing")
        el.classList.remove("knob--held")
      }
      el.addEventListener("pointermove", move)
      el.addEventListener("pointerup", up)
      el.addEventListener("pointercancel", up)
    })
    el.addEventListener("keydown", e => {
      // (Home and End: to its least and most, as a slider's do)
      if (e.key === "Home" || e.key === "End") { e.preventDefault(); set(clamp(e.key === "Home" ? k.min : k.max), "keys"); return }
      const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]
      if (!by) return
      e.preventDefault()
      set(clamp(k.value + by * k.step), "keys")
    })
    return el
  }

  // Pointing at a line lights up what it draws
  point(e) {
    const line = Number(e.target.closest?.(".live__line")?.dataset.line) || null
    if (line !== this.hoverLine) { this.hoverLine = line; this.dirty = true }
  }

  unpoint() {
    if (this.hoverLine != null) { this.hoverLine = null; this.dirty = true }
  }

  // ---------------------------------------------------------------------------
  // Baking and playing
  // ---------------------------------------------------------------------------

  bake() {
    this.unbaked = false
    bake(this, this.source, {
      done: store => {
        const first = !this.store
        this.store = store
        this.errorTarget.hidden = true
        if (this.hasWaitTarget) this.waitTarget.hidden = true
        const seconds = store.length / store.fps
        if (first || this.restart) this.clock = this.playing ? 0 : seconds
        this.restart = false
        if (this.hasLengthTarget) this.lengthTarget.textContent = `${seconds.toFixed(seconds < 10 ? 1 : 0)} s`
        this.dirty = true
      },
      error: message => {
        this.errorTarget.textContent = message
        this.errorTarget.hidden = false
        if (this.hasWaitTarget) this.waitTarget.hidden = true
      },
    })
  }

  tick(now) {
    this.raf = requestAnimationFrame(this.tick)
    if (!this.visible || !this.store?.length) { this.last = null; return }
    const { store } = this
    const seconds = store.length / store.fps
    if (this.playing) {
      if (this.last != null) this.clock += Math.min(.1, (now - this.last) / 1000)
      this.last = now
      if (this.clock > seconds + HOLD) this.clock = 0
    }
    const frame = Math.min(store.length - 1, Math.max(0, Math.floor(this.clock * store.fps)))
    if (frame === this.frame && !this.dirty) return
    this.frame = frame
    this.dirty = false
    this.renderer.draw(store.frames[frame], store.strings, store.background, { hoverLine: this.hoverLine })
  }

  replay() {
    this.playing = true
    this.clock = 0
    this.last = null
  }

  // A chip that swaps in another version of the scene; the first chip is the scene you started with.
  swap({ currentTarget, params }) {
    this.tryTargets.forEach(t => t.setAttribute("aria-pressed", t === currentTarget))
    this.codeValue = params.code ?? this.original
    capture("docs_try_picked", { ...this.where, try: currentTarget.textContent.trim() })
  }

  // ---------------------------------------------------------------------------
  // Into the editor
  // ---------------------------------------------------------------------------

  get where() { return { recipe: this.recipeValue } }

  // In the editor's docs pane: hands the example's lines, as they are now, to the editor, which adds them to the end
  // of your scene as a part named after the recipe (editor_controller#addRecipe).
  insert() {
    capture("docs_added_to_scene", this.where)
    const lines = this.lines.map(lineText)
    while (lines.length && /^(self\.wait\(\))?$/.test(lines[lines.length - 1])) lines.pop()
    this.dispatch("insert", { detail: { name: this.titleValue, lines } })
  }

  // Saves the scene as it is now (your numbers and all) as one of yours, and opens it in the editor.
  async open({ currentTarget }) {
    currentTarget.disabled = true
    capture("docs_opened_in_editor", this.where, { transport: "sendBeacon" })
    let id = null
    try {
      const response = await fetch(this.scenesUrlValue, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", "X-CSRF-Token": document.querySelector("meta[name=csrf-token]")?.content },
        body: JSON.stringify({ scene: { code: this.source } }),
      })
      if (response.ok) id = (await response.json()).id
    } catch { /* offline: the editor opens on whatever you had */ }
    // The editor opens on the view you last had (shell_controller), so ask for the code
    try { localStorage.setItem("manimator:view", "code") } catch { /* storage unavailable */ }
    const url = new URL(this.editorUrlValue, location.href)
    url.searchParams.set("view", "code")
    if (id) url.searchParams.set("scene", id)
    location.href = url
  }
}

// What a knob sets, from the code just before it on its line: a keyword (radius=), else the call it's in (shift(…)
const knobName = before => {
  const kw = before.match(/(\w+)\s*=\s*["']?$/)
  if (kw) return kw[1].replace(/_/g, " ")
  const call = before.match(/(\w+)\([^()]*$/)
  return call ? call[1].replace(/_/g, " ") : "value"
}
