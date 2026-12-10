import { Controller } from "@hotwired/stimulus"
import { EXAMPLES } from "editor/examples"
import { FrameStore } from "editor/frames"
import { highlightLine } from "editor/highlight"
import { Renderer } from "editor/renderer"

// Where the editor kept your code before scenes were saved on the server: read once, to save it as your first scene.
const STORAGE_KEY = "manimator:code"
// The story onboarding's last frame, shown on the stage until Python has drawn the first one, so arriving from it
// doesn't start on a black canvas.
const POSTER_KEY = "manimator:poster"
// The parts of the story's scene you'd opened there (editor/parts.js): the scene arrives folded the same way, once.
const OPEN_PARTS_KEY = "manimator:open-parts"
const OLD_KEYS = [STORAGE_KEY, "manimator:edited", "manimator:cursor"]
// Saves wait until typing stops for this long.
const SAVE_MS = 800
const FIRST_EXAMPLE = EXAMPLES[Object.keys(EXAMPLES)[0]]
// Half-typed code doesn't run, so an error only shows once typing has stopped for this long. A render that works
// in the meantime means it never shows.
const ERROR_QUIET_MS = 1200
// The timeline's zoom: pixels per second of scene, set with its slider (log scale) and remembered
const ZOOM_KEY = "manimator:timeline-zoom"
const SIZES_KEY = "manimator:pane-sizes" // the code's width and the timeline's height, as dragged (wide layout)
const PPS_MIN = 12, PPS_MAX = 600, PPS_DEFAULT = 60
const ppsFromSlider = v => PPS_MIN * (PPS_MAX / PPS_MIN) ** (v / 100)
const sliderFromPps = pps => (100 * Math.log(pps / PPS_MIN)) / Math.log(PPS_MAX / PPS_MIN)
// Ruler steps, in seconds: the smallest that keeps ticks this far apart
const TICK_STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300]
const TICK_GAP_PX = 56
const NAME_FIELD_SIDES = 10 // a lane name's rename field (.tl__name-input): 4px padding and a 1px border each side
const CLIP_LABEL_MIN_CHARS = 3 // a clip label cut shorter than this (plus its ellipsis) isn't shown at all
// Off a timeline clip, the code scrolls back once the pointer has rested this long, or after the longer wait at most
const PEEK_REST_MS = 50 // a peek waits for the pointer to rest this long, so passing over things moves nothing
const UNPEEK_REST_MS = 70, UNPEEK_MAX_MS = 300
const BLANK = `from manim import *


class MyScene(Scene):
    def construct(self):
        circle = Circle(color=BLUE, fill_opacity=0.4)
        self.play(Create(circle))
        self.wait()
`

function load(key, fallback) {
  try { return localStorage.getItem(key) ?? fallback } catch { return fallback }
}

function forget(keys) {
  try { keys.forEach(k => localStorage.removeItem(k)) } catch { /* storage unavailable: nothing to do */ }
}

function ago(ms) {
  const m = Math.floor((Date.now() - ms) / 60000)
  if (m < 1) return "just now"
  if (m < 60) return `${m}m ago`
  if (m < 60 * 24) return `${Math.floor(m / 60)}h ago`
  return `${Math.floor(m / 60 / 24)}d ago`
}

// Clip colors follow what an animation does: draw in, fade, change, or call attention.
function clipKind(label) {
  if (label === "add") return "muted"
  if (/^(Create|Write|DrawBorderThenFill|Uncreate|Unwrite|ShowCreation|SpiralIn|AddText)/.test(label)) return "blue"
  if (/^Fade/.test(label)) return "teal"
  if (/^(Indicate|Circumscribe|Wiggle|Flash|ShowPassingFlash|FocusOn|ApplyWave)/.test(label)) return "purple"
  return "yellow"
}

const seconds = f => (Number.isInteger(f) ? String(f) : f.toFixed(1)) + "s"

function el(tag, className, text) {
  const e = document.createElement(tag)
  if (className) e.className = className
  if (text != null) e.textContent = text
  return e
}

// The live Manim editor: CodeMirror, a canvas, a lane timeline, and a Pyodide
// worker in between that re-bakes the scene on every edit.
export default class extends Controller {
  static targets = ["code", "error", "wrap", "stage", "tooltip", "play", "time", "total", "reset", "main", "zoom", "tlBody", "tlFrame", "corner", "rulerBox", "strip", "rulerHead", "out", "outSlot", "transport",
    "scene", "fps", "timeline", "laneNames", "lanes", "ruler", "waits", "playhead",
    "sceneName", "examples", "resume", "resumeMeta", "thumb", "saved", "others", "exportButton",
    "shipButton", "devApprove", "shipDialog", "shipNote", "shipProgress", "shipGo"]
  static values = { worker: String, manim: String, tex: String, scenesUrl: String, scene: Object, scenes: Array }

  async connect() {
    // Playback state
    this.renderer = new Renderer(this.stageTarget)
    this.thumbRenderer = new Renderer(this.thumbTarget)
    // Canvas text only picks up the webfont once it has loaded, so redraw when it does
    Promise.all(["100px 'Computer Modern Serif'", "italic 100px 'Computer Modern Serif'"].map((f) => document.fonts?.load(f)))
      .then(() => {
        this.renderer.widthCache.clear()
        this.thumbRenderer.widthCache.clear()
        this.dirty = true
      }, () => {})
    this.store = null // what's on screen
    this.incoming = null // run in progress, swapped in on its first chunk
    this.frame = 0
    this.playing = false
    this.playClock = { t: 0, frame: 0 }
    this.hoverLine = null
    this.pps = Math.min(PPS_MAX, Math.max(PPS_MIN, Number(load(ZOOM_KEY, PPS_DEFAULT)) || PPS_DEFAULT))
    this.zoomTarget.value = sliderFromPps(this.pps)
    // The scene being edited ({ id: null } until its first save makes it), and your others, newest first
    this.scene = { id: this.sceneValue.id ?? null, status: this.sceneValue.status ?? "making", seconds: this.sceneValue.seconds ?? 0 }
    this.scenes = this.scenesValue
    this.minShipSeconds = this.sceneValue.min_ship_seconds ?? 3 * 3600
    // The open video's time, as each heartbeat counts it (heartbeat_controller)
    this.onTick = ({ detail }) => {
      if (detail.scene_seconds == null) return
      this.scene.seconds = detail.scene_seconds
      this.showShip()
    }
    window.addEventListener("heartbeat:tick", this.onTick)
    this.editedAt = this.sceneValue.edited_at ? Date.parse(this.sceneValue.edited_at) : null
    this.cursorLine = this.sceneValue.cursor_line ?? null
    this.unsaved = false
    this.saving = Promise.resolve()
    this.onPageHide = () => this.save({ keepalive: true })
    window.addEventListener("pagehide", this.onPageHide)
    this.dirty = true
    this.timelineDirty = false
    this.untimed = null // code before the first clip drag, for "reset timing"
    this.view = this.element.dataset.view

    // Python worker: one bake at a time, latest edit wins
    this.interrupt = self.crossOriginIsolated ? new Int32Array(new SharedArrayBuffer(4)) : null
    this.ready = false
    this.busy = false
    this.pendingCode = null
    this.runSeq = 0
    this.sceneName = null

    this.renderExamples()
    this.renderOthers()

    // Keep the stage at 16:9 inside its pane
    this.showPoster()
    this.stackedQuery = matchMedia("(max-width: 960px)")
    this.resizeObserver = new ResizeObserver(() => {
      const { width, height } = this.wrapTarget.getBoundingClientRect()
      const edge = this.stackedQuery.matches ? 0 : 1 // stacked, the video fills its pane: no room to spare on a margin
      const w = Math.min(width - 40 * edge, ((height - 32 * edge) * 16) / 9)
      this.renderer.resize(Math.max(0, Math.floor(w)), Math.max(0, Math.floor((w * 9) / 16)))
      if (this.poster) Object.assign(this.poster.style, { width: `${Math.floor(w)}px`, height: `${Math.floor((w * 9) / 16)}px` })
      this.dirty = true
    })
    this.resizeObserver.observe(this.wrapTarget)
    // On a wide screen the timeline's bar holds everything. Stacked, play and time join export in the bottom row,
    // under the preview, and the zoom slider tucks into the corner above the lane names, so the timeline has no bar
    this.bar = this.element.querySelector(".tl__bar")
    this.placeOut = () => {
      if (this.stackedQuery.matches) {
        this.outSlotTarget.append(this.transportTarget, this.outTarget)
        this.cornerTarget.append(this.zoomTarget)
      } else if (this.transportTarget.parentElement !== this.bar) {
        this.bar.prepend(this.transportTarget, this.zoomTarget)
        this.bar.append(this.outTarget)
      }
    }
    this.placeOut()
    this.stackedQuery.addEventListener("change", this.placeOut)
    // Pane sizes as last dragged, kept in bounds as the window changes size
    this.fitSizes = () => { if (!this.stacked) this.applySizes(this.paneSizes) }
    this.fitSizes()
    window.addEventListener("resize", this.fitSizes)

    this.startWorker()
    this.tick = this.tick.bind(this)
    this.raf = requestAnimationFrame(this.tick)

    // CodeMirror is only needed here, so it loads with the editor instead of on every page
    const { createEditor } = await import("editor/code_editor")
    if (!this.element.isConnected) return
    const local = this.scene.id ? null : load(STORAGE_KEY, null)
    this.editor = createEditor(this.codeTarget, this.sceneValue.code ?? local ?? FIRST_EXAMPLE, {
      onChange: code => {
        this.dispatch("changed", { detail: { code } })
        clearTimeout(this.errorTimer)
        if (!this.opening) this.edited()
        clearTimeout(this.debounce)
        this.debounce = setTimeout(() => this.requestRun(code), 120)
      },
      onScrub: () => {
        clearTimeout(this.debounce)
        this.requestRun(this.editor.code)
      },
      onCursorLine: line => {
        if (this.cursorLine !== line) {
          this.cursorLine = line
          this.dirty = true
          this.cursorMoved = true
          this.revealCursorClips()
        }
      },
    })
    // Writing gets the room (app.css .app--writing): typing in the code widens it, and focus leaving the code hands
    // the room back. Only typing: the cursor arriving from the canvas or the timeline just scrolls the code.
    const pane = this.codeTarget.closest(".app__pane--code")
    this.codeTarget.addEventListener("beforeinput", () => this.element.classList.add("app--writing"))
    pane.addEventListener("focusout", e => {
      if (!pane.contains(e.relatedTarget)) this.element.classList.remove("app--writing")
    })
    const openParts = load(OPEN_PARTS_KEY, null)
    if (openParts != null) {
      forget([OPEN_PARTS_KEY])
      try { this.editor.foldParts(JSON.parse(openParts)) } catch { /* not a list: leave it unfolded */ }
    }
    this.requestRun(this.editor.code)
    this.showShip()
    this.renderHome()
    // Code from before scenes were saved here becomes your first scene
    if (local != null) this.edited()
    this.dispatch("ready")
  }

