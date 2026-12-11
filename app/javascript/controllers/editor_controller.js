import { Controller } from "@hotwired/stimulus"
import { EXAMPLES } from "editor/examples"
import { FrameStore } from "editor/frames"
import { highlightLine } from "editor/highlight"
import { Renderer } from "editor/renderer"
import { CALL_ARGS, CALL_POSITIONAL, MAKE_ARGS, MAKE_POSITIONAL, METHOD_ARG, TEXT_ARG, callItem, defaultOf, makeDefaultOf, evaluate, kwargChange, labelOf, scrubValue, summary, turnWords, vectorCode } from "editor/args"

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
const STUCK_MS = 5000 // a bake with no new frame this long is said to be still running, with a way to stop it
// The timeline's zoom: pixels per second of scene, set with its slider (log scale) and remembered
// Where the slider sits, 0 to 100 (not a scale: that depends on the video), kept for each scene: zoomed in close on
// one long video, the next one opened (or a new one, seconds long) starts with the whole of itself in view
const ZOOM_KEY = "manimator:timeline-zoom" // (not -at, which kept the slider's old meaning)
const zoomKey = id => `${ZOOM_KEY}:${id}`
const FPS_KEY = "manimator:fps" // the frame rate picked: the preview bakes at it and Export renders at it
// The preview's bar of controls, when they don't float beside the video (app.css .app__controls)
const CONTROLS_BAR = 38
const RESOLUTION_KEY = "manimator:export-height" // the export's size picked last: its height (720, 1080, 1440, 2160)
const SIZES_KEY = "manimator:pane-sizes" // the code's width and the timeline's height, as dragged (wide layout)
// The zoom slider, the same for every video and every window: a second is a share of the timeline's visible width.
// All the way left, ZOOM_IN of it (two seconds in view, close up); all the way right, ZOOM_OUT (fifty seconds in
// view). On a log scale between, so each step of the slider zooms by the same factor; the middle (the default) is ten
// seconds in view.
const ZOOM_IN = 0.5, ZOOM_OUT = 0.02, ZOOM_DEFAULT = 50
const ppsFromSlider = (v, width) => width * ZOOM_IN * (ZOOM_OUT / ZOOM_IN) ** (v / 100)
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

