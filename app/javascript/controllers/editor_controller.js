import { Controller } from "@hotwired/stimulus"
import { EXAMPLES } from "editor/examples"
import { FrameStore } from "editor/frames"
import { highlightLine } from "editor/highlight"
import { Renderer } from "editor/renderer"
import { CALL_ARGS, MAKE_ARGS, MAKE_POSITIONAL, METHOD_ARG, defaultOf, makeDefaultOf, evaluate, kwargChange, scrubValue, summary, turnWords } from "editor/args"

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
// Zoomed out, a few minutes of scene fit across the timeline; zoomed in, a frame at 30 fps is a few pixels wide
const PPS_MIN = 2, PPS_MAX = 160, PPS_DEFAULT = 40
const ppsFromSlider = v => PPS_MIN * (PPS_MAX / PPS_MIN) ** (v / 100)
const sliderFromPps = pps => (100 * Math.log(pps / PPS_MIN)) / Math.log(PPS_MAX / PPS_MIN)
// Ruler steps, in seconds: the smallest that keeps ticks this far apart
const TICK_STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300]
const TICK_GAP_PX = 56
const NAME_FIELD_SIDES = 10 // a lane name's rename field (.tl__name-input): 4px padding and a 1px border each side
// What the timeline's "+" offers: [label, the name it starts with, the code it writes]. Only what the in-browser manim
// (app/assets/python/manim.py) can draw, each with a default that shows something.
// [label, the name it starts with, the code, what it is in plain English]
const INSERTABLE = [
  ["Shapes", [
    ["Circle", "circle", "Circle()", "a circle"], ["Square", "square", "Square()", "a square"], ["Rectangle", "rectangle", "Rectangle()", "a rectangle"],
    ["Triangle", "triangle", "Triangle()", "a triangle"], ["RegularPolygon", "polygon", "RegularPolygon(n=6)", "a hexagon (a polygon with 6 equal sides)"], ["Star", "star", "Star()", "a five-pointed star"],
    ["Ellipse", "ellipse", "Ellipse()", "an ellipse"], ["Arc", "arc", "Arc()", "an arc (a piece of a circle)"], ["Dot", "dot", "Dot()", "a small dot"],
    ["RoundedRectangle", "box", "RoundedRectangle()", "a rectangle with rounded corners"], ["Annulus", "ring", "Annulus()", "a ring"],
  ]],
  ["Lines", [
    ["Line", "line", "Line(LEFT, RIGHT)", "a line from left to right"], ["Arrow", "arrow", "Arrow(LEFT, RIGHT)", "an arrow pointing right"], ["DoubleArrow", "arrows", "DoubleArrow(LEFT, RIGHT)", "an arrow with a head at each end"],
    ["DashedLine", "dashed", "DashedLine(LEFT, RIGHT)", "a dashed line"], ["Vector", "vector", "Vector(RIGHT)", "an arrow from the middle of the screen, pointing right"],
  ]],
  ["Text & math", [
    ["Text", "text", 'Text("Hello")', "the text \"Hello\""], ["MathTex", "equation", 'MathTex(r"e^{i\\pi} + 1 = 0")', "an equation, written in LaTeX"], ["Tex", "tex", 'Tex(r"Hello, $x^2$")', "text with math in it, written in LaTeX"],
    ["DecimalNumber", "number", "DecimalNumber(3.14)", "the number 3.14, which can count up or down"], ["Integer", "integer", "Integer(42)", "the whole number 42"],
  ]],
  ["Graphs", [
    ["Axes", "axes", "Axes()", "x and y axes to plot on"], ["NumberPlane", "plane", "NumberPlane()", "a coordinate grid"], ["NumberLine", "number_line", "NumberLine()", "a number line"],
  ]],
  ["Groups & values", [
    ["VGroup", "group", "VGroup()", "an empty group to put things in"], ["ValueTracker", "tracker", "ValueTracker(0)", "a number other things can follow as it changes"],
  ]],
]

// What the timeline offers to do to a lane's object at a moment (editor_controller openAddMenu): bring it in when it
// isn't on screen then, or change, point at or take it out when it is. Each is a manim call, fn(n, …) or
// n.animate.method(…), whose arguments (editor/args) are offered once it's picked, init the ones written to begin with.
// does(n, v) says what it does with the values v (code, null for unwritten); tag(v) is what about it changes (the tag
// on it in the preview).
const say = (name, code, fallback) => summary(name, code) ?? fallback
const BRING_IN = [
  { label: "Create", fn: "Create", does: n => `draws ${n} on, line by line`, tag: () => "drawn on" },
  { label: "Write", fn: "Write", does: n => `writes ${n} on, as if by hand`, tag: () => "written on" },
  {
    label: "FadeIn", fn: "FadeIn", does: (n, v) => `fades ${n} in${v.shift ? `, drifting by ${say("shift", v.shift)}` : ""}${v.scale ? `, from ×${say("scale", v.scale)} its size` : ""}`,
    tag: v => `opacity 0 → 1${v.shift ? " · moving" : ""}`,
  },
  { label: "GrowFromCenter", fn: "GrowFromCenter", does: n => `grows ${n} out from its middle`, tag: () => "scale 0 → 1" },
  { label: "SpinIn", fn: "SpinInFromNothing", does: n => `spins ${n} in from nothing`, tag: () => "scale 0 → 1 · spin" },
]
const CHANGE = [
  { label: "Move", method: "shift", init: { vector: "RIGHT" }, does: (n, v) => `slides ${n} by ${say("vector", v.vector)}`, tag: v => `position + ${say("vector", v.vector)}` },
  { label: "Move to", method: "move_to", init: { point_or_mobject: "ORIGIN" }, does: (n, v) => `slides ${n} to ${say("point_or_mobject", v.point_or_mobject)}`, tag: v => `position → ${say("point_or_mobject", v.point_or_mobject)}` },
  { label: "Rotate", fn: "Rotate", init: { angle: "PI / 2" }, does: (n, v) => `turns ${n} ${turnWords(v.angle ?? "PI")}`, tag: v => `rotation ${say("angle", v.angle ?? "PI")}` },
  { label: "Scale", method: "scale", init: { scale_factor: "1.5" }, does: (n, v) => `scales ${n} by ×${say("scale_factor", v.scale_factor)}`, tag: v => `scale ×${say("scale_factor", v.scale_factor)}` },
  { label: "Color", method: "set_color", init: { color: "YELLOW" }, does: (n, v) => `turns ${n} ${say("color", v.color)}`, tag: v => `color → ${say("color", v.color)}` },
]
const POINT_AT = [
  { label: "Indicate", fn: "Indicate", does: (n, v) => `makes ${n} pulse bigger and ${say("color", v.color, "yellow")} for a moment`, tag: v => `scale ×${say("scale_factor", v.scale_factor, "1.2")} · color → ${say("color", v.color, "yellow")}, and back` },
  { label: "Circumscribe", fn: "Circumscribe", does: (n, v) => `draws a ${say("color", v.color, "yellow")} outline around ${n}, then takes it away`, tag: () => "outline drawn around" },
  { label: "Wiggle", fn: "Wiggle", does: n => `wiggles ${n}`, tag: () => "rotation · scale, wobbling" },
  { label: "Flash", fn: "Flash", does: (n, v) => `flashes ${say("color", v.color, "yellow")} lines out from ${n}`, tag: () => "lines flash out" },
]
const TAKE_OUT = [
  { label: "FadeOut", fn: "FadeOut", does: (n, v) => `fades ${n} out${v.shift ? `, drifting by ${say("shift", v.shift)}` : ""}`, tag: v => `opacity 1 → 0${v.shift ? " · moving" : ""}` },
  { label: "Uncreate", fn: "Uncreate", does: n => `undraws ${n}, the reverse of Create`, tag: () => "drawn off" },
]
const transformInto = o => ({ label: o, fn: "Transform", extra: [o], does: n => `morphs ${n} into the shape of ${o}`, tag: () => `shape → ${o}` })
const APPEAR = { label: "Appear", statement: n => `self.add(${n})`, does: n => `puts ${n} on screen all at once, with no animation,`, tag: () => "on screen, no animation" }
// Everything the add menu offers, to find one by its call or method
const CATALOGUE = [...BRING_IN, ...CHANGE, ...POINT_AT, ...TAKE_OUT]
// An entry's arguments, by manim's names for them
const entryArgs = e => (e.statement ? [] : e.fn ? CALL_ARGS[e.fn] ?? ["run_time"] : [METHOD_ARG[e.method], "run_time"])
const entryValues = e => Object.fromEntries(entryArgs(e).map(a => [a, e.init?.[a] ?? null]))
// The code an entry writes for the object n with the values v
function entryCode(e, n, v) {
  if (e.statement) return null
  if (e.fn) return `${e.fn}(${[n, ...(e.extra ?? []), ...entryArgs(e).filter(a => v[a] != null).map(a => `${a}=${v[a]}`)].join(", ")})`
  return `${n}.animate${v.run_time != null ? `(run_time=${v.run_time})` : ""}.${e.method}(${v[METHOD_ARG[e.method]]})`
}
// What a new object can be given, by kind (openInsertMenu): its color, and a shape's fill
const INSERT_ARGS = { Shapes: ["color", "fill_opacity"], Lines: ["color"], "Text & math": ["color"] }
// Arguments added to a call's own: Circle() → Circle(color=BLUE), RegularPolygon(n=6) → RegularPolygon(n=6, color=BLUE)
const withArgs = (call, args) => {
  if (!args.length) return call
  const open = call.slice(0, -1)
  return `${open}${open.endsWith("(") ? "" : ", "}${args.join(", ")})`
}

const CLIP_LABEL_MIN_CHARS = 3 // a clip label cut shorter than this (plus its ellipsis) isn't shown at all
// Off a timeline clip, the code scrolls back once the pointer has rested this long, or after the longer wait at most
const GLIDE_STIFFNESS = 180, GLIDE_DAMPING = 1 // the playhead's glide to a picked time (glideTo): critically damped, no overshoot
const PREVIEW_REST_MS = 180 // a menu choice runs as a preview once pointed at this long (passing over runs nothing)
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

const capital = t => t.charAt(0).toUpperCase() + t.slice(1)
const seconds = f => (Number.isInteger(f) ? String(f) : f.toFixed(1)) + "s"

// Changes an element's content (apply), easing its height from what it was to what it now is rather than jumping;
// fade fades the new content in. With no apply it shrinks to nothing and fades out (then done). from: a height to
// start from (0, for one appearing).
function smoothHeight(node, apply, { from = null, fade = false, done = null } = {}) {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches
  const start = from ?? node.getBoundingClientRect().height
  node.getAnimations().forEach(a => a.cancel())
  if (apply) apply()
  if (still) return done?.()
  const end = apply ? node.getBoundingClientRect().height : 0
  const frames = [{ height: `${start}px` }, { height: `${end}px` }]
  if (fade || !apply) {
    frames[0].opacity = apply ? 0 : 1
    frames[1].opacity = apply ? 1 : 0
  }
  // To or from nothing: its padding too, or it would stop at that (border-box) and pop
  const cs = getComputedStyle(node), pad = { paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom }
  if (start === 0) Object.assign(frames[0], { paddingTop: "0px", paddingBottom: "0px" }, frames[0]) && Object.assign(frames[1], pad)
  if (end === 0) Object.assign(frames[0], pad) && Object.assign(frames[1], { paddingTop: "0px", paddingBottom: "0px" })
  if (Math.abs(start - end) < 1 && !fade && apply) return done?.()
  node.style.overflow = "hidden"
  const anim = node.animate(frames, { duration: 220, easing: "cubic-bezier(.2, .7, .3, 1)" })
  anim.onfinish = () => { node.style.overflow = ""; done?.() }
  anim.oncancel = () => { node.style.overflow = "" }
}