  showPoster() {
    let src = null
    try { src = sessionStorage.getItem(POSTER_KEY); sessionStorage.removeItem(POSTER_KEY) } catch { /* storage unavailable */ }
    if (!src) return
    this.poster = el("img", "app__poster")
    this.poster.src = src
    this.poster.alt = ""
    this.wrapTarget.append(this.poster)
  }

  dropPoster() {
    const poster = this.poster
    if (!poster) return
    this.poster = null
    poster.classList.add("app__poster--out")
    setTimeout(() => poster.remove(), 700)
  }

  disconnect() {
    cancelAnimationFrame(this.raf)
    clearTimeout(this.debounce)
    clearTimeout(this.errorTimer)
    clearTimeout(this.peekTimer)
    clearTimeout(this.valueTimer)
    this.resizeObserver.disconnect()
    this.stackedQuery?.removeEventListener("change", this.placeOut)
    window.removeEventListener("resize", this.fitSizes)
    window.removeEventListener("pagehide", this.onPageHide)
    window.removeEventListener("heartbeat:tick", this.onTick)
    this.save({ keepalive: true })
    this.worker?.terminate()
    this.editor?.destroy()
  }

  // ---------------------------------------------------------------------------
  // Playback
  // ---------------------------------------------------------------------------

  setFrame(f) {
    const max = Math.max(0, (this.store?.length ?? 1) - 1)
    f = Math.max(0, Math.min(max, f))
    if (f !== this.frame) { this.frame = f; this.dirty = true }
  }

  setPlaying(p) {
    const { store } = this
    if (p && store && store.done && this.frame >= store.length - 1) this.setFrame(0)
    this.playing = p
    this.playClock = { t: performance.now(), frame: this.frame }
    this.playTarget.textContent = p ? "❚❚" : "▶"
  }

  tick(now) {
    const { store } = this
    if (this.playing && store) {
      const f = this.playClock.frame + Math.floor(((now - this.playClock.t) / 1000) * store.fps)
      if (f >= store.length) {
        this.setFrame(store.length - 1)
        if (store.done) this.setPlaying(false)
        else this.playClock = { t: now, frame: this.frame } // buffering: wait for the bake to catch up
      } else this.setFrame(f)
    }
    if (this.timelineDirty && !this.renaming) this.renderTimeline() // not under a name being typed: it waits
    if (this.dirty) this.draw()
    this.raf = requestAnimationFrame(this.tick)
  }

  draw() {
    const { store, frame } = this
    this.dirty = false
    this.renderer.draw(store?.frames[frame], store?.strings ?? [], store?.background ?? "#000", { hoverLine: this.hoverLine, cursorLine: this.cursorLine })
    const fps = store?.fps ?? 30
    const total = store?.length ?? 0
    this.timeTarget.textContent = (frame / fps).toFixed(2)
    this.totalTarget.textContent = (total / fps).toFixed(2)
    const head = this.px(frame)
    this.playheadTarget.style.left = this.rulerHeadTarget.style.left = `${head}px`
    if (this.playing) this.followPlayhead(head)
    const sec = store?.sectionAt(frame)
    for (const c of this.clipEls ?? []) {
      c.el.classList.toggle("clip--on", frame >= c.start && frame < c.end)
      c.el.classList.toggle("clip--cursor", c.line === this.cursorLine)
    }
    for (const n of this.nameEls ?? []) n.el.classList.toggle("tl__name--cursor", n.line === this.cursorLine)
    this.editor?.setMarks({ playing: sec?.line ?? null, hover: this.hoverLine })
  }

  // ---------------------------------------------------------------------------
  // Timeline: one lane per mobject, one clip per animation
  // ---------------------------------------------------------------------------

  lanes() {
    const lanes = new Map()
    const lane = c => {
      let l = lanes.get(c.lane)
      if (!l) lanes.set(c.lane, l = { name: c.lane, line: c.lane_line, redraw: false, clips: [], first: Infinity })
      l.redraw ||= c.redraw
      return l
    }
    this.store.sections.forEach((s, i) => s.clips.forEach(c => {
      const l = lane(c)
      l.clips.push({ label: c.label.replace(/^\.animate\./, ""), start: c.start, end: c.end, line: s.line, section: i })
      l.first = Math.min(l.first, c.start)
    }))
    for (const a of this.store.adds) {
      const l = lane(a)
      l.clips.push({ label: "add", start: a.frame, end: this.store.length, line: a.line, add: true })
      l.first = Math.min(l.first, a.frame)
    }
    // Named but never animated or added (a Transform's target, say): an empty lane, so its line is still one click away
    for (const n of this.store.names) lane(n)
    // In order of first appearance; the empty ones after, in the order the code makes them
    return [...lanes.values()].sort((a, b) => (a.first === b.first ? a.line - b.line : a.first - b.first))
  }