// A call's arguments as written, split at its top-level commas (not those inside brackets or strings)
function splitArgs(text) {
  const out = []
  let depth = 0, quote = null, start = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quote) { if (ch === "\\") i++; else if (ch === quote) quote = null; continue }
    if (ch === '"' || ch === "'") quote = ch
    else if ("([{".includes(ch)) depth++
    else if (")]}".includes(ch)) depth--
    else if (ch === "," && depth === 0) { out.push(text.slice(start, i)); start = i + 1 }
  }
  out.push(text.slice(start))
  return out.filter(t => t.trim())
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
  static targets = ["code", "error", "wrap", "stage", "tooltip", "play", "time", "total", "main", "zoom", "tlBody", "tlFrame", "corner", "rulerBox", "strip", "rulerHead", "plays", "out", "transport", "controls",
    "scene", "fps", "timeline", "laneNames", "lanes", "ruler", "waits", "playhead",
    "sceneName", "examples", "resume", "resumeMeta", "thumb", "saved", "others", "exportButton",
    "shipButton", "devApprove", "shipDialog", "shipNote", "shipProgress", "shipGo",
    "exportDialog", "exportAbout", "exportProgress", "exportGo", "resolution", "resetCurrent"]
  static values = { worker: String, manim: String, tex: String, scenesUrl: String, scene: Object, scenes: Array }

  async connect() {
    // Which control focus came to with a press of the pointer (not Tab): Space there still plays (key)
    this.notePointer = () => { this.pointerAt = performance.now() }
    this.noteFocus = e => { this.clickFocused = performance.now() - (this.pointerAt ?? -Infinity) < 600 ? e.target : null }
    window.addEventListener("pointerdown", this.notePointer, true)
    window.addEventListener("focusin", this.noteFocus, true)
    this.loadManimNames()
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
    // The frame rate picked last time, if it's one the menu has (else its own default)
    const fps = load(FPS_KEY, null)
    if (fps && [...this.fpsTarget.options].some(o => o.value === fps)) this.fpsTarget.value = fps
    const height = load(RESOLUTION_KEY, null)
    if (height && [...this.resolutionTarget.options].some(o => o.value === height)) this.resolutionTarget.value = height
    this.zoomTarget.value = this.savedZoom(this.sceneValue.id)
    this.pps = ppsFromSlider(Number(this.zoomTarget.value), this.zoomWidth())
    // The scene being edited ({ id: null } until its first save makes it), and your others, newest first
    // base: the version of its code this tab has (its edited_at), sent with each save so another tab's isn't written over
    this.scene = { id: this.sceneValue.id ?? null, status: this.sceneValue.status ?? "making", seconds: this.sceneValue.seconds ?? 0, base: this.sceneValue.edited_at ?? null, example: !!this.sceneValue.example }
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
    // A save that failed (offline, the server down) goes again as soon as the browser is back online, and closing the
    // tab before it has gone in asks first
    this.onOnline = () => { if (this.saveFailed) this.save() }
    this.onBeforeUnload = e => { if ((this.saveFailed || this.conflict) && this.unsaved) e.preventDefault() }
    window.addEventListener("online", this.onOnline)
    window.addEventListener("beforeunload", this.onBeforeUnload)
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
      // As big as fits, edge to edge. Its controls float in the gray beside it when that has room for Export (the wider
      // of the two); else they're a bar along the preview's bottom, and the video fits above that.
      const full = Math.min(width, (height * 16) / 9)
      const float = (width - full) / 2 >= this.outTarget.offsetWidth + 18 // its 12px from the edge, and some air
      this.wrapTarget.classList.toggle("app__stage--float", float)
      const w = float ? full : Math.min(width, ((height - CONTROLS_BAR) * 16) / 9)
      this.renderer.resize(Math.max(0, Math.floor(w)), Math.max(0, Math.floor((w * 9) / 16)))
      if (this.poster) Object.assign(this.poster.style, { width: `${Math.floor(w)}px`, height: `${Math.floor((w * 9) / 16)}px` })
      this.dirty = true
    })
    this.resizeObserver.observe(this.wrapTarget)
    // The timeline wider or narrower (the window, or the code pane dragged): a second keeps its share of it
    this.zoomObserver = new ResizeObserver(() => {
      const w = this.tlBodyTarget.clientWidth
      if (w === this.zoomSeenWidth) return
      this.zoomSeenWidth = w
      if (!this.store || this.retiming || this.scrubbing) return
      const body = this.tlBodyTarget, at = body.scrollLeft < 1 ? 0 : (body.scrollLeft + w / 2) / this.pps
      this.fitZoom()
      if (!this.timelineDirty) return
      this.renderTimeline()
      body.scrollLeft = at ? Math.max(0, at * this.pps - w / 2) : 0
      this.sizeTrack()
      this.dirty = true
    })
    this.zoomObserver.observe(this.tlBodyTarget)
    // Play, time and export are in the preview in either layout (the resize observer above floats them or makes a
    // bar). Switching layouts, an open menu closes: it docks where the layout has room for it.
    this.placeOut = () => {
      if (this.insertMenu) this.closeInsertMenu()
      if (this.addMenu) this.closeAddMenu()
      if (this.editMenu) this.closeEditMenu()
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
        // An error's fix button holds places in the code as it was: once that changes they'd land in the wrong place,
        // so it goes, and the next bake's error brings one back for the code as it is
        this.errorTarget.querySelector(".app__error-fix")?.remove()
        if (!this.undoing) this.dropUndo() // the code's moved on: an undo now would take that back, not the delete
        if (!this.opening) this.edited()
        clearTimeout(this.debounce)
        this.debounce = setTimeout(() => this.requestRun(code), 120)
      },
      onPlayKey: () => this.setPlaying(!this.playing),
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
    window.removeEventListener("pointerdown", this.notePointer, true)
    window.removeEventListener("focusin", this.noteFocus, true)
    cancelAnimationFrame(this.raf)
    clearTimeout(this.debounce)
    clearTimeout(this.errorTimer)
    clearTimeout(this.peekTimer)
    clearTimeout(this.valueTimer)
    this.resizeObserver.disconnect()
    this.zoomObserver?.disconnect()
    this.groupRowsObserver?.disconnect()
    this.stackedQuery?.removeEventListener("change", this.placeOut)
    window.removeEventListener("resize", this.fitSizes)
    this.closeInsertMenu()
    this.closeAddMenu()
    this.closeEditMenu()
    clearTimeout(this.newClipTimer)
    window.removeEventListener("pagehide", this.onPageHide)
    window.removeEventListener("online", this.onOnline)
    window.removeEventListener("beforeunload", this.onBeforeUnload)
    clearTimeout(this.retryTimer)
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
    // What a press will do, said (the glyph alone isn't read out as anything)
    this.playTarget.setAttribute("aria-label", p ? "Pause" : "Play")
    this.playTarget.title = `${p ? "Pause" : "Play"} (space; ⌘/Ctrl+Enter in the code)`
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
    if (this.timelineDirty && !this.renaming) {
      this.renderTimeline() // not under a name being typed: it waits
      this.openNewClip()
      this.revealAdded()
    }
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
    // A thing being dragged in the preview (or just let go, until its new code is baked and on screen)
    const d = this.stageDrag
    if (d && (d.code != null && src?.code === d.code && store?.frames[frame])) this.stageDrag = null
    else if (shown && d?.moved && (d.dx || d.dy)) shown = this.renderer.adjusted(shown, d.line, { dx: d.dx, dy: d.dy })
    this.renderer.draw(shown, src?.strings ?? [], src?.background ?? "#000", { hoverLine: this.hoverLine, overLine: this.overLine, focus: this.focus })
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
      b.el.classList.toggle("tl__playblock--picked", b.line === this.makeMenu?.playLine)
    }
    for (const g of this.groupEls ?? []) g.el.classList.toggle("tl__group--picked", `${g.line}:${g.index}` === this.makeMenu?.groupKey)
    this.editor?.setMarks({ playing: sec?.line ?? null, hover: this.hoverLine })
  }

  // ---------------------------------------------------------------------------
  // Timeline: one lane per mobject, one clip per animation
  // ---------------------------------------------------------------------------

  lanes() {
    const lanes = new Map()
    const lane = c => {
      let l = lanes.get(c.lane)
      if (!l) lanes.set(c.lane, l = { name: c.lane, line: c.lane_line, redraw: false, clips: [], first: Infinity, unnamed: !!c.unnamed })
      l.redraw ||= c.redraw
      return l
    }
    this.store.sections.forEach((s, i) => s.clips.forEach(c => {
      const l = lane(c)
      l.clips.push({ label: c.label.replace(/^\.animate\./, ""), start: c.start, end: c.end, line: s.line, section: i, group: c.group ?? null })
      l.first = Math.min(l.first, c.start)
    }))
    for (const a of this.store.adds) {
      const l = lane(a)
      l.clips.push({ label: "add", start: a.frame, end: this.store.length, line: a.line, add: true })
      l.first = Math.min(l.first, a.frame)
    }
    // An add has no length of its own: it takes only the column it happens in (the play or wait it comes on at), so
    // the rest of its row is free for animating it later; less, if something happens to it sooner. Adds go first on
    // their row, so a clip that starts as it comes on is drawn over it.
    for (const l of lanes.values()) {
      for (const a of l.clips.filter(c => c.add)) {
        const column = this.store.sections.find(s => s.start <= a.start && a.start < s.end)
        const next = l.clips.filter(c => c !== a && c.start >= a.start).map(c => c.start)
        a.end = Math.min(column ? column.end : a.start, ...next)
      }
      l.clips.sort((a, b) => (b.add ? 1 : 0) - (a.add ? 1 : 0))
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
      // Positional values only where they mean something by name (a Text's words, an Arrow's ends), not a Polygon's corners
      made.args.items.filter(i => !i.name).forEach((it, k) => { if (positional[k]) parts.push(summary(positional[k], it.text)) })
      for (const it of made.args.items.filter(i => i.name)) parts.push(summary(it.name, it.text))
    }
    const found = c.add ? null : this.editor?.animationsAt(c.line)
    const a = found?.anims[this.matchAnimation(found.anims, { lane, name: c.label })]
    if (a?.kind === "call") {
      const positional = CALL_POSITIONAL[a.fn] ?? []
      let k = -1
      a.args.items.forEach(it => {
        if (!it.name) k++
        if (it.name === "run_time" || (!it.name && k === 0)) return // its run_time, and the thing it animates
        // (a value in its place reads as it would by name: Rotate(star, PI / 4) is 45°)
        parts.push(it.name ? summary(it.name, it.text) : positional[k - 1] ? summary(positional[k - 1], it.text) : it.text)
      })
    } else if (a?.kind === "animate") {
      for (const m of a.methods) {
        const v = m.args.items.find(i => !i.name)
        if (v) parts.push(summary(METHOD_ARG[m.name] ?? m.name, v.text))
      }
    }
    return parts.filter(Boolean).join(" · ")
  }

  // True when the name's only on the line that makes it (and lines that change it: name.method(...) or name = ...)
  unusedAfter(name, line) {
    const doc = this.editor?.view.state.doc
    if (!doc) return false
    const word = new RegExp(`\\b${name}\\b`), own = new RegExp(`^\\s*${name}\\s*(=|\\.\\w+\\()`)
    for (let n = 1; n <= doc.lines; n++) {
      if (n === line) continue
      const t = doc.line(n).text.replace(/#.*/, "").replace(/("[^"]*"|'[^']*')/g, "")
      if (word.test(t) && !own.test(t)) return false
    }
    return true
  }

  // A lane's name in the column: the name alone, and the line it's made on when hovered
  // A thing no variable holds (a copy TransformFromCopy makes) has no name to rename or animate: a click shows its line
  nameButton({ name, line, unnamed, clips }) {
    const b = el("button", `tl__name${unnamed ? " tl__name--unnamed" : ""}`, name)
    b.title = unnamed ? `${name} · first on line ${line}. Give it a name in the code to animate it here.` : `${name} · line ${line}`
    // Made and then never used: nothing can put it on screen (an empty row is otherwise often a Transform's target,
    // which is seen, under the thing it turns from)
    if (!unnamed && !clips?.length && this.unusedAfter(name, line)) {
      b.classList.add("tl__name--unseen")
      b.title = `${name} · line ${line}. Made, but nothing puts it on screen: animate it in with the + in its row, or self.add(${name}).`
    }
    b.dataset.action = `${unnamed ? "editor#pickLine" : "editor#nameClick"} pointerenter->editor#nameHover pointerleave->editor#nameUnhover`
    b.dataset.editorLineParam = line
    b.dataset.editorNameParam = name
    // → from a name goes into its row, to its first clip
    b.addEventListener("keydown", e => {
      if (e.key !== "ArrowRight") return
      const first = this.clipEls?.filter(c => c.lane === name && c.el.tabIndex === 0).sort((x, y) => x.start - y.start)[0]
      if (!first) return
      e.preventDefault()
      e.stopPropagation()
      first.el.focus()
      first.el.scrollIntoView({ block: "nearest", inline: "nearest" })
    })
    return b
  }

  // Arrow keys on a clip: ← → along its row (← off the first goes back to its name), ↑ ↓ to the nearest clip in the
  // next row up or down that has any
  focusClipFrom(from, key) {
    const all = (this.clipEls ?? []).filter(c => c.el.tabIndex === 0)
    const rows = (this.laneData ?? []).map(l => l.name).filter(n => all.some(c => c.lane === n))
    let to = null
    if (key === "ArrowLeft" || key === "ArrowRight") {
      const row = all.filter(c => c.lane === from.lane).sort((x, y) => x.start - y.start)
      const i = row.indexOf(from) + (key === "ArrowRight" ? 1 : -1)
      if (i < 0) return this.nameEls?.find(n => n.el.dataset.editorNameParam === from.lane)?.el.focus()
      to = row[i]
    } else {
      const r = rows.indexOf(from.lane) + (key === "ArrowDown" ? 1 : -1)
      const mid = (from.start + from.end) / 2
      to = all.filter(c => c.lane === rows[r])
        .sort((x, y) => Math.abs((x.start + x.end) / 2 - mid) - Math.abs((y.start + y.end) / 2 - mid))[0]
    }
    if (!to) return
    to.el.focus()
    to.el.scrollIntoView({ block: "nearest", inline: "nearest" })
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
      this.waitEls.push({ el: w, start: s.start, end: s.end, section: store.sections.indexOf(s) })
      return w
    }))
    // Manim's time is its play()s and wait()s one after another: a faint line down the whole timeline where each ends,
    // and in the plays bar a block for each, its length in it and its right edge the handle that changes it
    // In the ruler, where each play() or wait() ends (and at the very start), a small pip pointing down at the plays
    // bar: a new play there. Each moves as its line does (one of dividerEls).
    const pip = (section, before, at) => {
      const p = el("button", `tl__pip${before ? " tl__pip--start" : ""}`)
      p.type = "button"
      p.dataset.action = "pointerdown->editor#newPlayDown click->editor#newPlayClick"
      p.dataset.editorSectionParam = section
      p.dataset.editorWhereParam = before ? "before" : "after"
      p.style.left = px(at)
      if (this.insertMenu && this.newPlayKey === `${section}|${before}`) p.classList.add("tl__pip--on") // its bar is open
      this.stripTarget.append(p)
      return p
    }
    this.stripTarget.querySelectorAll(".tl__pip").forEach(p => p.remove())
    if (store.sections.length) pip(0, true, 0)
    this.dividerEls = store.sections.flatMap((s, i) => {
      const d = el("div", "tl__divider")
      d.style.left = px(s.end)
      this.waitsTarget.append(d)
      return [{ el: d, start: s.end, end: s.end, section: i, edge: true }, { el: pip(i, false, s.end), start: s.end, end: s.end, section: i, edge: true }]
    })
    this.playEls = store.sections.map((s, i) => {
      const b = el("div", `tl__playblock${s.clips.length ? "" : " tl__playblock--wait"}`)
      b.style.left = px(s.start)
      b.title = `line ${s.line}: ${s.clips.length ? s.label : "wait"}. Click to edit it; drag its right edge to change how long it takes.`
      b.dataset.editorLineParam = s.line // pointed at, the code peeks at its line; clicked, goes there (as a clip does)
      const dur = el("span", "tl__playblock-dur", seconds(Math.round(((s.end - s.start) / store.fps) * 10) / 10))
      const handle = el("span", "tl__playblock-handle")
      handle.dataset.action = "pointerdown->editor#retime keydown->editor#retimeKey focusout->editor#retimeBlur"
      handle.dataset.editorSectionParam = i
      handle.title = `Drag to change how long it takes (line ${s.line})`
      // From the keyboard too: a slider for its length, ←/→ (or ↓/↑) a tenth of a second, with Shift a second
      const secs = Math.round(((s.end - s.start) / store.fps) * 10) / 10
      handle.tabIndex = 0
      handle.setAttribute("role", "slider")
      handle.setAttribute("aria-label", `How long line ${s.line} takes (${s.clips.length ? s.label : "wait"})`)
      handle.setAttribute("aria-valuemin", "0.1")
      handle.setAttribute("aria-valuenow", String(secs))
      handle.setAttribute("aria-valuetext", `${secs} seconds`)
      b.append(dur, handle)
      return { el: b, start: s.start, end: s.end, section: i, dur, line: s.line }
    })
    this.playsTarget.replaceChildren(...this.playEls.map(b => b.el))
    // A length being changed from the keyboard: its handle (drawn again) keeps the focus, so the next key carries on
    if (this.retimeFocus != null) {
      this.playEls[this.retimeFocus]?.el.querySelector(".tl__playblock-handle")?.focus({ preventScroll: true })
    }

    // Names already shown: a lane not among them is new, and grows in (none on the first drawing)
    const shown = this.drawnOnce ? new Set([...this.laneNamesTarget.querySelectorAll(":scope > .tl__name")].map(n => n.dataset.editorNameParam ?? n.value)) : null
    this.drawnOnce = true
    this.clipEls = []
    this.nameEls = []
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
        const clip = el("div", `clip clip--${clipKind(c.label)}`)
        clip.style.left = px(c.start)
        clip.dataset.editorLineParam = c.line
        const label = el("span", "clip__label", c.label) // its length is in the plays bar, with its play's
        const props = this.clipProps(c, l.name, c === first ? made : null)
        const propsEl = props ? el("span", "clip__props", ` ${props}`) : null
        if (propsEl) label.append(propsEl)
        clip.title = `line ${c.line}: ${c.label}${props ? ` ${props}` : ""}` // all of it, however much shows
        clip.append(label)
        row.append(clip)
        if (this.newClip && !c.add && l.name === this.newClip.lane && c.line === this.newClip.line) fresh.push(clip)
        const entry = { el: clip, start: c.start, end: c.end, section: c.section, line: c.line, label, lane: l.name, name: c.label, add: !!c.add, creates: c === first, parts: props ? props.split(" · ") : [], propsEl, group: c.group ?? null }
        this.clipEls.push(entry)
        // From the keyboard too: Tab to it, Enter or Space opens its bar (as a click does); one only added has none
        if (!c.add) {
          const fps = store.fps
          clip.tabIndex = 0
          clip.setAttribute("role", "button")
          clip.setAttribute("aria-label", `${c.label} ${l.name}${props ? ` ${props}` : ""}, line ${c.line}, ${(c.start / fps).toFixed(1)} to ${(c.end / fps).toFixed(1)} seconds`)
          clip.addEventListener("keydown", e => {
            if (e.key.startsWith("Arrow")) {
              e.preventDefault()
              e.stopPropagation() // not a frame's step
              return this.focusClipFrom(entry, e.key)
            }
            if (e.key !== "Enter" && e.key !== " ") return
            e.preventDefault()
            e.stopPropagation() // Space here opens it, not play
            this.openEditMenu(entry)
          })
        }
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
    if (this.mark && (this.addMenu || this.insertMenu?.newPlay)) this.drawMark() // the menu's mode on the new clips (after the spot's own ghost)
    this.drawGroups()
    this.dirty = true
  }

  // Each group in a play (LaggedStart, Succession, AnimationGroup, LaggedStartMap): a dashed bracket round its clips,
  // from when it starts to when it ends, over the rows of what's in it (one inside another a little inside that), and
  // a tab with its name that opens its bar. Over the lanes, but only the tab takes a click.
  drawGroups() {
    let layer = this.timelineTarget.querySelector(":scope > .tl__groups")
    if (!layer) {
      layer = el("div", "tl__groups")
      this.timelineTarget.append(layer)
    }
    const store = this.store
    this.groupEls = []
    if (!store) return layer.replaceChildren()
    const rowOf = name => (this.laneData ?? []).findIndex(l => l.name === name)
    const boxes = []
    store.sections.forEach((s, si) => (s.groups ?? []).forEach((g, gi) => {
      const at = g.lanes.map(rowOf).filter(r => r >= 0)
      if (!at.length) return
      const pad = Math.max(1, 4 - 2 * g.depth)
      const box = el("div", `tl__group tl__group--d${Math.min(g.depth, 2)}`)
      box.style.left = `${this.px(g.start) - pad}px`
      box.style.width = `${this.px(g.end - g.start) + 2 * pad}px`
      const tab = el("button", "tl__group-tab", g.fn)
      tab.type = "button"
      tab.dataset.action = "pointerdown->editor#groupDown click->editor#groupClick"
      tab.dataset.editorLineParam = s.line
      tab.dataset.editorIndexParam = gi
      tab.title = `${g.fn} on line ${s.line}: click to edit it`
      box.append(tab)
      boxes.push(box)
      this.groupEls.push({ el: box, line: s.line, index: gi, section: si, rows: [Math.min(...at), Math.max(...at)], pad })
    }))
    layer.replaceChildren(...boxes)
    this.placeGroups()
    // Rows grow in (a new thing's) and change height (a value's curve): the brackets follow them
    if (!this.groupRowsObserver) {
      this.groupRowsObserver = new ResizeObserver(() => this.placeGroups())
      this.groupRowsObserver.observe(this.lanesTarget)
    }
  }

  // Each bracket from its first row's top to its last row's bottom, as they are now
  placeGroups() {
    const rows = this.lanesTarget.children
    for (const g of this.groupEls ?? []) {
      const first = rows[g.rows[0]], last = rows[g.rows[1]]
      if (!first || !last) continue
      g.el.style.top = `${first.offsetTop - g.pad}px`
      g.el.style.height = `${last.offsetTop + last.offsetHeight - first.offsetTop + 2 * g.pad}px`
    }
  }

  groupDown(e) {
    e.stopPropagation()
    e.preventDefault()
  }

  groupClick(e) {
    e.stopPropagation()
    this.openGroupMenu(e.params.line, e.params.index)
  }

  // A group's bar: how staggered it is (lag_ratio), how long it takes (run_time), and Ungroup, which puts what's in it
  // back in the play (or the group round it) on its own. Read from the code each time, the group by its place among
  // the play's groups (as the scene's run counts them). One made elsewhere (a variable played here) can't be edited
  // from here: the bar says so.
  openGroupMenu(line, index) {
    const editor = this.editor
    if (!editor || !this.store) return
    if (this.makeMenu?.groupKey === `${line}:${index}`) return // already open on it
    this.closeEditMenu(true)
    this.closeAddMenu(true)
    this.closeInsertMenu(true)
    this.closeMakeMenu(true)
    this.clearPick()
    const group = () => editor.animationsAt(line)?.groups?.[index] ?? null
    const ran = () => this.store.sections.find(s => s.line === line)?.groups?.[index] ?? null
    const g0 = group(), r0 = ran()
    const fn = g0?.fn ?? r0?.fn ?? "group"
    const LAG = { LaggedStart: 0.05, LaggedStartMap: 0.05, AnimationGroup: 0, Succession: 1 }
    const secs = () => {
      const r = ran()
      return r ? Math.max(0.1, Math.round(((r.end - r.start) / this.store.fps) * 10) / 10) : 1
    }
    const item = n => group()?.args.items.find(i => i.name === n) ?? null
    const lagNow = () => Number(evaluate(item("lag_ratio")?.text ?? "") ?? LAG[fn] ?? 0)
    const does = () => {
      const lag = Number.isFinite(lagNow()) ? lagNow() : LAG[fn] ?? 0
      const how = lag <= 0 ? "all at once" : lag >= 1 ? "one after another" : `each starting ${Math.round(lag * 100)}% of the way into the one before`
      return `${fn} on line ${line}: what's in it plays ${how}, over ${seconds(secs())}.`
    }
    const menu = this.menuShell(`Edit the ${fn} on line ${line}`, "tl__menu--edit")
    menu.groupKey = `${line}:${index}`
    menu.settled = () => (group() ? does() : `This ${fn} isn't written in the play on line ${line} (it's made elsewhere): edit it where it's made.`)
    menu.say(menu.settled())
    menu.confirm.textContent = "Done"
    menu.confirm.hidden = false
    menu.commit = () => this.closeMakeMenu()
    if (g0) {
      // Ungroup: what's in it, on its own in the play (or in the group round it), without the group's own values
      if (!g0.map) {
        const un = el("button", "tl__menu-ungroup", "Ungroup")
        un.type = "button"
        un.title = `Take the ${fn} away and leave what's in it playing on its own (its lag_ratio and run_time go too)`
        un.addEventListener("click", () => {
          const g = group()
          if (!g) return
          // What's written from its bracket to its last animation, as written (a *[… for d in dots] keeps its star)
          const last = g.args.items.filter(i => !i.name).at(-1)
          if (!last) return
          const inner = editor.view.state.doc.sliceString(g.args.open, last.to).trim().replace(/,\s*$/, "")
          editor.change({ from: g.from, to: g.to, insert: inner })
          this.closeMakeMenu()
          this.offerUndo(`Ungrouped the ${fn}`)
        })
        menu.heading.insertBefore(un, menu.confirm)
      }
      this.menuStage(menu, this.argPanel(menu, {
        names: ["lag_ratio", "run_time"],
        get: n => item(n)?.text ?? null,
        set: (n, code) => {
          const g = group()
          if (!g) return
          const change = kwargChange(g.args, n, code)
          if (!change) return
          editor.change(change)
          if (!this.playing) this.requestSeek(editor.code, this.frame)
          menu.say(menu.settled())
        },
        base: n => (n === "lag_ratio" ? String(LAG[fn] ?? 0) : String(secs())),
        fallback: n => (n === "lag_ratio" ? String(LAG[fn] ?? 0) : String(secs())),
        note: n => (n === "lag_ratio"
          ? "How far into each animation the next one starts: 0 all at once, 1 one after another."
          : "How long the whole group takes: what's in it is stretched to fit."),
        where: n => {
          const g = group(), it = g?.args.items.find(i => i.name === n)
          return it ? { from: it.from, to: it.to } : g ? { from: g.from, to: g.args.open } : null
        },
      }))
    } else this.menuStage(menu, [])
    this.makeMenu = menu
    menu.focusLine = line
    editor.placeCursor(line)
    this.dockMenu(menu, () => this.closeMakeMenu())
    const r = ran()
    if (r) this.glideTo(r.start)
    this.dirty = true
    this.makeMenuOutside = ev => { if (!menu.contains(ev.target) && !ev.target.closest?.(".tl__rulerbox, .tl__group-tab")) this.closeMakeMenu() }
    document.addEventListener("pointerdown", this.makeMenuOutside, true)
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

  // Kept as a share of the space (0 to 1), so a timeline dragged tall on a big window isn't as many pixels on a
  // smaller one, squeezing the code to a few lines; sizes kept before as pixels still work
  applySizes(sizes) {
    const main = this.mainTarget.getBoundingClientRect()
    for (const size of ["left", "tl"]) {
      const v = sizes[size]
      const room = size === "left" ? main.width : main.height
      const px = v > 0 && v <= 1 ? v * room : Math.min(v, room * 0.6) // (pixels: kept from before, on whatever window)
      if (v) this.mainTarget.style.setProperty(`--${size}`, `${this.clampSize(size, px)}px`)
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
      if (px != null) {
        const room = size === "left" ? box.width : box.height
        this.paneSizes = { ...this.paneSizes, [size]: Math.round((px / room) * 1000) / 1000 }
      }
      this.sizeTrack?.()
    }
    handle.addEventListener("pointermove", move)
    handle.addEventListener("pointerup", up, { once: true })
    handle.addEventListener("pointercancel", up, { once: true })
  }

  // From the keyboard too (Tab to a divider): arrows move it 24px (96 with Shift), Home and End to its smallest and
  // largest, Enter back to the default; kept as a drag's is
  resizeKey(e) {
    const { size } = e.params
    if (this.stacked) return
    if (e.key === "Enter") { e.preventDefault(); return this.resizeReset(e) }
    const dir = (size === "left" ? { ArrowRight: 1, ArrowLeft: -1 } : { ArrowUp: 1, ArrowDown: -1 })[e.key]
    if (!dir && e.key !== "Home" && e.key !== "End") return
    e.preventDefault()
    e.stopPropagation() // not a frame's step or a jump to the start or end
    const box = this.mainTarget.getBoundingClientRect(), h = e.currentTarget.getBoundingClientRect()
    const rail = parseFloat(getComputedStyle(this.element).getPropertyValue("--rail")) || 64
    const now = size === "left" ? h.left + h.width / 2 - box.left - rail : box.bottom - (h.top + h.height / 2)
    const px = this.clampSize(size, e.key === "Home" ? 0 : e.key === "End" ? Infinity : now + dir * (e.shiftKey ? 96 : 24))
    this.mainTarget.style.setProperty(`--${size}`, `${px}px`)
    const room = size === "left" ? box.width : box.height
    this.paneSizes = { ...this.paneSizes, [size]: Math.round((px / room) * 1000) / 1000 }
    this.sizeTrack?.()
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
    this.closeMakeMenu(true)
    if (same) return // its + again: just closes
    // Where it goes in the code: after the statement of the row above, or first in construct() for the top
    const anchor = at > 0 && this.nameEls[at - 1] ? { line: this.nameEls[at - 1].line, where: "after" } : { line: -1, where: "before" }
    const menu = this.menuShell("Add to the scene")
    const above = at > 0 ? this.nameEls[at - 1]?.el.dataset.editorNameParam : null
    const where = above ? `on the line after ${above}'s` : "at the top of construct()"
    menu.settled = () => `Add something new to the scene, made ${where}.`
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
        this.menuOption(menu, b, () => lookAt(thing, args, blank(), false), () => choose(thing))
        return b
      })))
      this.menuStage(menu, rows)
    }
    // Chosen: written straight into the code (its name ready to type over); what it's made with is edited on the clip
    // that brings it in
    const choose = thing => {
      this.endPreview(false) // the edit itself runs the scene
      this.closeInsertMenu()
      this.insertThing({ base: thing[1], code: thing[2] }, at, anchor)
    }
    menu.say(menu.settled())
    showThings()
    this.insertMenu = menu
    this.dockMenu(menu, () => this.closeInsertMenu())
    this.menuAnchor = anchorEl
    anchorEl.classList.add("tl__gap--open")
    this.menuOutside = ev => { if (!menu.contains(ev.target) && ev.target !== anchorEl && !ev.target.closest?.(".tl__rulerbox")) this.closeInsertMenu() }
    document.addEventListener("pointerdown", this.menuOutside, true)
  }

  // A pip between two plays (under the plays bar): kept from the press that would scrub; the click opens the new-play
  // bar there, and the pip stays lit while it's open
  newPlayDown(e) {
    e.stopPropagation()
    e.preventDefault()
  }

  newPlayClick(e) {
    e.stopPropagation()
    const pip = e.currentTarget, before = e.params.where === "before", key = `${e.params.section}|${before}`
    // Its bar already open (the pip redrawn since, so not the same element): it closes
    if (this.insertMenu && this.newPlayKey === key) return this.closeInsertMenu()
    this.openNewPlayMenu(e.params.section, pip, before)
    this.stripTarget.querySelectorAll(".tl__pip--on").forEach(p => p.classList.remove("tl__pip--on"))
    if (this.insertMenu) { this.newPlayKey = key; pip.classList.add("tl__pip--on") }
  }

  // play | wait, as one pill, its thumb sliding to the one picked (←/→ too). pick(kind) when it changes.
  playWaitSwitch(on, pick) {
    const sw = el("div", "tl__switch")
    sw.setAttribute("role", "radiogroup")
    sw.setAttribute("aria-label", "A play or a wait")
    const flip = k => {
      sw.dataset.on = k
      sw.querySelectorAll(".tl__switch-opt").forEach(b => {
        const now = b.dataset.kind === k
        b.setAttribute("aria-checked", String(now))
        b.tabIndex = now ? 0 : -1
      })
    }
    const go = k => {
      if (k === sw.dataset.on) return
      flip(k)
      pick(k)
      sw.querySelector(`.tl__switch-opt[data-kind="${k}"]`)?.focus({ preventScroll: true })
    }
    sw.append(el("span", "tl__switch-thumb"), ...["play", "wait"].map(k => {
      const b = el("button", "tl__switch-opt", k)
      b.type = "button"
      b.dataset.kind = k
      b.setAttribute("role", "radio")
      b.title = k === "play" ? "A play: something animates" : "A wait: nothing moves for a while"
      b.addEventListener("click", () => go(k))
      return b
    }))
    sw.addEventListener("keydown", e => {
      const k = { ArrowLeft: "play", ArrowUp: "play", ArrowRight: "wait", ArrowDown: "wait" }[e.key]
      if (!k) return
      e.preventDefault()
      go(k)
    })
    flip(on)
    return sw
  }

  // A picked play's +: a new play goes after it (after its whole statement: a loop plays all its turns first), or
  // before it (before that statement). The gap opens where it goes, and the bar asks what to animate in it; picking a
  // thing goes on to that thing's animations, for the new play, as a click on its row there would. Its switch makes it
  // a wait instead: how long, then Add.
  openNewPlayMenu(section, anchorEl, before = false) {
    const same = this.menuAnchor === anchorEl && this.insertMenu
    if (this.insertMenu) this.closeInsertMenu(true)
    this.closeAddMenu(true) // one menu at a time
    this.closeEditMenu(true)
    this.closeMakeMenu(true)
    this.picked = null
    this.drawGhost()
    if (same || !this.store) return // its handle again: just closes
    let spots = (this.laneData ?? []).map((l, r) => (l.unnamed ? null : this.spotFor(r, l, section))).filter(s => s?.after)
    const range = this.editor?.statementLines(this.store.sections[section]?.line)
    if (before && range) {
      // Before the statement: at the start of its first block, with what's on screen then
      const secs = this.store.sections, s0 = secs.find(x => x.line >= range[0] && x.line <= range[1]) ?? secs[section]
      spots = spots.map(sp => ({ ...sp, after: { line: range[0], where: "before", at: s0.start, onScreen: !!s0.on_start?.includes(sp.name), shown: s0.on_start ?? null } }))
    }
    const word = before ? "before" : "after"
    const first = spots[0]?.after ?? (range && { line: before ? range[0] : range[1] })
    const at = range && { line: before ? range[0] : range[1], where: before ? "before" : "after" }
    const menu = this.menuShell(`New play or wait ${word} line ${first?.line ?? ""}`)
    let kind = "play", waitFor = null // a wait's length, as code (null: the default, 1 second)
    const waitCode = () => `self.wait(${waitFor ?? 1})`
    menu.settled = () => kind === "wait"
      ? `A new wait ${word} line ${first?.line}: nothing moves for ${waitFor ?? 1}s.`
      : spots.length
        ? `A new play ${word} line ${first.line}. What should it animate?`
        : "Nothing can be animated in a new play here: make something first (the + beside the rows)."
    menu.newPlay = true
    const gap = spots[0] ? { after: spots[0].after } : null
    menu.unlook = () => this.markMode(gap, "new")
    const rows = spots.length ? [this.menuGroup("Animate", spots.map(spot => {
      const b = this.menuButton(spot.name, `Animate ${spot.name} in the new play`)
      this.menuOption(menu, b, () => {
        menu.say(`Animate ${spot.name} in a new play ${word} line ${spot.after.line}.`)
        this.markMode({ ...spot, mode: "new" }, "new")
        this.drawGhost({ ...spot, mode: "new" }, true)
      }, () => {
        this.closeInsertMenu(true)
        this.picked = { ...spot, mode: "new", at: spot.after.at }
        this.showSpotMoment()
        this.drawGhost()
        this.drawGhost(null, true)
        this.openAddMenu()
      })
      return b
    }))] : []
    menu.restore = () => { menu.unlook(); this.drawGhost(null, true); menu.say(menu.settled()) }
    const sw = this.playWaitSwitch("play", k => {
      kind = k
      menu.confirm.hidden = k !== "wait" || !at
      if (k === "play") this.endPreview()
      else if (at) this.previewChange(this.editor.planStatement(waitCode(), at.line, at.where))
      show()
    })
    const show = () => {
      const head = el("div", "tl__menu-items tl__args")
      head.append(sw)
      if (kind === "wait") {
        const panel = this.argPanel(menu, {
          names: ["run_time"], get: () => waitFor, base: () => "1", fallback: () => "1",
          set: (n, code) => {
            waitFor = code
            if (at) this.previewChange(this.editor.planStatement(waitCode(), at.line, at.where))
            menu.say(menu.settled())
          },
          note: () => "How long it waits.",
        })
        head.append(...panel[0].childNodes)
        this.menuStage(menu, [head])
      } else this.menuStage(menu, [head, ...rows])
      menu.say(menu.settled())
    }
    // A wait: Add writes it in
    menu.commit = () => {
      if (kind !== "wait" || !at || !this.editor) return
      this.endPreview(false)
      const line = this.editor.insertStatement(waitCode(), at.line, at.where)
      this.closeInsertMenu()
      if (line) this.editor.placeCursor(line)
    }
    show()
    this.insertMenu = menu
    this.dockMenu(menu, () => this.closeInsertMenu())
    this.menuAnchor = anchorEl
    menu.unlook()
    if (gap) this.glideTo(Math.max(0, gap.after.at - 1))
    this.menuOutside = ev => { if (!menu.contains(ev.target) && ev.target !== anchorEl && !ev.target.closest?.(".tl__rulerbox")) this.closeInsertMenu() }
    document.addEventListener("pointerdown", this.menuOutside, true)
  }

  closeInsertMenu(instant = false) {
    this.newPlayKey = null
    this.stripTarget?.querySelectorAll(".tl__pip--on").forEach(p => p.classList.remove("tl__pip--on"))
    if (!this.insertMenu) return
    document.removeEventListener("pointerdown", this.menuOutside, true)
    const menu = this.insertMenu
    menu.unshowArgs?.()
    this.insertMenu = null
    if (menu.newPlay && !this.addMenu) { this.markMode(null); this.drawGhost(null, true) } // its gap closes, unless a pick took it on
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
    this.openMakeMenu(name, line, { thenWords: true })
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
    if (!lane || lane.unnamed || !this.store || !this.editor) return null
    const f = ((clientX - this.timelineTarget.getBoundingClientRect().left) / this.pps) * this.store.fps
    const secs = this.store.sections
    let i = secs.findIndex(s => f >= s.start && f < s.end)
    if (i < 0) i = f < 0 ? 0 : secs.length - 1
    const spot = this.spotFor(row, lane, i)
    if (spot && secs.length && f >= secs.at(-1).end) spot.past = true // after the end: what's added comes after it all
    return spot
  }

  spotFor(row, lane, i) {
    const secs = this.store.sections, s = secs[i], name = lane.name
    // Nothing plays yet: a first play, just after the thing is made
    if (!s) return { row, name, section: -1, join: null, why: "there's no play here yet", after: { line: lane.line, at: 0, onScreen: false } }
    // Not made yet at this play: animating it there would use the name before the line that makes it (as moveTarget)
    if (lane.line && lane.line > s.line) return null
    let join = null, why = null
    if (!s.clips.length) why = "this is a wait, not a play"
    else {
      // Every block this line plays (a loop's turns): joining it changes them all
      const turns = secs.filter(x => x.line === s.line)
      const play = this.editor.playAt(s.line)
      if (play.insertAt == null) why = play.why
      else if (turns.some(x => x.clips.some(c => c.lane === name))) why = `${name} already animates in this play${turns.length > 1 ? " (in one of its turns)" : ""}`
      else join = {
        line: s.line, start: s.start, end: s.end, label: s.label, onScreen: !!s.on_start?.includes(name), shown: s.on_start ?? null,
        repeats: turns.length, blocks: turns.map(x => [x.start, x.end]),
      }
    }
    // A new play goes after the construct() statement this block is part of: a loop plays all of its turns first
    const range = this.editor.statementLines(s.line)
    let after = null
    if (range) {
      let j = i
      while (secs[j + 1] && secs[j + 1].line >= range[0] && secs[j + 1].line <= range[1]) j++
      after = { line: range[1], at: secs[j].end, label: secs[j].label, onScreen: !!secs[j].on_end?.includes(name), shown: secs[j].on_end ?? null }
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

  // The spot a press on a lane means: joining the play in that cell (or, where it can't be joined, a new play after
  // it). A new play anywhere is the plays bar's: a + either side of a picked play (openNewPlayMenu).
  spotFrom(target, row, clientX) {
    const r = [...this.lanesTarget.children].indexOf(row)
    const spot = this.spotAt(r, clientX)
    if (!spot) return null
    // A wait's cell: nothing to join, and a new play is the plays bar's (a picked play's +), not a click here
    if (!spot.past && spot.section >= 0 && !this.store.sections[spot.section]?.clips.length) return null
    spot.mode = spot.join && !(spot.past && spot.after) ? "join" : "new" // past the end: a new play there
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
    if (!row || e.target.closest(".clip, .tl__ghost--picked")) return this.drawGhost(null, true)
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
    this.closeMakeMenu(true)
    const menu = this.menuShell(`Animate ${spot.name}`, "tl__menu--add")
    const n = spot.name
    menu.subject = n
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
      // …and not one taken off screen by then (faded out, uncreated): one never shown yet is what a Transform is for
      const shown = (spot.mode === "join" ? spot.join : spot.after).shown
      const upTo = (this.store?.sections ?? []).slice(0, Math.max(0, spot.section) + (spot.mode === "join" ? 0 : 1))
      const gone = name => !!shown && !shown.includes(name) && upTo.some(x => x.on_start?.includes(name) || x.on_end?.includes(name))
      const others = (this.laneData ?? []).filter(l => l.name !== n && l.line < at && !this.store?.values[l.name] && !gone(l.name)).map(l => l.name)
      this.menuStage(menu, [
        group("Change", CHANGE), group("Point it out", POINT_AT),
        ...(others.length ? [group("Transform into", others.map(transformInto))] : []),
        group("Take out", TAKE_OUT),
      ])
    }
    // Chosen: written straight into the code, and its clip opened to edit once the scene has baked with it
    const chooseAnimation = entry => {
      const w = writes(entry, entryValues(entry))
      if (w.code) this.editNewClip = { lane: n }
      this.addAnimation(spot, w)
    }
    this.addMenu = menu
    menu.focusLine = this.laneData?.find(l => l.name === n)?.line
    this.focusOn(menu.focusLine)
    menu.say(menu.settled())
    showAnimations()
    this.dockMenu(menu, () => this.closeAddMenu())
    this.markMode(spot, spot.mode)
    this.keepLaneInView(n)
    // A press anywhere else closes it, but not one on the lanes: that picks the spot (and the menu follows it) or a clip
    this.addMenuOutside = ev => { if (!menu.contains(ev.target) && !ev.target.closest?.(".tl__lanes, .tl__rulerbox")) this.closeAddMenu() }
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
    if (clip?.add) this.openAddClipMenu(clip)
    else if (clip) this.openEditMenu(clip)
  }

  // An add's clip: the bar of what it adds (its values, as its lane's name opens it), saying it comes on with
  // self.add(), and whose Delete takes it out of that add (the rest of the scene keeps it)
  openAddClipMenu(clip) {
    const made = (this.laneData ?? []).find(l => l.name === clip.lane)
    this.openMakeMenu(clip.lane, made?.line ?? clip.line, { addLine: clip.line })
  }

  // Takes one thing out of the self.add(…) on a line; the whole line goes if it added only that
  dropFromAdd(name, line) {
    const editor = this.editor, range = editor?.statementLines(line)
    if (!range) return false
    const doc = editor.view.state.doc, from = doc.line(range[0]).from, to = doc.line(range[1]).to
    const text = doc.sliceString(from, to)
    const m = text.match(/^(\s*self\.add\()([\s\S]*)\)\s*$/)
    if (!m) return false
    const items = splitArgs(m[2]), rest = items.filter(i => i.trim() !== name)
    if (rest.length === items.length) return false
    editor.change(rest.length ? { from, to, insert: `${m[1]}${rest.map(i => i.trim()).join(", ")})` } : this.dropStatement(range[0], range[1]))
    return true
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
    let index = found ? this.matchAnimation(found.anims, clip) : -1
    // A clip in a group is one of the group's: never an animation beside it that only shares its name (a dot's
    // FadeOut in a LaggedStart(*[FadeOut(d) for d in dots]) isn't the FadeOut(a) next to it)
    if (index >= 0 && clip.group != null && !found.anims[index].group) index = -1
    // Not written out on its own (a LaggedStart(*[FadeIn(d) for d in dots]), a LaggedStartMap): its group's bar
    if (index < 0 && clip.group != null) return this.openGroupMenu(clip.line, clip.group)
    if (index < 0) return this.closeEditMenu()
    if (this.editMenu && this.editing?.line === clip.line && this.editing.index === index) return // already open on it
    this.closeEditMenu(true)
    this.closeAddMenu(true)
    this.closeInsertMenu(true)
    this.closeMakeMenu(true)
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
      // (one in a group isn't timed by the play: the play's run_time is the whole group's; its own is its own)
      return !mine && !own?.group && x?.play.items.some(i => i.name === "run_time")
    }
    const get = name => {
      if (isMake(name)) return makeItem(name)?.text ?? null
      const x = anim()
      if (!x) return null
      if (name === "run_time" && playsTime()) return now().play.items.find(i => i.name === "run_time").text
      if (x.kind === "call") return callItem(x, name)?.text ?? null // by name, or in its place (Rotate(star, TAU))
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
      else if (y.kind === "call") {
        // One given in its place is changed there (not given again by name, which Python refuses); taken back to the
        // default, it can only go if nothing comes after it in its place
        const it = callItem(y, name)
        if (it && !it.name) {
          const after = y.args.items.slice(y.args.items.indexOf(it) + 1).some(i => !i.name)
          if (code == null && after) return
          change = code == null
            ? { from: y.args.items[y.args.items.indexOf(it) - 1].to, to: it.to, insert: "" }
            : { from: it.from, to: it.to, insert: code }
        } else change = kwargChange(y.args, name, code)
      } else if (name === "run_time") {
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
        for (const n of CALL_POSITIONAL[x.fn] ?? []) if (!(n in v) && callItem(x, n)) v[n] = callItem(x, n).text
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
    // Named as the add menu names it ("Move to", "Scale + Color"), not as code
    const methodLabel = m => CATALOGUE.find(e => e.method === m.name)?.label ?? m.name
    this.menuChip(menu, 0, a.kind === "call" ? fn : a.methods.map(methodLabel).join(" + "), null, () => this.replaceClip(clip))
    this.menuStage(menu, this.argPanel(menu, {
      names, get, set,
      // Unset, a value shows manim's own default (an .animate's duration, 1s, as a call's is)
      base: name => (isMake(name) ? makeDefaultOf(makeFn, name) : defaultOf(fn, name)),
      fallback: name => (isMake(name) ? makeDefaultOf(makeFn, name) : defaultOf(fn, name)),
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
    this.menuDelete(menu, "Delete", "Take this animation out of the code (Delete key)", () => {
      if (this.deleteAnimation(line, index)) { this.closeEditMenu(); this.offerUndo(`Took out ${fn ?? clip.lane + ".animate"}`) }
    })
    this.editMenu = menu
    this.editing = { lane: clip.lane, line, index, section: clip.section }
    menu.focusLine = this.laneData?.find(l => l.name === clip.lane)?.line
    this.focusOn(menu.focusLine)
    this.dockMenu(menu, () => this.closeEditMenu())
    this.loopEdited()
    this.keepLaneInView(clip.lane)
    this.editMenuOutside = ev => { if (!menu.contains(ev.target) && !ev.target.closest?.(".tl__lanes, .tl__rulerbox")) this.closeEditMenu() }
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
    // Being changed: it holds on the end, not looping. Done changing (resumeEdited), this bake is the one to loop.
    if (this.editing.pinned && this.editing.resume) this.editing.pinned = this.editing.resume = false
    if (this.editing.pinned) return this.pinEdited()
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
    e.resume = false // changed again: it holds until this change is done with too
    const r = this.retiming
    const end = r?.section === e.section && r.preview != null ? sec.start + r.preview * this.store.fps : sec.end
    if (this.playing) this.setPlaying(false)
    this.glide = null
    this.setFrame(Math.max(sec.start, Math.round(end) - 1))
  }

  // Done changing a value (a drag let go, or ms after a key): the play loops again from its start, showing the change.
  // With the change's bake still on its way, the loop waits for it (loopEdited, as it lands), so it isn't the old one.
  // null: still changing, so nothing's resumed.
  resumeEdited(ms) {
    clearTimeout(this.resumeTimer)
    if (ms == null) return
    this.resumeTimer = setTimeout(() => {
      const e = this.editing
      if (!e?.pinned || this.playing || this.retiming?.dragging) return
      e.resume = true
      if (!this.busy && this.pendingCode == null) this.loopEdited()
    }, ms)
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

  // A thing's own bar (its lane's name clicked, or just made): what it's made with, where it starts (a .move_to()
  // chained on its making), and Delete. Each change goes straight into the code, the preview following at the playhead.
  openMakeMenu(name, line, { thenWords = false, addLine = null } = {}) {
    const editor = this.editor
    const cur = { name, line }
    const made = () => editor?.madeAt(cur.line, cur.name)
    const first = made()
    if (!first && addLine == null) return
    this.closeEditMenu(true)
    this.closeAddMenu(true)
    this.closeInsertMenu(true)
    this.closeMakeMenu(true)
    const fn = first?.fn ?? null, positional = MAKE_POSITIONAL[fn] ?? []
    // always_redraw makes it again every frame from its lambda: nothing here to change, and a .shift() on it would
    // be lost the next frame
    const fixed = !first || fn === "always_redraw"
    const names = fixed ? [] : [...new Set([...(MAKE_ARGS[fn] ?? []), ...first.args.items.filter(i => i.name).map(i => i.name)]), "position"]
    const item = n => {
      const items = made()?.args.items ?? [], k = positional.indexOf(n)
      return (k >= 0 ? items.filter(i => !i.name)[k] : null) ?? items.find(i => i.name === n)
    }
    const moveTo = () => made()?.methods.find(m => m.name === "move_to")
    // Where it starts, if it's placed by anything but a .move_to() of its own (to_edge, next_to, its points, a .shift
    // from a drag): read off the bake, less the .shift() that ends its line, so "start at" shows where it really is
    // and setting it writes that .shift() (a .move_to() after the rest would throw their placing away)
    const trailingShift = () => {
      const last = made()?.methods.at(-1)
      if (last?.name !== "shift") return null
      const arg = last.args.items.find(i => !i.name), v = arg && evaluate(arg.text)
      return Array.isArray(v) ? { last, arg, v } : null
    }
    // Read once there's a bake of this code to read it off: the bar opened by a drag comes up before the drag's code
    // is baked, and read only then it was never read at all ("start at (0, 0)" for a thing just dragged elsewhere)
    let placed = null
    const place = () => {
      if (placed || fixed || first.methods.at(-1)?.name === "move_to" || this.store?.code !== editor.code) return placed
      const at = this.startCenter(cur.line, cur.name)
      if (!at) return null
      const s = trailingShift()?.v ?? [0, 0]
      return (placed = [at[0] - s[0], at[1] - s[1]])
    }
    place()
    const round = v => Number(v.toFixed(2))
    const placedGet = () => {
      const s = trailingShift()?.v ?? [0, 0]
      return vectorCode([round(placed[0] + s[0]), round(placed[1] + s[1])])
    }
    const placedSet = code => {
      const m = made(), v = code == null ? placed : evaluate(code)
      if (!m || !Array.isArray(v)) return null
      const by = vectorCode([round(v[0] - placed[0]), round(v[1] - placed[1])]), sh = trailingShift()
      if (by === "ORIGIN") return sh ? { from: sh.last.from, to: sh.last.to, insert: "" } : null
      return sh ? { from: sh.arg.from, to: sh.arg.to, insert: by } : { from: m.end, to: m.end, insert: `.shift(${by})` }
    }
    const get = n => (n === "position" ? (place() ? placedGet() : moveTo()?.args.items.find(i => !i.name)?.text ?? null) : item(n)?.text ?? null)
    const said = () => {
      const added = addLine != null ? `${cur.name} comes on screen all at once on line ${addLine}, with self.add(). ` : ""
      if (!first) return `${added}It isn't made on a line of its own, so its values are changed in the code.`
      if (fn === "always_redraw") return `${added}It's drawn again every frame by always_redraw on line ${cur.line}: change it there, in the code.`
      return `${added}It's made on line ${cur.line} with ${fn}(). Changes go into the code as you make them.`
    }
    const set = (n, code) => {
      const m = made()
      if (!m) return
      let change = null
      if (n === "position" && place()) {
        change = placedSet(code)
      } else if (n === "position") {
        const mt = moveTo(), arg = mt?.args.items.find(i => !i.name)
        if (mt && code == null) change = { from: mt.from, to: mt.to, insert: "" }
        else if (arg) change = { from: arg.from, to: arg.to, insert: code }
        else if (mt) change = { from: mt.args.open, to: mt.args.open, insert: code }
        else if (code != null) change = { from: m.end, to: m.end, insert: `.move_to(${code})` }
      } else {
        const it = item(n)
        if (it && !it.name) { if (code == null) return; change = { from: it.from, to: it.to, insert: code } }
        else change = kwargChange(m.args, n, code)
      }
      if (!change) return
      editor.change(change)
      if (!this.playing) this.requestSeek(editor.code, this.frame) // the preview, at the playhead, as it changes
      menu.say(said())
    }
    const menu = this.menuShell(`Edit ${name}`, "tl__menu--edit")
    menu.subject = name
    menu.settled = said
    menu.say(said())
    menu.confirm.textContent = "Done"
    menu.confirm.hidden = false
    menu.commit = () => this.closeMakeMenu()
    this.menuChip(menu, 0, addLine != null ? "add" : fn, null, null)
    if (addLine != null) {
      menu.addLine = addLine
      this.menuDelete(menu, "Delete", `Take ${name} out of the self.add() on line ${addLine} (Delete key)`, () => {
        if (this.dropFromAdd(cur.name, addLine)) { this.closeMakeMenu(); this.offerUndo(`Took ${cur.name} out of self.add()`) }
      })
    } else {
      this.menuDelete(menu, `Delete ${name}`, `Take ${name} out of the scene: where it's made and every animation of it (Delete key)`, () => {
        if (this.deleteObject(cur.name, cur.line, menu)) { this.closeMakeMenu(); this.offerUndo(`Took out ${cur.name}`) }
      })
    }
    if (!names.length) this.menuStage(menu, [])
    else this.menuStage(menu, this.argPanel(menu, {
      names, get, set: (n, code) => set(n, code),
      base: n => (n === "position" ? (place() ? vectorCode(placed.map(round)) : "ORIGIN") : makeDefaultOf(fn, n)),
      fallback: n => (n === "position" ? (place() ? vectorCode(placed.map(round)) : "ORIGIN") : makeDefaultOf(fn, n)),
      note: n => (n === "position" ? (place()
        ? "Where its middle is when it first comes on screen (a .shift at the end of the line that makes it)."
        : "Where it is when it first comes on screen (.move_to on the line that makes it).") : null),
      where: n => {
        const m = made()
        if (!m) return null
        if (n === "position" && place()) {
          const sh = trailingShift()
          return sh ? { from: sh.arg.from, to: sh.arg.to } : { from: m.args.open - 1, to: m.end }
        }
        if (n === "position") {
          const mt = moveTo(), arg = mt?.args.items.find(i => !i.name)
          return arg ? { from: arg.from, to: arg.to } : mt ? { from: mt.from, to: mt.to } : { from: m.args.open - 1, to: m.end }
        }
        const it = item(n)
        return it ? { from: it.from, to: it.to } : { from: m.args.open - 1, to: m.args.close + 1 }
      },
    }))
    // Renamed while it's open: it follows the new name. A new Text: once named, straight on to typing its words.
    menu.renamed = to => {
      cur.name = to
      menu.subject = to
      menu.setAttribute("aria-label", `Edit ${to}`)
      const del = addLine == null && menu.querySelector(".tl__menu-delete")
      if (del) Object.assign(del, { textContent: `Delete ${to}`, title: `Take ${to} out of the scene: where it's made and every animation of it (Delete key)` })
      menu.say(said())
    }
    const words = TEXT_ARG[fn]
    if (thenWords && words) {
      menu.afterRename = () => {
        menu.afterRename = null
        const chip = [...menu.querySelectorAll(".tl__arg")].find(c => c.querySelector(".tl__arg-name")?.textContent === labelOf(words))
        setTimeout(() => chip?.querySelector(".tl__arg-val")?.click(), 0)
      }
    }
    this.makeMenu = menu
    menu.focusLine = addLine ?? line
    this.focusOn(addLine ?? line)
    this.dockMenu(menu, () => this.closeMakeMenu())
    this.keepLaneInView(name)
    // A press anywhere else closes it, but not one on the names (the rename field is there), the lanes or the ruler
    this.makeMenuOutside = ev => { if (!menu.contains(ev.target) && !ev.target.closest?.(".tl__names, .tl__lanes, .tl__rulerbox")) this.closeMakeMenu() }
    document.addEventListener("pointerdown", this.makeMenuOutside, true)
  }

  // A play() or wait() picked in the plays bar: a bar to change how long it takes, or take it out. (Whether a new one
  // is a play or a wait is chosen when it's made, with a + beside a picked play: never changed after.) Everything is
  // read from the code each time: it moves under the bar. (It's in the make bar's place: one bar at a time, and the
  // Delete key works on it.)
  openPlayMenu(line) {
    const editor = this.editor
    if (!editor || !this.store || line < 1 || line > editor.view.state.doc.lines) return
    const doc = () => editor.view.state.doc
    const kindOf = () => (/^\s*self\.wait\(/.test(doc().line(line).text) ? "wait" : /^\s*self\.play\(/.test(doc().line(line).text) ? "play" : null)
    if (!kindOf()) return
    if (this.makeMenu?.playLine === line) return // already open on it
    this.closeEditMenu(true)
    this.closeAddMenu(true)
    this.closeInsertMenu(true)
    this.closeMakeMenu(true)
    this.clearPick()
    const section = () => this.store.sections.findIndex(s => s.line === line)
    const secsNow = () => {
      const s = this.store.sections[section()]
      return s ? Math.max(0.1, Math.round(((s.end - s.start) / this.store.fps) * 10) / 10) : 1
    }
    // The wait's value: what's between its brackets (a duration= name taken off), where it is
    const waitArg = () => {
      const l = doc().line(line), m = /self\.wait\(([^()]*)\)/.exec(l.text)
      if (!m) return null
      const open = l.from + m.index + "self.wait(".length, inner = m[1]
      const lead = inner.length - inner.trimStart().length, named = /^\s*duration\s*=\s*/.exec(inner)
      const from = open + (named ? named[0].length : lead), to = open + inner.trimEnd().length
      return { from, to, text: to > from ? doc().sliceString(from, to) : null, call: { from: l.from + m.index, to: l.from + m.index + m[0].length } }
    }
    const play = () => editor.animationsAt(line)?.play ?? null
    const get = () => (kindOf() === "wait" ? waitArg()?.text ?? null : play()?.items.find(i => i.name === "run_time")?.text ?? null)
    const set = (n, code) => {
      let change = null
      if (kindOf() === "wait") {
        const w = waitArg()
        if (w) change = { from: w.from, to: w.to, insert: code ?? "" }
      } else if (play()) change = kwargChange(play(), "run_time", code)
      if (!change) return
      editor.change(change)
      if (!this.playing) this.requestSeek(editor.code, this.frame)
      menu.say(said())
    }
    const said = () => (kindOf() === "wait"
      ? `Line ${line} waits, nothing moving, for ${seconds(secsNow())}.`
      : `Line ${line} plays ${this.store.sections[section()]?.label ?? "its animations"}, taking ${seconds(secsNow())}.`)
    const kind = kindOf()
    const menu = this.menuShell(`Edit the ${kind} on line ${line}`, "tl__menu--edit")
    menu.playLine = line
    menu.settled = said
    menu.say(said())
    menu.confirm.textContent = "Done"
    menu.confirm.hidden = false
    menu.commit = () => this.closeMakeMenu()
    this.menuDelete(menu, "Delete", `Take line ${line} out of the code (Delete key)`, () => {
      const rows = statementLines(doc(), line), first = rows[0].number, last = rows.at(-1).number
      // Python needs a line in every block: the only one in its loop (or in construct()) stays
      const indent = t => t.match(/^\s*/)[0].length, own = indent(rows[0].text)
      let above = first - 1, below = last + 1
      while (above >= 1 && !doc().line(above).text.trim()) above--
      while (below <= doc().lines && !doc().line(below).text.trim()) below++
      const opens = above >= 1 && /:\s*(#.*)?$/.test(doc().line(above).text)
      const closes = below > doc().lines || indent(doc().line(below).text) < own
      if (opens && closes) {
        menu.say(`Line ${line} is the only line in its block (line ${above}), which Python needs. Add another there first.`)
        menu.classList.add("tl__menu--warn")
        return
      }
      editor.change(this.dropStatement(first, last))
      this.closeMakeMenu()
      this.offerUndo(`Took out line ${line}`)
    })
    // Two or more animations side by side in a play: grouped, as a LaggedStart (staggered), an AnimationGroup (all at
    // once) or a Succession (one after another); then the group's bar
    const groupRow = () => {
      const p = play(), items = p?.items.filter(i => !i.name) ?? []
      if (kindOf() !== "play" || items.length < 2) return []
      return [this.menuGroup("Group them", [["LaggedStart", "staggered", ", lag_ratio=0.25"], ["AnimationGroup", "all at once", ""], ["Succession", "one after another", ""]].map(([fn, how, extra]) => {
        const b = this.menuButton(fn, `Put this play's animations in a ${fn}: ${how}`)
        b.addEventListener("click", () => {
          const q = play(), its = q?.items.filter(i => !i.name) ?? []
          if (its.length < 2) return
          // What's written, as written (a *[… for d in dots] keeps its star)
          const from = its[0].from
          editor.change({ from, to: its.at(-1).to, insert: `${fn}(${doc().sliceString(from, its.at(-1).to)}${extra})` })
          const at = editor.animationsAt(line)?.groups?.findIndex(g => g.from === from) ?? -1
          this.closeMakeMenu(true)
          if (at >= 0) this.openGroupMenu(line, at)
        })
        return b
      }))]
    }
    const panel = this.argPanel(menu, {
      names: ["run_time"], get, set,
      base: () => String(secsNow()), fallback: () => String(secsNow()),
      note: () => (kindOf() === "wait" ? "How long it waits." : "How long the whole play takes: every animation in it is stretched to fit."),
      where: () => {
        if (kindOf() === "wait") { const w = waitArg(); return w ? (w.to > w.from ? { from: w.from, to: w.to } : w.call) : null }
        const p = play(), it = p?.items.find(i => i.name === "run_time")
        return it ? { from: it.from, to: it.to } : p ? { from: p.open - 1, to: p.close + 1 } : null
      },
    })
    this.menuStage(menu, [...panel, ...groupRow()])
    this.makeMenu = menu
    menu.focusLine = line
    this.editor.placeCursor(line)
    this.dockMenu(menu, () => this.closeMakeMenu())
    this.glideTo(this.store.sections[section()]?.start ?? this.frame)
    this.dirty = true
    // A press anywhere else closes it, but not one on the plays bar (another block there opens its own)
    this.makeMenuOutside = ev => { if (!menu.contains(ev.target) && !ev.target.closest?.(".tl__rulerbox")) this.closeMakeMenu() }
    document.addEventListener("pointerdown", this.makeMenuOutside, true)
  }

  closeMakeMenu(instant = false) {
    if (!this.makeMenu) return
    document.removeEventListener("pointerdown", this.makeMenuOutside, true)
    const menu = this.makeMenu
    menu.unshowArgs?.()
    this.makeMenu = null
    this.undockMenu(menu, instant)
    this.dirty = true
  }

  // A Delete button in a bar's header, before Done
  menuDelete(menu, text, title, act) {
    const b = el("button", "tl__menu-delete", text)
    b.type = "button"
    b.title = title
    b.addEventListener("click", act)
    menu.heading.insertBefore(b, menu.confirm)
  }

  // A play without some of its animations (drop(anim) says which), groups included: a LaggedStart keeps the rest of
  // its animations, or goes if none are left. The change to its argument list, or { empty: true } when no animation
  // is left in the play at all (the whole statement should go), or null if nothing's dropped.
  playWithout(found, drop) {
    const doc = this.editor.view.state.doc, slice = (a, b) => doc.sliceString(a, b)
    const leaves = new Map(), groups = new Map()
    for (const a of found.anims) {
      leaves.set(a.from, a)
      for (let g = a.group; g; g = g.group) groups.set(g.from, g)
    }
    let dropped = false
    // An item's text, or null where it's taken out
    const itemText = item => {
      if (item.name) return slice(item.nameFrom, item.to)
      const g = groups.get(item.from)
      if (g) return listText(g.args, inner => `${slice(g.from, g.args.open)}${inner}${slice(g.args.close, g.to)}`)
      const a = leaves.get(item.from)
      if (a && drop(a)) { dropped = true; return null }
      return slice(item.nameFrom, item.to)
    }
    const listText = (list, wrap) => {
      const parts = list.items.map(i => ({ named: !!i.name, text: itemText(i) })).filter(p => p.text != null)
      return parts.some(p => !p.named) ? wrap(parts.map(p => p.text).join(", ")) : null
    }
    const items = found.play.items
    const inner = listText(found.play, t => t)
    if (!dropped) return null
    if (inner == null) return { empty: true }
    return { from: items[0].nameFrom, to: items.at(-1).to, insert: inner }
  }

  // The lines a statement starting on a line takes up, as a change that removes them (and their line break)
  dropStatement(first, last = first) {
    const doc = this.editor.view.state.doc
    const a = doc.line(first), b = doc.line(last)
    return b.number < doc.lines ? { from: a.from, to: b.to + 1, insert: "" } : { from: Math.max(0, a.from - 1), to: b.to, insert: "" }
  }

  // An animation out of its play (or its group): the play goes too if it was the only one. One undo puts it back.
  deleteAnimation(line, index) {
    const editor = this.editor, found = editor?.animationsAt(line)
    const a = found?.anims[index]
    if (!a) return false
    const change = this.playWithout(found, x => x === a)
    if (!change) return false
    editor.change(change.empty ? this.dropStatement(found.line, editor.view.state.doc.lineAt(found.play.close).number) : change)
    return true
  }

  // A thing out of the scene: the line that makes it and every animation of it (a play left empty goes, as does a
  // self.add of it alone). Anything else that uses it (a group made of it, a line in a loop) would be left broken, so
  // then it isn't deleted and the bar says where it's used.
  deleteObject(name, line, menu) {
    const editor = this.editor
    if (!editor || !editor.madeAt(line, name)) return false
    const doc = editor.view.state.doc, uses = new RegExp(`(?<![\\w.])${name}(?!\\w)`)
    const changes = []
    const range = editor.statementLines(line)
    if (!range || range[0] !== range[1]) return false
    changes.push(this.dropStatement(line))
    for (let n = line + 1; n <= doc.lines; n++) {
      if (!uses.test(doc.line(n).text)) continue
      const found = editor.animationsAt(n)
      const stmt = editor.statementLines(n)
      if (found && found.line === n) {
        const last = doc.lineAt(found.play.close).number
        const change = this.playWithout(found, a => uses.test(doc.sliceString(a.from, a.to)))
        if (!change) return this.cantDelete(menu, name, n) // used there, but not in an animation of its own
        if (!change.empty) changes.push(change)
        else if (stmt && stmt[0] === n && stmt[1] === last) changes.push(this.dropStatement(n, last))
        else return this.cantDelete(menu, name, n)
        n = last
        continue
      }
      // self.add(name) / self.remove(name) and the like, of it alone: the line goes
      if (stmt && stmt[0] === n && stmt[1] === n && new RegExp(`^\\s*self\\.\\w+\\(\\s*${name}\\s*\\)\\s*$`).test(doc.line(n).text)) {
        changes.push(this.dropStatement(n))
        continue
      }
      return this.cantDelete(menu, name, n)
    }
    editor.change(changes)
    return true
  }

  // After a Delete from a bar, an Undo for a while: the keys aren't there on a touch screen, and the bar that had the
  // Delete is gone, focus with it, so Undo takes focus (it's where a keyboard user is now). Any other edit drops it.
  offerUndo(text) {
    this.dropUndo()
    const note = el("div", "tl__undo", text)
    note.setAttribute("role", "status")
    const undo = el("button", "tl__undo-btn", "Undo")
    undo.type = "button"
    undo.title = "Put it back (⌘/Ctrl+Z)"
    undo.addEventListener("click", () => {
      this.undoing = true
      this.editor?.undo()
      this.undoing = false
      this.dropUndo()
    })
    note.append(undo)
    this.element.querySelector(".app__timeline")?.append(note)
    this.undoNote = note
    undo.focus({ preventScroll: true })
    this.undoTimer = setTimeout(() => this.dropUndo(), 8000)
  }

  dropUndo() {
    clearTimeout(this.undoTimer)
    this.undoNote?.remove()
    this.undoNote = null
  }

  cantDelete(menu, name, line) {
    menu?.say(`${name} is also used on line ${line}, which deleting it would break. Change that line first.`)
    menu?.classList.add("tl__menu--warn")
    this.editor?.placeCursor(line)
    return false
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
    return editor.planStatement(statement ?? `self.play(${code})`, spot.after.line, spot.after.where ?? "after")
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
      menu.trail.title = text // where the sentence isn't shown (an edit bar, wide), it's what's chosen's tooltip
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
      // A key on a focused number (↑/↓, Enter after typing) rebuilds it: focus goes back to the same number, so the
      // next key carries on from where it was
      const old = chip.querySelector(".tl__arg-val")
      const focused = old ? [...old.querySelectorAll(".tl__arg-num, .tl__arg-input")].indexOf(document.activeElement) : -1
      old?.remove()
      chip.append(scrubValue(name, code, code ?? base(name) ?? def, {
        // A value typed (or stepped by a key) is done with: its field goes, so the light follows the pointer again
        set: (c, live) => {
          set(name, c, live)
          // Mid-drag it holds on the play's end; a step from a key or typing loops again once the keys pause
          if (menu === this.editMenu) this.resumeEdited(live ? null : 1000)
          held = live ? name : null
          if (!live) label(name)
          show()
        },
        done: () => { // a drag let go (or typing given up): the play loops again, showing what the change did
          settle(name); label(name); held = null; show()
          if (menu === this.editMenu) this.resumeEdited(300)
        },
      }))
      if (focused >= 0) chip.querySelectorAll(".tl__arg-num")[focused]?.focus()
      chip.title = [note(name), code == null ? `${name}: manim's default${def ? ` (${def})` : ""}` : name === "position" ? (/\.shift/.test(note(name) ?? "") ? `its middle at ${code}` : `.move_to(${code})`) : `${name}=${code}`,
        "Drag the number sideways to change it, click it to type, or use ↑/↓ (with Shift, ten steps at a time)."].filter(Boolean).join("\n")
    }
    for (const name of names) {
      const chip = el("span", "tl__arg")
      const tag = el("span", "tl__arg-name", labelOf(name))
      // Dragging the name scrubs the value (its first number), as dragging the number does
      tag.addEventListener("pointerdown", e => {
        const n = chip.querySelector(".tl__arg-num")
        if (!n || e.button) return
        e.preventDefault()
        n.dispatchEvent(new PointerEvent("pointerdown", e))
      })
      chip.append(tag)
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

  // A bar opening along the bottom shrinks the lanes: the row it's about is scrolled to stay in sight, as it grows
  // (now, and once it's grown)
  keepLaneInView(name) {
    const fit = () => {
      const k = this.laneData?.findIndex(l => l.name === name) ?? -1
      const row = this.lanesTarget.children[k], body = this.tlBodyTarget
      if (!row) return
      const r = row.getBoundingClientRect(), b = body.getBoundingClientRect()
      if (r.bottom > b.bottom - 4) body.scrollTop += r.bottom - b.bottom + 8
      else if (r.top < b.top) body.scrollTop -= b.top - r.top + 4
    }
    fit()
    clearTimeout(this.laneViewTimer)
    this.laneViewTimer = setTimeout(fit, 340)
  }

  dockMenu(menu, close) {
    menu.addEventListener("keydown", e => {
      menu.pointer = "key"
      // (←/→ walk them all, values too, in the order they sit; ↑/↓ on a value change it, so there they don't walk)
      const items = [...menu.querySelectorAll(".tl__menu-item, .tl__menu-chip-x, .tl__arg-num, .tl__menu-delete, .tl__menu-confirm:not([hidden])")]
        .filter(x => x.offsetParent)
      const i = items.indexOf(document.activeElement)
      const step = { ArrowDown: 1, ArrowUp: -1, ArrowRight: 1, ArrowLeft: -1 }[e.key]
      if (e.key === "Escape") { e.preventDefault(); close() }
      else if (e.key === "Enter" && menu.commit && !e.target.closest("button")) { e.preventDefault(); menu.commit() }
      else if (step) { e.preventDefault(); items[i < 0 ? 0 : Math.min(items.length - 1, Math.max(0, i + step))]?.focus() }
    })
    this.element.classList.add("app--docked")
    if (this.stacked) this.mainTarget.append(menu)
    else {
      // Wide: a bar on the timeline's top edge, over the code and the preview (which keep their size). It eases up
      // from nothing, its content fading in; taking another menu's place, from that one's height.
      this.element.querySelector(".app__timeline").append(menu)
      const from = this.barHandoff && performance.now() - this.barHandoff.at < 100 ? this.barHandoff.height : 0
      this.barHandoff = null
      smoothHeight(menu, () => {}, { from, fade: true })
    }
    menu.focus({ preventScroll: true }) // the arrow keys reach it; nothing's previewed until a choice is pointed at
  }

  // What the add menu's mode means, drawn on the timeline (the one chosen, or the one pointed at). Join: the play's clips
  // lit, the ghost among them. New: a one-second gap opening where the new play goes, everything after it sliding later
  // to make room, the dashed ghost in the gap. (Each has a band over its column, unseen: it's what's scrolled to.)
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
    for (const x of [...(this.playEls ?? []), ...(this.dividerEls ?? [])]) x.el.classList.remove("tl__later")
    this.playsTarget.style.removeProperty("--later")
    this.lanesTarget.style.removeProperty("--later")
    this.waitsTarget.style.removeProperty("--later")
    this.stripTarget.style.removeProperty("--later")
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
      this.stripTarget.style.setProperty("--later", shift) // the ruler's pips, which aren't in the plays bar
      for (const x of [...this.playEls, ...this.dividerEls]) if (x.start >= at && !(x.edge && x.start === at)) x.el.classList.add("tl__later")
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
    // Wide, the bar eases down to nothing (into the timeline's top edge) before it goes
    if (bar && !instant) smoothHeight(menu, null, { done: () => menu.remove() })
    else menu.remove()
    if (!this.insertMenu && !this.addMenu && !this.editMenu && !this.makeMenu) this.element.classList.remove("app--docked")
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

  // An animation just chosen from the add menu: its clip, once the scene has baked with it, opens to edit
  openNewClip() {
    const want = this.editNewClip
    if (!want?.line || !this.store?.done || this.store.preview || this.store.code !== this.editor?.code) return
    const clip = this.clipEls.find(c => c.lane === want.lane && c.line === want.line)
    if (!clip) return
    this.editNewClip = null
    this.openEditMenu(clip)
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
      line = editor.insertStatement(statement ?? `self.play(${code})`, spot.after.line, spot.after.where ?? "after")
      if (!line) return
      const l = editor.view.state.doc.line(line)
      from = l.from + l.text.indexOf(text)
    }
    this.newClip = { lane: spot.name, line }
    if (this.editNewClip) this.editNewClip = { lane: spot.name, line } // its own copy: newClip goes once it's drawn
    clearTimeout(this.newClipTimer)
    this.newClipTimer = setTimeout(() => { this.newClip = this.editNewClip = null }, 15000)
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

  nameUnhover({ currentTarget, pointerType }) {
    if (this.renaming) return
    // A tap is a hover that ends as the finger lifts, so a long name (cut off in a phone's narrow column, with no
    // tooltip on touch) was never there to read: after a tap it stays open until the next touch anywhere
    if (pointerType === "touch" && !this.nameHeld) {
      this.nameHeld = () => {
        this.nameHeld = null
        this.nameUnhover({ currentTarget })
      }
      return setTimeout(() => window.addEventListener("pointerdown", this.nameHeld, { once: true, capture: true }))
    }
    currentTarget.classList.remove("tl__name--open")
    this.widenNames(null)
    for (const g of this.gapsAround(currentTarget)) g?.classList.remove("tl__gap--near")
  }

  // Every name `from manim import *` brings in (classes, functions, constants like UP or BLUE, and the modules it
  // imports), read off the shim's top level: a thing renamed to one would hide it from the rest of the scene
  async loadManimNames() {
    try {
      const src = await (await fetch(this.manimValue)).text()
      const names = new Set()
      for (const [, n] of src.matchAll(/^(?:class|def)\s+(\w+)/gm)) names.add(n)
      for (const [, lhs] of src.matchAll(/^([A-Za-z_][\w, ]*?(?:\s*=\s*[A-Za-z_][\w, ]*?)*)\s*=(?!=)/gm))
        for (const n of lhs.split(/[=,]/)) names.add(n.trim())
      for (const [, n, as] of src.matchAll(/^import\s+(\w+)(?:\s+as\s+(\w+))?/gm)) names.add(as ?? n)
      this.manimNames = new Set([...names].filter(n => n && !n.startsWith("_")))
      ;(await import("editor/code_editor")).setManimNames(this.manimNames) // what the code completes as it's typed
    } catch {}
  }

  // A lane's name: renamed in place, and what it's made with (and where it starts) in the bar below
  nameClick(e) {
    const { line, name } = e.params
    this.pickLine({ params: { line } })
    this.openMakeMenu(name, line)
    this.startRename(e.currentTarget, name, line)
  }

  startRename(button, name, line) {
    const input = el("input", "tl__name tl__name--open tl__name-input")
    Object.assign(input, { value: name, spellcheck: false, autocomplete: "off", title: `Rename ${name} everywhere in the code` })
    input.setAttribute("aria-label", `Rename ${name}`)
    input.dataset.editorLineParam = line
    this.renaming = { button, input, name, line }
    button.replaceWith(input)
    this.widenNames(name, input)
    this.clearGaps()
    const [up, down] = this.gapsAround(input)
    up?.classList.add("tl__gap--up")
    down?.classList.add("tl__gap--down")
    // (Not scrolled into view by the browser: that would move the names alone, off their rows. keepLaneInView scrolls
    // the timeline, which the names follow.)
    input.focus({ preventScroll: true })
    input.select()
    let done = false
    // Why a new name won't do, or null if it will: not a Python name, or one the code already uses (another
    // variable, a function, something from manim like Circle), which the rename would tangle with
    const problem = to => {
      if (to === name) return null
      if (!isIdentifier(to)) return to ? `${to} isn't a name Python allows` : "a name is needed"
      if (this.editor?.usesName(to)) return `${to} is already used in the code`
      if (this.manimNames?.has(to)) return `${to} is one of manim's own names`
      if (PY_BUILTINS.has(to)) return `${to} is one of Python's own names`
      return null
    }
    const finish = keep => {
      if (done) return
      done = true
      const to = input.value.trim()
      this.renaming = null
      why.remove()
      input.replaceWith(button)
      this.clearGaps()
      button.classList.remove("tl__name--open")
      this.widenNames(null)
      // Left with a name that won't do: it goes back to what it was
      if (keep && to !== name && !problem(to) && this.editor?.renameVariable(name, to)) {
        button.firstChild.textContent = to // until the next bake redraws the lanes under their new names
        button.dataset.editorNameParam = to
        this.makeMenu?.renamed?.(to)
      }
      if (keep) this.makeMenu?.afterRename?.()
    }
    // Why the name won't do, said under the field (not only in its tooltip): Enter does nothing until it's fixed
    const why = el("div", "tl__name-why")
    why.id = `rename-why-${line}`
    why.setAttribute("role", "status")
    input.setAttribute("aria-describedby", why.id)
    input.addEventListener("input", () => {
      const reason = problem(input.value.trim())
      input.classList.toggle("tl__name-input--bad", !!reason)
      input.setAttribute("aria-invalid", !!reason)
      input.title = reason ?? `Rename ${name} everywhere in the code`
      this.widenNames(input.value || name, input)
      why.textContent = reason ? `${reason}. Esc keeps ${name}.` : ""
      if (!reason) return why.remove()
      if (!why.isConnected) document.body.append(why)
      const r = input.getBoundingClientRect()
      Object.assign(why.style, { left: `${r.left}px`, top: `${r.bottom + 2}px` })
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
    // An add that something happens to as it comes on still has a sliver to click
    const w = Math.max(c.add ? 10 : 0, this.px(frames) - 2)
    c.el.style.width = `${w}px`
    // Narrower than its padding (zoomed out, a short play): no padding, so it's exactly as wide as its time and
    // doesn't run under the next clip (app.css .clip--tiny)
    c.el.classList.toggle("clip--tiny", w < 2 + 16)
    this.clipFont ??= getComputedStyle(c.el).font
    const room = w - 2 - 16 // border, padding
    // Its values, as many whole ones as fit after its name (the last ones go first), rather than all of them cut off
    // mid-word; one shortened, only if it's the only one and the name fits with room to spare
    if (c.propsEl) {
      let k = c.parts.length
      const fits = n => textWidth(`${c.name} ${c.parts.slice(0, n).join(" · ")}`, this.clipFont) <= room
      while (k > 0 && !fits(k)) k--
      c.propsEl.textContent = k ? ` ${c.parts.slice(0, k).join(" · ")}` : ` ${c.parts[0]}`
      c.propsEl.hidden = !k && textWidth(`${c.name} ${c.parts[0].slice(0, 6)}…`, this.clipFont) > room
    }
    const text = c.propsEl?.hidden ? c.name : c.label.textContent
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

  // The names column, scrolled by something other than the timeline (the browser bringing a focused name into view, find
  // in page): the timeline follows it, so each name stays beside its row. (Its own scroll, from timelineScrolled, is
  // already equal, so this does nothing then.)
  namesScrolled() {
    const names = this.laneNamesTarget, body = this.tlBodyTarget
    if (Math.abs(names.scrollTop - body.scrollTop) < 1) return
    body.scrollTop = names.scrollTop
    names.scrollTop = body.scrollTop // the timeline can't go as far: the names come back to where it stopped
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

  // A video's first whole bake sets what the slider's left end means (the whole video in view), keeping where the
  // slider is. Only then, not as plays are stretched, so the timeline doesn't rescale under a drag.
  savedZoom(id) {
    const at = id ? Number(load(zoomKey(id), ZOOM_DEFAULT)) : ZOOM_DEFAULT
    return Number.isFinite(at) ? Math.min(100, Math.max(0, at)) : ZOOM_DEFAULT
  }

  // The width the zoom's shares are of: the timeline's visible part (less its right padding), or a guess before it's laid out
  zoomWidth() {
    const view = this.hasTlBodyTarget ? this.tlBodyTarget.clientWidth - 20 : 0
    return view > 100 ? view : 800
  }

  // The slider's place, at the timeline's width now (on the first bake, and when the timeline gets wider or narrower)
  fitZoom() {
    const pps = ppsFromSlider(Number(this.zoomTarget.value), this.zoomWidth())
    if (Math.abs(pps - this.pps) < 1e-6) return
    this.pps = pps
    this.timelineDirty = true
  }

  // The slider: zooms about the playhead when it's in view, else about the middle of the view. Scrolled all the way to
  // the start, it stays there: the start is what's being looked at.
  zoom() {
    const body = this.tlBodyTarget
    const view = body.clientWidth
    const head = this.px(this.frame) - body.scrollLeft
    const anchor = body.scrollLeft < 1 ? 0 : head >= 0 && head <= view ? head : view / 2
    const at = (body.scrollLeft + anchor) / this.pps
    this.pps = ppsFromSlider(Number(this.zoomTarget.value), this.zoomWidth())
    if (this.scene?.id) try { localStorage.setItem(zoomKey(this.scene.id), String(Math.round(Number(this.zoomTarget.value) * 10) / 10)) } catch { /* not kept: fine */ }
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
  revealCursorClips({ instant = false } = {}) {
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
    const still = instant || matchMedia("(prefers-reduced-motion: reduce)").matches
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
    for (const d of this.dividerEls ?? []) place(d, d.section === r.section)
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
    const f0 = frameAt(e.clientX), line = sec.line, x0 = e.clientX
    let moved = false
    let last = Math.round(d0 * 10) / 10
    document.body.classList.add("scrubbing")
    // No fixed upper bound, but the drag stops at the timeline's visible edge: to go further, scroll it and drag again
    const body = this.tlBodyTarget
    const move = ev => {
      const box = body.getBoundingClientRect()
      const x = Math.min(Math.max(ev.clientX, box.left), box.left + body.clientWidth - 1)
      if (!moved && Math.abs(ev.clientX - x0) < 4) return // not a drag yet: let go here, it's a click
      moved = true
      const exact = Math.max(0.1, d0 + (frameAt(x) - f0) / fps)
      this.retiming.preview = exact
      this.previewRetime()
      const next = Math.round(exact * 10) / 10
      if (next === last) return
      last = next
      if (!this.writeRunTime(line, next)) return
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
      // Clicked, not dragged: its play picked, as a click on the block is
      if (!moved && ev?.type === "pointerup") {
        this.editor.showValue(null)
        this.openPlayMenu(line)
      }
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", up)
  }

  // A play's or wait's run_time written in: on its own line when it fits there (setRunTime), else into the play's own
  // arguments, which can span lines (self.play(LaggedStart(\n...\n), run_time=4.4)): its first line alone has no
  // run_time= to change and doesn't end in the play's ")", so setRunTime can't, and a drag snapped back.
  writeRunTime(line, secs) {
    if (this.editor.setRunTime(line, secs)) return true
    const play = this.editor.animationsAt(line)?.play
    if (!play) return false
    const value = Number.isInteger(secs) ? String(secs) : secs.toFixed(1)
    const change = kwargChange(play, "run_time", value)
    if (!change) return false
    if (this.editor.code.slice(change.from, change.to) !== change.insert) this.editor.change(change)
    return true
  }

  // The same from the keyboard, on a focused handle: ←/→ (or ↓/↑) a tenth of a second shorter or longer, Shift a whole
  // second, Home the shortest it can be. Written into run_time= (or wait()) and baked again.
  retimeKey(e) {
    if (e.key === "Enter" || e.key === " ") { // as a click: its play picked
      e.preventDefault()
      e.stopPropagation()
      return this.openPlayMenu(this.store?.sections[e.params.section]?.line)
    }
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]
    if (!step && e.key !== "Home") return
    e.preventDefault()
    e.stopPropagation()
    const i = e.params.section, sec = this.store?.sections[i]
    if (!sec || !this.editor) return
    const now = this.retimeTo?.section === i ? this.retimeTo.secs : Math.round(((sec.end - sec.start) / this.store.fps) * 10) / 10
    const next = e.key === "Home" ? 0.1 : Math.max(0.1, Math.round((now + step * (e.shiftKey ? 1 : 0.1)) * 10) / 10)
    if (next === now || !this.writeRunTime(sec.line, next)) return
    this.retimeTo = { section: i, secs: next } // keys faster than the bakes count from what was last written
    this.retimeFocus = i
    const h = e.currentTarget
    h.setAttribute("aria-valuenow", String(next))
    h.setAttribute("aria-valuetext", `${next} seconds`)
    h.closest(".tl__playblock")?.querySelector(".tl__playblock-dur")?.replaceChildren(seconds(next))
    clearTimeout(this.valueTimer)
    this.editor.showValue(sec.line)
    this.valueTimer = setTimeout(() => this.editor?.showValue(null), 900)
    clearTimeout(this.debounce)
    this.requestRun(this.editor.code)
  }

  // Focus leaving a handle (not to its own redrawn self): nothing's kept focused across redraws any more
  retimeBlur(e) {
    if (e.relatedTarget?.classList?.contains("tl__playblock-handle")) return
    setTimeout(() => {
      if (!document.activeElement?.classList?.contains("tl__playblock-handle")) this.retimeFocus = this.retimeTo = null
    })
  }

  // A recipe from the docs pane (docs_live_controller#insert): its lines go at the end of construct() as a named part,
  // and the code comes back into view with them selected.
  addRecipe({ detail: { name, lines } }) {
    if (!this.editor || this.scene.status !== "making") return
    this.element.querySelector('.app__rail-item[data-view="code"]')?.click()
    // A name the scene already has (a second circle from the same recipe) gets a number, so it's a thing of its own,
    // with its own row, rather than the first one made again on top of itself
    const code = this.editor.code
    const taken = n => new RegExp(`^[ \\t]*${n}\\s*=(?!=)`, "m").test(code)
    for (const n of new Set(lines.flatMap(l => [...l.matchAll(/^(\w+)\s*=(?!=)/g)].map(m => m[1])))) {
      if (!taken(n)) continue
      let k = 2
      while (taken(`${n}${k}`)) k++
      const word = new RegExp(`("[^"]*"|'[^']*')|\\b${n}\\b`, "g") // not inside a string: Text("circle") stays
      lines = lines.map(l => l.replace(word, (m, quoted) => quoted ?? `${n}${k}`))
    }
    this.editor.addToConstruct([`# ── ${name}`, ...lines], this.playedScene)
    this.editor.view.focus()
    // Where it went (the last such heading, in case it was added before): once baked, the video plays from there, so
    // what it does is seen, not left at the end past where the playhead was
    const doc = this.editor.view.state.doc
    for (let n = doc.lines; n >= 1; n--) if (doc.line(n).text.trim() === `# ── ${name}`) { this.showAdded = n; break }
  }

  // A recipe just added (addRecipe), baked: the playhead to its first play, the timeline scrolled to it, and playing
  showAddedPart() {
    const from = this.showAdded
    this.showAdded = null
    const sec = this.store?.sections.find(s => s.line > from)
    if (!sec) return
    this.closeEditMenu(true)
    this.setFrame(sec.start)
    const body = this.tlBodyTarget, x = this.px(sec.start)
    if (x < body.scrollLeft || x > body.scrollLeft + body.clientWidth - 40) body.scrollLeft = Math.max(0, x - body.clientWidth * 0.25)
    this.headInView = true
    this.setPlaying(true)
    // …and down to its row, each time the timeline's redrawn for a moment (new things get new rows, at the bottom, and
    // the rows are put in order again once the whole bake is in)
    this.reveal = { line: sec.line, until: performance.now() + 1500 }
    this.revealAdded()
    // (the timeline can still grow a little after its last redraw, as its rows settle: aimed once more after that)
    for (const ms of [300, 900]) setTimeout(() => this.revealAdded(), ms)
  }

  revealAdded() {
    const want = this.reveal
    if (!want) return
    if (performance.now() > want.until) { this.reveal = null; return }
    // The cursor's on its play (addToConstruct left it there): the timeline goes to that line's clips as it does for
    // any cursor move, aimed again at each redraw so the last aim is at where the row ends up
    // (at once: it's playing, and the playhead's sideways follow would cut a glide short)
    if (this.cursorLine === want.line) this.revealCursorClips({ instant: true })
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
    const line = Number(e.target.closest("[data-editor-line-param]")?.dataset.editorLineParam) || null
    // The thing whose clip or name is under the pointer right now (no rest; its lane's line, where it's made): the
    // preview outlines a menu's thing only while it's there
    let k = line ? [...this.lanesTarget.children].findIndex(r => r.contains(e.target)) : -1
    if (line && k < 0) k = this.nameEls?.findIndex(n => n.el.contains(e.target)) ?? -1
    const over = k >= 0 ? this.laneData?.[k]?.line ?? null : null
    if (over !== this.overLine) { this.overLine = over; this.dirty = true }
    this.peekWhenStill(line)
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
    this.editor.peekFold(line)
  }

  // Off a clip, the code scrolls back the moment the pointer rests (or after a short while if it keeps moving), so
  // sliding from one clip to the next doesn't bounce the code back in between, but stopping never feels slow.
  unpeekSoon() {
    if (this.overLine != null && !this.tlBodyTarget.matches(":hover") && !this.laneNamesTarget.matches(":hover")) { this.overLine = null; this.dirty = true }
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
    // Back as it was; or, for a click that goes to the line, unfolded around it where it is
    this.editor?.unpeekFold(scrollBack ? { restore: this.peekFrom } : { keep: "target" })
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
      this.worker.postMessage({ type: "run", id, code: seek.code, fps: Number(this.fpsTarget.value), scene: this.sceneToPlay(), seek: seek.frame })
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
    this.worker.postMessage({ type: "run", id, code: this.pendingCode, fps: Number(this.fpsTarget.value), scene: this.sceneToPlay() })
    this.watchStuck(id)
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
        this.watchStuck(msg.id)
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
        this.unstuck()
        if (this.runSeek) {
          this.runSeek = null
          return this.dispatchRun()
        }
        if (msg.id === this.runSeq && this.incoming) {
          clearTimeout(this.errorTimer)
          this.incoming.done = true
          this.store = this.incoming
          this.setFrame(this.frame) // a shorter bake than where the playhead was: it comes back to the new end
          this.clearError()
          // An open bar's values that are read off the bake (where a thing starts) show it now, unless a value in it
          // is being typed or dragged: the bar opened by a stage drag came up before its bake and said "(0, 0)"
          for (const m of [this.makeMenu, this.editMenu]) {
            if (m?.isConnected && !m.querySelector(".tl__arg-input") && !this.editing?.pinned) m.refreshArgs?.()
          }
          this.updateSceneSelect(msg.scenes, msg.scene)
          this.sceneNameTargets.forEach(t => t.textContent = msg.scene)
          this.playedScene = msg.scene // the class the video is of: where the docs' "Add to my scene" adds to
          // The tab too, so two scenes open in two tabs can be told apart
          if (msg.scene) document.title = `${msg.scene} · Manimator`
          // Rebuilt only if what it shows changed: scrubbing a colour or a position re-bakes, but leaves it be
          // (and the words a text's clips show, which are in the code, not the bake)
          const key = this.scene?.id ?? "local"
          // Rows keep their places from bake to bake, but those are first set while the first bake streams in, before
          // what comes on later is known: once it's all in, they're put in order again, the once
          if (!this.runIsPreview && this.laneOrderFor !== key) {
            this.laneOrderFor = key
            this.laneOrder = null
            this.timelineSig = null
          }
          const sig = `${timelineSig(this.store)}|${this.clipsSaid()}`
          if (sig !== this.timelineSig) {
            this.timelineSig = sig
            this.timelineDirty = true
          }
          this.dirty = true
          // A scene's first bake puts the slider where it was left for it (the zoom is a share of the timeline's width,
          // so a video growing doesn't change it)
          const fitted = this.zoomFitFor === key
          if (!this.runIsPreview && !fitted) {
            // Another scene's first bake: its own zoom (or the whole of it), from its start, not the last one's.
            // (Not a new scene just given its id by its first save: that's the same scene.)
            if (!fitted && this.zoomFitFor !== "local") {
              this.zoomTarget.value = key === "local" ? ZOOM_DEFAULT : this.savedZoom(key)
              this.tlBodyTarget.scrollLeft = 0
            }
            this.zoomFitFor = key
            this.fitZoom()
          }
          if (this.view === "home") this.renderHome()
          if (!this.runIsPreview) this.dispatch("rendered", { detail: { code: this.runCode, frames: msg.frames } })
          if (!this.runIsPreview) this.keepThumb()
          if (!this.runIsPreview && this.showAdded) this.showAddedPart()
          else if (!this.runIsPreview && this.editMenu) this.loopEdited()
          else if (this.previewing) this.loopPreview()
        }
        this.dispatchRun()
        this.endRetime()
        return
      case "cancelled":
        this.busy = false
        this.runSeek = null
        this.unstuck()
        if (this.stopping) { // Stop pressed: what was running when it stopped
          this.stopping = false
          this.showError(msg.line ? "Stopped: this line was still running. A loop that never ends?" : "Stopped: the scene never finished. A loop that never ends?", msg.line, msg.traceback ?? "")
        }
        this.dispatchRun()
        this.endRetime()
        return
      case "error":
        this.busy = false
        this.unstuck()
        if (this.runSeek) { this.runSeek = null; return this.dispatchRun() } // a value mid-scrub that doesn't run: the bake says why
        if (msg.id === this.runSeq || msg.id === -1) this.showErrorWhenQuiet(msg)
        this.dispatchRun()
        this.endRetime()
        return
    }
  }

  // A bake that's gone quiet (no frame for STUCK_MS) says so in the error bar, with Stop: until then the old bake
  // stays on screen and in the timeline as if it were this code's
  watchStuck(id) {
    clearTimeout(this.stuckTimer)
    this.stuckTimer = setTimeout(() => {
      if (!this.busy || this.runSeq !== id || this.runSeek) return
      clearTimeout(this.errorTimer)
      this.showError("Still running, with nothing new for 5 seconds. A loop that never ends?", null, "")
      this.errorTarget.classList.add("app__error--stuck")
      const stop = el("button", "app__error-stop", "Stop")
      stop.type = "button"
      stop.addEventListener("click", e => { e.stopPropagation(); this.stopRun() })
      this.errorTarget.querySelector(".app__error-head").append(stop)
    }, STUCK_MS)
  }

  unstuck() {
    clearTimeout(this.stuckTimer)
    if (this.errorTarget.classList.contains("app__error--stuck")) this.clearError()
  }

  stopRun() {
    if (!this.busy) return
    this.pendingCode = null // not baked again until it's edited
    this.stopping = true
    if (this.interrupt) return Atomics.store(this.interrupt, 0, 2)
    this.worker.terminate() // no interrupt (not cross-origin isolated): nothing comes back, so said here
    this.startWorker()
    this.onWorkerMessage({ type: "cancelled", id: this.runSeq })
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
    // Code with no scene in it (an empty file, say): said without Python's "RuntimeError:", with a button that adds one
    const noScene = /^(?:RuntimeError: )?(No scene to play\b.*)/.exec(message ?? "")
    if (noScene) message = noScene[1]
    const box = this.errorTarget
    box.classList.add("app__error--on") // a class, not hidden, so the stacked bar can slide in and out
    const head = el("div", "app__error-head")
    // The error is a one-line bar under the code until it's opened (errorClicked); the caret says which
    // Buttons, so the keyboard reaches them too: the caret opens the traceback, the message goes to its line
    const caret = el("button", "app__error-caret", "▸")
    caret.type = "button"
    caret.setAttribute("aria-label", "Full error")
    caret.setAttribute("aria-expanded", String(this.element.classList.contains("app--error-open")))
    const text = el(line ? "button" : "span", "app__error-text", line ? `line ${line}: ${message}` : message)
    if (line) { text.type = "button"; text.title = `Go to line ${line}` }
    head.append(caret, text)
    // Python's "Did you mean: 'Circle'?" (a misspelt name, keyword or method) as a button that makes the change, on
    // that line, rather than a hint to go and retype it
    // And a manim name that isn't defined because the import that brings them all in is gone: a button that puts it back
    const doc = this.editor?.view.state.doc
    let fix = line && this.scene?.status === "making" ? suggestedFix(message, doc, line) : null
    const missing = /name '(\w+)' is not defined/.exec(message ?? "")?.[1]
    if (!fix && line && this.scene?.status === "making" && missing && this.manimNames?.has(missing) &&
        !/^\s*(from\s+manim\s+import|import\s+manim)\b/m.test(doc?.toString() ?? "")) {
      const blank = doc.line(1).text.trim() === "" // the line it was on, left empty: it goes back there
      fix = { label: "Add from manim import *", title: `${missing} comes from manim: this line at the top brings it in`,
        changes: blank ? { from: 0, to: doc.line(1).to, insert: "from manim import *" } : { from: 0, insert: "from manim import *\n\n" },
        at: blank ? line : line + 2 }
    }
    if (!fix && noScene && doc && this.scene?.status === "making") {
      const text = doc.toString(), imported = /^\s*(from\s+manim\s+import|import\s+manim)\b/m.test(text)
      const name = (this.sceneNameTargets[0]?.textContent.trim().match(/^[A-Za-z_]\w*$/) ?? ["MyScene"])[0]
      const scene = BLANK.replace("class MyScene", `class ${name}`).replace(/^from manim import \*\n+/, "")
      // Under what's there (the import on top, if it isn't yet), or the whole blank scene in an empty file
      const changes = !text.trim() ? { from: 0, to: doc.length, insert: BLANK.replace("class MyScene", `class ${name}`) }
        : [...(imported ? [] : [{ from: 0, insert: "from manim import *\n\n" }]),
           { from: doc.length, insert: `${text.endsWith("\n") ? "" : "\n"}\n\n${scene}` }]
      fix = { label: `Add a scene (${name})`, title: "A class with a construct() that draws a circle, to start from", changes, at: null }
    }
    if (fix) {
      const use = el("button", "app__error-stop app__error-fix", fix.label ?? `Use ${fix.to}`)
      use.type = "button"
      use.title = fix.title ?? `Change ${fix.from} to ${fix.to} on line ${line}`
      use.addEventListener("click", e => {
        e.stopPropagation()
        this.editor?.view.dispatch({ changes: fix.changes })
        const at = fix.at === null ? /^class\s/m.exec(this.editor?.code ?? "") : null
        this.editor?.placeCursor(at ? this.editor.view.state.doc.lineAt(at.index).number : fix.at ?? line)
      })
      head.append(use)
    }
    if (line) head.addEventListener("click", e => { if (!e.target.closest(".app__error-caret, .app__error-fix")) this.editor?.placeCursor(line) })
    box.replaceChildren(head, el("pre", null, traceback))
    this.editor?.setMarks({ error: line })
  }

  // A click anywhere on the closed bar opens the error (stacked, the timeline and preview give it room, the code keeps
  // half the screen); open, a click on its caret or anywhere around the words closes it again. A click on the words
  // themselves doesn't (the message goes to its line; the traceback can be selected).
  errorClicked(e) {
    const open = this.element.classList.contains("app--error-open")
    if (e.detail === 0 && !e.target.closest(".app__error-caret")) return // Enter on the message: it goes to the line, that's all
    if (open && !e.target.closest(".app__error-caret")) {
      if (!window.getSelection().isCollapsed) return // the end of selecting some of it
      const words = this.errorTarget.querySelectorAll(".app__error-text, pre")
      if ([...words].some(w => overText(w, e.clientX, e.clientY))) return
    }
    this.element.classList.toggle("app--error-open", !open)
    this.errorTarget.querySelector(".app__error-caret")?.setAttribute("aria-expanded", String(!open))
  }

  clearError() {
    this.errorTarget.classList.remove("app__error--on", "app__error--stuck")
    this.element.classList.remove("app--error-open")
    this.editor?.setMarks({ error: null })
  }

  // The class to play: the one chosen in the menu, else the one already playing. A class written below it (a second
  // scene started in the same file) isn't a reason to switch the video, its title and its timeline to that one
  sceneToPlay() {
    return this.sceneName ?? this.playedScene ?? null
  }

  updateSceneSelect(scenes, current) {
    this.sceneTarget.hidden = scenes.length < 2
    this.sceneTarget.replaceChildren(...scenes.map(s => new Option(s, s, false, s === current)))
    // The preview plays one; the video made (and shipped) is all of them, one after another: said where both are
    const many = scenes.length > 1
    this.sceneTarget.title = many ? `The scene the preview plays. The exported video has all ${scenes.length}, in order: ${scenes.join(", then ")}.` : ""
    this.exportAboutTarget.textContent = many ? `All ${scenes.length} scenes in your file, one after another, as one video: ${scenes.join(", then ")}.`
      : "Your scene, as a video."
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
    if (this.hasResetCurrentTarget) {
      this.resetCurrentTarget.hidden = !(this.scene.id && this.scene.example && this.scene.status === "making")
      this.resetCurrentTarget.dataset.editorIdParam = this.scene.id ?? ""
    }
    this.othersTarget.replaceChildren(...others.map(s => {
      const b = el("button", "scene-card")
      b.dataset.action = "editor#openScene shell#show"
      b.dataset.editorIdParam = s.id
      b.dataset.shellViewParam = "code"
      // Under its picture: its name (cut short with … if long; whole in the tooltip) and when it was edited, on one line
      const text = el("div", "scene-card__meta")
      text.append(el("span", "scene-card__name", s.name), el("span", "scene-card__when", ago(Date.parse(s.edited_at))))
      b.title = `${s.name}, edited ${ago(Date.parse(s.edited_at))}`
      const thumb = el("div", "scene-card__thumb")
      const shot = localStorage.getItem(THUMB_KEY + s.id)
      if (shot) {
        thumb.classList.add("scene-card__thumb--shot")
        thumb.style.backgroundImage = `url("${shot}")`
      }
      b.append(thumb, text)
      if (!s.example) return b
      // An example's copy: a Reset on its card, beside it (a button can't hold another)
      const card = el("div", "scene-card-wrap")
      card.append(b, this.resetButton(s.id, "scene-card__reset"))
      return card
    }))
  }

  resetButton(id, className) {
    const r = el("button", className, "Reset")
    r.type = "button"
    r.dataset.action = "editor#resetScene"
    r.dataset.editorIdParam = id
    r.title = "Put this example back as it was, undoing your changes to it"
    return r
  }

  // An example's copy back to the example's code. Two clicks: the first asks, the second (within a few seconds) does
  // it. The open scene gets the code in the editor; another's card is just told it's back.
  async resetScene(e) {
    e.stopPropagation()
    const button = e.currentTarget, id = Number(e.params.id), label = b => b.dataset.label || "Reset" // its words at rest
    if (!id) return
    if (button.dataset.armed !== "1") {
      button.dataset.armed = "1"
      button.textContent = "Reset? Click again"
      clearTimeout(button.disarm)
      button.disarm = setTimeout(() => { button.dataset.armed = ""; button.textContent = label(button) }, 4000)
      return
    }
    clearTimeout(button.disarm)
    button.disabled = true
    button.textContent = "Resetting…"
    if (id === this.scene.id) await this.save() // its unsaved edits go in first, so the reset is what's left
    const response = await fetch(`${this.scenesUrlValue}/${id}/reset`, {
      method: "POST",
      headers: { Accept: "application/json", "X-CSRF-Token": document.querySelector("meta[name=csrf-token]")?.content },
    })
    if (!response.ok) {
      button.disabled = false
      button.dataset.armed = ""
      button.textContent = "Couldn’t reset"
      return
    }
    const scene = await response.json()
    try { localStorage.removeItem(THUMB_KEY + id) } catch {} // its picture was of the old code
    this.scenes = this.scenes.map(s => (s.id === id ? { ...s, name: scene.name, edited_at: scene.edited_at } : s))
    if (id === this.scene.id) {
      this.scene.base = scene.edited_at
      this.editedAt = Date.parse(scene.edited_at)
      this.cursorLine = null
      this.laneOrder = this.laneOrderFor = null
      this.opening = true // the code as the server has it now: not an edit to save
      try { this.replaceCode(scene.code) } finally { this.opening = false }
    }
    this.renderOthers()
    const done = id === this.scene.id ? this.resetCurrentTarget : this.othersTarget.querySelector(`[data-editor-id-param="${id}"].scene-card__reset`)
    if (done) {
      done.dataset.armed = ""
      done.textContent = "Reset ✓"
      setTimeout(() => { done.textContent = label(done) }, 2000)
    }
  }

  // The scene as it ends, small, kept in this browser for its card among "other scenes" (so two scenes with the same
  // name, or none drawn yet, can be told apart at a glance). Only for code that's saved under a scene and baked whole.
  keepThumb() {
    const store = this.store, id = this.scene?.id
    if (!id || !store?.done || store.code !== this.editor?.code || !store.length) return
    try {
      const canvas = document.createElement("canvas")
      const r = new Renderer(canvas)
      r.resizePixels(320, 180)
      r.draw(store.frames[store.length - 1], store.strings ?? [], store.background ?? "#000", {})
      localStorage.setItem(THUMB_KEY + id, canvas.toDataURL("image/jpeg", 0.7))
    } catch {} // storage full or the frame unreadable: the card keeps its plain picture
  }

  // A blank scene, named apart from your others (Scene2, Scene3, …: its class is its name)
  async newScene() {
    await this.save()
    const taken = new Set([...(this.scenes ?? []).map(s => s.name), this.sceneName].filter(Boolean))
    let k = Math.max(2, (this.scenes?.length ?? 0) + 1)
    while (taken.has(`Scene${k}`)) k++
    this.switchTo({ id: null })
    // Not saved until it's changed: a "New scene" clicked and left alone isn't one more blank scene in your list for
    // good (there's no deleting one). The first edit makes it (save's POST)
    this.opening = true
    try { this.replaceCode(BLANK.replace("class MyScene", `class Scene${k}`)) } finally { this.opening = false }
  }

  async openScene({ params: { id } }) {
    await this.save()
    const response = await fetch(`${this.scenesUrlValue}/${id}`, { headers: { Accept: "application/json" } })
    if (!response.ok) return this.setSaved("couldn’t open that scene", "red")
    const scene = await response.json()
    this.switchTo(scene)
    this.cursorLine = scene.cursor_line ?? null
    this.laneOrder = this.laneOrderFor = null // another scene: its rows in their own order
    this.editedAt = Date.parse(scene.edited_at)
    // Opening isn't an edit: no save, and it stays where it is in your list
    this.opening = true
    try { this.replaceCode(scene.code) } finally { this.opening = false }
    if (this.cursorLine) this.editor.revealLine(this.cursorLine)
  }

  switchTo(scene) {
    this.scene = { id: scene.id ?? null, status: scene.status ?? "making", seconds: scene.seconds ?? 0, base: scene.edited_at ?? null, example: !!scene.example }
    this.conflict = null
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

  // What a video is called when saved: the scene's (its class, as in the header), not "video"
  videoName() {
    return (this.sceneName || this.sceneNameTargets[0]?.textContent || "").trim().replace(/[^\w.-]+/g, "_") || "video"
  }

  openExport() {
    if (!this.exporting) this.exportProgressTarget.textContent = ""
    this.exportDialogTarget.showModal()
  }

  closeExport() {
    this.exportDialogTarget.close() // one already going goes on: the Export button says how it's getting on
  }

  changeResolution() {
    try { localStorage.setItem(RESOLUTION_KEY, this.resolutionTarget.value) } catch { /* not kept: fine */ }
  }

  // The export dialog's Export MP4: every scene in the file at the size and frame rate picked, downloaded. Its
  // progress is said in the dialog and on the Export button, so it can be closed while it goes.
  async exportVideo() {
    if (this.exporting || !this.editor) return
    this.exporting = true
    const button = this.exportButtonTarget, go = this.exportGoTarget
    clearTimeout(this.exportedTimer)
    const say = text => { this.exportProgressTarget.textContent = text; button.textContent = text }
    const code = this.editor.code
    const scene = this.scene
    const name = this.videoName() // now: another scene opened while it renders doesn't rename this one's file
    button.disabled = go.disabled = true
    this.fpsTarget.disabled = this.resolutionTarget.disabled = true
    try {
      const { exportVideo } = await import("editor/exporter")
      const { blob, seconds } = await exportVideo({
        code, workerUrl: this.workerValue, manimUrl: this.manimValue, texUrl: this.texValue,
        fps: Number(this.fpsTarget.value), height: Number(this.resolutionTarget.value), onProgress: say,
      })
      // Kept for shipping: what was exported, from which code
      this.exported = { blob, seconds, code, sceneId: scene.id }
      this.dispatch("exported", { detail: this.exported })
      const link = document.createElement("a")
      link.href = URL.createObjectURL(blob)
      link.download = `${name}.mp4`
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
      this.exportProgressTarget.textContent = `Exported ${seconds.toFixed(1)}s as ${name}.mp4`
      button.textContent = `Exported ${seconds.toFixed(1)}s`
      // Said a moment, then it's the button again (else it reads "Exported" for good, edits and all)
      this.exportedTimer = setTimeout(() => { if (!this.exporting) button.textContent = "Export" }, 3000)
    } catch (error) {
      button.textContent = "Export"
      this.exportProgressTarget.textContent = `Export failed: ${error.summary ?? error.message}`
      // An error in the code: on its line, as when it bakes (the line marked, a click goes there), if that code is
      // still the one open (else its line would mark another scene's)
      if (scene !== this.scene) this.showError(`Export of ${name} failed: ${error.summary ?? error.message}${error.line ? ` (line ${error.line})` : ""}`, null, "")
      else if (error.line) this.showError(`Export failed: ${error.summary}`, error.line, error.traceback ?? "")
      else this.showError(`Export failed: ${error.message}`, null, "")
    } finally {
      button.disabled = go.disabled = false
      this.fpsTarget.disabled = this.resolutionTarget.disabled = false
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
    // The docs' "Add to my scene" can't add to a shipped video either: off, saying why, rather than a click that only
    // switches to the code and leaves it as it was
    for (const add of this.element.querySelectorAll('[data-action~="docs-live#insert"]')) {
      add.disabled = status !== "making"
      add.title = add.disabled ? "This video is shipped, so it can’t change" : ""
    }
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
      form.append("video", video, `${this.videoName()}.mp4`)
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
    clearTimeout(this.retryTimer)
    if (!this.editor || !(this.unsaved || (this.cursorMoved && this.scene.id))) return this.saving
    // A shipped video stays as it shipped
    if (this.scene.status !== "making") { this.unsaved = this.cursorMoved = false; return this.saving }
    const scene = this.scene
    const edit = { code: this.editor.code, cursor_line: this.cursorLine }
    this.unsaved = this.cursorMoved = false
    this.saving = this.saving.then(async () => {
      // The base as it is once the save before this one is in (that one moved it on), not when this was asked for
      const body = JSON.stringify({ scene: edit, base: scene.base })
      const response = await fetch(scene.id ? `${this.scenesUrlValue}/${scene.id}` : this.scenesUrlValue, {
        method: scene.id ? "PATCH" : "POST", body, keepalive,
        headers: { "Content-Type": "application/json", Accept: "application/json",
          "X-CSRF-Token": document.querySelector("meta[name=csrf-token]")?.content },
      })
      if (response.status === 409) return this.showConflict(scene, await response.json())
      if (!response.ok) throw new Error(`save failed: ${response.status}`)
      const saved = await response.json()
      this.saveFailed = false
      this.retryIn = 0
      scene.base = saved.edited_at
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
      // Tried again by itself, waiting longer each time (5 s, 10 s, … a minute), and at once on any edit or when the
      // browser says it's back online: not only on the next edit, which may never come
      if (scene !== this.scene) return
      this.unsaved = true
      this.saveFailed = true
      this.retryIn = Math.min(60, (this.retryIn || 2.5) * 2)
      clearTimeout(this.retryTimer)
      this.retryTimer = setTimeout(() => this.save(), this.retryIn * 1000)
      this.setSaved(navigator.onLine === false ? "offline · your changes will save when you’re back online" : "couldn’t save · trying again", "red")
    })
    return this.saving
  }

  // Signing out (the avatar): what's typed is saved first. Sent as the page went, a save came after the sign-out
  // and was refused (the session gone), losing the last edit. One that can't be saved is asked about
  async signOut(e) {
    const form = e.currentTarget
    if (form.dataset.saved) return // the second time, after the save: off it goes
    e.preventDefault()
    this.setSaved("saving…", "yellow")
    await Promise.race([this.save(), new Promise(r => setTimeout(r, 4000))])
    if (this.unsaved && !confirm("Your latest changes couldn’t be saved. Sign out anyway, and lose them?")) return
    form.dataset.saved = "1"
    form.requestSubmit()
  }

  // Another tab (or device) saved this scene's code since this one last had it: nothing is written over. Load theirs,
  // or keep this one's (saved over theirs, which undo can't bring back, so it's asked)
  showConflict(scene, theirs) {
    if (scene !== this.scene) return
    this.unsaved = true
    this.conflict = theirs
    this.setSaved("This scene was changed in another tab since you opened it. ", "red")
    const load = el("button", "app__saved-choice", "Load that version")
    const keep = el("button", "app__saved-choice", "Keep mine")
    load.type = keep.type = "button"
    load.addEventListener("click", () => {
      this.conflict = null
      scene.base = theirs.edited_at
      this.opening = true // what's loaded isn't an edit to save
      try { this.replaceCode(theirs.code) } finally { this.opening = false }
      this.unsaved = false
      this.setSaved("saved", "green")
    })
    keep.addEventListener("click", () => {
      this.conflict = null
      scene.base = theirs.edited_at
      this.unsaved = true
      this.save()
    })
    this.savedTarget.append(load, " ", keep)
    this.savedTarget.classList.add("app__saved--choice") // wraps onto a panel: on a phone the buttons were off the screen
  }

  // Saving is quiet when it works: only a failure shows, as a red line under the title
  setSaved(text, color) {
    this.savedTarget.classList.remove("app__saved--choice")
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
    this.playedScene = null // another file: its own last class, until one is chosen
    // Its name from its class at once, not when (if) it first bakes: else the last scene's stays, or "scene"
    const name = /^class\s+(\w+)\s*\(/m.exec(code)?.[1]
    if (name) {
      this.sceneNameTargets.forEach(t => t.textContent = name)
      document.title = `${name} · Manimator`
    }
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
    try { localStorage.setItem(FPS_KEY, this.fpsTarget.value) } catch { /* not kept: fine */ }
    // The time it was at when the rate last changed, if it hasn't moved since: 0.50 s is 0.53 at 15 fps (no frame at
    // 0.50), and back at 30 it's 0.50 again, not 0.53
    const held = this.fpsHeld && this.fpsHeld.frame === this.frame ? this.fpsHeld.t : null
    const t = held ?? (this.store ? this.frame / this.store.fps : 0)
    if (this.editor) this.requestRun(this.editor.code)
    this.frame = Math.round(t * Number(this.fpsTarget.value))
    this.fpsHeld = { t, frame: this.frame }
  }

  toggle() {
    // A held edit plays over again from the play button
    if (!this.playing && this.editing?.pinned) { this.editing.pinned = false; this.setFrame(this.loopRange?.[0] ?? this.frame) }
    if (!this.playing && this.previewPinned) { this.previewPinned = false; this.setFrame(this.loopRange?.[0] ?? this.frame) }
    this.setPlaying(!this.playing)
  }

  key(e) {
    if (this.view === "home" || e.target.closest(".cm-editor, select, input, textarea")) return
    // A key a control took for itself (a docs number's arrows) isn't also a step of the video
    if (e.defaultPrevented) return
    // Space on a button reached with Tab presses it (Export, Ship, a row's name…), as it does everywhere, not play. One
    // just clicked keeps focus too: there Space still plays (a key press makes it :focus-visible, so that can't tell).
    const control = e.target.closest?.("button, a[href], summary, [role=button], [role=slider], [role=checkbox]")
    if (e.code === "Space" && control && !control.contains(this.clickFocused)) return
    if (e.key === "Escape" && this.picked) return this.clearPick()
    // Undo and redo work wherever you are, not only in the code: what the timeline does is an edit to it. A bar that's
    // open shows values the undo may take away, so it closes first.
    const mod = e.metaKey || e.ctrlKey
    if (mod && !e.altKey && (e.key.toLowerCase() === "z" || (e.ctrlKey && e.key.toLowerCase() === "y"))) {
      e.preventDefault()
      this.closeEditMenu?.(true)
      this.closeMakeMenu?.(true)
      if (e.shiftKey || e.key.toLowerCase() === "y") this.editor?.redo()
      else this.editor?.undo()
      return
    }
    // Delete or Backspace takes out what's selected: the animation, or the thing, whose bar is open (one undo puts it back)
    if ((e.key === "Backspace" || e.key === "Delete") && !mod) {
      const del = (this.editMenu ?? this.makeMenu)?.querySelector(".tl__menu-delete")
      if (del) { e.preventDefault(); del.click() }
      return
    }
    if (e.code === "Space") {
      e.preventDefault()
      this.setPlaying(!this.playing)
    } else if (e.code === "ArrowRight" || e.code === "ArrowLeft") {
      e.preventDefault()
      this.setPlaying(false)
      const step = (e.shiftKey ? 10 : 1) * (e.code === "ArrowRight" ? 1 : -1)
      this.setFrame(this.frame + step)
      this.showPlayhead()
    } else if ((e.key === "Home" || e.key === "End") && this.store) {
      e.preventDefault()
      this.setPlaying(false)
      this.glide = null
      this.setFrame(e.key === "Home" ? 0 : this.store.length - 1)
      this.showPlayhead()
    }
  }

  // Stepped by a key off the part of the timeline in view (zoomed in): the view goes along, so you see where it is
  showPlayhead() {
    const body = this.tlBodyTarget
    const x = this.px(this.frame), view = body.clientWidth
    if (x < body.scrollLeft + 16 || x > body.scrollLeft + view - 16) body.scrollLeft = Math.max(0, x - view / 2)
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
    // A clip dragged sideways goes to another play: it follows the pointer, the play it would join lit up above
    const held = e.target.closest(".clip") ? this.clipEls?.find(c => c.el === e.target.closest(".clip") && !c.add) : null
    let moving = false, dropAt = null
    const move = ev => {
      if (!dragged && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return // a click's jitter: the glide goes on
      dragged = true
      if (held && (moving || Math.abs(ev.clientX - x0) > 8)) {
        moving = true
        this.glide = null
        held.el.classList.add("clip--moving")
        held.el.style.transform = `translateX(${ev.clientX - x0}px)`
        dropAt = this.moveTarget(held, ev.clientX)
        for (const b of this.playEls ?? []) {
          b.el.classList.toggle("tl__playblock--drop", b.section === dropAt?.section && !dropAt.after)
          b.el.classList.toggle("tl__playblock--dropafter", b.section === dropAt?.section && !!dropAt.after)
        }
        return
      }
      this.scrubTo(ev.clientX)
    }
    const up = ev => {
      track.removeEventListener("pointermove", move)
      track.removeEventListener("pointerup", up)
      track.removeEventListener("pointercancel", up)
      this.scrubbing = false
      if (moving) {
        held.el.classList.remove("clip--moving")
        held.el.style.transform = ""
        for (const b of this.playEls ?? []) b.el.classList.remove("tl__playblock--drop", "tl__playblock--dropafter")
        if (ev.type === "pointerup" && dropAt) this.moveAnimation(held, dropAt)
        return
      }
      // A play's (or wait's) block in the plays bar, clicked: its bar
      const block = ev.type === "pointerup" && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5 && e.target.closest(".tl__playblock")
      if (block) {
        const p = this.playEls?.find(b => b.el === block)
        if (p) this.openPlayMenu(p.line)
        return
      }
      // On the ruler, only the playhead moves: whatever's picked or open stays as it is
      const click = ev.type === "pointerup" && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5 && !e.target.closest(".tl__rulerbox")
      if (click) this.pickSpot(e.target, ev.clientX) // a lane's empty space picks a spot to add to; a clip lets it go
      if (click && line) this.pickLine({ params: { line } })
      if (click) this.editClipAt(e.target)
      else if (!document.elementFromPoint(ev.clientX, ev.clientY)?.closest(".tl__lanes, .tl__names, .tl__plays")) this.unpeekSoon()
    }
    track.addEventListener("pointermove", move)
    track.addEventListener("pointerup", up)
    track.addEventListener("pointercancel", up)
  }

  // Where a clip dragged to x would go: { section, line, after }. On a play, it joins that play; on a wait, or past
  // the end, it gets a new play of its own just after (after: true). Not its own play, and not before the line that
  // makes its thing. One inside a LaggedStart can go too: out of the group, which keeps the rest.
  moveTarget(clip, clientX) {
    const secs = this.store?.sections ?? []
    if (!secs.length) return null
    const raw = ((clientX - this.timelineTarget.getBoundingClientRect().left) / this.pps) * this.store.fps
    let i = secs.findIndex(s => raw >= s.start && raw < s.end)
    if (i < 0 && raw >= secs.at(-1).end) i = secs.length - 1
    const sec = secs[i]
    if (!sec) return null
    const after = !sec.clips.length || raw >= secs.at(-1).end
    if (sec.line === clip.line) return null
    const lane = this.laneData?.find(l => l.name === clip.lane)
    if (!lane || lane.unnamed || (lane.line && lane.line > sec.line)) return null
    const from = this.editor?.animationsAt(clip.line)
    if (!from?.anims[this.matchAnimation(from.anims, clip)]) return null
    if (!after && !this.editor.animationsAt(sec.line)?.anims.length) return null
    return { section: i, line: sec.line, after }
  }

  // An animation out of its play (or its group) and into another, or into a new play after a line, as one edit (one
  // undo puts it back): the play it left goes if it's left empty, and its clip's bar opens where it landed
  moveAnimation(clip, { line: toLine, after = false }) {
    const editor = this.editor, doc = editor?.view.state.doc
    const from = editor?.animationsAt(clip.line)
    const a = from?.anims[this.matchAnimation(from.anims, clip)]
    if (!a) return false
    const out = this.playWithout(from, x => x === a)
    if (!out) return false
    const text = doc.sliceString(a.from, a.to)
    let put, landed
    if (after) {
      // A new play under the statement there (all of it, if it runs over lines), indented as it is
      const end = editor.statementLines(toLine)?.[1] ?? toLine
      const indent = doc.line(toLine).text.match(/^\s*/)[0]
      put = { from: doc.line(end).to, to: doc.line(end).to, insert: `\n${indent}self.play(${text})` }
      landed = end + 1
    } else {
      const to = editor.animationsAt(toLine)
      if (!to) return false
      const last = to.play.items.filter(i => !i.name).at(-1)
      put = { from: last.to, to: last.to, insert: `, ${text}` }
      landed = toLine
    }
    const leftLast = doc.lineAt(from.play.close).number
    editor.change([out.empty ? this.dropStatement(from.line, leftLast) : out, put].sort((x, y) => x.from - y.from))
    // Where it landed now: lines fewer if the play it left, above it, went
    if (out.empty && from.line < landed) landed -= leftLast - from.line + 1
    this.editNewClip = { lane: clip.lane, line: landed }
    clearTimeout(this.newClipTimer)
    this.newClipTimer = setTimeout(() => { this.newClip = this.editNewClip = null }, 15000)
    return true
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
    if (!this.stageDrag?.moved) this.stageTarget.style.cursor = !line ? "default" : this.laneData?.some(l => l.line === line && !l.unnamed) ? "grab" : "pointer"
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

  // A named thing in the preview dragged: it follows the pointer, and let go, where it starts is moved by as much (to
  // a tenth of a unit) on the line that makes it: the .move_to() or .shift() that ends it changed, if it has a value,
  // or a .shift() put there. One undo puts it back.
  stageDown(e) {
    if (e.button !== 0 || !this.editor || this.retiming) return
    const line = this.lineAtStage(e)
    const lane = line && this.laneData?.find(l => l.line === line && !l.unnamed)
    if (!lane || !this.editor.madeAt(line, lane.name)) return
    const r = this.stageTarget.getBoundingClientRect(), unit = r.width / ((8 * 16) / 9) // CSS px to a unit
    const drag = { line, name: lane.name, x: e.clientX, y: e.clientY, dx: 0, dy: 0, moved: false }
    const move = ev => {
      if (!drag.moved && Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) < 4) return
      if (!drag.moved) { drag.moved = true; if (this.playing) this.setPlaying(false); this.tooltipTarget.hidden = true }
      drag.dx = Math.round(((ev.clientX - drag.x) / unit) * 10) / 10
      drag.dy = Math.round((-(ev.clientY - drag.y) / unit) * 10) / 10
      this.stageTarget.style.cursor = "grabbing"
      this.dirty = true
    }
    const up = ev => {
      removeEventListener("pointermove", move)
      removeEventListener("pointerup", up)
      removeEventListener("pointercancel", up)
      this.stageTarget.style.cursor = "grab"
      if (!drag.moved) { this.stageDrag = null; return }
      this.stageDragged = true
      setTimeout(() => { this.stageDragged = false }, 0) // a click comes straight after, or not at all
      if (ev.type !== "pointerup" || (!drag.dx && !drag.dy) || !this.moveThing(drag)) { this.stageDrag = null; this.dirty = true; return }
      drag.code = this.editor.code // held where it was let go until a bake of this code is on screen
      this.openMakeMenu(drag.name, drag.line)
      if (!this.playing) this.requestSeek(this.editor.code, this.frame)
    }
    this.stageDrag = drag
    addEventListener("pointermove", move)
    addEventListener("pointerup", up)
    addEventListener("pointercancel", up)
  }

  // The middle of what's made on a line once it's on screen (units): at the end of the clip that brings it in (a
  // Write or Create part-way through draws only some of it), else the first frame it's in. Null if it never is.
  startCenter(line, name) {
    const frames = this.store?.frames ?? []
    const intro = this.clipEls?.find(c => c.lane === name && c.creates)
    const at = intro ? (intro.add ? intro.start : intro.end - 1) : -1
    for (const f of at >= 0 && frames[at] ? [frames[at], ...frames] : frames) {
      const mine = [...this.renderer.items(f)].filter(it => it.line === line)
      if (!mine.length) continue
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
      for (const it of mine) for (let i = 0; i < it.n; i++) {
        const x = f[it.offset + i * 2], y = f[it.offset + i * 2 + 1]
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y)
      }
      if (x0 <= x1) return [(x0 + x1) / 2, (y0 + y1) / 2]
    }
    return null
  }

  // Where a thing starts, moved by { dx, dy } units, in the code that makes it (stageDown)
  moveThing({ line, name, dx, dy }) {
    const m = this.editor.madeAt(line, name)
    if (!m) return false
    const add = v => vectorCode([Number((v[0] + dx).toFixed(2)), Number((v[1] + dy).toFixed(2))])
    const valueOf = meth => {
      const arg = meth?.args.items.find(i => !i.name)
      const v = arg && evaluate(arg.text)
      return Array.isArray(v) ? { arg, v } : null
    }
    // Only the last one counts (a .move_to() before a .next_to() places nothing)
    const last = m.methods.at(-1), at = ["move_to", "shift"].includes(last?.name) ? valueOf(last) : null
    const change = at ? { from: at.arg.from, to: at.arg.to, insert: add(at.v) } : { from: m.end, to: m.end, insert: `.shift(${add([0, 0])})` }
    this.editor.change(change)
    return true
  }

  // Clicking something in the preview: its line, the way clicking a clip goes to one (a glide, not a jump), whether
  // or not the pointer rested on it long enough to peek
  // A named thing clicked is picked as its name is: its bar opens (what it's made with, where it starts) and its row
  // comes into view; a part of one (a word in a group) goes to its line.
  jump(e) {
    if (this.stageDragged) { this.stageDragged = false; return } // the end of a drag, not a click
    const line = this.lineAtStage(e)
    if (!line) return
    this.pickLine({ params: { line } })
    const lane = this.laneData?.find(l => l.line === line && !l.unnamed)
    if (lane && this.editor?.madeAt(line, lane.name)) this.openMakeMenu(lane.name, line)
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
const THUMB_KEY = "manimator:thumb:"
const PY_BUILTINS = new Set(("abs all any bool dict enumerate filter float int len list map max min print range " +
  "reversed round set sorted str sum tuple type zip self").split(" "))
// What an error's "Did you mean: 'right'?" would change: the word it's about (the last one quoted before it) wherever it
// stands alone on the error's line, or null if it isn't there to change
function suggestedFix(message, doc, line) {
  // A line that makes an animation and drops it, or names self.play without its brackets: the line itself, finished
  const dropped = /made but never played: put it inside self\.play/.test(message ?? ""), named = /is named but not run: it needs brackets/.test(message ?? "")
  if ((dropped || named) && doc && line >= 1 && line <= doc.lines) {
    // The whole statement (FadeOut(\n circle,\n) over several lines), up to any comment after it
    const rows = statementLines(doc, line), first = rows[0], last = rows.at(-1)
    const start = first.from + first.text.length - first.text.trimStart().length
    const end = last.from + codeLength(last.text)
    const code = doc.sliceString(start, end).replace(/\s+/g, " ").trim()
    if (end > start) {
      return dropped
        ? { label: "Put it in self.play(…)", title: `Play it: self.play(${code})`, changes: [{ from: start, insert: "self.play(" }, { from: end, insert: ")" }] }
        : { label: "Add ()", title: `Run it: ${code}()`, changes: { from: end, insert: "()" } }
    }
  }
  // A number in quotes ("2" is text, not a number): each "2" on the line loses its quotes
  const text = /(?:^|: )((["'])(-?\d+(?:\.\d+)?)\2) is text, not a number/.exec(message ?? "")
  if (text && doc && line >= 1 && line <= doc.lines) {
    const lit = text[1], changes = []
    for (const l of statementLines(doc, line))
      for (let i = l.text.indexOf(lit); i >= 0; i = l.text.indexOf(lit, i + lit.length))
        changes.push({ from: l.from + i, to: l.from + i + lit.length, insert: text[3] })
    if (changes.length) return { from: lit, to: text[3], changes, at: doc.lineAt(changes[0].from).number, label: `Use ${text[3]}`,
      title: `Take the quotes off ${lit} on line ${doc.lineAt(changes[0].from).number}` }
  }
  const m = /^(.*)Did you mean:? '(\w+)'\?/s.exec(message ?? "")
  const from = m && [...m[1].matchAll(/'(\w+)'/g)].at(-1)?.[1]
  if (!from || !doc || line < 1 || line > doc.lines) return null
  // Python names a statement by its first line: a call spread over several (Circle(\n color=…,\n fil_opacity=…)) is
  // looked through to its closing bracket for the word, and the cursor goes where it was
  const rows = statementLines(doc, line), changes = []
  for (const l of rows)
    for (const w of l.text.matchAll(new RegExp(`("[^"]*"|'[^']*')|\\b${from}\\b`, "g")))
      if (!w[1]) changes.push({ from: l.from + w.index, to: l.from + w.index + from.length, insert: m[2] }) // not inside a string: Text("circel") stays
  // A colour given as a string ("bleu") whose fix is a constant (BLUE): the string, quotes and all, becomes the name
  if (!changes.length && /^[A-Z][A-Z_0-9]*$/.test(m[2]))
    for (const l of rows)
      for (const w of l.text.matchAll(new RegExp(`(["'])${from}\\1`, "g")))
        changes.push({ from: l.from + w.index, to: l.from + w.index + w[0].length, insert: m[2] })
  if (!changes.length) return null
  const at = doc.lineAt(changes[0].from).number
  return { from, to: m[2], changes, at, title: `Change ${from} to ${m[2]} on line ${at}` }
}

// How long a line's code is, without a comment after it ("#" outside strings) or the spaces before one
function codeLength(text) {
  let quote = null
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quote) { if (c === "\\") i++; else if (c === quote) quote = null }
    else if (c === '"' || c === "'") quote = c
    else if (c === "#") return text.slice(0, i).trimEnd().length
  }
  return text.trimEnd().length
}

// The lines of the statement that starts on `line`: on to the one that closes every bracket it opens (strings and
// comments skipped), at most 40
function statementLines(doc, line) {
  const rows = []
  let depth = 0
  for (let n = line; n <= Math.min(doc.lines, line + 40); n++) {
    const l = doc.line(n)
    rows.push(l)
    for (const t of l.text.replace(/("[^"]*"|'[^']*')/g, "").replace(/#.*/, "")) depth += "([{".includes(t) ? 1 : ")]}".includes(t) ? -1 : 0
    if (depth <= 0) break
  }
  return rows
}

function isIdentifier(text) {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(text) && !PY_KEYWORDS.has(text)
}

function timelineSig(store) {
  return JSON.stringify([store.fps, store.length, store.sections, store.adds, store.names, store.values])
}