function el(tag, className, text) {
  const e = document.createElement(tag)
  if (className) e.className = className
  if (text != null) e.textContent = text
  return e
}

// The live Manim editor: CodeMirror, a canvas, a lane timeline, and a Pyodide
// worker in between that re-bakes the scene on every edit.
export default class extends Controller {
  static targets = ["code", "error", "wrap", "stage", "tooltip", "play", "time", "total", "main", "zoom", "tlBody", "tlFrame", "corner", "rulerBox", "strip", "rulerHead", "plays", "out", "outSlot", "transport",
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
      if (this.insertMenu) this.closeInsertMenu() // a menu docks where the layout has room for it
      if (this.addMenu) this.closeAddMenu()
      if (this.editMenu) this.closeEditMenu()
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
    this.closeInsertMenu()
    this.closeAddMenu()
    this.closeEditMenu()
    clearTimeout(this.newClipTimer)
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
    this.playAfterGlide = false
    if (p) this.glide = null
    if (p && store && store.done && this.frame >= store.length - 1) this.setFrame(0)
    this.playing = p
    this.playClock = { t: performance.now(), frame: this.frame }
    this.playTarget.textContent = p ? "❚❚" : "▶"
  }

  tick(now) {
    const { store } = this
    if (this.glide && !this.playing) this.stepGlide(now)
    if (this.playing && store) {
      const f = this.playClock.frame + Math.floor(((now - this.playClock.t) / 1000) * store.fps)
      if (this.loopRange && f >= this.loopRange[1]) {
        this.setFrame(this.loopRange[0]) // a previewed moment, over again
        this.playClock = { t: now, frame: this.loopRange[0] }
      } else if (f >= store.length) {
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
    // A value being scrubbed with the playhead held: the one frame baked for it (requestSeek), until a whole bake
    // newer than it is on screen
    const shot = this.seekShot
    const seeking = shot && shot.at === frame && (this.editing?.pinned || this.previewPinned) && shot.seq > (store?.runId ?? 0)
    const src = seeking ? shot : store
    let shown = seeking ? shot.frame : store?.frames[frame]
    // A position, angle or size being scrubbed: the thing moves, turns or grows there now, the bake catching up
    // (nudgeEdited)
    const n = this.nudge
    // From where it is in the frames on screen: those of whichever bake is showing (one may land mid-drag), not the last
    const from = n && (n.baked.has(src?.code) ? n.baked.get(src.code) : n.from)
    if (shown && from != null && n.to != null && this.editing?.pinned) {
      const by = n.how === "move" ? { dx: n.to[0] - from[0], dy: n.to[1] - from[1] }
        : n.how === "turn" ? { turn: n.to - from } : { scale: from ? n.to / from : 1 }
      if (by.dx || by.dy || by.turn || (by.scale && by.scale !== 1)) shown = this.renderer.adjusted(shown, n.line, by)
    }
    this.renderer.draw(shown, src?.strings ?? [], src?.background ?? "#000", { hoverLine: this.hoverLine, cursorLine: this.cursorLine, focus: this.focus })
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
      // A clip being edited: just it (its play's bar is lit too). Otherwise every clip of the cursor's line.
      const e = this.editing
      c.el.classList.toggle("clip--cursor", e ? c.lane === e.lane && c.line === e.line : c.line === this.cursorLine)
    }
    for (const n of this.nameEls ?? []) {
      n.el.classList.toggle("tl__name--cursor", n.line === this.cursorLine)
      // The row being worked on (a spot picked on it, its menu open): its name bright white
      const busy = this.picked?.name ?? this.editing?.lane
      n.el.classList.toggle("tl__name--active", !!busy && n.el.dataset.editorNameParam === busy)
    }
    for (const b of this.playEls ?? []) {
      b.el.classList.toggle("tl__playblock--on", frame >= b.start && frame < b.end)
      b.el.classList.toggle("tl__playblock--cursor", b.line === this.cursorLine)
      b.el.classList.toggle("tl__playblock--hover", b.line === this.hoverLine)
    }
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
    // In order of first appearance. An empty one goes just under the lane made closest before it in the code, so a
    // thing added with the + (or written in by hand) sits beside its neighbour in the code, not at the bottom
    const all = [...lanes.values()]
    const rows = all.filter(l => l.first < Infinity).sort((a, b) => (a.first === b.first ? a.line - b.line : a.first - b.first))
    for (const e of all.filter(l => l.first === Infinity).sort((a, b) => a.line - b.line)) {
      let at = 0, best = -Infinity
      rows.forEach((l, i) => { if (l.line < e.line && l.line >= best) { best = l.line; at = i + 1 } })
      rows.splice(at, 0, e)
    }
    // Rows already shown keep their places (an animation added, previewed or edited mustn't send its row elsewhere,
    // under the pointer); new ones go where the order above puts them among them. A fresh page orders it all again.
    let kept = rows
    if (this.laneOrder) {
      const was = name => this.laneOrder.indexOf(name)
      const known = rows.filter(l => was(l.name) >= 0).sort((a, b) => was(a.name) - was(b.name))
      let k = 0
      kept = rows.map(l => (was(l.name) >= 0 ? known[k++] : l))
    }
    if (!this.store.preview) this.laneOrder = kept.map(l => l.name) // a preview's rows aren't the scene's yet
    return kept
  }

  // What every clip would say now, from the code as it is (the bake doesn't change with it): the timeline is drawn again
  // when this changes
  clipsSaid() {
    if (!this.laneData) return ""
    return this.laneData.map(l => {
      const made = this.madeOf(l)
      const first = l.clips.reduce((a, c) => (!a || c.start < a.start ? c : a), null)
      return l.clips.map(c => this.clipProps(c, l.name, c === first ? made : null)).join(",")
    }).join("|")
  }

  // How a lane's thing is made (editor madeAt): { fn, args }, or null
  madeOf(lane) {
    return lane.line ? this.editor?.madeAt(lane.line, lane.name) ?? null : null
  }

  // What a clip shows after its name: what's set on its animation (Rotate 90°, move_to (2.5, -1), FadeOut (0, 1)), and
  // on the clip that brings a thing in, what it's made with as written ("Hi" · 56, 1.5 · blue · 0.4). Its run_time is
  // the plays bar's.
  clipProps(c, lane, made = null) {
    const parts = []
    if (made) {
      const positional = MAKE_POSITIONAL[made.fn] ?? []
      made.args.items.filter(i => !i.name).forEach((it, k) => parts.push(summary(positional[k] ?? "", it.text)))
      for (const it of made.args.items.filter(i => i.name)) parts.push(summary(it.name, it.text))
    }
    const found = c.add ? null : this.editor?.animationsAt(c.line)
    const a = found?.anims[this.matchAnimation(found.anims, { lane, name: c.label })]
    if (a?.kind === "call") {
      a.args.items.forEach((it, k) => {
        if (it.name === "run_time" || (!it.name && k === 0)) return // its run_time, and the thing it animates
        parts.push(it.name ? summary(it.name, it.text) : it.text)
      })
    } else if (a?.kind === "animate") {
      for (const m of a.methods) {
        const v = m.args.items.find(i => !i.name)
        if (v) parts.push(summary(METHOD_ARG[m.name] ?? m.name, v.text))
      }
    }
    return parts.filter(Boolean).join(" · ")
  }

  // A lane's name in the column: the name alone, and the line it's made on when hovered
  nameButton({ name, line }) {
    const b = el("button", "tl__name", name)
    b.title = `${name} · line ${line}`
    b.dataset.action = "editor#nameClick pointerenter->editor#nameHover pointerleave->editor#nameUnhover"
    b.dataset.editorLineParam = line
    b.dataset.editorNameParam = name
    if (this.store?.values[name]) b.classList.add("tl__name--tall")
    return b
  }

  renderTimeline() {
    this.timelineDirty = false
    const { store } = this
    if (!store) return
    const total = Math.max(1, store.length)
    const px = f => `${this.px(f)}px`
    const lanes = this.lanes()
    this.laneData = lanes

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
    // Manim's time is its play()s and wait()s one after another: a faint line down the whole timeline where each ends,
    // and in the plays bar a block for each, its length in it and its right edge the handle that changes it
    this.dividerEls = store.sections.map((s, i) => {
      const d = el("div", "tl__divider")
      d.style.left = px(s.end)
      this.waitsTarget.append(d)
      return { el: d, start: s.end, end: s.end, section: i, edge: true }
    })
    // Where a new play can go: after the last block of each statement in construct() (a loop's last turn, not
    // between its turns). Each lane gets a + there (renderTimeline, below)
    this.gapAt = store.sections.flatMap((s, i) => {
      const range = this.editor?.statementLines(s.line), next = store.sections[i + 1]
      if (!range) return []
      return next && next.line >= range[0] && next.line <= range[1] ? [] : [i]
    })
    this.playEls = store.sections.map((s, i) => {
      const b = el("div", `tl__playblock${s.clips.length ? "" : " tl__playblock--wait"}`)
      b.style.left = px(s.start)
      b.title = `line ${s.line}: ${s.clips.length ? s.label : "wait"}. Drag its right edge to change how long it takes.`
      b.dataset.editorLineParam = s.line // pointed at, the code peeks at its line; clicked, goes there (as a clip does)
      const dur = el("span", "tl__playblock-dur", seconds(Math.round(((s.end - s.start) / store.fps) * 10) / 10))
      const handle = el("span", "tl__playblock-handle")
      handle.dataset.action = "pointerdown->editor#retime"
      handle.dataset.editorSectionParam = i
      handle.title = `Drag to change how long it takes (line ${s.line})`
      b.append(dur, handle)
      return { el: b, start: s.start, end: s.end, section: i, dur, line: s.line }
    })
    this.playsTarget.replaceChildren(...this.playEls.map(b => b.el))

    // Names already shown: a lane not among them is new, and grows in (none on the first drawing)
    const shown = this.drawnOnce ? new Set([...this.laneNamesTarget.querySelectorAll(":scope > .tl__name")].map(n => n.dataset.editorNameParam ?? n.value)) : null
    this.drawnOnce = true
    this.clipEls = []
    this.nameEls = []
    this.gapEls = []
    const fresh = [] // the clip just added from the timeline's menu, which grows in
    this.laneNamesTarget.replaceChildren(...lanes.map(l => {
      const name = this.nameButton(l)
      this.nameEls.push({ el: name, line: l.line })
      return name
    }))
    this.placePluses()
    this.lanesTarget.replaceChildren(...lanes.map(l => {
      const row = el("div", "tl__lane")
      const made = this.madeOf(l)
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
      const first = l.clips.reduce((a, c) => (!a || c.start < a.start ? c : a), null) // where it comes in
      for (const c of l.clips) {
        const clip = el("div", `clip clip--${clipKind(c.label)}${values ? " clip--ghost" : ""}`)
        clip.style.left = px(c.start)
        clip.title = `line ${c.line}: ${c.label}`
        clip.dataset.editorLineParam = c.line
        const label = el("span", "clip__label", c.label) // its length is in the plays bar, with its play's
        const props = this.clipProps(c, l.name, c === first ? made : null)
        if (props) label.append(el("span", "clip__props", ` ${props}`))
        clip.append(label)
        row.append(clip)
        if (this.newClip && !c.add && l.name === this.newClip.lane && c.line === this.newClip.line) fresh.push(clip)
        this.clipEls.push({ el: clip, start: c.start, end: c.end, section: c.section, line: c.line, label, lane: l.name, name: c.label, add: !!c.add, creates: c === first })
      }
      // On each border where a new play can go, a +: clicked, a new play there (a click in the cell joins that play)
      for (const i of this.gapAt) {
        const sec = store.sections[i]
        const g = el("button", "tl__newplay")
        g.type = "button"
        g.dataset.section = i
        g.style.left = px(sec.end)
        g.title = g.ariaLabel = `Animate ${l.name} in a new play after line ${sec.line}`
        row.append(g)
        this.gapEls.push({ el: g, start: sec.end, end: sec.end, section: i, edge: true })
      }
      return row
    }))
    this.trackWidth = null
    this.sizeTrack()
    for (const c of this.clipEls) this.sizeClip(c, c.end - c.start)
    for (const b of this.playEls) this.sizePlay(b, b.end - b.start)
    this.previewRetime()
    this.laneNamesTarget.scrollTop = this.tlBodyTarget.scrollTop
    if (shown) lanes.forEach((l, k) => { if (!shown.has(l.name)) growIn(this.nameEls[k].el, this.lanesTarget.children[k]) })
    if (fresh.length) {
      this.newClip = null
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
        for (const c of fresh) c.animate([{ opacity: 0, transform: "scaleX(.3)" }, { opacity: 1, transform: "none" }],
          { duration: 260, easing: "cubic-bezier(.2, .7, .3, 1)" })
      }
    }
    // The picked spot, again on the lanes just drawn (if its lane and block are still there)
    if (this.picked && !this.previewing) { // (a preview's timeline is the menu's own doing: the spot stays as it was)
      const row = lanes.findIndex(l => l.name === this.picked.name)
      const spot = row >= 0 && store.sections.length > this.picked.section ? this.spotFor(row, lanes[row], this.picked.section) : null
      if (spot && (spot.join || spot.after)) {
        spot.mode = spot[this.picked.mode === "join" ? "join" : "after"] ? this.picked.mode : spot.join ? "join" : "new"
        spot.at = this.picked.at // the moment clicked
        this.picked = spot
        this.drawGhost()
      } else this.clearPick()
    }
    if (this.mark && this.addMenu) this.drawMark() // the menu's mode on the new clips (after the spot's own ghost)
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
  // Adding a thing: hovering the gap between two lane names fades in a "+" on the column's edge (an overlay, so
  // nothing moves). It opens a menu of what manim can make; the choice goes into the code just after the row above's
  // statement (or first in construct(), above the top row), shows as a new row where you clicked, and its name opens
  // for typing, the generic one (square2, say) selected.
  // ---------------------------------------------------------------------------

  // A "+" in every gap between lane names, above the first and below the last too, centred in the column (an overlay:
  // nothing moves). Hidden until you point at a name, when the two around it show; while a name is being renamed its
  // two stand a little apart, bigger and brighter. Drawn again when the rows change.
  placePluses() {
    const names = this.laneNamesTarget
    names.querySelectorAll(":scope > .tl__gap").forEach(g => g.remove())
    const rows = [...names.querySelectorAll(":scope > .tl__name")]
    // Exact positions (rows can sit between pixels, which offsetTop rounds), in the column's scrolled space
    const origin = names.getBoundingClientRect().top - names.scrollTop
    const top = r => r.getBoundingClientRect().top - origin, bottom = r => r.getBoundingClientRect().bottom - origin
    for (let j = 0; j <= rows.length && rows.length; j++) {
      const above = rows[j - 1], below = rows[j]
      const y = !above ? top(below) / 2
        : !below ? bottom(above) + 6
        : (bottom(above) + top(below)) / 2
      const gap = el("button", "tl__gap") // a heavy plus, drawn in CSS so it sits dead centre (app.css)
      gap.type = "button"
      gap.style.top = `${y}px`
      gap.title = "Add something here"
      const name = r => r?.dataset.editorNameParam ?? r?.value
      gap.setAttribute("aria-label", above ? `Add something after ${name(above)}` : `Add something before ${name(below)}`)
      gap.addEventListener("click", e => { e.stopPropagation(); this.openInsertMenu(j, gap) })
      names.append(gap)
    }
  }

  // The "+" above a row and the one below it
  gapsAround(row) {
    const names = this.laneNamesTarget
    const k = [...names.querySelectorAll(":scope > .tl__name")].indexOf(row)
    const gaps = [...names.querySelectorAll(":scope > .tl__gap")]
    return k < 0 ? [] : [gaps[k], gaps[k + 1]]
  }

  clearGaps() {
    for (const g of this.laneNamesTarget.querySelectorAll(":scope > .tl__gap")) g.classList.remove("tl__gap--near", "tl__gap--up", "tl__gap--down")
  }

  openInsertMenu(at, anchorEl) {
    const same = this.menuAnchor === anchorEl
    if (this.insertMenu) this.closeInsertMenu(true)
    this.closeAddMenu(true) // one menu at a time
    this.closeEditMenu(true)
    if (same) return // its + again: just closes
    // Where it goes in the code: after the statement of the row above, or first in construct() for the top
    const anchor = at > 0 && this.nameEls[at - 1] ? { line: this.nameEls[at - 1].line, where: "after" } : { line: -1, where: "before" }
    const menu = this.menuShell("Add to the scene")
    const above = at > 0 ? this.nameEls[at - 1]?.el.dataset.editorNameParam : null
    const where = above ? `on the line after ${above}'s` : "at the top of construct()"
    menu.settled = () => `Add something new to the scene, made ${where}.`
    let pick = null // { thing: [label, base, code, what], args, v }
    const codeOf = (code, args, v) => withArgs(code, args.filter(a => v[a] != null).map(a => `${a}=${v[a]}`))
    const textOf = ([, base, , what], args, v) => {
      const looks = `${v.color ? `, in ${say("color", v.color)}` : ""}${v.fill_opacity ? `, filled in (${say("fill_opacity", v.fill_opacity)})` : ""}`
      const later = base === "tracker" ? "It's never drawn." : "It stays off screen until something brings it in."
      return `Makes ${what}${looks}, called ${this.uniqueName(base)}, ${where}. ${later}`
    }
    const planOf = ([, base, code], args, v) => this.editor?.planStatement(`${this.uniqueName(base)} = ${codeOf(code, args, v)}`, anchor.line, anchor.where)
    const lookAt = (thing, args, v, preview = true) => {
      menu.say(textOf(thing, args, v))
      if (preview) this.previewChange(planOf(thing, args, v))
    }
    const showThings = () => {
      const rows = INSERTABLE.map(([group, items]) => this.menuGroup(group, items.map(thing => {
        const b = this.menuButton(thing[0], thing[2])
        const args = INSERT_ARGS[group] ?? []
        const blank = () => Object.fromEntries(args.map(a => [a, null]))
        this.menuOption(menu, b, () => lookAt(thing, args, blank(), false), () => choose(thing, args, b))
        return b
      })))
      this.menuStage(menu, rows)
    }
    const choose = (thing, args, from) => {
      pick = { thing, args, v: Object.fromEntries(args.map(a => [a, null])) }
      this.menuChip(menu, 0, thing[0], from, clear)
      menu.current = () => lookAt(pick.thing, pick.args, pick.v)
      menu.commit = () => {
        this.endPreview(false) // the edit itself runs the scene
        this.closeInsertMenu()
        this.insertThing({ base: pick.thing[1], code: codeOf(pick.thing[2], pick.args, pick.v) }, at, anchor)
      }
      this.menuReady(menu, `Add ${thing[0]}`)
      menu.current()
      this.menuStage(menu, this.argPanel(menu, {
        names: args, get: a => pick.v[a], base: a => (a === "fill_opacity" ? "0.5" : a === "color" ? "BLUE" : null),
        set: (a, code) => { pick.v[a] = code; menu.current() },
        where: () => this.ghostAt(),
      }))
    }
    const clear = () => {
      pick = null
      this.menuUnchoose(menu, 0)
      showThings()
    }
    menu.say(menu.settled())
    showThings()
    this.insertMenu = menu
    this.dockMenu(menu, () => this.closeInsertMenu())
    this.menuAnchor = anchorEl
    anchorEl.classList.add("tl__gap--open")
    this.menuOutside = ev => { if (!menu.contains(ev.target) && ev.target !== anchorEl) this.closeInsertMenu() }
    document.addEventListener("pointerdown", this.menuOutside, true)
  }

  closeInsertMenu(instant = false) {
    if (!this.insertMenu) return
    document.removeEventListener("pointerdown", this.menuOutside, true)
    const menu = this.insertMenu
    menu.unshowArgs?.()
    this.insertMenu = null
    this.undockMenu(menu, instant)
    this.menuAnchor?.classList.remove("tl__gap--open")
    setTimeout(() => { this.menuAnchor = null }) // after the click that closed it, so that click doesn't reopen it
  }

  // A name not yet used in the code: the base itself, or base2, base3…
  uniqueName(base) {
    let name = base
    for (let n = 2; this.editor?.usesName(name); n++) name = `${base}${n}`
    return name
  }

  insertThing({ base, code }, at, anchor) {
    if (!this.editor) return
    const name = this.uniqueName(base)
    const line = this.editor.insertStatement(`${name} = ${code}`, anchor.line, anchor.where)
    if (!line) return
    // Its row, where you clicked, until the next bake draws the timeline again; the rows under it moved down a line
    for (const n of this.nameEls) if (n.line >= line && n.el.dataset.editorNameParam !== name) n.line++
    // (A preview of this very line may have drawn its row already: that row is the one)
    const shown = this.nameEls.find(n => n.el.dataset.editorNameParam === name)
    let button = shown?.el
    if (shown) {
      shown.line = line
      at = this.nameEls.indexOf(shown)
    } else {
      button = this.nameButton({ name, line })
      this.laneNamesTarget.insertBefore(button, this.laneNamesTarget.children[at] ?? null)
      this.lanesTarget.insertBefore(el("div", "tl__lane"), this.lanesTarget.children[at] ?? null)
      this.nameEls.splice(at, 0, { el: button, line })
    }
    this.placePluses()
    this.timelineDirty = true
    this.unpeek(false)
    this.editor.placeCursor(line) // the new line, glided into view
    this.startRename(button, name, line)
    if (!shown) growIn(this.renaming?.input ?? button, this.lanesTarget.children[at])
  }

  // ---------------------------------------------------------------------------
  // Adding an animation to a lane. A scene's time is its self.play()s and waits, one after another, so a spot on a
  // lane is one of those blocks: tapping (or clicking) a lane's empty space picks the block there and shows it as a
  // ghost clip and opens the add menu, which offers to join that play (its animations all start together) or to start
  // a new play after it, and then animations that suit whether the thing is on screen at that moment.
  // ---------------------------------------------------------------------------

  // The spot on a lane at a point in time: the block there (the last one, past the end), or null if nothing can go there
  spotAt(row, clientX) {
    const lane = this.laneData?.[row]
    if (!lane || !this.store || !this.editor) return null
    const f = ((clientX - this.timelineTarget.getBoundingClientRect().left) / this.pps) * this.store.fps
    const secs = this.store.sections
    let i = secs.findIndex(s => f >= s.start && f < s.end)
    if (i < 0) i = f < 0 ? 0 : secs.length - 1
    return this.spotFor(row, lane, i)
  }

  spotFor(row, lane, i) {
    const secs = this.store.sections, s = secs[i], name = lane.name
    // Nothing plays yet: a first play, just after the thing is made
    if (!s) return { row, name, section: -1, join: null, why: "there's no play here yet", after: { line: lane.line, at: 0, onScreen: false } }
    let join = null, why = null
    if (!s.clips.length) why = "this is a wait, not a play"
    else {
      // Every block this line plays (a loop's turns): joining it changes them all
      const turns = secs.filter(x => x.line === s.line)
      const play = this.editor.playAt(s.line)
      if (play.insertAt == null) why = play.why
      else if (turns.some(x => x.clips.some(c => c.lane === name))) why = `${name} already animates in this play${turns.length > 1 ? " (in one of its turns)" : ""}`
      else join = {
        line: s.line, start: s.start, end: s.end, label: s.label, onScreen: !!s.on_start?.includes(name),
        repeats: turns.length, blocks: turns.map(x => [x.start, x.end]),
      }
    }
    // A new play goes after the construct() statement this block is part of: a loop plays all of its turns first
    const range = this.editor.statementLines(s.line)
    let after = null
    if (range) {
      let j = i
      while (secs[j + 1] && secs[j + 1].line >= range[0] && secs[j + 1].line <= range[1]) j++
      after = { line: range[1], at: secs[j].end, label: secs[j].label, onScreen: !!secs[j].on_end?.includes(name) }
    }
    if (!join && !after) return null
    return { row, name, section: i, join, why, after }
  }

  atTime(frame) {
    return seconds(Math.round((frame / (this.store?.fps ?? 30)) * 10) / 10)
  }

  // Picks the spot under a tap or click on a lane's empty space (anything else lets go of it)
  pickSpot(target, clientX) {
    const row = target?.closest?.(".tl__lane")
    if (!row || target.closest(".clip")) return this.clearPick()
    const spot = this.spotFrom(target, row, clientX)
    if (!spot) return this.clearPick()
    spot.at = this.frameAtX(clientX) // the moment clicked: joining, the playhead stays there
    const same = this.picked && this.addMenu && this.picked.row === spot.row && this.picked.section === spot.section && this.picked.mode === spot.mode
    if (same) return // the spot already being added to
    this.picked = spot
    this.showSpotMoment()
    this.drawGhost()
    this.drawGhost(null, true)
    this.openAddMenu() // straight to what can go there
  }

  // The spot a press on a lane means: on a border's +, a new play there; in a cell, joining that play (or, where it
  // can't be joined, a new play after it)
  spotFrom(target, row, clientX) {
    const r = [...this.lanesTarget.children].indexOf(row)
    const gap = target.closest?.(".tl__newplay")
    if (gap) {
      const spot = this.spotFor(r, this.laneData[r], Number(gap.dataset.section))
      if (!spot?.after) return null
      spot.mode = "new"
      return spot
    }
    const spot = this.spotAt(r, clientX)
    if (spot) spot.mode = spot.join ? "join" : "new"
    return spot
  }

  // The playhead on the moment being added to: a play's start, or the end of the block a new play would follow
  // Where in the play being joined the playhead goes: the moment clicked, if it's in that play, else its start
  withinJoin(s) {
    const j = s.join
    return s.at != null && s.at >= j.start && s.at < j.end ? s.at : j.start
  }

  showSpotMoment() {
    const s = this.picked
    if (!s || !this.store) return
    const f = s.mode === "join" ? this.withinJoin(s) : Math.max(0, s.after.at - 1)
    this.glideTo(Math.min(this.store.length - 1, f))
  }

  clearPick() {
    if (!this.picked) return
    this.picked = null
    this.closeAddMenu()
    this.drawGhost()
  }

  // The ghost clip of the picked spot (with its +), or of the spot under the mouse (just the ghost, faint)
  drawGhost(spot = this.picked, hover = false) {
    const kind = hover ? "tl__ghost--hover" : "tl__ghost--picked"
    this.lanesTarget.querySelectorAll(`.${kind}`).forEach(g => g.remove())
    const row = spot && this.lanesTarget.children[spot.row]
    if (!row || !this.store) return
    const [from, to] = spot.mode === "join" ? [spot.join.start, spot.join.end] : [spot.after.at, spot.after.at + this.store.fps]
    // A play in a loop: its other turns get a ghost too, as what's added plays in every one of them
    for (const [a, b] of spot.mode === "join" ? spot.join.blocks : []) {
      if (a === from) continue
      const echo = el("div", `tl__ghost ${kind} tl__ghost--echo`)
      echo.style.left = `${this.px(a)}px`
      echo.style.width = `${Math.max(3, this.px(b - a) - 2)}px` // as wide as the play, like its clips (sizeClip)
      row.append(echo)
    }
    const g = el("div", `tl__ghost ${kind}${spot.mode === "new" ? " tl__ghost--new" : ""}`)
    g.style.left = `${this.px(from)}px`
    g.style.width = `${Math.max(3, this.px(to - from) - 2)}px` // as wide as the play, like its clips (sizeClip)
    row.append(g)
  }

  // The mouse over a lane's empty space shows the spot a click would pick
  hoverSpot(e) {
    if (e.pointerType !== "mouse" || this.scrubbing || this.retiming || e.buttons) return this.drawGhost(null, true)
    const row = e.target.closest(".tl__lane")
    // On a +, the + is the hint: no ghost
    if (!row || e.target.closest(".clip, .tl__ghost--picked, .tl__newplay")) return this.drawGhost(null, true)
    const spot = this.spotFrom(e.target, row, e.clientX)
    const p = this.picked
    const same = spot && p && p.row === spot.row && p.section === spot.section && p.mode === spot.mode
    this.drawGhost(same ? null : spot, true)
  }

  unhoverSpot() {
    this.drawGhost(null, true)
  }

  // The choices for the picked spot (a play joined, or a new one at a border's +), one after another: what to do,
  // then that animation's arguments. Each choice made sits in a box with an x that takes
  // it back. A wide screen's is a bar under the timeline; a narrow one's comes up from the bottom.
  openAddMenu() {
    const spot = this.picked
    if (!spot) return
    this.closeAddMenu(true) // another spot's
    this.closeInsertMenu(true)
    this.closeEditMenu(true)
    const menu = this.menuShell(`Animate ${spot.name}`, "tl__menu--add")
    const n = spot.name
    menu.subject = n
    let pick = null // { entry, v }
    // Just what it does: when is on the timeline already (the band or the gap, the playhead there)
    menu.settled = () => `Animate ${n}`
    menu.unlook = () => this.markMode(spot, spot.mode)
    const textOf = (entry, v) => {
      const said = `${entry.does(n, v)}${v.run_time != null ? `, taking ${say("run_time", v.run_time)}` : ""}`
      return `${capital(said.replace(/,$/, ""))}.`
    }
    const writes = (entry, v) => ({ code: entryCode(entry, n, v), statement: entry.statement?.(n) })
    // Chosen (with these values): said in the header, its tag on the object, and previewed, its moment playing over.
    // Only pointed at: just said.
    const lookAt = (entry, v, preview = true) => {
      menu.say(textOf(entry, v))
      if (!preview) return
      this.focusOn(menu.focusLine, entry.tag(v))
      const w = writes(entry, v), plan = this.planAnimation(spot, w)
      this.previewChange(plan, spot.mode === "join" && w.code ? { section: spot.section } : { line: plan?.line })
    }
    const showAnimations = () => {
      const group = (head, entries) => this.menuGroup(head, entries.map(entry => {
        const b = this.menuButton(entry.label, writes(entry, entryValues(entry)).code ?? entry.statement?.(n))
        this.menuOption(menu, b, () => lookAt(entry, entryValues(entry), false), () => chooseAnimation(entry, b))
        return b
      }))
      const on = spot.mode === "join" ? spot.join.onScreen : spot.after.onScreen
      if (!on) return this.menuStage(menu, [group("Bring in · not on screen yet", spot.mode === "new" ? [...BRING_IN, APPEAR] : BRING_IN)])
      // Only into things already made by then (made above the line the animation goes on), or it fails to run
      const at = spot.mode === "join" ? spot.join.line : spot.after.line + 1
      const others = (this.laneData ?? []).filter(l => l.name !== n && l.line < at && !this.store?.values[l.name]).map(l => l.name)
      this.menuStage(menu, [
        group("Change", CHANGE), group("Point it out", POINT_AT),
        ...(others.length ? [group("Transform into", others.map(transformInto))] : []),
        group("Take out", TAKE_OUT),
      ])
    }
    const chooseAnimation = (entry, from) => {
      pick = { entry, v: entryValues(entry) }
      this.menuChip(menu, 0, entry.label, from, clearAnimation)
      menu.current = () => lookAt(pick.entry, pick.v)
      menu.commit = () => this.addAnimation(spot, writes(pick.entry, pick.v))
      this.menuReady(menu, `Add ${entry.label}`)
      menu.current()
      const fn = entry.fn ?? null, own = entry.method && METHOD_ARG[entry.method]
      this.menuStage(menu, this.argPanel(menu, {
        names: entryArgs(entry), get: a => pick.v[a], base: a => entry.init?.[a] ?? defaultOf(fn, a),
        fallback: a => (fn ? defaultOf(fn, a) : null),
        set: (a, code) => { if (code == null && a === own) return; pick.v[a] = code; this.pinPreview(); menu.current() }, // a method needs its value
        where: () => this.ghostAt(),
      }))
    }
    const clearAnimation = () => {
      pick = null
      this.previewPinned = false
      this.menuUnchoose(menu, 0)
      showAnimations()
    }
    this.addMenu = menu
    menu.focusLine = this.laneData?.find(l => l.name === n)?.line
    this.focusOn(menu.focusLine)
    menu.say(menu.settled())
    showAnimations()
    this.dockMenu(menu, () => this.closeAddMenu())
    this.markMode(spot, spot.mode)
    // A press anywhere else closes it, but not one on the lanes: that picks the spot (and the menu follows it) or a clip
    this.addMenuOutside = ev => { if (!menu.contains(ev.target) && !ev.target.closest?.(".tl__lanes")) this.closeAddMenu() }
    document.addEventListener("pointerdown", this.addMenuOutside, true)
  }

  closeAddMenu(instant = false) {
    if (!this.addMenu) return
    document.removeEventListener("pointerdown", this.addMenuOutside, true)
    const menu = this.addMenu
    menu.unshowArgs?.()
    this.addMenu = null
    this.previewPinned = false
    this.markMode(null)
    this.undockMenu(menu, instant)
  }

  // ---------------------------------------------------------------------------
  // Editing an animation already in the code: clicking its clip opens the same bar, its arguments all there to change.
  // Each change goes straight into the code (one undo each) and the scene runs again, the clip's play looping.
  // ---------------------------------------------------------------------------

  editClipAt(target) {
    const el = target?.closest?.(".clip")
    const clip = el && this.clipEls?.find(c => c.el === el)
    if (clip && !clip.add) this.openEditMenu(clip)
  }

  // Which of a play's animations a clip is: the one on its lane that matches its label, else either
  matchAnimation(anims, clip) {
    const chain = a => a.methods.map(m => m.name).join(".") // a clip of x.animate.shift(…).rotate(…) says "shift.rotate"
    const labelled = a => (a.kind === "call" ? a.fn === clip.name || (clip.name === "Transform" && /Transform/.test(a.fn))
      : a.kind === "animate" && [chain(a), `.animate.${chain(a)}`].includes(clip.name))
    const on = a => a.target === clip.lane
    const pick = [a => on(a) && labelled(a), on, labelled].map(f => anims.findIndex(a => a.kind !== "other" && f(a))).find(i => i >= 0)
    return pick ?? -1
  }

  openEditMenu(clip) {
    const editor = this.editor
    const found = editor?.animationsAt(clip.line)
    const index = found ? this.matchAnimation(found.anims, clip) : -1
    if (index < 0) return this.closeEditMenu()
    if (this.editMenu && this.editing?.line === clip.line && this.editing.index === index) return // already open on it
    this.closeEditMenu(true)
    this.closeAddMenu(true)
    this.closeInsertMenu(true)
    const line = clip.line
    const now = () => editor.animationsAt(line) // read again for every change: the code moves under it
    const anim = () => now()?.anims[index]
    const a = anim()
    const fn = a.kind === "call" ? a.fn : null
    // Its arguments: an animation's (those worth offering, and any others written), or an .animate's methods' values
    let names
    if (a.kind === "call") names = [...new Set([...(CALL_ARGS[fn] ?? []), ...a.args.items.filter(i => i.name).map(i => i.name), "run_time"])]
    else names = [...new Set([...a.methods.map(m => METHOD_ARG[m.name] ?? m.name), "run_time"])]
    // The clip that brings a thing in also edits what it's made with (Circle(radius=1.5, color=BLUE): radius, color,
    // fill_opacity; a Text's words…), first: changed where it's made, not in the play. Later clips only their own.
    const madeLine = this.laneData?.find(l => l.name === clip.lane)?.line
    const made = () => (madeLine ? editor.madeAt(madeLine, clip.lane) : null)
    const madeWith = clip.creates ? made() : null
    const makeFn = madeWith?.fn, positional = MAKE_POSITIONAL[makeFn] ?? []
    const makes = madeWith ? [...new Set([...(MAKE_ARGS[makeFn] ?? []), ...madeWith.args.items.filter(i => i.name).map(i => i.name)])] : []
    names = [...makes, ...names.filter(n => !makes.includes(n))]
    const isMake = name => makes.includes(name)
    // A positional argument (Arrow(LEFT, RIGHT): start, end) is the item in its place; anything else, by its name
    const makeItem = name => {
      const items = made()?.args.items ?? [], k = positional.indexOf(name)
      return (k >= 0 ? items.filter(i => !i.name)[k] : null) ?? items.find(i => i.name === name)
    }
    const method = name => anim()?.methods?.find(m => (METHOD_ARG[m.name] ?? m.name) === name)
    // run_time: the animation's own if it has one; with none but the play's (which wins), the play's
    const playsTime = () => {
      const x = now(), own = x?.anims[index]
      const mine = own?.kind === "call" ? own.args.items.some(i => i.name === "run_time") : !!own?.animateArgs?.items.some(i => i.name === "run_time")
      return !mine && x?.play.items.some(i => i.name === "run_time")
    }
    const get = name => {
      if (isMake(name)) return makeItem(name)?.text ?? null
      const x = anim()
      if (!x) return null
      if (name === "run_time" && playsTime()) return now().play.items.find(i => i.name === "run_time").text
      if (x.kind === "call") return x.args.items.find(i => i.name === name)?.text ?? null
      if (name === "run_time") return x.animateArgs?.items.find(i => i.name === "run_time")?.text ?? null
      return method(name)?.args.items.find(i => !i.name)?.text ?? null
    }
    const set = (name, code, live = false) => {
      const x = now(), y = x?.anims[index]
      if (!y) return
      let change = null
      if (isMake(name)) {
        const it = makeItem(name), list = made()?.args
        if (!list) return
        if (it && !it.name) { if (code == null) return; change = { from: it.from, to: it.to, insert: code } } // positional: kept
        else change = kwargChange(list, name, code)
      } else if (name === "run_time" && playsTime()) change = kwargChange(x.play, "run_time", code)
      else if (y.kind === "call") change = kwargChange(y.args, name, code)
      else if (name === "run_time") {
        if (y.animateArgs) change = kwargChange(y.animateArgs, "run_time", code)
        else if (code != null) change = { from: y.animateEnd, to: y.animateEnd, insert: `(run_time=${code})` }
      } else {
        const m = method(name), first = m?.args.items.find(i => !i.name)
        if (code == null || !m) return
        change = first ? { from: first.from, to: first.to, insert: code } : { from: m.args.open, to: m.args.open, insert: code }
      }
      if (!change) return
      const before = get(name)
      editor.change(change)
      // What the preview can show straight away: a move, a turn or a resize of the thing
      const how = y.kind === "animate" ? { move_to: "move", shift: "move", rotate: "turn", scale: "scale" }[method(name)?.name]
        : y.fn === "Rotate" && name === "angle" ? "turn" : null
      if (how && !isMake(name)) this.nudgeEdited(madeLine, name, how, before ?? defaultOf(y.fn ?? null, name), code)
      if (name === "run_time") this.stretchEdited(clip, code, live, playsTime())
      this.pinEdited()
      if (this.editing?.pinned) this.requestSeek(editor.code, this.frame)
      this.editing.tag = `${name} → ${summary(name, code) ?? "default"}`
      this.focusOn(menu.focusLine, this.editing.tag)
      menu.say(said())
    }
    const title = a.kind === "call" ? `${fn}(${a.target ?? ""}${a.args.items.length > 1 ? ", …" : ""})` : `${a.target}.animate.${a.methods.map(m => m.name).join(".")}`
    // Said as the add menu says it: what it does (with the values written now), how long, and when
    const said = () => {
      const x = anim()
      if (!x) return `${title} on line ${line}.`
      let does
      if (x.kind === "call") {
        const v = Object.fromEntries(x.args.items.filter(i => i.name).map(i => [i.name, i.text]))
        const entry = x.fn === "Transform" || /Transform/.test(x.fn)
          ? transformInto(x.args.items.filter(i => !i.name)[1]?.text ?? "another shape")
          : CATALOGUE.find(e => e.fn === x.fn)
        does = entry ? entry.does(x.target, v) : `plays ${x.fn}${/^[A-Za-z_]\w*$/.test(x.target ?? "") ? ` on ${x.target}` : ""}`
      } else {
        // Each method in the chain, the object named once: "slides square to (0, 0) and turns it yellow"
        const parts = x.methods.map((m, i) => {
          const entry = CATALOGUE.find(e => e.method === m.name || e.fn?.toLowerCase() === m.name), arg = METHOD_ARG[m.name] ?? m.name
          const v = { [arg]: m.args.items.find(it => !it.name)?.text ?? null }
          return entry ? entry.does(i ? "it" : x.target, v) : `calls ${m.name} on ${i ? "it" : x.target}`
        })
        does = parts.length < 3 ? parts.join(" and ") : `${parts.slice(0, -1).join(", ")}, and ${parts.at(-1)}`
      }
      const time = get("run_time")
      const taking = time != null ? `, taking ${say("run_time", time)}` : ""
      return `${capital(does)}${taking}.`
    }
    const menu = this.menuShell(`Edit ${title}`, "tl__menu--edit")
    menu.subject = clip.lane
    menu.settled = said
    menu.say(said())
    menu.confirm.textContent = "Done"
    menu.confirm.hidden = false
    menu.commit = () => this.closeEditMenu()
    // Its x: back to choosing what animation it is, the one chosen taking this one's place
    this.menuChip(menu, 0, a.kind === "call" ? fn : `.animate.${a.methods.map(m => m.name).join(".")}`, null, () => this.replaceClip(clip))
    this.menuStage(menu, this.argPanel(menu, {
      names, get, set,
      base: name => (isMake(name) ? makeDefaultOf(makeFn, name) : fn ? defaultOf(fn, name) : null),
      fallback: name => (isMake(name) ? makeDefaultOf(makeFn, name) : fn ? defaultOf(fn, name) : null),
      note: name => (name === "run_time" && playsTime() ? "This is the whole play's run_time, which sets every animation in it." : null),
      settle: () => { if (this.retiming?.dragging) { this.retiming.dragging = false; this.endRetime() } }, // a run_time let go
      where: name => {
        // The value's own text; unwritten, the call it would go in (the thing's making, the play, or the animation)
        const x = now(), y = x?.anims[index]
        if (!y) return null
        if (isMake(name)) {
          const it = makeItem(name), m = made()
          return it ? { from: it.from, to: it.to } : m?.args ? { from: m.args.open - 1, to: m.args.close + 1 } : null
        }
        if (name === "run_time" && playsTime()) {
          const it = x.play.items.find(i => i.name === "run_time")
          return { from: it.from, to: it.to }
        }
        let it = null
        if (y.kind === "call") it = y.args.items.find(i => i.name === name)
        else if (name === "run_time") it = y.animateArgs?.items.find(i => i.name === "run_time")
        else it = method(name)?.args.items.find(i => !i.name)
        return it ? { from: it.from, to: it.to } : { from: y.from, to: y.to }
      },
    }))
    this.editMenu = menu
    this.editing = { lane: clip.lane, line, index, section: clip.section }
    menu.focusLine = this.laneData?.find(l => l.name === clip.lane)?.line
    this.focusOn(menu.focusLine)
    this.dockMenu(menu, () => this.closeEditMenu())
    this.loopEdited()
    this.editMenuOutside = ev => { if (!menu.contains(ev.target) && !ev.target.closest?.(".tl__lanes")) this.closeEditMenu() }
    document.addEventListener("pointerdown", this.editMenuOutside, true)
  }

  // A run_time being scrubbed in the edit bar: its play stretches on the timeline as it changes (as dragging the play's
  // edge in the plays bar does, previewRetime), not only once the scene has baked again. The play's own run_time is
  // its length; an animation's is, unless another in the play runs longer.
  stretchEdited(clip, code, live, whole) {
    const fps = this.store?.fps, t = evaluate(code)
    if (!fps || typeof t !== "number" || t <= 0) return
    const others = whole ? [] : (this.clipEls ?? []).filter(c => c.section === clip.section && c !== clip).map(c => (c.end - c.start) / fps)
    const length = Math.max(t, ...others)
    this.retiming = { dragging: live, section: clip.section, preview: length }
    this.previewRetime()
    if (!live) this.endRetime() // its bake lands when it lands: until then the stretch holds
  }

  // The edited animation's play, playing over and over (again after each bake, which may have moved it)
  loopEdited() {
    const sec = this.store?.sections[this.editing?.section]
    if (!sec) return
    this.loopRange = [sec.start, sec.end]
    this.dirty = true
    if (this.editing.pinned) return this.pinEdited() // being changed: it holds on the end, not looping
    // From where the clip was clicked: the playhead may still be gliding there, so it plays once it arrives
    const at = this.glide?.target ?? this.frame
    if (at < sec.start || at >= sec.end) {
      this.glide = null
      this.setFrame(sec.start)
    } else if (this.glide) return void (this.playAfterGlide = true)
    this.setPlaying(true)
  }

  // Once a value is changed, the playhead holds on the last frame of the play, so what it's animating to is in view
  // while it changes (the play button plays it over again). Mid-stretch, the play's end is where it's being dragged.
  pinEdited() {
    const e = this.editing, sec = this.store?.sections[e?.section]
    if (!sec) return
    e.pinned = true
    const r = this.retiming
    const end = r?.section === e.section && r.preview != null ? sec.start + r.preview * this.store.fps : sec.end
    if (this.playing) this.setPlaying(false)
    this.glide = null
    this.setFrame(Math.max(sec.start, Math.round(end) - 1))
  }

  // A move_to or shift's value scrubbed (or a rotate's angle, a scale's factor): what's on screen (held on the play's
  // end) moves, turns or grows by the change straight away. from: its value in the bake before the scrub began; each
  // code written since is remembered with its value, so a bake of any of them is offset by just what's left
  nudgeEdited(line, name, how, before, code) {
    const ok = v => (how === "move" ? Array.isArray(v) : typeof v === "number")
    const to = evaluate(code)
    if (!ok(to)) return
    if (this.nudge?.name !== name) {
      const from = evaluate(before)
      this.nudge = { line, name, how, from: ok(from) ? from : null, to, baked: new Map() }
    }
    this.nudge.to = to
    this.nudge.baked.set(this.editor.code, to)
    this.dirty = true
  }

  // The same for a new animation's values in the add menu: its preview holds on its play's end
  pinPreview() {
    this.previewPinned = true
    if (this.playing) this.setPlaying(false)
    const r = this.loopRange
    if (r) { this.glide = null; this.setFrame(Math.max(r[0], r[1] - 1)) }
  }

  // The animation a clip plays, to be chosen again: the add menu for its row, joining its play, whatever's chosen
  // written in its place
  replaceClip(clip) {
    const index = this.editing?.index
    const r = this.laneData?.findIndex(l => l.name === clip.lane) ?? -1
    const s = this.store?.sections[clip.section]
    if (index == null || r < 0 || !s) return
    const spot = this.spotFor(r, this.laneData[r], clip.section)
    if (!spot) return
    const turns = this.store.sections.filter(x => x.line === s.line)
    spot.join = {
      line: s.line, start: s.start, end: s.end, label: s.label, onScreen: !!s.on_start?.includes(clip.lane),
      repeats: turns.length, blocks: turns.map(x => [x.start, x.end]),
    }
    spot.mode = "join"
    spot.replace = { line: clip.line, index }
    spot.at = this.frame
    this.closeEditMenu(true)
    this.picked = spot
    this.showSpotMoment()
    this.openAddMenu()
  }

  closeEditMenu(instant = false) {
    if (!this.editMenu) return
    document.removeEventListener("pointerdown", this.editMenuOutside, true)
    const menu = this.editMenu
    menu.unshowArgs?.()
    this.editMenu = null
    this.editing = null
    this.nudge = null
    if (this.loopRange) {
      this.loopRange = null
      this.setPlaying(false)
    }
    this.undockMenu(menu, instant)
    this.dirty = true
  }

  // The change an animation at a spot would make to the code (not made): into the play, or a new statement after
  planAnimation(spot, { code, statement }) {
    const editor = this.editor
    if (!editor) return null
    if (spot.replace && code) { // in place of the animation being changed
      const a = editor.animationsAt(spot.replace.line)?.anims[spot.replace.index]
      return a ? { from: a.from, to: a.to, insert: code, line: editor.view.state.doc.lineAt(a.from).number } : null
    }
    if (spot.mode === "join" && code) return editor.planJoin(spot.join.line, code)
    return editor.planStatement(statement ?? `self.play(${code})`, spot.after.line, "after")
  }

  // ---------------------------------------------------------------------------
  // The timeline's menus sit in the layout, never over the panes: wide, under the code (which gets shorter); stacked, a
  // quarter of the screen at the bottom, the code, timeline and preview a quarter each. A choice pointed at (or
  // focused, or tapped once on a touch screen) says what it does in the header and is previewed: its edit as ghost
  // text in the code, and the scene run with it, so the timeline and the preview show it (its moment playing over).
  // ---------------------------------------------------------------------------

  menuShell(label, extra = "") {
    const menu = el("div", `tl__menu tl__menu--dock ${extra}`.trim())
    menu.setAttribute("role", "menu")
    menu.setAttribute("aria-label", label)
    menu.tabIndex = -1
    // The header stays in sight as the choices scroll: what's pointed at (or chosen), in words, and once something's
    // chosen, the button that adds it
    menu.heading = el("div", "tl__menu-title")
    const words = el("span", "tl__menu-words")
    words.setAttribute("aria-live", "polite")
    const add = el("button", "tl__menu-confirm", "Add")
    add.type = "button"
    add.hidden = true
    add.addEventListener("click", () => menu.commit?.())
    menu.heading.append(words, add)
    // What it says; the row's name (menu.subject), wherever it comes up, bright white as the row's own label is
    menu.say = text => {
      const name = menu.subject
      if (!name) return void (words.textContent = text)
      const parts = text.split(new RegExp(`(?<![\\w.])(${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})(?!\\w)`))
      words.replaceChildren(...parts.map((p, i) => (i % 2 ? el("b", "tl__menu-subject", p) : p)))
    }
    menu.confirm = add
    // Below it, the choices made so far (each in a box with an x), then what can be chosen next
    menu.trail = el("div", "tl__menu-trail")
    menu.stage = el("div", "tl__menu-stage")
    const body = el("div", "tl__menu-body")
    body.append(menu.trail, menu.stage)
    menu.append(menu.heading, body)
    // Back from pointing at something: to what's chosen, or to nothing previewed
    menu.restore = () => {
      menu.unlook?.()
      if (menu.current) return menu.current()
      menu.say(menu.settled())
      this.focusOn(menu.focusLine)
      this.endPreview()
    }
    menu.addEventListener("pointerdown", e => { menu.pointer = e.pointerType })
    return menu
  }

  menuButton(label, title = null, extra = "") {
    const b = el("button", `tl__menu-item ${extra}`.trim(), label)
    b.type = "button"
    b.setAttribute("role", "menuitem")
    if (title) b.title = title
    return b
  }

  menuGroup(head, buttons) {
    const row = el("div", "tl__menu-group")
    const items = el("div", "tl__menu-items")
    items.append(...buttons)
    row.append(el("div", "tl__menu-head", head), items)
    return row
  }

  // A choice: pointing at it (or focusing it, but not by touch, which can't point) says what it does; clicking or
  // tapping picks it, which is when it's previewed
  menuOption(menu, b, look, pick) {
    b.addEventListener("pointerenter", e => { if (e.pointerType === "mouse") look() })
    b.addEventListener("pointerleave", e => { if (e.pointerType === "mouse" && b.isConnected) menu.restore() })
    b.addEventListener("focus", () => { if (menu.pointer !== "touch") look() })
    b.addEventListener("blur", () => { if (menu.pointer !== "touch" && b.isConnected) menu.restore() })
    b.addEventListener("click", () => pick())
  }

  // What's chosen in the trail, at this step (any after it go): in a box with an x that takes it back. It flies there
  // from the choice clicked.
  menuChip(menu, step, label, from, clear) {
    const was = from?.getBoundingClientRect()
    ;[...menu.trail.children].slice(step).forEach(c => c.remove())
    const chip = el("span", `tl__menu-chip${clear ? "" : " tl__menu-chip--fixed"}`)
    chip.append(el("span", "tl__menu-chip-label", label))
    if (clear) {
      const x = el("button", "tl__menu-chip-x")
      x.type = "button"
      x.title = x.ariaLabel = `Take back ${label}`
      x.addEventListener("click", e => { e.stopPropagation(); clear() })
      chip.append(x)
    }
    menu.trail.append(chip)
    if (was && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const now = chip.getBoundingClientRect()
      chip.animate([{ transform: `translate(${was.left - now.left}px, ${was.top - now.top}px)` }, { transform: "none" }],
        { duration: 280, easing: "cubic-bezier(.2, .7, .3, 1)" })
    }
  }

  // Something's chosen: the Add button shows (and says what it adds, to a screen reader)
  menuReady(menu, label) {
    menu.confirm.hidden = false
    menu.confirm.ariaLabel = label
  }

  // A choice taken back (the x on its box): it and those after it go, nothing's previewed, and its step's choices
  // come back
  menuUnchoose(menu, step) {
    ;[...menu.trail.children].slice(step).forEach(c => c.remove())
    menu.current = menu.commit = null
    menu.confirm.hidden = true
    this.endPreview()
    this.focusOn(menu.focusLine)
    menu.unlook?.()
    menu.say(menu.settled())
  }

  // The next step's choices: the old ones fade out, these fade in. From the keyboard, the first of them is focused.
  menuStage(menu, nodes) {
    const stage = menu.stage, token = (menu.stageToken ?? 0) + 1
    menu.stageToken = token
    const keys = menu.pointer === "key" && menu.contains(document.activeElement)
    const show = () => {
      if (menu.stageToken !== token) return
      stage.classList.remove("tl__menu-stage--out")
      smoothHeight(stage, () => stage.replaceChildren(...nodes)) // the bar grows or shrinks to the new choices
      stage.classList.remove("tl__menu-stage--in")
      void stage.offsetWidth // restart its fade in
      stage.classList.add("tl__menu-stage--in")
      if (keys) (stage.querySelector(".tl__menu-item:not([aria-pressed='true'])") ?? stage.querySelector(".tl__menu-item") ?? menu.confirm)?.focus({ preventScroll: true })
    }
    if (!stage.childElementCount || matchMedia("(prefers-reduced-motion: reduce)").matches) return show()
    stage.classList.add("tl__menu-stage--out")
    setTimeout(show, 120)
  }

  // A chosen animation's (or new thing's) arguments, all at once: a row of their names (manim's own), each with its
  // value beside it, changed right there: drag a number sideways, or click it and type (editor/args scrubValue).
  //   names; get(name) → the code written, or null; set(name, code); base(name) → what's shown (and scrubbed from)
  //   when nothing's written; fallback(name) → manim's default; note(name) → a word on it, in its tooltip
  // where(name): the stretch of code a value is (or, unwritten, what it would go in), lit up and glided to while it's
  // pointed at, scrubbed or typed in
  argPanel(menu, { names, get, set, base, fallback = () => null, note = () => null, settle = () => {}, where = () => null }) {
    if (!names.length) return [el("span", "tl__menu-note", "Nothing more to choose. Add puts it in the code.")]
    const row = el("div", "tl__menu-items tl__args")
    const chips = new Map()
    let pointed = null, held = null // the chip under the pointer; the one being scrubbed or typed in
    const show = () => this.editor?.showRange(held ?? pointed ? where(held ?? pointed) : null)
    menu.unshowArgs = () => { pointed = held = null; this.editor?.showRange(null) }
    const label = name => {
      const code = get(name), def = fallback(name)
      const chip = chips.get(name)
      chip.querySelector(".tl__arg-val")?.remove()
      chip.append(scrubValue(name, code, code ?? base(name) ?? def, {
        set: (c, live) => { set(name, c, live); held = name; show(); if (!live) label(name) },
        done: () => { settle(name); label(name); held = null; show() }, // a drag let go (or typing given up)
      }))
      chip.title = [note(name), code == null ? `${name}: manim's default${def ? ` (${def})` : ""}` : `${name}=${code}`,
        "Drag the number sideways to change it, or click it to type."].filter(Boolean).join("\n")
    }
    for (const name of names) {
      const chip = el("span", "tl__arg")
      chip.append(el("span", "tl__arg-name", name))
      chip.addEventListener("pointerenter", () => { pointed = name; show() })
      chip.addEventListener("pointerleave", () => { if (pointed === name) pointed = null; show() })
      chip.addEventListener("pointerdown", () => { held = name; show() })
      chip.addEventListener("focusin", () => { held = name; show() })
      chip.addEventListener("focusout", e => { if (!chip.contains(e.relatedTarget) && held === name) { held = null; show() } })
      chips.set(name, chip)
      label(name)
      row.append(chip)
    }
    menu.refreshArgs = () => { for (const n of names) label(n) }
    return [row]
  }

  dockMenu(menu, close) {
    menu.addEventListener("keydown", e => {
      menu.pointer = "key"
      const items = [...menu.querySelectorAll(".tl__menu-item, .tl__menu-chip-x, .tl__menu-confirm:not([hidden])")]
      const i = items.indexOf(document.activeElement)
      const step = { ArrowDown: 1, ArrowUp: -1, ArrowRight: 1, ArrowLeft: -1 }[e.key]
      if (e.key === "Escape") { e.preventDefault(); close() }
      else if (e.key === "Enter" && menu.commit && !e.target.closest("button")) { e.preventDefault(); menu.commit() }
      else if (step) { e.preventDefault(); items[i < 0 ? 0 : Math.min(items.length - 1, Math.max(0, i + step))]?.focus() }
    })
    this.element.classList.add("app--docked")
    if (this.stacked) this.mainTarget.append(menu)
    else {
      // Wide: a bar along the bottom of the timeline, whose lanes get shorter to make room for it. It eases up from
      // nothing, its content fading in; taking another menu's place, from that one's height.
      this.element.querySelector(".app__timeline").append(menu)
      const from = this.barHandoff && performance.now() - this.barHandoff.at < 100 ? this.barHandoff.height : 0
      this.barHandoff = null
      smoothHeight(menu, () => {}, { from, fade: true })
    }
    menu.focus({ preventScroll: true }) // the arrow keys reach it; nothing's previewed until a choice is pointed at
  }

  // What the add menu's mode means, drawn on the timeline (the one chosen, or the one pointed at). Join: a band over the
  // play (every turn of it, in a loop), its clips lit, the ghost inside it. New: a dashed one-second gap opening where
  // the new play goes, everything after it sliding later to make room, the ghost in the gap.
  markMode(spot, mode) {
    this.mark = spot ? { spot, mode } : null
    this.drawMark()
    // Brought into sight if it's off the visible part of the timeline (a new play after a long one can be far along)
    const band = this.waitsTarget.querySelector(".tl__band--picked")
    if (!band) return
    const body = this.tlBodyTarget, view = body.getBoundingClientRect(), b = band.getBoundingClientRect()
    const shown = Math.min(b.width, 160)
    if (b.left < view.left || b.left + shown > view.left + body.clientWidth) {
      const left = body.scrollLeft + (b.left - view.left) - 80
      body.scrollTo({ left: Math.max(0, left), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })
    }
  }

  drawMark() {
    this.waitsTarget.querySelectorAll(".tl__band").forEach(b => b.remove())
    for (const c of this.clipEls ?? []) c.el.classList.remove("clip--in-play", "clip--later")
    for (const w of this.waitEls ?? []) w.el.classList.remove("tl__wait--later")
    for (const x of [...(this.playEls ?? []), ...(this.dividerEls ?? []), ...(this.gapEls ?? [])]) x.el.classList.remove("tl__later", "tl__newplay--picked")
    this.playsTarget.style.removeProperty("--later")
    this.lanesTarget.style.removeProperty("--later")
    this.waitsTarget.style.removeProperty("--later")
    const m = this.mark
    if (!m || !this.store || this.previewing) return
    const { spot, mode } = m
    const secs = this.store.sections
    const band = (from, to, kind, picked) => {
      const b = el("div", `tl__band tl__band--${kind}${picked ? " tl__band--picked" : ""}`)
      b.style.left = `${this.px(from)}px`
      b.style.width = `${Math.max(4, this.px(to - from))}px`
      this.waitsTarget.append(b)
    }
    if (mode === "join" && spot.join) {
      const turns = new Set(secs.flatMap((x, i) => (x.line === spot.join.line ? [i] : [])))
      for (const i of turns) band(secs[i].start, secs[i].end, "join", i === spot.section)
      for (const c of this.clipEls) if (turns.has(c.section)) c.el.classList.add("clip--in-play")
    } else if (mode === "new" && spot.after) {
      const at = spot.after.at, shift = `${this.px(this.store.fps)}px`
      band(at, at + this.store.fps, "new", true)
      this.lanesTarget.style.setProperty("--later", shift)
      this.waitsTarget.style.setProperty("--later", shift)
      for (const c of this.clipEls) if (c.start >= at) c.el.classList.add("clip--later")
      for (const w of this.waitEls) if (w.start >= at) w.el.classList.add("tl__wait--later")
      this.playsTarget.style.setProperty("--later", shift)
      for (const x of [...this.playEls, ...this.dividerEls, ...this.gapEls]) if (x.start >= at && !(x.edge && x.start === at)) x.el.classList.add("tl__later")
      // the + it came from stays lit
      this.gapEls.find(g => g.start === at && g.el.parentElement === this.lanesTarget.children[spot.row])?.el.classList.add("tl__newplay--picked")
    }
    this.drawGhost(spot.mode === mode ? spot : { ...spot, mode })
  }

  // The thing a menu is about, outlined in the preview, with a tag for what the choice pointed at changes
  focusOn(line, label = null) {
    this.focus = line ? { line, label } : null
    this.dirty = true
  }

  undockMenu(menu, instant = false) {
    this.endPreview()
    this.focusOn(null)
    menu.inert = true
    const bar = !this.stacked && menu.parentElement?.classList.contains("app__timeline")
    if (bar && instant) this.barHandoff = { height: menu.getBoundingClientRect().height, at: performance.now() } // another opens in its place: it grows from here
    // Wide, the bar eases down to nothing (the lanes taking back the room) before it goes
    if (bar && !instant) smoothHeight(menu, null, { done: () => menu.remove() })
    else menu.remove()
    if (!this.insertMenu && !this.addMenu && !this.editMenu) this.element.classList.remove("app--docked")
  }

  // Shows a planned edit in the code and, once the pointer rests on it, runs the scene with it
  previewChange(plan, moment) {
    if (!this.editor || !plan) return this.endPreview()
    clearTimeout(this.unloopTimer) // another option: the loop goes on
    const key = `${plan.from}|${plan.insert}`
    if (this.previewKey === key) return
    this.previewKey = key
    this.previewPlan = plan
    this.editor.showPreview(plan)
    if (this.previewPinned && this.loopRange) this.requestSeek(this.editor.codeWith(plan), this.frame) // a value scrubbed
    clearTimeout(this.previewTimer)
    this.previewTimer = setTimeout(() => {
      this.previewing = { moment }
      this.requestRun(this.editor.codeWith(plan), true)
    }, PREVIEW_REST_MS)
  }

  // Where the change being previewed goes in the code (its ghost text is lit already): glided to, nothing more lit
  ghostAt() {
    const p = this.previewKey != null ? this.previewPlan : null
    return p ? { from: p.from, to: p.to ?? p.from } : null
  }

  // A previewed animation's moment, played over and over: the play it joins, or the new one
  loopPreview() {
    const m = this.previewing?.moment, secs = this.store?.sections ?? []
    const s = m?.section != null ? secs[m.section] : m?.line ? secs.find(x => x.line === m.line) : null
    if (!s) return
    clearTimeout(this.unloopTimer)
    // Already looping this play (another option's preview): it plays on where it is, not from the top again
    const same = this.loopRange && this.loopRange[0] === s.start && this.loopRange[1] === s.end && this.playing
    if (same) return
    this.loopRange = [s.start, s.end]
    if (this.previewPinned) return this.pinPreview()
    const at = this.picked?.at // from the moment clicked, when that's in the play
    this.glide = null
    this.setFrame(at != null && at >= s.start && at < s.end ? at : s.start)
    this.setPlaying(true)
  }

  // Back to the code as it is: the ghost text goes and (unless an edit is about to run it anyway) the scene runs again
  endPreview(rerun = true) {
    clearTimeout(this.previewTimer)
    if (this.previewKey == null) return
    this.previewKey = null
    this.editor?.showPreview(null)
    const ran = !!this.previewing
    this.previewing = null
    // The loop stops (and the playhead goes back) only if the pointer doesn't land on another option soon: passing
    // over the gaps between them leaves it playing
    clearTimeout(this.unloopTimer)
    const loop = this.loopRange
    if (loop) this.unloopTimer = setTimeout(() => {
      if (this.previewKey != null || this.loopRange !== loop) return // another preview, or someone else's loop now
      this.loopRange = null
      this.setPlaying(false)
      this.showSpotMoment()
    }, rerun ? 500 : 0)
    if (ran && rerun && this.editor) this.requestRun(this.editor.code)
  }

  // Writes the chosen animation into the code: into the play, or as a new play (or self.add) after the block. The
  // code glides to it, with the part worth changing (a direction, an angle) selected to type over.
  addAnimation(spot, { code, select, statement }) {
    const editor = this.editor
    if (!editor) return
    this.endPreview(false) // the edit itself runs the scene
    let from, text, line
    if (spot.replace && code) {
      const plan = this.planAnimation(spot, { code })
      if (!plan) return
      editor.change({ from: plan.from, to: plan.to, insert: code })
      ;({ from, line } = plan)
      text = code
    } else if (spot.mode === "join" && code) {
      const r = editor.joinPlay(spot.join.line, code)
      if (!r) return
      ;({ from } = r)
      text = code
      line = spot.join.line
    } else {
      text = statement ?? code
      line = editor.insertStatement(statement ?? `self.play(${code})`, spot.after.line, "after")
      if (!line) return
      const l = editor.view.state.doc.line(line)
      from = l.from + l.text.indexOf(text)
    }
    this.newClip = { lane: spot.name, line }
    clearTimeout(this.newClipTimer)
    this.newClipTimer = setTimeout(() => { this.newClip = null }, 15000)
    this.closeAddMenu()
    this.clearPick()
    this.drawGhost(null, true)
    this.unpeek(false)
    const k = select ? text.indexOf(select) : -1
    editor.placeCursor(editor.view.state.doc.lineAt(from).number)
    if (k >= 0) {
      editor.select(from + k, from + k + select.length)
      if (!this.stacked) editor.view.focus() // a phone's keyboard would cover the timeline just added to
    } else editor.select(from + text.length)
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
    for (const g of this.gapsAround(currentTarget)) g?.classList.add("tl__gap--near")
  }

  nameUnhover({ currentTarget }) {
    if (this.renaming) return
    currentTarget.classList.remove("tl__name--open")
    this.widenNames(null)
    for (const g of this.gapsAround(currentTarget)) g?.classList.remove("tl__gap--near")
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
    this.clearGaps()
    const [up, down] = this.gapsAround(input)
    up?.classList.add("tl__gap--up")
    down?.classList.add("tl__gap--down")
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
      this.clearGaps()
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
  // few characters would show (then none; its title still says it on hover)
  sizeClip(c, frames) {
    const w = Math.max(0, this.px(frames) - 2)
    c.el.style.width = `${w}px`
    // Narrower than its padding (zoomed out, a short play): no padding, so it's exactly as wide as its time and
    // doesn't run under the next clip (app.css .clip--tiny)
    c.el.classList.toggle("clip--tiny", w < 2 + 16)
    this.clipFont ??= getComputedStyle(c.el).font
    const room = w - 2 - 16 // border, padding
    const text = c.label.textContent
    const whole = textWidth(text, this.clipFont) <= room
    const least = textWidth(`${text.slice(0, CLIP_LABEL_MIN_CHARS)}…`, this.clipFont) // the fewest worth showing
    c.label.hidden = !whole && room < least
  }

  // A play's block in the plays bar: as wide as its time, its length in it only where it fits whole (a short one
  // keeps just its handle, a grip at its right edge; its title still says it)
  sizePlay(b, frames) {
    const w = Math.max(0, this.px(frames) - 2)
    b.el.style.width = `${w}px`
    this.playFont ??= getComputedStyle(b.dur).font
    b.el.classList.toggle("tl__playblock--tiny", w < 12)
    b.dur.hidden = textWidth(b.dur.textContent, this.playFont) > w - 6 - 10 // its padding, and the handle's room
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
    for (const c of this.clipEls ?? []) this.sizeClip(c, place(c, c.section === r.section))
    for (const w of this.waitEls ?? []) w.el.style.width = `${this.px(place(w, w.section === r.section))}px`
    for (const b of this.playEls ?? []) {
      if (b.section === r.section) b.dur.textContent = seconds(Math.round(r.preview * 10) / 10)
      this.sizePlay(b, place(b, b.section === r.section))
    }
    for (const d of [...(this.dividerEls ?? []), ...(this.gapEls ?? [])]) place(d, d.section === r.section)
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

  // Drag a play's right edge (in the plays bar): rewrites run_time= (or wait()) on that line and re-bakes live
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
    const f0 = frameAt(e.clientX), line = sec.line
    let last = Math.round(d0 * 10) / 10
    document.body.classList.add("scrubbing")
    // No fixed upper bound, but the drag stops at the timeline's visible edge: to go further, scroll it and drag again
    const body = this.tlBodyTarget
    const move = ev => {
      const box = body.getBoundingClientRect()
      const x = Math.min(Math.max(ev.clientX, box.left), box.left + body.clientWidth - 1)
      const exact = Math.max(0.1, d0 + (frameAt(x) - f0) / fps)
      this.retiming.preview = exact
      this.previewRetime()
      const next = Math.round(exact * 10) / 10
      if (next === last) return
      last = next
      if (!this.editor.setRunTime(line, next)) return
      this.editor.showValue(line) // a run_time just written in, or one a digit longer: still lit and in view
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

  // A preview run (a menu choice pointed at) shows like any other, but isn't the scene's: nothing hears it rendered
  requestRun(code, preview = false) {
    this.pendingCode = code
    this.pendingPreview = preview
    if (!this.ready) return
    if (this.busy) {
      if (this.runSeek != null) return // a seek is quick: the bake goes after it
      if (this.interrupt) Atomics.store(this.interrupt, 0, 2) // SIGINT -> KeyboardInterrupt in Python
      else { this.worker.terminate(); this.startWorker() }
      return
    }
    this.dispatchRun()
  }

  // Just the frame on screen, with the code as it is now: a value scrubbed shows at once (a seek skips every frame
  // before it), while the whole bake waits for the pointer to rest. One at a time; the latest wins.
  requestSeek(code, frame) {
    this.pendingSeek = { code, frame }
    if (!this.ready) return
    if (this.busy) {
      if (this.runSeek == null) { // a whole bake: the edit's own (debounced) bake comes after
        if (this.interrupt) Atomics.store(this.interrupt, 0, 2)
        else { this.worker.terminate(); this.startWorker() }
      }
      return
    }
    this.dispatchRun()
  }

  dispatchRun() {
    const seek = this.pendingSeek
    if (seek) {
      this.pendingSeek = null
      const id = ++this.runSeq
      this.busy = true
      this.runSeek = seek
      this.worker.postMessage({ type: "run", id, code: seek.code, fps: Number(this.fpsTarget.value), scene: this.sceneName, seek: seek.frame })
      return
    }
    this.runSeek = null
    if (this.pendingCode == null) return
    const id = ++this.runSeq
    this.busy = true
    this.incoming = new FrameStore(id)
    this.runCode = this.pendingCode
    this.runIsPreview = !!this.pendingPreview
    this.incoming.preview = this.runIsPreview
    this.incoming.code = this.runCode // what it's a bake of (nudgeEdited: where the thing is in it)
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
        if (msg.id === this.runSeq && this.runSeek) {
          const { code, frame } = this.runSeek
          this.seekShot = { seq: msg.id, at: frame, code, frame: msg.data, strings: msg.meta.strings, background: msg.meta.background }
          this.dirty = true
          return
        }
        if (msg.id !== this.runSeq || !this.incoming) return
        this.incoming.append(msg.data, msg.lengths, msg.meta)
        // The new bake takes the screen once it has reached the playhead (or there's nothing else to show): until then
        // the last one stays, so the playhead isn't pulled back to the few frames baked so far
        if (this.store !== this.incoming && (!this.store || this.incoming.length > this.frame)) {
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
        if (this.runSeek) {
          this.runSeek = null
          return this.dispatchRun()
        }
        if (msg.id === this.runSeq && this.incoming) {
          clearTimeout(this.errorTimer)
          this.incoming.done = true
          this.store = this.incoming
          this.clearError()
          this.updateSceneSelect(msg.scenes, msg.scene)
          this.sceneNameTargets.forEach(t => t.textContent = msg.scene)
          // Rebuilt only if what it shows changed: scrubbing a colour or a position re-bakes, but leaves it be
          // (and the words a text's clips show, which are in the code, not the bake)
          const sig = `${timelineSig(this.store)}|${this.clipsSaid()}`
          if (sig !== this.timelineSig) {
            this.timelineSig = sig
            this.timelineDirty = true
          }
          this.dirty = true
          if (this.view === "home") this.renderHome()
          if (!this.runIsPreview) this.dispatch("rendered", { detail: { code: this.runCode, frames: msg.frames } })
          if (!this.runIsPreview && this.editMenu) this.loopEdited()
          else if (this.previewing) this.loopPreview()
        }
        this.dispatchRun()
        this.endRetime()
        return
      case "cancelled":
        this.busy = false
        this.runSeek = null
        this.dispatchRun()
        this.endRetime()
        return
      case "error":
        this.busy = false
        if (this.runSeek) { this.runSeek = null; return this.dispatchRun() } // a value mid-scrub that doesn't run: the bake says why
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
    // The error is a one-line bar under the code until it's opened (errorClicked); the caret says which
    head.append(el("span", "app__error-caret", "▸"), el("span", "app__error-text", line ? `line ${line}: ${message}` : message))
    if (line) head.addEventListener("click", e => { if (!e.target.closest(".app__error-caret")) this.editor?.placeCursor(line) })
    box.replaceChildren(head, el("pre", null, traceback))
    this.editor?.setMarks({ error: line })
  }

  // A click anywhere on the closed bar opens the error (stacked, the timeline and preview give it room, the code keeps
  // half the screen); open, a click on its caret or anywhere around the words closes it again. A click on the words
  // themselves doesn't (the message goes to its line; the traceback can be selected).
  errorClicked(e) {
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
    this.closeInsertMenu()
    this.closeAddMenu() // the timeline's add menu belongs to the code view
    this.closeEditMenu()
    if (view === "code") requestAnimationFrame(() => this.placePluses()) // laid out again now the timeline shows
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
    this.laneOrder = null // another scene: its rows in their own order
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
    this.editor.setDoc(code)
    this.setFrame(0)
    this.setPlaying(true)
  }

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------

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
    // A held edit plays over again from the play button
    if (!this.playing && this.editing?.pinned) { this.editing.pinned = false; this.setFrame(this.loopRange?.[0] ?? this.frame) }
    if (!this.playing && this.previewPinned) { this.previewPinned = false; this.setFrame(this.loopRange?.[0] ?? this.frame) }
    this.setPlaying(!this.playing)
  }

  key(e) {
    if (this.view === "home" || e.target.closest(".cm-editor, select, input, textarea")) return
    if (e.key === "Escape" && this.picked) return this.clearPick()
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
  // (glide: springs there, playing through the frames on the way, as for a click; a drag follows the pointer exactly)
  frameAtX(clientX) {
    if (!this.store) return null
    const x = clientX - this.timelineTarget.getBoundingClientRect().left
    return Math.max(0, Math.min(this.store.length - 1, Math.floor((x / this.pps) * this.store.fps)))
  }

  scrubTo(clientX, glide = false) {
    if (!this.store) return
    const f = this.frameAtX(clientX)
    if (glide) return this.glideTo(f)
    this.glide = null
    this.setFrame(f)
  }

  // The playhead glides to a frame picked on the timeline, fast then slowing, and stops on it (never past it), so the
  // preview plays the way there: a feel for the animation between where it was and where you picked. The spring is in proportion
  // to the distance, so a long way and a short one take the same half second or so.
  glideTo(f) {
    if (!this.store) return
    f = Math.max(0, Math.min(this.store.length - 1, f))
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || f === this.frame && !this.glide) {
      this.glide = null
      return this.setFrame(f)
    }
    const x = this.glide?.x ?? this.frame
    this.playAfterGlide = false // somewhere else now
    this.glide = { target: f, x, v: this.glide?.v ?? 0, t: performance.now(), near: Math.max(1, Math.abs(f - x) / 100) }
  }

  stepGlide(now) {
    const g = this.glide
    const dt = Math.min(0.05, Math.max(0, (now - g.t) / 1000))
    g.t = now
    // k the stiffness, c the damping (critical: as quick as it can be without overshooting)
    const k = GLIDE_STIFFNESS, c = 2 * GLIDE_DAMPING * Math.sqrt(k)
    for (let i = 0; i < 4; i++) { // a few small steps: steady at any frame rate
      const h = dt / 4, before = g.target - g.x
      g.v += (k * before - c * g.v) * h
      g.x += g.v * h
      // Never past it (a glide retargeted while moving fast could otherwise carry over): there, it stops
      if (Math.sign(g.target - g.x) !== Math.sign(before)) { g.x = g.target; g.v = 0 }
    }
    // Within a hundredth of the way (a frame at least), and slow: it snaps the rest, not crawling it
    const settled = Math.abs(g.target - g.x) < g.near && Math.abs(g.v) < g.near * 12
    this.setFrame(settled ? g.target : Math.round(g.x))
    if (settled) {
      this.glide = null
      if (this.playAfterGlide) this.setPlaying(true)
      this.playAfterGlide = false
    }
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
        this.scrubTo(ev.clientX, true)
        if (line) this.pickLine({ params: { line } })
        this.pickSpot(e.target, ev.clientX)
        this.editClipAt(e.target)
      }
      track.addEventListener("pointerup", tap)
      track.addEventListener("pointercancel", tap)
      return
    }
    this.setPlaying(false)
    this.scrubbing = true
    try { track.setPointerCapture(e.pointerId) } catch { /* not a live pointer */ }
    this.scrubTo(e.clientX, true)
    let dragged = false
    const move = ev => {
      if (!dragged && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return // a click's jitter: the glide goes on
      dragged = true
      this.scrubTo(ev.clientX)
    }
    const up = ev => {
      track.removeEventListener("pointermove", move)
      track.removeEventListener("pointerup", up)
      track.removeEventListener("pointercancel", up)
      this.scrubbing = false
      const click = ev.type === "pointerup" && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5
      if (click) this.pickSpot(e.target, ev.clientX) // a lane's empty space picks a spot to add to; a clip lets it go
      if (click && line) this.pickLine({ params: { line } })
      if (click) this.editClipAt(e.target)
      else if (!document.elementFromPoint(ev.clientX, ev.clientY)?.closest(".tl__lanes, .tl__names, .tl__plays")) this.unpeekSoon()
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

// A new timeline row (its name, its lane) opens from nothing: height and opacity, and the gap under it with them
function growIn(...els) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return
  for (const e of els) {
    if (!e) continue
    const h = e.offsetHeight
    e.animate([{ height: "0px", opacity: 0, marginBottom: "-4px" }, { height: `${h}px`, opacity: 1, marginBottom: "0px" }],
      { duration: 240, easing: "cubic-bezier(.2, .7, .3, 1)" })
  }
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