  renderTimeline() {
    this.timelineDirty = false
    const { store } = this
    if (!store) return
    const total = Math.max(1, store.length)
    const px = f => `${this.px(f)}px`
    const lanes = this.lanes()

    this.tlSections = store.sections.map(s => ({ start: s.start, end: s.end }))
    this.waitEls = []
    this.waitsTarget.replaceChildren(...store.sections.filter(s => !s.clips.length).map(s => {
      const w = el("div", "tl__wait")
      w.style.left = px(s.start)
      w.style.width = px(s.end - s.start)
      w.append(el("span", "tl__wait-label", s.label))
      this.waitEls.push({ el: w, start: s.start, end: s.end, section: store.sections.indexOf(s) })
      return w
    }))

    this.clipEls = []
    this.nameEls = []
    this.laneNamesTarget.replaceChildren(...lanes.map(l => {
      const name = el("button", "tl__name", l.name)
      name.title = `${l.name} · line ${l.line}` // the line it's made on, on hover; the label itself is just the name
      name.dataset.action = "editor#nameClick pointerenter->editor#nameHover pointerleave->editor#nameUnhover"
      name.dataset.editorLineParam = l.line
      name.dataset.editorNameParam = l.name
      if (store.values[l.name]) name.classList.add("tl__name--tall")
      this.nameEls.push({ el: name, line: l.line })
      return name
    }))
    this.lanesTarget.replaceChildren(...lanes.map(l => {
      const row = el("div", "tl__lane")
      const values = store.values[l.name]
      if (values) {
        row.classList.add("tl__lane--tall")
        row.append(this.valueCurve(values, total))
      }
      const played = l.clips.filter(c => !c.add)
      if (l.redraw && played.length) {
        const r = el("div", "tl__redraw")
        const from = Math.max(...played.map(c => c.end))
        r.style.left = px(from)
        r.style.width = px(total - from) // to the scene's end, not the track's
        r.append(el("span", "tl__redraw-label", "always_redraw"), el("span", "tl__redraw-line"))
        row.append(r)
      }
      for (const c of l.clips) {
        const clip = el("div", `clip clip--${clipKind(c.label)}${values ? " clip--ghost" : ""}`)
        clip.style.left = px(c.start)
        clip.title = `line ${c.line}: ${c.label}`
        clip.dataset.editorLineParam = c.line
        const label = el("span", "clip__label", c.label)
        let dur = null
        clip.append(label)
        if (!c.add) {
          const sec = store.sections[c.section]
          dur = el("span", "clip__dur", seconds(Math.round(((sec.end - sec.start) / store.fps) * 10) / 10))
          clip.append(dur)
          const handle = el("span", "clip__handle")
          handle.dataset.action = "pointerdown->editor#retime"
          handle.dataset.editorSectionParam = c.section
          clip.append(handle)
        }
        row.append(clip)
        this.clipEls.push({ el: clip, start: c.start, end: c.end, section: c.section, line: c.line, label, dur })
      }
      return row
    }))
    this.trackWidth = null
    this.sizeTrack()
    for (const c of this.clipEls) this.sizeClip(c, c.end - c.start)
    this.previewRetime()
    this.laneNamesTarget.scrollTop = this.tlBodyTarget.scrollTop
    this.dirty = true
  }

  // Stacked (phones, tablets, narrow windows): code, timeline and preview a third of the screen each
  get stacked() {
    return matchMedia("(max-width: 960px)").matches
  }

  // ---------------------------------------------------------------------------
  // Resizing the panes (wide layout; the handles are hidden when stacked): drag the border between the code and the
  // preview, or the top of the timeline. Sizes are kept for next time; a double-click on a handle resets it.
  // ---------------------------------------------------------------------------

  // Keeps a size in bounds: the code 280px to all but 320px of the preview; the timeline 110px to all but 160px
  clampSize(size, px) {
    const main = this.mainTarget.getBoundingClientRect()
    const rail = parseFloat(getComputedStyle(this.element).getPropertyValue("--rail")) || 64
    return size === "left"
      ? Math.round(Math.min(Math.max(px, 280), main.width - rail - 320))
      : Math.round(Math.min(Math.max(px, 110), main.height - 160))
  }

  applySizes(sizes) {
    for (const size of ["left", "tl"]) {
      if (sizes[size]) this.mainTarget.style.setProperty(`--${size}`, `${this.clampSize(size, sizes[size])}px`)
      else this.mainTarget.style.removeProperty(`--${size}`)
    }
  }

  get paneSizes() {
    try { return JSON.parse(localStorage.getItem(SIZES_KEY)) || {} } catch { return {} }
  }

  set paneSizes(sizes) {
    try { localStorage.setItem(SIZES_KEY, JSON.stringify(sizes)) } catch { /* not kept: fine */ }
  }

  resizeDown(e) {
    if (e.button !== 0 || this.stacked) return
    e.preventDefault()
    const handle = e.currentTarget, { size } = e.params, main = this.mainTarget
    const box = main.getBoundingClientRect()
    const rail = parseFloat(getComputedStyle(this.element).getPropertyValue("--rail")) || 64
    const at = ev => size === "left" ? ev.clientX - box.left - rail : box.bottom - ev.clientY
    try { handle.setPointerCapture(e.pointerId) } catch { /* synthetic pointer: fine */ }
    handle.classList.add("app__split--on")
    main.classList.add("app__main--resizing")
    document.body.style.cursor = size === "left" ? "col-resize" : "row-resize"
    let px = null
    const move = ev => {
      px = this.clampSize(size, at(ev))
      main.style.setProperty(`--${size}`, `${px}px`)
    }
    const up = () => {
      handle.removeEventListener("pointermove", move)
      handle.classList.remove("app__split--on")
      main.classList.remove("app__main--resizing")
      document.body.style.cursor = ""
      if (px != null) this.paneSizes = { ...this.paneSizes, [size]: px }
      this.sizeTrack?.()
    }
    handle.addEventListener("pointermove", move)
    handle.addEventListener("pointerup", up, { once: true })
    handle.addEventListener("pointercancel", up, { once: true })
  }

  resizeReset({ params: { size } }) {
    const sizes = this.paneSizes
    delete sizes[size]
    this.paneSizes = sizes
    this.mainTarget.style.removeProperty(`--${size}`)
  }

  // ---------------------------------------------------------------------------
  // Lane names: one too long for the column fades out at its right edge (app.css). Pointing at a name (the name
  // itself, not its lane) widens the column to show it whole; clicking it goes to its line and makes it a field:
  // typing a new name and pressing Enter (or clicking away) renames the variable through the code. Escape keeps it.
  // ---------------------------------------------------------------------------

  // Widens the label column to fit a name (as typed so far, while it's being renamed); widenNames(null) puts it back.
  // Always room for the rename field's padding and border, even for a label only pointed at, so clicking it (which
  // turns it into the field) doesn't widen the column again.
  widenNames(text, shownIn) {
    const frame = this.tlFrameTarget
    if (text == null) return frame.style.removeProperty("--names")
    const col = getComputedStyle(this.laneNamesTarget)
    const sides = s => ["Left", "Right"].reduce((n, side) => n + (parseFloat(s[`padding${side}`]) || 0) + (parseFloat(s[`border${side}Width`]) || 0), 0)
    const need = textWidth(text, getComputedStyle(shownIn).font) + NAME_FIELD_SIDES + sides(col) + 4 // 4: the caret, and rounding
    const base = this.stacked ? 84 : 120 // the column's own width (app.css --names); it may be mid-transition now
    if (need > base) frame.style.setProperty("--names", `${Math.ceil(need)}px`)
    else frame.style.removeProperty("--names")
  }

  nameHover({ currentTarget, params: { name } }) {
    if (this.renaming) return
    currentTarget.classList.add("tl__name--open")
    this.widenNames(name, currentTarget)
  }

  nameUnhover({ currentTarget }) {
    if (this.renaming) return
    currentTarget.classList.remove("tl__name--open")
    this.widenNames(null)
  }

  nameClick(e) {
    const { line, name } = e.params
    this.pickLine({ params: { line } })
    this.startRename(e.currentTarget, name, line)
  }

  startRename(button, name, line) {
    const input = el("input", "tl__name tl__name--open tl__name-input")
    Object.assign(input, { value: name, spellcheck: false, autocomplete: "off", title: `Rename ${name} everywhere in the code` })
    input.setAttribute("aria-label", `Rename ${name}`)
    input.dataset.editorLineParam = line
    if (button.classList.contains("tl__name--tall")) input.classList.add("tl__name--tall")
    this.renaming = { button, input, name, line }
    button.replaceWith(input)
    this.widenNames(name, input)
    input.focus()
    input.select()
    let done = false
    // Why a new name won't do, or null if it will: not a Python name, or one the code already uses (another
    // variable, a function, something from manim like Circle), which the rename would tangle with
    const problem = to => {
      if (to === name) return null
      if (!isIdentifier(to)) return to ? `${to} isn't a name Python allows` : "a name is needed"
      if (this.editor?.usesName(to)) return `${to} is already used in the code`
      return null
    }
    const finish = keep => {
      if (done) return
      done = true
      const to = input.value.trim()
      this.renaming = null
      input.replaceWith(button)
      button.classList.remove("tl__name--open")
      this.widenNames(null)
      // Left with a name that won't do: it goes back to what it was
      if (keep && to !== name && !problem(to) && this.editor?.renameVariable(name, to)) {
        button.firstChild.textContent = to // until the next bake redraws the lanes under their new names
        button.dataset.editorNameParam = to
      }
    }
    input.addEventListener("input", () => {
      const why = problem(input.value.trim())
      input.classList.toggle("tl__name-input--bad", !!why)
      input.title = why ?? `Rename ${name} everywhere in the code`
      this.widenNames(input.value || name, input)
    })
    input.addEventListener("keydown", ev => {
      if (ev.key === "Enter") {
        ev.preventDefault()
        if (!problem(input.value.trim())) finish(true) // a name that won't do can't be submitted: the field stays
      }
      else if (ev.key === "Escape") { ev.preventDefault(); finish(false) }
    })
    input.addEventListener("blur", () => finish(true))
  }

  // The wheel over the labels scrolls the lanes, as it does over the track
  namesWheel(e) {
    const body = this.tlBodyTarget
    const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? body.clientHeight : 1)
    const room = body.scrollHeight - body.clientHeight
    if (e.deltaX && Math.abs(e.deltaX) > Math.abs(dy)) {
      e.preventDefault()
      body.scrollLeft += e.deltaX
      return
    }
    if ((dy < 0 && body.scrollTop <= 0) || (dy > 0 && body.scrollTop >= room - 1) || room <= 1) return
    e.preventDefault()
    body.scrollTop += dy
  }

  // Stacked, dragging up or down on the labels (a finger or the mouse) scrolls the lanes; a drag isn't a click
  namesDown(e) {
    if (!this.stacked || e.button !== 0) return
    const body = this.tlBodyTarget, names = this.laneNamesTarget
    if (body.scrollHeight - body.clientHeight <= 1) return
    const y0 = e.clientY, top0 = body.scrollTop
    let dragging = false
    const move = ev => {
      if (!dragging && Math.abs(ev.clientY - y0) < 5) return
      if (!dragging) {
        dragging = true
        try { names.setPointerCapture(ev.pointerId) } catch {}
      }
      body.scrollTop = top0 - (ev.clientY - y0)
    }
    const up = () => {
      names.removeEventListener("pointermove", move)
      names.removeEventListener("pointerup", up)
      names.removeEventListener("pointercancel", up)
      if (!dragging) return
      const swallow = ev => { ev.stopPropagation(); ev.preventDefault() }
      names.addEventListener("click", swallow, { capture: true, once: true })
      setTimeout(() => names.removeEventListener("click", swallow, { capture: true }), 0)
    }
    names.addEventListener("pointermove", move)
    names.addEventListener("pointerup", up)
    names.addEventListener("pointercancel", up)
  }

  // Frames to pixels along the track, at the zoom the slider sets
  px(frames) {
    return (frames / (this.store?.fps ?? 30)) * this.pps
  }

  // A clip's width and what it says: its label, cut short with an ellipsis where it doesn't fit, unless not even a
  // few characters would show (then none; its title still says it on hover); its seconds only beside the whole label
  sizeClip(c, frames) {
    const w = Math.max(0, this.px(frames) - 2)
    c.el.style.width = `${w}px`
    this.clipFont ??= getComputedStyle(c.el).font
    const room = w - 2 - 8 - (c.dur ? 14 : 8) // border, left padding, right padding (the handle's, on a played clip)
    const text = c.label.textContent
    const labelW = textWidth(text, this.clipFont)
    const whole = labelW <= room
    const least = textWidth(`${text.slice(0, CLIP_LABEL_MIN_CHARS)}…`, this.clipFont) // the fewest worth showing
    c.label.hidden = !whole && room < least
    if (c.dur) c.dur.hidden = !whole || textWidth(c.dur.textContent, this.clipFont) > room - (text ? labelW + 8 : 0)
  }

  // The track runs past the scene's end by at least a screenful, and further as you scroll, so it can be scrolled as
  // far as you like; the ruler is redrawn to match. Past the end is shaded.
  sizeTrack() {
    const body = this.tlBodyTarget
    const view = Math.max(1, body.clientWidth)
    const length = this.store?.length ?? 0
    const scene = this.px(length)
    const width = Math.ceil(Math.max(scene, body.scrollLeft + view) + view)
    if (width === this.trackWidth) return
    this.trackWidth = width
    this.timelineTarget.style.width = `${width}px`
    this.stripTarget.style.width = `${width + 60}px` // a little past the lanes' own end (their padding, a scrollbar)
    const fps = this.store?.fps ?? 30
    const step = TICK_STEPS.find(s => s * this.pps >= TICK_GAP_PX) ?? TICK_STEPS.at(-1)
    const ticks = []
    for (let i = 0; i * step * this.pps <= width; i++) {
      const t = i * step
      const tick = el("span", `tl__tick${t * fps > length ? " tl__tick--after" : ""}`, `${+t.toFixed(1)}s`)
      tick.style.left = `${t * this.pps}px`
      ticks.push(tick)
    }
    this.rulerTarget.replaceChildren(...ticks)
    this.waitsTarget.querySelector(".tl__end")?.remove()
    const end = el("div", "tl__end")
    end.style.left = `${scene}px`
    this.waitsTarget.append(end)
    this.stripTarget.querySelector(".tl__end")?.remove()
    this.stripTarget.prepend(end.cloneNode())
  }

  // The wheel over the ruler moves the lanes along (it has no scrolling of its own)
  rulerWheel(e) {
    const body = this.tlBodyTarget
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
    if (!d) return
    e.preventDefault()
    body.scrollLeft += d * (e.deltaMode === 1 ? 16 : 1)
  }

  timelineScrolled() {
    const body = this.tlBodyTarget
    this.laneNamesTarget.scrollTop = body.scrollTop
    this.rulerBoxTarget.scrollLeft = body.scrollLeft
    if (body.scrollLeft + body.clientWidth > (this.trackWidth ?? 0) - 40) this.sizeTrack()
    // Scrolled away from the playhead (by you, or onto it by followPlayhead): that's what it follows, or not
    const x = this.px(this.frame), view = body.clientWidth
    this.headInView = x >= body.scrollLeft && x <= body.scrollLeft + view - 16
  }

  // The slider: zooms about the playhead when it's in view, else about the middle of the view
  zoom() {
    const body = this.tlBodyTarget
    const view = body.clientWidth
    const head = this.px(this.frame) - body.scrollLeft
    const anchor = head >= 0 && head <= view ? head : view / 2
    const at = (body.scrollLeft + anchor) / this.pps
    this.pps = ppsFromSlider(Number(this.zoomTarget.value))
    try { localStorage.setItem(ZOOM_KEY, String(Math.round(this.pps))) } catch { /* not kept: fine */ }
    if (!this.store) return
    this.renderTimeline()
    body.scrollLeft = Math.max(0, at * this.pps - anchor)
    this.sizeTrack()
    this.draw()
  }

  // Playing, the view pages along when the playhead runs off it, but only if it was in sight: scrolled elsewhere to
  // look at something, the view stays put
  followPlayhead(x) {
    const body = this.tlBodyTarget
    const view = body.clientWidth
    const inView = x >= body.scrollLeft && x <= body.scrollLeft + view - 16
    if (!inView && this.headInView) body.scrollLeft = Math.max(0, x - view * 0.1)
    else this.headInView = inView
  }

  // The cursor moved to a line the timeline has clips for, all of them out of sight: bring the first into view
  // Code -> timeline: the cursor's line brings what it made into view, gliding sideways and up or down as needed: the
  // clips its play() made, or, on the line that makes a mobject, that mobject's lane (empty or not). Left alone if
  // one of them is already in view.
  revealCursorClips() {
    const line = this.cursorLine
    if (!line || !this.clipEls) return
    const body = this.tlBodyTarget
    const clips = this.clipEls.filter(c => c.line === line)
    const rows = clips.length
      ? [...new Set(clips.map(c => c.el.closest(".tl__lane")))]
      : this.nameEls.map((n, i) => (n.line === line ? this.lanesTarget.children[i] : null)).filter(Boolean)
    if (!rows.length) return
    const b = body.getBoundingClientRect()
    const rowTop = r => r.getBoundingClientRect().top - b.top + body.scrollTop
    const rowSeen = r => {
      const t = rowTop(r)
      return t >= body.scrollTop && t + r.offsetHeight <= body.scrollTop + body.clientHeight
    }
    const clipSeen = c => this.px(c.end) > body.scrollLeft && this.px(c.start) < body.scrollLeft + body.clientWidth
    const seen = clips.length ? clips.some(c => clipSeen(c) && rowSeen(c.el.closest(".tl__lane"))) : rows.some(rowSeen)
    if (seen) return
    let left = body.scrollLeft, top = body.scrollTop
    if (clips.length && !clips.some(clipSeen)) left = Math.max(0, this.px(Math.min(...clips.map(c => c.start))) - body.clientWidth * 0.15)
    if (!rows.some(rowSeen)) {
      const r = rows.reduce((a, x) => (rowTop(x) < rowTop(a) ? x : a))
      const room = body.clientHeight
      top = rowTop(r) - Math.max(0, (room - r.offsetHeight) / 3) // a little way down, not jammed at the top
      top = Math.max(0, Math.min(top, body.scrollHeight - body.clientHeight))
    }
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches
    body.scrollTo({ left, top, behavior: still ? "auto" : "smooth" })
  }

  // Mid-drag, the clips move with the pointer straight away instead of waiting for a bake (each step of the drag
  // interrupts the one before, so none lands until the pointer rests). The dragged play() stretches to the new
  // run_time, its animations in proportion, and everything after it slides along. The next bake redraws them for real.
  previewRetime() {
    const r = this.retiming
    const sec = r?.preview != null && this.tlSections?.[r.section] // held after release too, until the last bake lands
    if (!sec || !this.store) return
    const was = sec.end - sec.start
    const now = r.preview * this.store.fps
    const k = was > 0 ? now / was : 1
    const delta = now - was
    const place = (item, inside) => {
      let { start, end } = item
      if (inside) {
        start = sec.start + (start - sec.start) * k
        end = sec.start + (end - sec.start) * k
      } else {
        if (start >= sec.end - 0.5) start += delta
        if (end >= sec.end - 0.5) end += delta
      }
      item.el.style.left = `${this.px(start)}px`
      return Math.max(0, end - start)
    }
    for (const c of this.clipEls ?? []) {
      const frames = place(c, c.section === r.section)
      if (c.section === r.section && c.dur) c.dur.textContent = seconds(Math.round(r.preview * 10) / 10)
      this.sizeClip(c, frames)
    }
    for (const w of this.waitEls ?? []) w.el.style.width = `${this.px(place(w, w.section === r.section))}px`
  }

  // A ValueTracker's value over the whole run, drawn across its lane
  valueCurve(values, total) {
    const first = values.find(v => v !== undefined) ?? 0
    let last = first
    const filled = Array.from({ length: total }, (_, i) => (last = values[i] ?? last))
    const lo = Math.min(...filled), hi = Math.max(...filled), range = hi - lo || 1
    const step = Math.max(1, Math.floor(total / 400))
    let d = ""
    for (let i = 0; i < total; i += step) d += `${i ? "L" : "M"}${((i / total) * 1000).toFixed(1)} ${(36 - ((filled[i] - lo) / range) * 32).toFixed(2)}`
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
    svg.setAttribute("viewBox", "0 0 1000 40")
    svg.setAttribute("preserveAspectRatio", "none")
    svg.classList.add("tl__curve")
    svg.style.width = `${this.px(total)}px`
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path")
    path.setAttribute("d", d)
    path.setAttribute("vector-effect", "non-scaling-stroke")
    svg.append(path)
    return svg
  }

  // After a clip-edge drag, once the last bake it set off has landed, the timeline draws from the bake again
  endRetime() {
    if (!this.retiming || this.retiming.dragging || this.busy || this.pendingCode != null) return
    this.retiming = null
    this.timelineDirty = true
    this.dirty = true
  }

  // Drag a clip's right edge: rewrites run_time= (or wait()) on that line and re-bakes live
  retime(e) {
    e.stopPropagation()
    e.preventDefault()
    const sec = this.store?.sections[e.params.section]
    if (!sec || !this.editor) return
    const fps = this.store.fps
    const d0 = (sec.end - sec.start) / fps
    const track = this.timelineTarget
    const frameAt = x => ((x - track.getBoundingClientRect().left) / this.pps) * fps
    this.retiming = { dragging: true, section: e.params.section, preview: null }
    // Grabbing the handle selects the clip, as clicking it does: the cursor goes to its line, and the code stays there
    this.unpeek(false)
    this.editor.placeCursor(sec.line)
    clearTimeout(this.valueTimer)
    this.editor.showValue(sec.line) // its run_time, lit up and in view while it changes
    const f0 = frameAt(e.clientX), line = sec.line, before = this.editor.code
    let last = Math.round(d0 * 10) / 10
    document.body.classList.add("scrubbing")
    const move = ev => {
      const exact = Math.max(0.1, Math.min(20, d0 + (frameAt(ev.clientX) - f0) / fps))
      this.retiming.preview = exact
      this.previewRetime()
      const next = Math.round(exact * 10) / 10
      if (next === last) return
      last = next
      if (!this.editor.setRunTime(line, next)) return
      this.editor.showValue(line) // a run_time just written in, or one a digit longer: still lit and in view
      this.untimed ??= before
      this.resetTarget.hidden = false
      clearTimeout(this.debounce)
      this.requestRun(this.editor.code)
    }
    const up = ev => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      window.removeEventListener("pointercancel", up)
      document.body.classList.remove("scrubbing")
      if (!ev?.target?.closest?.(".tl__lanes")) this.unpeekSoon() // let go off the timeline: the peek ends too
      this.retiming.preview = last // land on the run_time actually written
      this.previewRetime()
      this.retiming.dragging = false
      this.endRetime()
      this.editor.releaseWidth()
      this.valueTimer = setTimeout(() => this.editor?.showValue(null), 700) // the light stays a moment after letting go
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", up)
  }

  resetTiming() {
    if (this.untimed == null || !this.editor) return
    this.editor.setDoc(this.untimed)
    this.clearRetime()
  }

  clearRetime() {
    this.untimed = null
    this.resetTarget.hidden = true
  }

  // A recipe from the docs pane (docs_live_controller#insert): its lines go at the end of construct() as a named part,
  // and the code comes back into view with them selected.
  addRecipe({ detail: { name, lines } }) {
    if (!this.editor) return
    this.element.querySelector('.app__rail-item[data-view="code"]')?.click()
    this.editor.addToConstruct([`# ── ${name}`, ...lines])
    this.editor.view.focus()
  }

  // Clicking a clip (see scrub) or a lane name: the cursor goes to its line, and the editor stays there rather than
  // scrolling back as it does when the pointer only passes over.
  pickLine({ params: { line } }) {
    this.unpeek(false)
    this.editor?.placeCursor(line)
  }

  // Timeline -> code: the pointer over a clip or a lane name scrolls the code smoothly to its line and lights it up,
  // without moving the cursor; off the timeline, the code scrolls back to where it was. Delegated from the lanes and
  // names containers (not each clip), since the timeline rebuilds its clips under a resting pointer on every bake.
  peekTimeline(e) {
    if (e.pointerType === "touch" || this.retiming || !this.editor) return
    this.peekWhenStill(Number(e.target.closest("[data-editor-line-param]")?.dataset.editorLineParam) || null)
  }

  // Anything that peeks (a clip, a lane name, something in the preview) calls this on every pointer move: the peek
  // and its highlights wait until the pointer rests on the thing, so sweeping across them leaves the code alone.
  // Over nothing, the peek there is ends (unpeekSoon). Over the thing already peeked, it simply holds.
  peekWhenStill(line) {
    clearTimeout(this.peekTimer)
    if (!line) return this.unpeekSoon()
    this.stopUnpeek()
    if (line === this.peekedLine) return
    this.peekTimer = setTimeout(() => this.peek(line), PEEK_REST_MS)
  }

  peek(line) {
    if (this.retiming || this.scrubbing || !this.editor || line === this.peekedLine) return
    this.peekFrom ??= this.editor.scrollTop
    this.peekedLine = line
    this.hoverLine = line
    this.dirty = true
    this.editor.peekLine(line)
  }

  // Off a clip, the code scrolls back the moment the pointer rests (or after a short while if it keeps moving), so
  // sliding from one clip to the next doesn't bounce the code back in between, but stopping never feels slow.
  unpeekSoon() {
    clearTimeout(this.unpeekTimer)
    clearTimeout(this.peekTimer) // left before resting: that peek never happens
    if (this.peekedLine == null || this.retiming || this.scrubbing) return // they hold the pointer, which reads as leaving
    const now = performance.now()
    this.unpeekBy ??= now + UNPEEK_MAX_MS
    if (!this.unpeekWatch) {
      this.unpeekWatch = () => this.unpeekSoon()
      window.addEventListener("pointermove", this.unpeekWatch)
    }
    this.unpeekTimer = setTimeout(() => this.unpeek(), Math.max(0, Math.min(UNPEEK_REST_MS, this.unpeekBy - now)))
  }

  stopUnpeek() {
    clearTimeout(this.unpeekTimer)
    this.unpeekBy = null
    if (this.unpeekWatch) window.removeEventListener("pointermove", this.unpeekWatch)
    this.unpeekWatch = null
  }

  unpeek(scrollBack = true) {
    this.stopUnpeek()
    clearTimeout(this.peekTimer)
    if (this.peekedLine == null) return
    if (scrollBack && this.peekFrom != null) this.editor?.scrollTo(this.peekFrom)
    this.peekedLine = null
    this.peekFrom = null
    this.hoverLine = null
    this.dirty = true
  }

  // ---------------------------------------------------------------------------
  // Python worker
  // ---------------------------------------------------------------------------

  startWorker() {
    this.ready = false
    this.busy = false
    // A worker script needs its own COEP header on a cross-origin isolated page, and
    // asset responses don't carry one. A blob: worker inherits the page's policy instead.
    const src = new URL(this.workerValue, location.href).href
    const blob = URL.createObjectURL(new Blob([`import ${JSON.stringify(src)}`], { type: "text/javascript" }))
    this.worker = new Worker(blob, { type: "module" })
    URL.revokeObjectURL(blob)
    this.worker.onmessage = e => this.onWorkerMessage(e.data)
    this.worker.postMessage({ type: "init", interrupt: this.interrupt?.buffer ?? null, manimUrl: new URL(this.manimValue, location.href).href, texUrl: this.texValue && new URL(this.texValue, location.href).href })
  }

  requestRun(code) {
    this.pendingCode = code
    if (!this.ready) return
    if (this.busy) {
      if (this.interrupt) Atomics.store(this.interrupt, 0, 2) // SIGINT -> KeyboardInterrupt in Python
      else { this.worker.terminate(); this.startWorker() }
      return
    }
    this.dispatchRun()
  }

  dispatchRun() {
    if (this.pendingCode == null) return
    const id = ++this.runSeq
    this.busy = true
    this.incoming = new FrameStore(id)
    this.runCode = this.pendingCode
    this.worker.postMessage({ type: "run", id, code: this.pendingCode, fps: Number(this.fpsTarget.value), scene: this.sceneName })
    this.pendingCode = null
  }

  onWorkerMessage(msg) {
    switch (msg.type) {
      case "ready":
        this.ready = true
        this.dispatchRun()
        if (!this.store && this.view !== "home") this.setPlaying(true)
        return
      case "chunk":
        if (msg.id !== this.runSeq || !this.incoming) return
        this.incoming.append(msg.data, msg.lengths, msg.meta)
        if (this.store !== this.incoming) {
          this.store = this.incoming
          this.setFrame(this.frame)
          this.dropPoster()
        }
        // The timeline waits for the whole bake (a part-baked one would blink clips out and back), unless it has
        // nothing to show yet
        if (!this.timelineSig) this.timelineDirty = true
        this.dirty = true
        return
      case "done":
        this.busy = false
        if (msg.id === this.runSeq && this.incoming) {
          clearTimeout(this.errorTimer)
          this.incoming.done = true
          this.store = this.incoming
          this.clearError()
          this.updateSceneSelect(msg.scenes, msg.scene)
          this.sceneNameTargets.forEach(t => t.textContent = msg.scene)
          // Rebuilt only if what it shows changed: scrubbing a colour or a position re-bakes, but leaves it be
          const sig = timelineSig(this.store)
          if (sig !== this.timelineSig) {
            this.timelineSig = sig
            this.timelineDirty = true
          }
          this.dirty = true
          this.playFromWaiting()
          if (this.view === "home") this.renderHome()
          this.dispatch("rendered", { detail: { code: this.runCode, frames: msg.frames } })
        }
        this.dispatchRun()
        this.endRetime()
        return
      case "cancelled":
        this.busy = false
        this.dispatchRun()
        this.endRetime()
        return
      case "error":
        this.busy = false
        if (msg.id === this.runSeq || msg.id === -1) this.showErrorWhenQuiet(msg)
        this.dispatchRun()
        this.endRetime()
        return
    }
  }

  showErrorWhenQuiet({ message, line, traceback }) {
    clearTimeout(this.errorTimer)
    const show = () => {
      this.showError(message, line, traceback)
      this.dispatch("failed", { detail: { message, line } })
    }
    const wait = ERROR_QUIET_MS - (Date.now() - (this.editedAt ?? 0))
    if (wait > 0) this.errorTimer = setTimeout(show, wait)
    else show()
  }

  showError(message, line, traceback) {
    const box = this.errorTarget
    box.classList.add("app__error--on") // a class, not hidden, so the stacked bar can slide in and out
    const head = el("div", "app__error-head")
    // Stacked, the error is a one-line bar under the code until it's opened (errorClicked); the caret says which
    head.append(el("span", "app__error-caret", "▸"), el("span", "app__error-text", line ? `line ${line}: ${message}` : message))
    if (line) head.addEventListener("click", e => { if (!e.target.closest(".app__error-caret")) this.editor?.placeCursor(line) })
    box.replaceChildren(head, el("pre", null, traceback))
    this.editor?.setMarks({ error: line })
  }

  // Stacked: a click anywhere on the closed bar opens the error (the timeline and preview give it room, the code keeps
  // half the screen); open, a click on its caret or anywhere around the words closes it again. A click on the words
  // themselves doesn't (the message goes to its line; the traceback can be selected). Always open on a wide screen.
  errorClicked(e) {
    if (!this.stacked) return
    const open = this.element.classList.contains("app--error-open")
    if (open && !e.target.closest(".app__error-caret")) {
      if (!window.getSelection().isCollapsed) return // the end of selecting some of it
      const words = this.errorTarget.querySelectorAll(".app__error-text, pre")
      if ([...words].some(w => overText(w, e.clientX, e.clientY))) return
    }
    this.element.classList.toggle("app--error-open", !open)
  }

  clearError() {
    this.errorTarget.classList.remove("app__error--on")
    this.element.classList.remove("app--error-open")
    this.editor?.setMarks({ error: null })
  }

  updateSceneSelect(scenes, current) {
    this.sceneTarget.hidden = scenes.length < 2
    this.sceneTarget.replaceChildren(...scenes.map(s => new Option(s, s, false, s === current)))
  }

  // ---------------------------------------------------------------------------
  // Home and examples
  // ---------------------------------------------------------------------------

  viewChanged({ detail: { view } }) {
    this.view = view
    if (view === "home") this.renderHome()
    else this.editor?.view.requestMeasure()
  }

  renderHome() {
    if (!this.editor) return
    const n = this.editor.view.state.doc.lines
    const cursor = Math.min(Math.max(1, this.cursorLine ?? n), n)
    const from = Math.max(1, Math.min(cursor - 4, n - 6))
    const lines = []
    for (let i = from; i <= Math.min(n, from + 6); i++) {
      const row = el("div", `resume__line${i === cursor ? " resume__line--cursor" : ""}`)
      const code = el("span", "resume__text")
      code.append(highlightLine(this.editor.lineText(i)))
      row.append(el("span", "resume__num", String(i)), code)
      lines.push(row)
    }
    this.resumeTarget.replaceChildren(...lines)

    const edited = this.editedAt
    const length = this.store ? ` · ${(this.store.length / this.store.fps).toFixed(1)}s scene` : ""
    this.resumeMetaTarget.textContent = `${edited ? `last edit ${ago(edited)} · ` : ""}cursor on line ${cursor}${length}`

    const { width } = this.thumbTarget.getBoundingClientRect()
    if (width && this.store?.length) {
      this.thumbRenderer.resize(Math.floor(width), Math.floor((width * 9) / 16))
      const f = this.frame || Math.floor(this.store.length * 0.45)
      this.thumbRenderer.draw(this.store.frames[f], this.store.strings, this.store.background, { hoverLine: null, cursorLine: null })
    }
  }

  renderExamples() {
    this.examplesTarget.replaceChildren(...Object.entries(EXAMPLES).map(([name, code]) => {
      const b = el("button", "example")
      b.dataset.action = "editor#loadExample shell#show"
      b.dataset.editorNameParam = name
      b.dataset.shellViewParam = "code"
      b.append(el("span", "example__name", name), el("span", "mono-xs c-faint", code.match(/class (\w+)/)?.[1] ?? ""))
      return b
    }))
  }

  loadExample({ params: { name } }) {
    if (EXAMPLES[name]) this.replaceCode(EXAMPLES[name])
  }

  // Your other scenes, newest first, to switch to.
  renderOthers() {
    const others = this.scenes.filter(s => s.id !== this.scene.id).slice(0, 5)
    this.othersTarget.replaceChildren(...others.map(s => {
      const b = el("button", "scene-card")
      b.dataset.action = "editor#openScene shell#show"
      b.dataset.editorIdParam = s.id
      b.dataset.shellViewParam = "code"
      const text = el("div", "stack stack--6")
      text.append(el("span", "scene-card__name", s.name), el("span", "mono-sm c-faint", `edited ${ago(Date.parse(s.edited_at))}`))
      b.append(el("div", "scene-card__thumb"), text)
      return b
    }))
  }

  async newScene() {
    await this.save()
    this.switchTo({ id: null })
    this.replaceCode(BLANK)
  }

  async openScene({ params: { id } }) {
    await this.save()
    const response = await fetch(`${this.scenesUrlValue}/${id}`, { headers: { Accept: "application/json" } })
    if (!response.ok) return this.setSaved("couldn’t open that scene", "red")
    const scene = await response.json()
    this.switchTo(scene)
    this.cursorLine = scene.cursor_line ?? null
    this.editedAt = Date.parse(scene.edited_at)
    // Opening isn't an edit: no save, and it stays where it is in your list
    this.opening = true
    try { this.replaceCode(scene.code) } finally { this.opening = false }
    if (this.cursorLine) this.editor.revealLine(this.cursorLine)
  }

  switchTo(scene) {
    this.scene = { id: scene.id ?? null, status: scene.status ?? "making", seconds: scene.seconds ?? 0 }
    this.cursorMoved = false
    this.showSceneInUrl()
    this.renderOthers()
    this.setSaved("saved", "green")
    this.showShip()
    // So whatever shows this video's time (heartbeat_controller) catches up now
    this.dispatch("switched", { detail: { id: this.scene.id } })
  }

  // ---------------------------------------------------------------------------
  // Export: the whole video, every scene in order, as an MP4 (editor/exporter)
  // ---------------------------------------------------------------------------

  async exportVideo() {
    if (this.exporting || !this.editor) return
    this.exporting = true
    const button = this.exportButtonTarget
    const idle = button.innerHTML // "Export MP4", its first word in a span that narrow screens hide
    const code = this.editor.code
    const scene = this.scene
    button.disabled = true
    try {
      const { exportVideo } = await import("editor/exporter")
      const { blob, seconds } = await exportVideo({
        code, workerUrl: this.workerValue, manimUrl: this.manimValue, texUrl: this.texValue, fps: Number(this.fpsTarget.value),
        onProgress: text => { button.textContent = text },
      })
      // Kept for shipping: what was exported, from which code
      this.exported = { blob, seconds, code, sceneId: scene.id }
      this.dispatch("exported", { detail: this.exported })
      const link = document.createElement("a")
      link.href = URL.createObjectURL(blob)
      link.download = `${this.sceneName || "video"}.mp4`
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
      button.textContent = `Exported ${seconds.toFixed(1)}s`
    } catch (error) {
      button.innerHTML = idle
      this.showError(`Export failed: ${error.message}`, null, "")
    } finally {
      button.disabled = false
      this.exporting = false
    }
  }

  // ---------------------------------------------------------------------------
  // Shipping: once a video has its hours, export it and send it for review (ShipsController). Shipped, it's locked.
  // ---------------------------------------------------------------------------

  showShip() {
    const { id, status, seconds } = this.scene
    const button = this.shipButtonTarget
    this.editor?.setLocked(status !== "making")
    button.hidden = !id
    if (this.hasDevApproveTarget) this.devApproveTarget.hidden = status !== "in_review"
    if (status !== "making") this.setSaved("locked", "green")
    if (status === "approved") return this.setShip("Approved ✓", true)
    if (status === "in_review") return this.setShip("Shipped · in review", true)
    const left = this.minShipSeconds - seconds
    if (left > 0) return this.setShip(`Ship · ${duration(left)} to go`, true, `A video needs ${duration(this.minShipSeconds)} on it to ship`)
    this.setShip("Ship", false)
  }

  setShip(text, disabled, title = "") {
    const button = this.shipButtonTarget
    button.textContent = text
    button.disabled = disabled
    button.title = title
    button.dataset.status = this.scene.status
  }

  openShip() {
    if (this.shipButtonTarget.disabled) return
    this.shipProgressTarget.textContent = ""
    this.shipGoTarget.disabled = false
    this.shipDialogTarget.showModal()
    this.shipNoteTarget.focus()
  }

  closeShip() {
    if (!this.shipping) this.shipDialogTarget.close()
  }

  async ship() {
    if (this.shipping || this.exporting) return
    const scene = this.scene
    const note = this.shipNoteTarget.value.trim()
    if (!note) return this.shipNoteTarget.focus()
    this.shipping = true
    this.shipGoTarget.disabled = true
    const progress = text => { this.shipProgressTarget.textContent = text }
    try {
      await this.save()
      const code = this.editor.code
      let video = this.exported?.code === code && this.exported.sceneId === scene.id ? this.exported.blob : null
      if (!video) {
        const { exportVideo } = await import("editor/exporter")
        ;({ blob: video } = await exportVideo({ code, workerUrl: this.workerValue, manimUrl: this.manimValue, texUrl: this.texValue, fps: Number(this.fpsTarget.value), onProgress: progress }))
      }
      progress(`uploading ${(video.size / 1e6).toFixed(1)} MB`)
      const form = new FormData()
      form.append("video", video, `${this.sceneName || "video"}.mp4`)
      form.append("note", note)
      const response = await fetch(`${this.scenesUrlValue}/${scene.id}/ship`, {
        method: "POST", body: form,
        headers: { Accept: "application/json", "X-CSRF-Token": document.querySelector("meta[name=csrf-token]")?.content },
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error ?? `couldn't ship (${response.status})`)
      Object.assign(scene, { status: body.status, seconds: body.seconds })
      this.shipping = false
      this.shipDialogTarget.close()
      if (scene === this.scene) this.showShip()
      this.dispatch("shipped", { detail: { id: scene.id } })
    } catch (error) {
      progress(error.message)
      this.shipGoTarget.disabled = false
    } finally {
      this.shipping = false
    }
  }

  // Development only, until review is built: approves the open video (DevController#approve)
  async devApprove() {
    const response = await fetch(`/dev/approve/${this.scene.id}`, {
      method: "POST", headers: { "X-CSRF-Token": document.querySelector("meta[name=csrf-token]")?.content },
    })
    if (response.ok) { this.scene.status = "approved"; this.showShip() }
  }

  // ---------------------------------------------------------------------------
  // Saving: every edit, once typing stops, to the server (ScenesController)
  // ---------------------------------------------------------------------------

  edited() {
    this.editedAt = Date.now()
    this.unsaved = true
    this.setSaved("saving…", "yellow")
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => this.save(), SAVE_MS)
  }

  // Sends what's unsaved, after any save already on its way (so a scene's first save, which makes it, comes first).
  save({ keepalive = false } = {}) {
    clearTimeout(this.saveTimer)
    if (!this.editor || !(this.unsaved || (this.cursorMoved && this.scene.id))) return this.saving
    // A shipped video stays as it shipped
    if (this.scene.status !== "making") { this.unsaved = this.cursorMoved = false; return this.saving }
    const scene = this.scene
    const body = JSON.stringify({ scene: { code: this.editor.code, cursor_line: this.cursorLine } })
    this.unsaved = this.cursorMoved = false
    this.saving = this.saving.then(async () => {
      const response = await fetch(scene.id ? `${this.scenesUrlValue}/${scene.id}` : this.scenesUrlValue, {
        method: scene.id ? "PATCH" : "POST", body, keepalive,
        headers: { "Content-Type": "application/json", Accept: "application/json",
          "X-CSRF-Token": document.querySelector("meta[name=csrf-token]")?.content },
      })
      if (!response.ok) throw new Error(`save failed: ${response.status}`)
      const saved = await response.json()
      if (!scene.id) {
        scene.id = saved.id
        forget(OLD_KEYS)
        if (scene === this.scene) { this.dispatch("switched", { detail: { id: scene.id } }); this.showShip() }
      }
      this.scenes = [saved, ...this.scenes.filter(s => s.id !== saved.id)]
      if (scene === this.scene) {
        this.showSceneInUrl()
        if (!this.unsaved) this.setSaved("saved", "green")
      }
      this.renderOthers()
      // For whoever keeps something else of the scene's up to date (goal_controller's picture of it)
      if (scene === this.scene) this.dispatch("saved", { detail: { id: scene.id } })
    }).catch(() => {
      // Tried again on the next edit
      if (scene === this.scene) { this.unsaved = true; this.setSaved("couldn’t save · trying again on your next edit", "red") }
    })
    return this.saving
  }

  // Saving is quiet when it works: only a failure shows, as a red line under the title
  setSaved(text, color) {
    this.savedTarget.hidden = color !== "red"
    this.savedTarget.textContent = color === "red" ? text : ""
  }

  // A reload opens the same scene
  showSceneInUrl() {
    const url = new URL(location.href)
    if (this.scene.id) url.searchParams.set("scene", this.scene.id)
    else url.searchParams.delete("scene")
    history.replaceState(history.state, "", url)
  }

  replaceCode(code) {
    if (!this.editor) return
    this.sceneName = null
    this.clearRetime()
    this.editor.setDoc(code)
    this.setFrame(0)
    this.setPlaying(true)
  }

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------

  // Plays from the animation on this line, once the code as it is now has rendered (π's chips: you see what the
  // line you just got does, not the whole scene again).
  playFrom(line) {
    this.playFromLine = line
  }

  playFromWaiting() {
    const section = this.playFromLine && this.store.sections.find(s => s.line === this.playFromLine)
    this.playFromLine = null
    if (!section) return
    this.setFrame(section.start)
    this.setPlaying(true)
  }

  seek({ params: { seconds } }) {
    this.setPlaying(false)
    this.setFrame(Math.round(seconds * (this.store?.fps ?? 30)))
  }

  pickScene() {
    this.sceneName = this.sceneTarget.value
    if (this.editor) this.requestRun(this.editor.code)
  }

  changeFps() {
    const t = this.store ? this.frame / this.store.fps : 0
    if (this.editor) this.requestRun(this.editor.code)
    this.frame = Math.round(t * Number(this.fpsTarget.value))
  }

  toggle() {
    this.setPlaying(!this.playing)
  }

  key(e) {
    if (this.view === "home" || e.target.closest(".cm-editor, select, input, textarea")) return
    if (e.code === "Space") {
      e.preventDefault()
      this.setPlaying(!this.playing)
    } else if (e.code === "ArrowRight" || e.code === "ArrowLeft") {
      e.preventDefault()
      this.setPlaying(false)
      const step = (e.shiftKey ? 10 : 1) * (e.code === "ArrowRight" ? 1 : -1)
      this.setFrame(this.frame + step)
    }
  }

  // Timeline scrubbing
  scrubTo(clientX) {
    if (!this.store) return
    const x = clientX - this.timelineTarget.getBoundingClientRect().left
    this.setFrame(Math.max(0, Math.min(this.store.length - 1, Math.floor((x / this.pps) * this.store.fps))))
  }

  // Pressing on the track moves the playhead there (and drags it). The track captures the pointer, so a click on a
  // clip lands on the track rather than the clip: a press that doesn't travel is that click, and picks the clip's line.
  scrub(e) {
    const track = this.timelineTarget
    const line = Number(e.target.closest("[data-editor-line-param]")?.dataset.editorLineParam) || null
    const x0 = e.clientX, y0 = e.clientY
    // Stacked, a finger dragging over the track scrolls the lanes (up and down, or sideways), so only a tap moves the
    // playhead there and picks the clip under it. On the ruler, a finger scrubs, as the mouse does.
    if (e.pointerType === "touch" && this.stacked && !e.target.closest(".tl__rulerbox")) {
      const tap = ev => {
        track.removeEventListener("pointerup", tap)
        track.removeEventListener("pointercancel", tap)
        if (ev.type !== "pointerup" || Math.hypot(ev.clientX - x0, ev.clientY - y0) >= 10) return
        this.setPlaying(false)
        this.scrubTo(ev.clientX)
        if (line) this.pickLine({ params: { line } })
      }
      track.addEventListener("pointerup", tap)
      track.addEventListener("pointercancel", tap)
      return
    }
    this.setPlaying(false)
    this.scrubbing = true
    try { track.setPointerCapture(e.pointerId) } catch { /* not a live pointer */ }
    this.scrubTo(e.clientX)
    const move = ev => this.scrubTo(ev.clientX)
    const up = ev => {
      track.removeEventListener("pointermove", move)
      track.removeEventListener("pointerup", up)
      track.removeEventListener("pointercancel", up)
      this.scrubbing = false
      if (ev.type === "pointerup" && line && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) this.pickLine({ params: { line } })
      else if (!document.elementFromPoint(ev.clientX, ev.clientY)?.closest(".tl__lanes, .tl__names")) this.unpeekSoon()
    }
    track.addEventListener("pointermove", move)
    track.addEventListener("pointerup", up)
    track.addEventListener("pointercancel", up)
  }

  // Canvas <-> code
  // The thing in the preview under the pointer: it peeks at its line once the pointer rests, as a clip does
  lineAtStage(e) {
    const r = this.stageTarget.getBoundingClientRect()
    return this.renderer.hitTest(this.store?.frames[this.frame], e.clientX - r.left, e.clientY - r.top)
  }

  hover(e) {
    const line = this.lineAtStage(e)
    if (!this.retiming) this.peekWhenStill(line)
    this.stageTarget.style.cursor = line ? "pointer" : "default"
    const tip = this.tooltipTarget
    tip.hidden = !line || !this.editor
    if (tip.hidden) return
    const text = this.editor.lineText(line).trim()
    tip.textContent = `L${line}  ${text.length > 60 ? text.slice(0, 57) + "…" : text}`
    const wrapRect = this.wrapTarget.getBoundingClientRect()
    const x = e.clientX - wrapRect.left
    const flip = x + 14 + tip.offsetWidth > wrapRect.width
    tip.style.left = `${flip ? x - 14 - tip.offsetWidth : x + 14}px`
    tip.style.top = `${e.clientY - wrapRect.top + 14}px`
  }

  unhover() {
    this.tooltipTarget.hidden = true
    this.unpeekSoon()
  }

  // Clicking something in the preview: its line, the way clicking a clip goes to one (a glide, not a jump), whether
  // or not the pointer rested on it long enough to peek
  jump(e) {
    const line = this.lineAtStage(e)
    if (line) this.pickLine({ params: { line } })
  }
}

// "2h 05m", or "40m" under an hour
function duration(seconds) {
  const minutes = Math.ceil(seconds / 60)
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`
}

// A string's width in a CSS font, measured once
const textWidths = new Map()
function textWidth(text, font) {
  const key = `${font}|${text}`
  if (!textWidths.has(key)) {
    textWidth.ctx ??= document.createElement("canvas").getContext("2d")
    textWidth.ctx.font = font
    textWidths.set(key, textWidth.ctx.measureText(text).width)
  }
  return textWidths.get(key)
}

// Everything the timeline draws from a bake, to tell whether a new bake would draw it any differently
// Whether a point is on an element's text itself, not the empty room beside or after its lines
function overText(el, x, y) {
  const range = document.createRange()
  range.selectNodeContents(el)
  return [...range.getClientRects()].some(r => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)
}

// A name Python would take for a variable (not a keyword, which would break the code)
const PY_KEYWORDS = new Set(("False None True and as assert async await break class continue def del elif else except " +
  "finally for from global if import in is lambda nonlocal not or pass raise return try while with yield").split(" "))
function isIdentifier(text) {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(text) && !PY_KEYWORDS.has(text)
}

function timelineSig(store) {
  return JSON.stringify([store.fps, store.length, store.sections, store.adds, store.names, store.values])
}
