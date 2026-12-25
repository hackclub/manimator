import { Controller } from "@hotwired/stimulus"
import { el } from "editor/el"
import { EXAMPLES } from "editor/examples"
import { FrameStore } from "editor/frames"
import { InspectorBand, SLIDE_EASE, SLIDE_MS } from "editor/inspector_band"
import { Pan } from "editor/pan"
import { OutsideDock } from "editor/menu_dock"
import { advance, projectFrame } from "editor/playback"
import { spawnPythonWorker } from "editor/python_worker_host"
import { Recorder } from "editor/recorder"
import { auraOn } from "aura"
import { Renderer } from "editor/renderer"
import { frameFromX } from "editor/scrub"
import { renderPayload, loadStyleFont } from "editor/style_fonts"
import { segswitch } from "editor/segswitch"
import { detent, midiOf, panAt, phrase, play as sound, stepAt, wake as wakeSound } from "editor/sounds"
import { CALL_ARGS, CALL_POSITIONAL, MAKE_ARGS, MAKE_POSITIONAL, METHOD_ARG, TEXT_ARG, callItem, defaultOf, makeDefaultOf, evaluate, kwargChange, labelOf, scrubValue, summary, turnWords, vectorCode } from "editor/args"
import { CHAIN_METHODS, chainMethodByName, chainMethodsFor, chainMethodLabel, formatClipChainLabel, appendChainMethod, replaceChainMethod, removeChainMethod, animateRunTimeChange, methodArgSpecs, methodArgChange } from "editor/animate_chain"

// Where the editor kept your code before scenes were saved on the server: read once, to save it as your first scene.
const STORAGE_KEY = "manimator:code"
// The story onboarding's last frame, shown on the stage until Python has drawn the first one, so arriving from it
// doesn't start on a black canvas.
const POSTER_KEY = "manimator:poster"
// The parts of the story's scene you'd opened there (editor/parts.js): the scene arrives folded the same way, once.
const OPEN_PARTS_KEY = "manimator:open-parts"
// Left by the story onboarding as it ends (story_controller): the play button's aura, on the first scene you open
// after it, the once. Taken as the editor opens, so it's never there again, even if that video isn't played.
const AURA_KEY = "manimator:play-aura"
// Left by the story's last step, as Δ shows you the Proof tab: the tab wears the aura till you first open it
const PROOF_AURA_KEY = "manimator:proof-aura"
const OLD_KEYS = [STORAGE_KEY, "manimator:edited", "manimator:cursor"]
// Saves wait until typing stops for this long.
const SAVE_MS = 800
const FIRST_EXAMPLE = EXAMPLES[Object.keys(EXAMPLES)[0]]
// Half-typed code doesn't run, so an error only shows once typing has stopped for this long. A render that works
// in the meantime means it never shows.
const ERROR_QUIET_MS = 1200
const STUCK_MS = 5000 // a bake with no new frame this long is said to be still running, with a way to stop it
// Wall-clock windows that were inline magic numbers scattered through the body. Named here so the one that matters
// reads as one thing and moves in one place, not as a bare literal next to a setTimeout.
const BAKE_DEBOUNCE_MS = 120 // typing settles this long before the code is re-baked
const BLOCK_TIP_MS = 5000 // the "why is this blocked" tip hides itself after this
const AURA_WAIT_MS = 950 // the panes settle this long before the aura shows (not on the shroud)
const SHROUD_MAX_MS = 30000 // the shroud never stays up longer than this
const NEW_CLIP_MS = 15000 // a just-made clip stays "new" (its undo affordance) this long
const VALUE_REST_MS = 700 // a value/range light stays this long after letting go
const VALUE_HOLD_MS = 900 // a value light held a touch longer after a scrub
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
const FOLD_KEY = "manimator:timeline-fold" // "off": every row shown; else rows with nothing in view fold (foldLanes)
const ROOM_MS = 320 // the rows making the inspector room (app.css .tl__row--room, .3s), and a little
const FOLD_LANES_MS = 240 // a timeline row folding or opening (app.css .tl__lane)
// The code folding to what the timeline shows (foldCode, foldPlaying: "N lines" strips, scrolled out of with the
// wheel). Off for now: it moved the code about too much. A peek's fold (the code editor's own) isn't this, and stays.
// true: back on, as it was.
const CODE_FOLDS = false
const FOLD_RAMP_PX = 160 // a row folds over this far, its nearest thing going past the view's edge (foldLanes)
// What a press does something on: a press anywhere else lets go of what's selected in the timeline (deselectOnPress)
const PRESSABLE = "button, a[href], input, select, textarea, summary, label, [contenteditable=true], [role=button], " +
  "[role=slider], [role=checkbox], [role=menu], [role=dialog], [role=listbox], [role=option], canvas, video, " +
  ".clip, .tl__lanes, .tl__strip, .tl__name, .tl__inspector, .tl__catsel, .app__split, .app__error, .tl__ghost, .tl__scroll"
// Scrolling the timeline sideways pushes the playhead along (pushBy, pushShare): all of the scroll within PUSH_FULL of
// the edge it's heading for (a share of the view); paused, none where it was when the scroll began, rising evenly from
// there; playing, none further than PUSH_PLAYING from that edge. A scroll begins after PUSH_GESTURE_MS without one, or
// on turning back. Dragging the playhead pushes the view (dragPush): never less than PUSH_MIN of the drag, all of it
// within DRAG_FULL of the edge.
const PUSH_FULL = 0.05, PUSH_MIN = 0.1, PUSH_PLAYING = 0.25, DRAG_FULL = 0.15, PUSH_GESTURE_MS = 400
const RETIME_EDGE = 56 // px: how near the view's edge a play's end comes, its run_time changing in a bar, before the view goes along (keepHead)
const HEAD_EDGE = 2 // px: how far inside the timeline's view the playhead is kept (pushBy, holdHead, keepHead)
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

// A small line-drawn icon for each type, by its manim class (the leading name of its INSERTABLE code, which madeOf's fn
// gives too). Inner SVG only — iconEl wraps it in a 20×20 svg drawn in currentColor, so it follows the label's colour
// (ink when the row is at rest, blue when its pill is open). A type with no icon (or a constructor we don't know) falls
// back to GENERIC_ICON.
const GENERIC_ICON = '<circle cx="10" cy="10" r="6" stroke-dasharray="2.6 2.6"/>'
const TYPE_ICONS = {
  Circle: '<circle cx="10" cy="10" r="6.5"/>',
  Square: '<rect x="3.5" y="3.5" width="13" height="13" rx="1"/>',
  Rectangle: '<rect x="2.5" y="5.5" width="15" height="9" rx="1"/>',
  Triangle: '<path d="M10 3.3 16.7 16 3.3 16Z"/>',
  RegularPolygon: '<path d="M10 3.2 16 6.6V13.4L10 16.8 4 13.4V6.6Z"/>',
  Star: '<path d="M10 2.8 11.9 7.5 17 7.9 13.1 11.2 14.4 16.2 10 13.4 5.6 16.2 6.9 11.2 3 7.9 8.1 7.5Z"/>',
  Ellipse: '<ellipse cx="10" cy="10" rx="7" ry="4.6"/>',
  Arc: '<path d="M3.6 12.8A7.2 7.2 0 0 1 16.4 12.8"/>',
  Dot: '<circle cx="10" cy="10" r="2.7" fill="currentColor" stroke="none"/>',
  RoundedRectangle: '<rect x="3" y="5" width="14" height="10" rx="3.2"/>',
  Annulus: '<circle cx="10" cy="10" r="6.6"/><circle cx="10" cy="10" r="2.9"/>',
  Line: '<path d="M4 15 16 5"/>',
  Arrow: '<path d="M3.6 10H15.4"/><path d="M11.8 6.3 15.8 10 11.8 13.7"/>',
  DoubleArrow: '<path d="M5 10H15"/><path d="M7.6 6.8 4.4 10 7.6 13.2"/><path d="M12.4 6.8 15.6 10 12.4 13.2"/>',
  DashedLine: '<path d="M3.6 10H16.4" stroke-dasharray="2.6 2.2"/>',
  Vector: '<path d="M5 15 15 5.2"/><path d="M10.4 5.2H15.2V10"/>',
  Text: '<rect x="2.8" y="2.8" width="14.4" height="14.4" rx="2.6"/><path d="M6.8 7H13.2"/><path d="M10 7V13.4"/>', // (boxed: a bare T reads as a letter of the name beside it)
  MathTex: '<path d="M3.2 11 5.6 15 9 4.2H16.4"/>',
  Tex: '<path d="M4 6.6H13"/><path d="M4 10.4H15"/><path d="M4 14.2H11"/>',
  DecimalNumber: '<path d="M7.4 4.5 6 13.2"/><path d="M12.4 4.5 11 13.2"/><path d="M4.5 7.6H14.6"/><path d="M4 10.8H14.1"/><circle cx="15.1" cy="14.7" r="1.1" fill="currentColor" stroke="none"/>',
  Integer: '<path d="M8 4.8 6.4 15.2"/><path d="M13.2 4.8 11.6 15.2"/><path d="M5 8.4H15.2"/><path d="M4.2 11.8H14.4"/>',
  Axes: '<path d="M4.5 16.5V3.5"/><path d="M3.5 15.5H16.5"/><path d="M2.9 6 4.5 4 6.1 6"/><path d="M14 13.9 16 15.5 14 17.1"/>',
  NumberPlane: '<rect x="3.5" y="3.5" width="13" height="13" rx="0.5"/><path d="M8 3.5V16.5"/><path d="M12 3.5V16.5"/><path d="M3.5 8H16.5"/><path d="M3.5 12H16.5"/>',
  NumberLine: '<path d="M3 10H17"/><path d="M6 8.3V11.7"/><path d="M10 8.3V11.7"/><path d="M14 8.3V11.7"/>',
  VGroup: '<path d="M8 4H5.5A1.5 1.5 0 0 0 4 5.5V14.5A1.5 1.5 0 0 0 5.5 16H8"/><path d="M12 4H14.5A1.5 1.5 0 0 1 16 5.5V14.5A1.5 1.5 0 0 1 14.5 16H12"/><circle cx="10" cy="10" r="2"/>',
  ValueTracker: '<path d="M3 10H17"/><circle cx="12" cy="10" r="2.7" fill="currentColor" stroke="none"/>',
}
// Every type by its constructor name → { category, label, base, code, what }. Lets an existing row (whose code is, say,
// Circle(color=BLUE)) find its category and icon from madeOf(l).fn.
const TYPE_BY_FN = new Map()
for (const [category, items] of INSERTABLE)
  for (const [label, base, code, what] of items)
    TYPE_BY_FN.set(code.match(/^\s*([A-Za-z_]\w*)/)?.[1] ?? label, { category, label, base, code, what })
const typeInfo = fn => (fn ? TYPE_BY_FN.get(fn) : null) ?? null
const typeIconSVG = fn => TYPE_ICONS[fn] ?? GENERIC_ICON
// The type drawer's pull-out/pull-in. Open eases out (decelerates into place); close is the same motion in reverse — the
// time-mirrored easing (reverse of a cubic-bezier(x1,y1,x2,y2) is cubic-bezier(1-x2,1-y2,1-x1,1-y1)) over the same duration.
const DRAWER_MS = 260
// The two motions are staggered, not simultaneous: the lagging one waits DRAWER_STAGGER (half the lead) so it begins
// midway through the other. Open: the pill expands horizontally first, the drawer starts growing out of it halfway through.
// Close reverses the order: the drawer retracts first, the pill starts contracting halfway through. Either way the whole
// gesture runs for DRAWER_TOTAL (the lead's full run plus the lag's head start).
const DRAWER_STAGGER = 130
const DRAWER_TOTAL = DRAWER_MS + DRAWER_STAGGER
const DRAWER_EASE_OPEN = "cubic-bezier(.22, .61, .36, 1)"
const DRAWER_EASE_CLOSE = "cubic-bezier(.64, 0, .78, .39)"
// The drawer reveal's own timing (see AxisReveal). One single motion now, not two beats.
const REVEAL_OPEN_MS = 400
const REVEAL_CLOSE_MS = 340

const RESIZE_MS = 400 // the window's size changed: the timeline's fitted to it, scrolled and zoomed, within this
const TAP_PX = 10 // a finger that's moved less than this has tapped, not dragged

// Min gap kept between the type-selector drawer (or the overflowing category row) and the screen edge — used both to
// left-align the row when it's wider than the viewport and to decide/size the scroll that brings an opening drawer on screen.
const PICK_EDGE = 16
// Open/close cascade: the type-selector drawer and the category selector overlap rather than run in sequence — one begins
// when the other is this far through. Opening: the category selector leads, the drawer opens at its midpoint. Closing: the
// drawer leads, the category selector begins closing at the drawer's midpoint.
const CASCADE = 0.5

// ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// AxisReveal — a reusable selection-reveal drawer motion. A clip grows from showing one SELECTED item to the full list;
// every item moves at ONE shared (eased) velocity and PARKS when it reaches its slot — the selected item first, then the
// base-near items, then the base-far items last (so the far items never change speed → the motion reads as seamless).
// Close runs it in reverse. Works along either axis in any of the four growth directions. No opacity — pure size +
// transform. Used by the timeline's type-selector drawer (grows up/down) and reusable for the category selector (left/
// right). The caller owns the DOM + cross-axis (e.g. pill width); this owns the main-axis size (clip) + item transforms.
//   clip:     the overflow-hidden element, anchored at its BASE edge (opposite `grow`), sized along the main axis.
//   items:    the item elements, in their visual DOM order along the axis, laid out in their EXPANDED slots and anchored
//             at the base edge (so measuring is valid and their rest positions are stable as the clip grows).
//   selected: index of the item shown while collapsed (rides to its slot; composited on top via z-index).
//   grow:     "up" | "down" | "left" | "right" — the direction the drawer expands.
class AxisReveal {
  constructor({ clip, items, selected, grow, collapsedSize = null, openMs = REVEAL_OPEN_MS, closeMs = REVEAL_CLOSE_MS,
                openEase = DRAWER_EASE_OPEN, closeEase = DRAWER_EASE_CLOSE }) {
    Object.assign(this, { clip, items, si: selected, grow, collapsedSize, openMs, closeMs, openEase, closeEase })
    this.vert = grow === "up" || grow === "down"
    this.axis = this.vert ? "Y" : "X"
    this.sizeProp = this.vert ? "height" : "width"
    this.sign = grow === "up" || grow === "left" ? -1 : 1         // CSS translate sign toward the base edge
    this.baseAtEnd = grow === "up" || grow === "left"             // is the base-near subset the higher indices?
    this.measure()
  }
  sizeOf(el) { return this.vert ? el.offsetHeight : el.offsetWidth }
  measure() { this.sizes = this.items.map(el => this.sizeOf(el)); this.full = this.sizes.reduce((a, b) => a + b, 0); this.partition() }
  setSelected(i) { this.si = i; this.partition() }               // same sizes, new base/far split (used at commit)
  partition() {
    const s = this.sizes, si = this.si
    const near = this.baseAtEnd ? s.slice(si + 1) : s.slice(0, si)  // items between selected and the base edge
    const far = this.baseAtEnd ? s.slice(0, si) : s.slice(si + 1)   // items between selected and the growth edge
    this.nearExt = near.reduce((a, b) => a + b, 0)
    this.farExt = far.reduce((a, b) => a + b, 0)
    this.selSize = s[si]
    // collapsed clip size: when the drawer rests as a pill shorter than a row (e.g. 20px pill vs 26px rows),
    // the selected is centred in it and overflows by `pad` on each side (clipped away in the resting pill).
    this.cs = Math.min(this.collapsedSize ?? this.selSize, this.selSize)
    this.pad = Math.max(0, (this.selSize - this.cs) / 2)
    this.travel = this.items.map((_, i) => {
      if (i === si) return this.nearExt + this.pad                 // selected: shortest, parks first (centred in collapsed pill)
      const isNear = this.baseAtEnd ? i > si : i < si
      return isNear ? this.farExt + this.nearExt : this.full       // near parks next, far (== full) parks last
    })
    this.C = Math.max(this.selSize, ...this.travel) || 1           // shared velocity coeff = longest travel
  }
  // the clip's main-axis size at master progress t∈[0,1]: tracks the furthest (growth-most) visible edge, so nothing clips.
  clipSizeAt(t) {
    const C = this.C
    const selEdge = this.nearExt + this.selSize - Math.max(0, this.nearExt + this.pad - C * t)
    const farEdge = this.farExt > 0 ? this.full - Math.max(0, this.full - C * t) : 0
    const fade = Math.max(0, 1 - t / 0.25)                         // the clipped pad (selected shown as a short pill) blends out as the drawer opens
    return Math.max(this.cs, selEdge - this.pad * fade, farEdge)
  }
  _xf(px) { return `translate${this.axis}(${px}px)` }
  _raiseSelected() { this.items.forEach(el => { el.style.zIndex = "" }); this.items[this.si].style.zIndex = "5" }
  setCollapsed() {
    this.items.forEach((el, i) => { el.style.transform = this._xf(-this.sign * this.travel[i]) })
    this._raiseSelected()
    this.clip.style[this.sizeProp] = `${this.clipSizeAt(0)}px`
  }
  setExpanded() {
    this.items.forEach(el => { el.style.transform = this._xf(0); el.style.zIndex = "" })
    this.clip.style[this.sizeProp] = `${this.full}px`
  }
  clear() { this.items.forEach(el => { el.style.transform = ""; el.style.zIndex = "" }); this.clip.style[this.sizeProp] = "" }
  _run(reverse, done) {
    this.cancel()
    const ms = reverse ? this.closeMs : this.openMs, ease = reverse ? this.closeEase : this.openEase
    this._raiseSelected()
    const anims = this.items.map((el, i) => {
      const from = this._xf(-this.sign * this.travel[i]), to = this._xf(0), pk = this.travel[i] / this.C
      const kf = !reverse
        ? (pk >= 1 ? [{ transform: from }, { transform: to }]
                   : [{ transform: from, offset: 0 }, { transform: to, offset: pk }, { transform: to, offset: 1 }])
        : (pk >= 1 ? [{ transform: to }, { transform: from }]
                   : [{ transform: to, offset: 0 }, { transform: to, offset: 1 - pk }, { transform: from, offset: 1 }])
      return el.animate(kf, { duration: ms, easing: ease, fill: "both" })
    })
    const n = 24, ck = []
    for (let j = 0; j <= n; j++) { const o = j / n, t = reverse ? 1 - o : o; ck.push({ [this.sizeProp]: `${this.clipSizeAt(t)}px`, offset: o }) }
    const clipAnim = this.clip.animate(ck, { duration: ms, easing: ease, fill: "both" })
    const all = [...anims, clipAnim]
    clipAnim.onfinish = () => { all.forEach(a => a.cancel()); reverse ? this.setCollapsed() : this.setExpanded(); done && done() }
    this.anims = all
    return all
  }
  open(done) { return this._run(false, done) }
  close(done) { return this._run(true, done) }
  cancel() { this.anims?.forEach(a => { a.onfinish = null; a.cancel() }); this.anims = null }
}

// A span holding a type's icon, in currentColor so it takes the colour of whatever it sits in
function iconEl(fn) {
  const span = el("span", "tl__type-icon")
  span.setAttribute("aria-hidden", "true")
  span.innerHTML = `<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${typeIconSVG(fn)}</svg>`
  return span
}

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
  { label: "Opacity", method: "set_opacity", init: { opacity: "0.5" }, does: (n, v) => `sets ${n}'s opacity to ${say("opacity", v.opacity)}`, tag: v => `opacity → ${say("opacity", v.opacity)}` },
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
// What a thing keeps as its type changes, by kind of type (commitEditType): its color, and a shape's fill
const INSERT_ARGS = { Shapes: ["color", "fill_opacity"], Lines: ["color"], "Text & math": ["color"] }
// Arguments added to a call's own: Circle() → Circle(color=BLUE), RegularPolygon(n=6) → RegularPolygon(n=6, color=BLUE)
const withArgs = (call, args) => {
  if (!args.length) return call
  const open = call.slice(0, -1)
  return `${open}${open.endsWith("(") ? "" : ", "}${args.join(", ")})`
}

const CLIP_LABEL_MIN_CHARS = 3 // a clip label cut shorter than this (plus its ellipsis) isn't shown at all
const GLIDE_STIFFNESS = 180, GLIDE_DAMPING = 1 // the playhead's glide to a picked time (glideTo): critically damped, no overshoot
const PREVIEW_REST_MS = 180 // a menu choice runs as a preview once pointed at this long (passing over runs nothing)
const PEEK_REST_MS = 50 // a peek waits for the pointer to rest this long, so passing over things moves nothing
// Off a timeline clip, the code scrolls back once the pointer has rested this long, or after the longer wait at most
const UNPEEK_REST_MS = 70, UNPEEK_MAX_MS = 300
const BLANK = `from manim import *


class MyScene(Scene):
    def construct(self):
        circle = Circle(color=BLUE, fill_opacity=0.4)
        self.play(Create(circle))
        self.wait()
`

// What the loading screen says while it waits (muse): the original Sims / Maxis loading lines, the real ones (same
// playful nonsense the splines get reticulated in), picked at random while a scene bakes.
const MUSINGS = [
  "Abolishing Pedestrian Posturing…",
  "Abstracting Loading Procedures…",
  "Activating Deviance Threshold…",
  "Activating Hotel Staff…",
  "Activating Story Arc…",
  "Adapting Behavioral Model…",
  "Adding Hidden Agendas…",
  "Adjusting Acceptable Apparel…",
  "Adjusting Bell Curves…",
  "Adjusting Emotional Weights…",
  "Anesthetizing Industrial Areas…",
  "Aggregating Need Agents…",
  "Aligning Covariance Matrices…",
  "Alphabetizing Books…",
  "Amplifying Sun to '11'…",
  "Analyzing Adolescent Angst…",
  "Analyzing Axe Trajectories…",
  "Applying Feng Shui Shaders…",
  "Applying Lampshade Headwear…",
  "Applying Theatre Soda Layer…",
  "Appointing Appealing Appurtenances…",
  "Ascending Maslow's Hierarchy…",
  "Assembling Playground…",
  "Assembling Shower Stalls…",
  "Asserting Packed Exemplars…",
  "Assessing Loam Particle Sizes…",
  "Assigning Mimic Propagation…",
  "Atomizing Atomic Particles…",
  "Attempting to Lock Back-Buffer…",
  "Augmenting Assets…",
  "Augmenting Occupational Conduits…",
  "Baking Bread for Toasters…",
  "Balancing Domestic Coefficients…",
  "Besmirching Reputations…",
  "Binding Sapling Root System…",
  "Binding Trace Enchantments…",
  "Blurring Reality Lines…",
  "Borrowing Something Blue…",
  "Boxing BILLY Bookcases…",
  "Branching Family Trees…",
  "Breaking Down Restorable Cars…",
  "Breeding Fauna…",
  "Bribing The Orangutans…",
  "Buffing Splines for Reticulation…",
  "Building Bedroom Displays…",
  "Building Boring Bedrooms? As If!",
  "Building Data Trees…",
  "Building High Ceilings…",
  "Bureacritizing Bureaucracies…",
  "Burning Calories…",
  "Cabalizing NPC Controls…",
  "Caffeinating Student Body…",
  "Calculating Exchange Rate…",
  "Calculating Inverse Probability Matrices…",
  "Calculating Lifetime Aspirations…",
  "Calculating Llama Expectoration Trajectory…",
  "Calculating Maximum Velocity…",
  "Calculating Money Supply…",
  "Calculating Native Restlessness…",
  "Calculating Snowball Trajectories…",
  "Calculating Vincent's Wealth…",
  "Calibrating Blue Skies…",
  "Calibrating Canine Customization…",
  "Calibrating Fame Indicant…",
  "Calibrating Personality Matrix…",
  "Calling Psychic Phone Pals…",
  "Canceling Un-cancelable Actions…",
  "Capacitating Genetic Modifiers…",
  "Captivating Conspiracy Theorists…",
  "Capturing Youthful Exuberance…",
  "Catalyzing Chemicals…",
  "Catching Cat Burglars…",
  "Ceiling Fan Rotation = dL/dT",
  "Charging Ozone Layer…",
  "Checkering Flags…",
  "Chlorinating Car Pools…",
  "Clearing Shipping Lanes…",
  "Cluttering Closets…",
  "Coalescing Cloud Formations…",
  "Cohorting Exemplars…",
  "Collecting Meteor Particles…",
  "Compiling Reticulated Splines…",
  "Compiling Riley's Wardrobe…",
  "Composing Melodic Euphony…",
  "Compositing Vampiric Complexions…",
  "Compounding Inert Tessellations…",
  "Compressing Fish Files…",
  "Computing Optimal Bin Packing…",
  "Concatenating Sub-Contractors…",
  "Concatenating Vertex Nodes…",
  "Configuring Lemony Squeezation…",
  "Configuring Studio Operations…",
  "Constructing Clothes Hangers…",
  "Containing Existential Buffer…",
  "Cooling Down Refrigerators…",
  "Crash-Proofing Parties…",
  "Creating Handmade Lampshades…",
  "Crenellating Crenellations…",
  "Cultivating Quality and Class…",
  "Dampening Stray Generators…",
  "De-chlorophyllizing Leaves…",
  "De-inviting Don Lothario…",
  "De-wrinkling Worry-Free Clothing…",
  "Debarking Ark Ramp…",
  "Debunching Unionized Commercial Services…",
  "Deciding What Message to Display Next…",
  "Decomposing Singular Values…",
  "Decrementing Alice's Funds…",
  "Decrementing Feline Life-Count…",
  "Decrementing Tectonic Plates…",
  "Deleting Ferry Routes…",
  "Delineating Mask Dynamics…",
  "Depixelating Inner Mountain Surface Back Faces…",
  "Depositing Slush Funds…",
  "Desalinizing Snorkels…",
  "Destabilizing Economic Indicators…",
  "Destabilizing Orbital Payloads…",
  "Determining Rent Guidelines…",
  "Determining Width of Blast Fronts…",
  "Deunionizing Bulldozers…",
  "Developing Delicious Designs…",
  "Dicing Models…",
  "Diluting Livestock Nutrition Variables…",
  "Disgruntling Employees…",
  "Distilling Doggie Dynamics…",
  "Distressing Jeans…",
  "Downloading Satellite Terrain Data…",
  "Downloading Weather Data…",
  "Dragon-proofing Dressers…",
  "Dumbing Down Doofuses…",
  "Eliminating Would-be Chicanery…",
  "Enabling Lot Commercialization…",
  "Enforcing Storyline…",
  "Enhancing Crown Reflectivity…",
  "Enlisting Elite Forces…",
  "Ensuring Transplanar Synergy…",
  "Eschewing Everyday Aesthetics…",
  "Establishing Gift Registry…",
  "Estimating Volcanic Activity…",
  "Examining Tiles from All Zooms and Angles…",
  "Exposing Flash Variables to Streak System…",
  "Extracting Resources…",
  "Extrapolating Empire Eigenvectors…",
  "Extruding Mesh Terrain…",
  "Fabricating Imaginary Infrastructure…",
  "Faceting Precious Gems…",
  "Factoring Fairy Frolicking Frequencies…",
  "Factoring Hobby Enthusiasm…",
  "Factoring Pay Scale…",
  "Falsifying Faux Finishes…",
  "Fashioning Late Arrivals…",
  "Fiercely Reticulating Splines…",
  "Filling in the Blanks…",
  "Fixing Election Outcome Matrix…",
  "Flavorizing Side-Dishes…",
  "Flood-Filling Ground Water…",
  "Flushing Pipe Network…",
  "Formulating Fitting Rooms…",
  "Gathering Particle Sources…",
  "Generating Compatible Roommates…",
  "Generating Gothic Glamour…",
  "Generating Intrigue…",
  "Generating Jobs…",
  "Generating Population Model…",
  "Generating Sand Grains…",
  "Generating Schmoozing Algorithm…",
  "Gesticulating Mimes…",
  "Gleefully Stacking Inventories…",
  "Going Apartment Hunting…",
  "Graduating Scholars…",
  "Graphing Whale Migration…",
  "Grooming Grooms…",
  "Growing Greener Gardens…",
  "Happy 14th Birthday Reticulated Splines!",
  "Hiding Garden Gnomes…",
  "Hiding Willio Webnet Mask…",
  "Homogenizing Interest Anatomy…",
  "Hybridizing Plant Material…",
  "Hydrating Harvestables…",
  "Hyperactivating Children…",
  "Igniting Pilot Lights…",
  "Implementing Impeachment Routine…",
  "Importing Entertainment Talent…",
  "Importing Personality Anchors…",
  "Increasing Accuracy of RCI Simulators…",
  "Increasing Magmafacation…",
  "Increasing Water Plant Population…",
  "Individualizing Snowflakes…",
  "Infuriating Furious Bits…",
  "Initializing Dastardly Schemes…",
  "Initializing Forth-Rallying Protocol…",
  "Initializing My Sim Tracking Mechanism…",
  "Initializing Operant Construct…",
  "Initializing Rhinoceros Breeding Timetable…",
  "Initializing Robotic Click-Path AI…",
  "Initializing Secret Societies…",
  "Inserting Chaos Generator…",
  "Inserting Extension Algorithms…",
  "Inserting Sublimated Messages…",
  "Integrating Curves…",
  "Integrating Illumination Form Factors…",
  "Integrating Population Graphs…",
  "Intensifying Hawaiian Prints…",
  "Interpreting Family Values…",
  "Inventing Internets…",
  "Inverting Career Ladder…",
  "Invigorating Dull Habitations…",
  "Iterating Cellular Automata…",
  "Iterating Chaos Array…",
  "Lacing Football Cleats…",
  "Launching SimSat 9000…",
  "Lecturing Errant Subsystems…",
  "Leveling Playing Fields…",
  "Like, Totally Reticulating Splines, Dude…",
  "Limiting Litterbox Loads…",
  "Loading \"First Batch\" Metrics…",
  "Loading \"Vroom\" Sounds…",
  "Loading School Spirit Algorithm…",
  "Locating Misplaced Calculations…",
  "Making a Little Bit of Magic…",
  "Making a Mess…",
  "Making Manic Mansions…",
  "Making Many Mini Wrenches…",
  "Making Owners Look Like Pets…",
  "Making Pets Look Like Owners…",
  "Making Stephen Loyal…",
  "Managing Managers' Managers…",
  "Manipulating Modal Memory…",
  "Mapping Influence Attributes…",
  "Mapping The Llama Genome…",
  "Matching Walls and Floors…",
  "Maximizing Social Network…",
  "Meditating Modifiers…",
  "Mingling…",
  "Mitigating Time-Stream Discontinuities…",
  "Mixing Genetic Pool…",
  "Modeling Marquetry…",
  "Modeling Object Components…",
  "Monitoring Moody Minors…",
  "Mopping Occupant Leaks…",
  "Navigating Stormy Waters…",
  "Neutralizing Shuriken Oxidization…",
  "Normalizing Power…",
  "Normalizing Social Network…",
  "Obfuscating Quigley Matrix…",
  "Optimizing Baking Temperature…",
  "Originating Ocean Currents…",
  "Over-Waxing Banisters…",
  "Overconstraining Dirty Industry Calculations…",
  "Partitioning City Grid Singularities…",
  "Partitioning Prose…",
  "Partitioning Social Network…",
  "Perfecting Playground Pieces…",
  "Performing A Sound Check…",
  "Perturbing Matrices…",
  "Pixalating Nude Patch…",
  "Polarizing Image Conduits…",
  "Polishing Water Highlights…",
  "Populating Empyreal Entities…",
  "Populating Lot Templates…",
  "Populating Yards with Bugs and Birds…",
  "Pre-fluffing Pillows…",
  "Pre-Inking Simoleon Plates…",
  "Predicating Predestined Paths…",
  "Predicting Pagoda Peaks…",
  "Predicting Puddle Prevalence…",
  "Predicting Weather Unpredictability…",
  "Prelaminating Drywall Inventory…",
  "Preparing a Tasty Grilled Cheese Sandwich…",
  "Preparing Bacon for Homeward Transportation…",
  "Preparing Captive Simulators…",
  "Preparing for Pops and Locks…",
  "Preparing Perfect Plumbing…",
  "Preparing Personal Spaces…",
  "Preparing Sprites for Random Walks…",
  "Preparing Vacation Days…",
  "Pressurizing Fruit Punch Barrel Hydraulics…",
  "Priming Mascot Mischief Coefficients…",
  "Prioritizing Landmarks…",
  "Projecting Law Enforcement Pastry Intake…",
  "Proscribing Plebeian Palates…",
  "Putting Down Toilet Seats…",
  "Randomizing Inhabitant Characteristics…",
  "Rasterizing Reputation Algorithms…",
  "Rasterizing Rodent Residences…",
  "Re-Activating Story Arc…",
  "Re-Inverting Career Ladder…",
  "Re-Re-Re-Re-Re-Reticulating Splines…",
  "Readjusting Emotional Weights…",
  "Readying Relaxation Receptors…",
  "Realigning Alternate Time Frames…",
  "Recomputing Mammal Matrix…",
  "Reconfiguring Genetic Algorithms…",
  "Reconfiguring User Mental Processes…",
  "Recruiting Snooty Food Judges…",
  "Recycling Hex Decimals…",
  "Redefining Family Values…",
  "Redistributing Resources…",
  "Rehearsing Dinner…",
  "Reinforcing Story Lines…",
  "Relaxing Splines…",
  "Remodeling Spline Reticulator…",
  "Removing Road Network Speed Bumps…",
  "Removing Texture Gradients…",
  "Removing Vehicle Avoidance Behavior…",
  "Renewing Urban Combinatorics…",
  "Replacing Wheel Bearings…",
  "Requisitioning Alumni Donations…",
  "Resolving GUID Conflict…",
  "Restocking Sim Inventories…",
  "Reticulated Splines for Sale: §2000…",
  "Reticulating 3-Dimensional Splines…",
  "Reticulating 4-D Splines…",
  "Reticulating Dog Show Object Splines…",
  "Reticulating Golden Splines…",
  "Reticulating Graduated Splines…",
  "Reticulating Ninja Splines…",
  "Reticulating Splines…",
  "Reticulating Splines Again…",
  "Reticulating Splines in the Zone…",
  "Reticulating Splines One Last Time…",
  "Reticulating Story Splines…",
  "Reticulating Underwater Splines…",
  "Reticulating Unreticulated Splines…",
  "Reticulator of Splines Reticulating…",
  "Retracting Phong Shader…",
  "Retrieving from Back Store…",
  "Reverse Engineering Image Consultant…",
  "Reverse-Engineering Party Scores…",
  "Rezoning Residual Residents…",
  "Roof = Roof(1/3*pi*r^2*h)",
  "Routing Neural Network Infanstructure…",
  "Scattering Rhino Food Sources…",
  "Scheduling Copious Catnaps…",
  "Scolding Splines for Reticulating…",
  "Scrubbing Terrain…",
  "Searching for Llamas…",
  "Securing Online Grades Database…",
  "Seeding Architecture Simulation Parameters…",
  "Sequencing Cinematic Specifiers…",
  "Sequencing Particles…",
  "Setting Advisor Moods…",
  "Setting Inner Deity Indicators…",
  "Setting Universal Physical Constants…",
  "Severing Civilization Connections…",
  "Shampooing Dirty Rugs…",
  "Simmering Swedish Meatballs…",
  "Simulating Program Execution…",
  "Simulating Sparkling Surfaces…",
  "Some Spline Reticulating Required…",
  "Sonically Enhancing Occupant-Free Timber…",
  "Space Ponies: Achieved",
  "Sparking Imaginations…",
  "Spawning Sights to See…",
  "Speculating Stock Market Indices…",
  "Spinning New Tunes…",
  "Splatting Transforms…",
  "Spooling IKEA Awesomeness…",
  "Spreading Rumors…",
  "Still Reticulating Splines…",
  "Stocking Clearance Racks…",
  "Stocking Ponds…",
  "Stocking Stylish Sinks…",
  "Stooping and Scooping…",
  "Stopping To Smell The Flowers…",
  "Storing Solar Energy…",
  "Stratifying Ground Layers…",
  "Strengthening Award Foundations…",
  "Stress-Testing POÄNG Chairs…",
  "Stuffing Genies Into Bottles…",
  "Sub-Sampling Water Data…",
  "Submerging Bedroom Furniture…",
  "Supplying Self-Serve Furniture Area…",
  "Sweetening Sixteens…",
  "Synthesizing Gravity…",
  "Synthesizing Natural Selection…",
  "Synthesizing Wavelets…",
  "Tabulating Spell Effectors…",
  "Tabulating Traits…",
  "Tailoring Trendy Threads…",
  "Taking Countertops for Granite…",
  "Teasing Teenage Hair-dos…",
  "Telling Splines to Reticulate More Quietly…",
  "Testing Test Subjects…",
  "Testing Underworld Telecommunications…",
  "Texture-Compositing Teddy Bears…",
  "Threading Fabric Compositors…",
  "Threading Sewing Needles…",
  "Time-Compressing Simulator Clock…",
  "Timing Temperature Transference…",
  "Training Team Mascots…",
  "Training Tour Guides…",
  "Transmitting Message Bottles…",
  "Turning On Turn-Ons…",
  "Twisting Spiral Staircases…",
  "Unable to Reveal Current Activity…",
  "Unexpectedly Reticulating Splines…",
  "Unfolding Foldy Chairs…",
  "Unfolding Helix Packet…",
  "Unloading Loading Screens…",
  "Updating Hotel Registry…",
  "Updating Vacancy Request Hotline…",
  "Upgrading Gadgets…",
  "Upholstering Sofas and Loveseats…",
  "Weathering Buildings…",
  "Wrangling All Wreckage…",
  "Writing Scrolling Startup String Text…",
  "Zeroing Crime Network…",
]

// A button application.js already sounds (its press and release): the action it starts adds none of its own
function pressable(e) {
  return !!e?.currentTarget?.closest?.(".btn, .btn-sm, .btn-md, .btn-xs, .pill, .resume__open")
}

// Motion skipped: asked for by the system, or under the loading shroud (nothing there's seen moving)
function still() {
  return matchMedia("(prefers-reduced-motion: reduce)").matches || !!document.querySelector(".app--loading")
}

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

// Clip colors follow what an animation does: creation/bring-in (blue), take-out (teal), highlight (purple), or change (yellow).
function clipKind(label, creates = false) {
  if (creates || label === "add" || /^(Create|Write|FadeIn|Grow|SpinIn|DrawBorderThenFill|ShowCreation|SpiralIn|AddText)/.test(label)) return "blue"
  if (/^(FadeOut|Uncreate|Unwrite|ShrinkToCenter)/.test(label)) return "teal"
  if (/^(Indicate|Circumscribe|Wiggle|Flash|ShowPassingFlash|FocusOn|ApplyWave)/.test(label)) return "purple"
  return "yellow"
}

function isWaitSection(s) {
  return !!s && (s.kind ? s.kind === "wait" : !s.clips?.length)
}

const capital = t => t.charAt(0).toUpperCase() + t.slice(1)
const seconds = f => (Number.isInteger(f) ? String(f) : f.toFixed(1)) + "s"

// Changes an element's content (apply), easing its height from what it was to what it now is rather than jumping;
// fade fades the new content in. With no apply it shrinks to nothing and fades out (then done). from: a height to
// start from (0, for one appearing).
function smoothHeight(node, apply, { from = null, fade = false, done = null } = {}) {
  const calm = still()
  const start = from ?? node.getBoundingClientRect().height
  node.getAnimations().forEach(a => a.cancel())
  if (apply) apply()
  if (calm) return done?.()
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

// The live Manim editor: CodeMirror, a canvas, a lane timeline, and a Pyodide
// worker in between that re-bakes the scene on every edit.
export default class extends Controller {
  static targets = ["shroud", "code", "error", "wrap", "stage", "undoBtn", "redoBtn", "tooltip", "play", "time", "total", "main", "zoom", "fold", "vbar", "hbar", "tlBody", "tlFrame", "rulerBox", "strip", "rulerHead", "plays", "out", "transport", "controls",
    "scene", "fps", "timeline", "laneNames", "lanes", "ruler", "waits", "playhead",
    "sceneName", "examples", "resumeMeta", "thumb", "scrub", "saved", "others", "exportButton",
    "shipButton", "devApprove", "shipDialog", "shipNote", "shipProgress", "shipGo",
    "exportDialog", "exportAbout", "exportProgress", "exportGo", "resolution", "resetCurrent"]
  static values = { worker: String, manim: String, tex: String, scenesUrl: String, scene: Object, scenes: Array, styles: Array }

  async connect() {
    // Each menu's "pointerdown outside" listener lives in one slot here, so re-opening a menu can't leak the old
    // listener onto the document (editor/menu_dock).
    this.dock = new OutsideDock(document)
    // Which control focus came to with a press of the pointer (not Tab): Space there still plays (key)
    // and which of the two ways of playing it's in now (noteMode)
    this.notePointer = e => { this.stopCoast(e); this.pointerAt = performance.now(); this.loopAtPress = !!this.loopShown && this.playTarget.contains(e.target); this.noteMode(e.target); this.deselectOnPress(e) }
    this.noteFocus = e => {
      this.clickFocused = performance.now() - (this.pointerAt ?? -Infinity) < 600 ? e.target : null
      this.noteMode(e.target)
    }
    window.addEventListener("pointerdown", this.notePointer, true)
    window.addEventListener("focusin", this.noteFocus, true)
    // (the first press or key makes the audio its sounds play through: editor/sounds.js)
    window.addEventListener("pointerdown", wakeSound, true)
    window.addEventListener("keydown", wakeSound, true)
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
    this.homeFrame = 0 // the home preview plays on its own clock, independent of the stage
    this.homeDragging = false
    this.homeClock = null
    this.playClock = { t: 0, frame: 0 }
    this.playMode = "preview" // or "timeline": see noteMode
    this.folding = load(FOLD_KEY, "on") !== "off" // the timeline's rows folded to what's in view (foldLanes): its toggle
    this.hoverLine = null
    this.pickedLine = null
    // The frame rate picked last time, if it's one the menu has (else its own default)
    const fps = load(FPS_KEY, null)
    if (fps && [...this.fpsTarget.options].some(o => o.value === fps)) this.fpsTarget.value = fps
    const height = load(RESOLUTION_KEY, null)
    if (height && [...this.resolutionTarget.options].some(o => o.value === height)) this.resolutionTarget.value = height
    this.zoomTarget.value = this.savedZoom(this.sceneValue.id)
    this.sayZoom()
    this.showFold()
    this.pps = ppsFromSlider(Number(this.zoomTarget.value), this.zoomWidth())
    // The scene being edited ({ id: null } until its first save makes it), and your others, newest first
    // base: the version of its code this tab has (its edited_at), sent with each save so another tab's isn't written over
    this.scene = { id: this.sceneValue.id ?? null, status: this.sceneValue.status ?? "making", seconds: this.sceneValue.seconds ?? 0, base: this.sceneValue.edited_at ?? null, example: !!this.sceneValue.example }
    this.scenes = this.scenesValue
    // The look the video renders in (Style tab): its styles by id, and which one this scene uses. The bake applies it.
    this.styleById = new Map((this.stylesValue || []).map(s => [s.id, s]))
    this.styleId = this.sceneValue.style_id ?? null
    this.readyStyleFont()
    this.minShipSeconds = this.sceneValue.min_ship_seconds ?? 3 * 3600
    // The open video's time, as each heartbeat counts it (heartbeat_controller)
    this.onTick = ({ detail }) => {
      if (detail.scene_seconds == null) return
      this.scene.seconds = detail.scene_seconds
      this.showShip()
    }
    window.addEventListener("heartbeat:tick", this.onTick)
    if (this.shrouded()) {
      // (nothing under it to be reached meanwhile: no keys, no focus, no clicks)
      for (const part of this.element.querySelectorAll(".app__bar, .app__main")) part.inert = true
      this.after("shroud", SHROUD_MAX_MS, () => this.liftShroud()) // (never kept out for good)
      this.muse(true) // (a random one from the first: a quick load never gets as far as the second)
      this.musing = setInterval(() => this.muse(), 1700)
    }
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
    this.fitStage = () => {
      const { width, height } = this.wrapTarget.getBoundingClientRect()
      // As big as fits, edge to edge. Its controls float in the gray beside it when that has room for Export (the wider
      // of the two); else they're a bar along the preview's bottom, and the video fits above that. Stacked, there's no
      // Export (app.css): play and the time, in the gray's lower left, are what need the room.
      const full = Math.min(width, (height * 16) / 9)
      // Stacked, the controls are always a bar along the preview's bottom (it holds the moved-down top-bar bits too:
      // bottombar_controller), never floating in the gray, so every narrow screen gets the same bottom bar.
      const float = !this.stackedQuery.matches && (width - full) / 2 >= this.outTarget.offsetWidth + 18 // 12px from the edge, and some air
      this.wrapTarget.classList.toggle("app__stage--float", float)
      this.wrapTarget.style.setProperty("--gutter", `${Math.max(0, (width - full) / 2)}px`) // (play, in the middle of it)
      const w = float ? full : Math.min(width, ((height - CONTROLS_BAR) * 16) / 9)
      this.wrapTarget.style.setProperty("--side", `${Math.max(0, (width - w) / 2)}px`)
      this.wrapTarget.style.setProperty("--stage-h", `${Math.max(0, height - (float ? 0 : CONTROLS_BAR))}px`)
      this.renderer.resize(Math.max(0, Math.floor(w)), Math.max(0, Math.floor((w * 9) / 16)))
      if (this.poster) Object.assign(this.poster.style, { width: `${Math.floor(w)}px`, height: `${Math.floor((w * 9) / 16)}px` })
      this.dirty = true
    }
    this.resizeObserver = new ResizeObserver(this.fitStage)
    this.resizeObserver.observe(this.wrapTarget)
    // The timeline wider or narrower (the window, or the code pane dragged): a second keeps its share of it
    this.zoomObserver = new ResizeObserver(() => {
      const w = this.viewWidth
      if (w === this.zoomSeenWidth) return
      this.zoomSeenWidth = w
      if (!this.store || this.retiming || this.scrubbing) return
      const body = this.tlBodyTarget, at = body.scrollLeft < 1 ? 0 : (body.scrollLeft + w / 2) / this.pps
      this.fitNames()
      this.fitZoom()
      if (!this.timelineDirty || this.renaming) return
      this.renderTimeline()
      body.scrollLeft = at ? Math.max(0, at * this.pps - w / 2) : 0
      this.sizeTrack()
      this.ownScrolled()
      this.dirty = true
    })
    this.zoomObserver.observe(this.tlBodyTarget)
    // The inspector, a band in the timeline (editor/inspector_band): clipped past the left rail on desktop, its place
    // read off the rows, the room for it made among them
    this.bandHost = el("div", "tl__band-clip")
    this.element.append(this.bandHost)
    this.band = new InspectorBand({ host: this.bandHost, calm: still, rect: a => this.bandRect(a), slot: (a, h) => this.bandSlot(a, h),
      inside: a => (this.stacked && a.name ? this.tlBodyTarget : null) })
    // Pane sizes as last dragged, kept in bounds as the window changes size
    this.fitSizes = () => { if (!this.stacked) this.applySizes(this.paneSizes) }
    this.fitSizes()
    window.addEventListener("resize", this.fitSizes)

    this.startWorker()
    // What the timeline does under your hand, kept to be read back (editor/recorder.js). Off unless asked for:
    // the page opened with ?rec=1, or tlRecord() in the console.
    this.rec = new Recorder(this)
    window.tlRecord = Object.assign(() => this.rec.start(), { stop: () => this.rec.stop(), dump: (from, count) => this.rec.dump(from, count), rec: this.rec })
    if (new URLSearchParams(location.search).get("rec") === "1") this.rec.start()
    this.tick = this.tick.bind(this)
    this.raf = requestAnimationFrame(this.tick)

    // CodeMirror is only needed here, so it loads with the editor instead of on every page
    const { createEditor } = await import("editor/code_editor")
    if (!this.element.isConnected) return
    const local = this.scene.id ? null : load(STORAGE_KEY, null)
    this.editor = createEditor(this.codeTarget, this.sceneValue.code ?? local ?? FIRST_EXAMPLE, {
      onChange: (code, u, restoredSelection) => {
        this.dispatch("changed", { detail: { code } })
        if (this.editNewPlay && this.editNewPlay.code !== code) this.editNewPlay = null
        // The timeline's lines follow the code till the next bake draws it again; back to the code it was drawn from
        // (an undo), it's as it was drawn, anything taken out meanwhile back too
        if (code === this.drawnCode) this.backToDrawn()
        else this.followEdit(u)
        if (restoredSelection !== undefined) {
          if (this.renaming) this.renaming.finish(false)
          if (this.picking) this.dropPicking()
          this.closeMenuDrawer(true)
          this.clearPick()
          this.dropUndo()
          if (restoredSelection) {
            this.pendingRestore = { code, ...restoredSelection }
            queueMicrotask(() => this.applyPendingRestore({ immediate: true }))
          } else {
            this.pendingRestore = null
          }
        } else if (this.pendingRestore && this.pendingRestore.code !== code) {
          this.pendingRestore = null
        }
        this.clearTimer("error")
        // An error's fix button holds places in the code as it was: once that changes they'd land in the wrong place,
        // so it goes, and the next bake's error brings one back for the code as it is
        this.errorTarget.querySelector(".app__error-fix")?.remove()
        if (!this.undoing) this.dropUndo() // the code's moved on: an undo now would take that back, not the delete
        if (!this.opening) this.edited()
        clearTimeout(this.debounce)
        this.debounce = setTimeout(() => this.requestRun(code), BAKE_DEBOUNCE_MS)
      },
      onPlayKey: () => this.userToggle(),
      onScrub: () => {
        clearTimeout(this.debounce)
        this.requestRun(this.editor.code)
      },
      onPipHover: line => this.pipHover(line),
      onPipLeave: () => this.pipLeave(),
      onPipClick: line => this.pickSound(this.pipVoice(line), () => this.pipClick(line)), // (a pip pressed; a click in the code is quiet)
      onCodeClick: (line, pos) => this.codeClicked(line, pos),
      onHistory: state => this.syncHistory(state),
      getSelection: () => this.captureSelection(),
      onCursorLine: line => {
        if (this.cursorLine !== line) {
          this.cursorLine = line
          this.cursorUnlit = false
          this.pickedLine = null
          this.dirty = true
          this.cursorMoved = true
          this.revealCursorClips()
        }
      },
    })
    this.syncHistory()
    this.watchPanes()
    // Writing gets the room (app.css .app--writing): typing in the code widens it, and focus leaving the code hands
    // the room back. Only typing: the cursor arriving from the canvas or the timeline just scrolls the code.
    const pane = this.codeTarget.closest(".app__pane--code")
    this.codeTarget.addEventListener("beforeinput", () => this.element.classList.add("app--writing"))
    pane.addEventListener("focusout", e => {
      // (a moment on: focus only passing through something, a bar opening as the code's clicked, comes straight back)
      if (pane.contains(e.relatedTarget)) return
      setTimeout(() => { if (!pane.contains(document.activeElement)) this.element.classList.remove("app--writing") })
    })
    // The aura only on arriving from the onboarding (AURA_KEY), and only till that video's first played through
    this.auraDone = load(AURA_KEY, null) == null
    forget([AURA_KEY])
    const openParts = load(OPEN_PARTS_KEY, null)
    if (openParts != null) {
      forget([OPEN_PARTS_KEY])
      try { this.editor.foldParts(JSON.parse(openParts)) } catch { /* not a list: leave it unfolded */ }
    }
    this.requestRun(this.editor.code)
    this.showShip()
    this.renderHome()
    if (!this.shrouded()) this.startProofAura() // (else as the shroud lifts)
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

  // Named one-shot timers in one map, so disconnect() clears every one by draining it (clearTimers) instead of a
  // hand-kept cascade a newly-added timer can be forgotten from — which is how a timer ends up firing on detached DOM
  // or a terminated worker. after(key, ms, fn) replaces any pending timer under that key; clearTimer cancels one.
  // These are the one-shots whose whole life is to fire once or be cleared. The rest are still fields of their own,
  // each cleared by hand in disconnect(): the typing and style debounces, saveTimer (save() clears it), stuckTimer,
  // unpeekTimer, exportedTimer, the sentinel codeAwayTimer, and the two intervals (auraTimer, musing).
  after(key, ms, fn) {
    this._timers ||= new Map()
    clearTimeout(this._timers.get(key))
    this._timers.set(key, setTimeout(() => { this._timers.delete(key); fn() }, ms))
  }

  clearTimer(key) {
    clearTimeout(this._timers?.get(key))
    this._timers?.delete(key)
  }

  clearTimers() {
    this._timers?.forEach(id => clearTimeout(id))
    this._timers?.clear()
  }

  disconnect() {
    this.stopCascade()
    this.clearTimers() // every one-shot routed through after(): see the note on after()
    this.blockTip?.remove()
    clearInterval(this.auraTimer); clearInterval(this.musing); clearTimeout(this.codeAwayTimer)
    if (this.touchElsewhere) document.removeEventListener("pointerdown", this.touchElsewhere, true)
    this.closeMenuDrawer?.(true)
    this.band?.destroy()
    this.bandHost?.remove()
    this.aura?.remove() // (over the page, not in the editor: it'd stay)
    this.proofAura?.remove()
    this.proofAura = null
    this.aura = null
    window.removeEventListener("pointerdown", wakeSound, true)
    window.removeEventListener("keydown", wakeSound, true)
    window.removeEventListener("pointerdown", this.notePointer, true)
    window.removeEventListener("focusin", this.noteFocus, true)
    this.rec?.stop()
    if (window.tlRecord?.rec === this.rec) delete window.tlRecord
    cancelAnimationFrame(this.raf)
    clearTimeout(this.debounce) // the typing-bake debounce stays explicit (hot path, many clear sites)
    clearTimeout(this.styleDebounce); clearTimeout(this.stuckTimer); clearTimeout(this.exportedTimer)
    this.stopUnpeek()
    this.resizeObserver.disconnect()
    this.zoomObserver?.disconnect()
    this.groupRowsObserver?.disconnect()
    window.removeEventListener("resize", this.fitSizes)
    this.closeAddMenu()
    this.closeEditMenu()
    window.removeEventListener("pagehide", this.onPageHide)
    window.removeEventListener("online", this.onOnline)
    window.removeEventListener("beforeunload", this.onBeforeUnload)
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

  // A clip or play the playhead's over, as a progress bar: lit, and filling from its left as far as the playhead's
  // got through it (--pass, 0 to 1, set with the playhead: placeHead). Carried off its end going forwards (playing, or
  // a short step: not a jump from far away), it pops, a flash and a bump (--done), and stays filled (--past) for as
  // long as the playhead's beyond it; gone back before its end, the fill goes out.
  passOver(item, base, frame, was) {
    const { el, start, end } = item
    const on = frame >= start && frame < end
    const past = frame >= end
    const pop = item.on && !on && past && was < end && frame - was <= Math.max(2, (this.store?.fps ?? 30) / 3)
    // (again from the start, if it was still popping: taken off and the style settled before it goes from lit to
    // played through, so that moment never shows a clip played through with no pop)
    if (pop && el.classList.contains(`${base}--done`)) { el.classList.remove(`${base}--done`); void el.offsetWidth }
    el.classList.toggle(`${base}--on`, on)
    // (played through: its fill kept, full, till the playhead goes back before its end)
    if (past !== !!item.past) { item.past = past; el.classList.toggle(`${base}--past`, past) }
    if (pop) {
      el.classList.add(`${base}--done`)
      clearTimeout(item.doneTimer)
      item.doneTimer = setTimeout(() => el.classList.remove(`${base}--done`), 700)
    }
    item.on = on
  }

  // Two ways of playing, kept apart. "preview": from the preview pane (its play button, the video) or the code, the
  // whole video, start to end, ignoring any loop the timeline has (but a click in the code that picks something in
  // the timeline loops it, as a click there would: codeClicked). "timeline": working in the timeline or one of its
  // bars, play loops what's being worked on: the edited play (loopRange), else the play the playhead is in. Which it
  // is follows focus, and presses: where the last one went. (The rows folding is the timeline's own: toggleFold.)
  noteMode(target) {
    if (!(target instanceof Element)) return
    const mode = target.closest(".app__timeline, .tl__menu") ? "timeline"
      : target.closest(".app__stage, .cm-editor") ? "preview" : null
    if (mode) this.setPlayMode(mode)
  }

  setPlayMode(mode) {
    if (this.playMode === mode) return
    this.playMode = mode
    this.autoLoop = null
    this.playClock = { t: performance.now(), frame: this.frame } // carrying on from here, by the new rule
    this.dirty = true
  }

  // The loop a play in the timeline goes round: the play being worked on, else the one the playhead is in (moved out
  // of it, by a click on the ruler say, the one it's in now). Playing from the preview: none.
  // With nothing selected in the timeline, it simply plays on, as from the preview.
  get loop() {
    if (this.playMode !== "timeline") return null
    if (this.loopRange) return this.loopRange
    const a = this.autoLoop
    if (a && this.frame >= a[0] && this.frame < a[1] && this.timelineSelected(a)) return a
    const s = this.store?.sectionAt(this.frame)
    return (this.autoLoop = s && this.timelineSelected([s.start, s.end]) ? [s.start, s.end] : null)
  }

  // Something selected in the timeline, as it shows it: a bar open (an animation's, a thing's, an insert's, an add's),
  // a spot picked, a row picked by its name, or clips lit as the cursor's line's in the play ([start, end]) to go round
  // (lit in another play, they're not what this one's for)
  timelineSelected([start, end]) {
    if (this.editMenu || this.makeMenu || this.addMenu || this.picked || this.pickedLane) return true
    const lit = (list, cls) => (list ?? []).some(i => i.start < end && i.end > start && i.el.classList.contains(cls))
    return lit(this.clipEls, "clip--cursor") || lit(this.playEls, "tl__playblock--cursor")
  }

  setPlaying(p) {
    const { store } = this
    this.playAfterGlide = false
    if (p) this.glide = null
    if (p && store && store.done && this.frame >= store.length - 1) this.setFrame(0)
    this.playing = p
    if (p && this.playMode !== "timeline" && !this.auraDone && !this.shrouded()) { this.auraDone = true; this.clearTimer("auraWait"); this.auraOut() }
    this.loopShown = null // (showLoop draws the button afresh)
    this.playClock = { t: performance.now(), frame: this.frame }
    this.element.classList.toggle("app--playing", !!p) // (app.css: what moves only while it plays)
    this.playGlyph(p ? "❚❚" : "▶")
    // What a press will do, said (the glyph alone isn't read out as anything)
    this.playTarget.setAttribute("aria-label", p ? "Pause" : "Play")
    this.playTarget.title = `${p ? "Pause" : "Play"} (space; ⌘/Ctrl+Enter in the code)`
  }

  tick(now) {
    const { store } = this
    if (this.glide && !this.playing) this.stepGlide(now)
    if (this.playing && store) {
      // advance() (editor/playback, golden-tested) decides what this tick means at the video's edges — its loop, its
      // end, a bake still catching up; the side effects (the sweep, pausing, reseeding the clock) are applied here.
      const step = advance({ now, playClock: this.playClock, store, loop: this.loop })
      if (step.loopReset) this.headJump() // no sweep back: it fades out where it was and in at the start
      this.setFrame(step.frame)
      if (step.stop) this.setPlaying(false) // the end of a finished video
      if (step.playClock) this.playClock = step.playClock // a loop reset, or buffering: wait for the bake to catch up
    }
    this.stepHome(now)
    if (this.timelineDirty && !this.renaming && !this.gapHeld) {
      this.renderTimeline() // not under a name being typed: it waits
      this.foldKey = null // new rows: folded again to what's in view
      // A pip by each line of the code with something in the timeline: a play or wait, a clip, a row's thing made there
      this.timelineLines = new Set([
        ...(this.store?.sections ?? []).map(s => s.line),
        ...(this.laneData ?? []).flatMap(l => [l.line, ...l.clips.map(c => c.line)]),
      ].filter(Boolean))
      // Each pip coloured as what it's for: a clip's line its clip's colour, a play's its first clip's, a wait's
      // grey, a row's thing made there white (the first of those that fits)
      const kinds = new Map()
      for (const l of this.laneData ?? []) for (const c of l.clips) if (c.line && !kinds.has(c.line)) kinds.set(c.line, clipKind(c.label))
      for (const s of this.store?.sections ?? []) if (s.line && !kinds.has(s.line)) kinds.set(s.line, s.clips.length ? clipKind(s.clips[0].label) : "muted")
      for (const l of this.laneData ?? []) if (l.line && !kinds.has(l.line)) kinds.set(l.line, "ink")
      this.editor?.setTimelineLines([...this.timelineLines].map(n => [n, kinds.get(n) ?? null]))
      if (this.folding || this.foldEasing) this.foldLanes()
      this.openNewClip()
      this.revealAdded()
    }
    if (!this.timelineDirty && !this.renaming && !this.gapHeld) {
      this.openNewPlay()
      this.applyPendingRestore()
    }
    if (this.dirty) this.draw()
    else this.placeHead() // (between frames: playing, gliding, pushed by a scroll, it moves on smoothly)
    if (this.aura) this.placeAura()
    this.showTimelineFocus()
    if (this.revealPending && !this.timelineDirty) { this.revealPending = false; requestAnimationFrame(() => requestAnimationFrame(() => this.liftShroud())) }
    this.keepHead(now)
    this.placeBars()
    this.foldPlaying()
    this.perkPips()
    this.followLanes()
    this.showLoop()
    if (this.folding || this.foldEasing) this.foldLanes() // (each frame: what's in view, and what's picked, change with no redraw; and while one eases)
    this.closeRowless()
    this.placeBand() // (with its row, wherever this frame's put it)
    if (this.undoNote) this.liftUndo()
    this.raf = requestAnimationFrame(this.tick)
    if (this.rec.on) { try { this.rec.frame() } catch (err) { this.rec.failed(err) } }
  }

  draw() {
    const { store, frame } = this
    this.dirty = false
    // A value changed while paused: the one frame baked for it (requestSeek), until a whole bake newer than it lands
    const shot = this.seekShot
    const seeking = !this.playing && shot && shot.at === frame && shot.seq > (store?.runId ?? 0)
    const src = seeking ? shot : store
    let shown = seeking ? shot.frame : store?.frames[frame]
    // A thing being dragged in the preview (or just let go, until its new code is baked and on screen)
    const d = this.stageDrag
    if (d && (d.code != null && src?.code === d.code && store?.frames[frame])) this.stageDrag = null
    else if (shown && d?.moved && (d.dx || d.dy)) shown = this.renderer.adjusted(shown, d.line, { dx: d.dx, dy: d.dy })
    this.renderer.setBodyFont(src?.font ?? "") // the style's body font (empty = the serif default)
    this.renderer.draw(shown, src?.strings ?? [], src?.background ?? "#000", { hoverLine: this.hoverLine, overLine: this.overLine, focus: this.focus })
    const fps = store?.fps ?? 30
    const total = store?.length ?? 0
    this.timeTarget.textContent = (frame / fps).toFixed(2)
    this.totalTarget.textContent = (total / fps).toFixed(2)
    this.headDrawnAt = null // (the clips may be new, or another one lit: each fill set afresh)
    this.placeHead()
    const sec = store?.sectionAt(frame)
    // (deselect: its things not lit until it moves. A spot picked to add to, a row being edited, or the add, new-play
    // or category selector open: that's what's selected now, not what the cursor's on, which stays where it was in the code)
    const lane = this.pickedLane
    const cursor = this.cursorUnlit || this.picked || this.addMenu || this.picking || lane ? null : this.cursorLine
    const fallbackLine = (!lane && !this.makeMenu?.playLine && !this.makeMenu?.groupKey && this.pickedLine) || cursor
    const was = this.passFrame ?? frame
    this.passFrame = frame
    for (const c of this.clipEls ?? []) {
      this.passOver(c, "clip", frame, was)
      // A clip being edited: just it (its play's bar is lit too). Editing a row selects only the row, not its clips.
      const e = this.editing
      c.el.classList.toggle("clip--cursor", e ? c.lane === e.lane && c.line === e.line : c.line === fallbackLine)
    }
    const rows = this.lanesTarget.children
    ;(this.laneData ?? []).forEach((l, i) => rows[i]?.classList.toggle("tl__lane--picked", !!lane && l.name === lane))
    this.drawColumnPick()
    for (const n of this.nameEls ?? []) {
      n.el.classList.toggle("tl__name--cursor", n.line === cursor)
      // The row being worked on (a spot picked on it, a clip on it, or the row itself): its name bright white
      const busy = this.picked?.name ?? this.editing?.lane ?? lane
      n.el.classList.toggle("tl__name--active", !!busy && n.el.dataset.editorNameParam === busy)
    }
    for (const b of this.playEls ?? []) {
      this.passOver(b, "tl__playblock", frame, was)
      b.el.classList.toggle("tl__playblock--cursor", b.line === (this.editing?.line ?? fallbackLine))
      b.el.classList.toggle("tl__playblock--hover", b.line === this.hoverLine)
      b.el.classList.toggle("tl__playblock--picked", b.line === this.makeMenu?.playLine)
    }
    for (const g of this.groupEls ?? []) g.el.classList.toggle("tl__group--picked", `${g.line}:${g.index}` === this.makeMenu?.groupKey)
    this.editor?.setMarks({ playing: sec?.line ?? null, hover: this.hoverLine, picked: this.pickedLine })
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
      l.clips.push({ label: c.label.replace(/^\.animate\./, ""), animate: c.label.startsWith(".animate."), start: c.start, end: c.end, line: s.line, section: i, group: c.group ?? null })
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
    return this.laneData.map(l => l.clips.map(c => this.clipProps(c, l.name)).join(",")).join("|")
  }

  // How a lane's thing is made (editor madeAt): { fn, args }, or null
  madeOf(lane) {
    return lane.line ? this.editor?.madeAt(lane.line, lane.name) ?? null : null
  }

  laneFn(name) {
    const lane = this.laneData?.find(l => l.name === name && !l.unnamed)
    return lane ? this.madeOf(lane)?.fn ?? null : null
  }

  // What a clip shows after its name: what's set on its animation (Rotate 90°, move_to (2.5, -1), FadeOut (0, 1)).
  // Creation clips show only their animation's own properties, not the row's. Its run_time is the plays bar's.
  clipProps(c, lane) {
    const parts = []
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
        const v = m.args.items.find(i => !i.name) ?? m.args.items[0]
        if (v) parts.push(summary(v.name ?? METHOD_ARG[m.name] ?? m.name, v.text))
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

  // A row's label: its type's icon and its name, one button behind the lanes that opens the inspector on the row
  // (nameClick). A thing no variable holds (a copy TransformFromCopy makes) has no name to rename or animate, nor an
  // icon: its name in italic, and a click opens the inspector on its first animation, all there is of it to change.
  nameButton({ name, line, unnamed, clips }) {
    const b = el("button", `tl__name${unnamed ? " tl__name--unnamed" : ""}`)
    const fn = unnamed ? null : this.madeOf({ name, line })?.fn
    if (!unnamed) b.append(iconEl(fn))
    b.append(el("span", "tl__name-text", name))
    b.title = unnamed ? `${name} · first on line ${line}. Give it a name in the code to animate it here.` : `${name}${fn ? ` · ${typeInfo(fn)?.label ?? fn}` : ""} · line ${line}`
    // Made and then never used: nothing can put it on screen (an empty row is otherwise often a Transform's target,
    // which is seen, under the thing it turns from)
    if (!unnamed && !clips?.length && this.unusedAfter(name, line)) {
      b.classList.add("tl__name--unseen")
      b.title = `${name} · line ${line}. Made, but nothing puts it on screen: animate it in with the + in its row, or self.add(${name}).`
    }
    b.dataset.action = `editor#nameClick pointerenter->editor#nameHover pointerleave->editor#nameUnhover`
    // (a band of folded rows now: clicked, every row shows, not this row picked: openStrip)
    b.addEventListener("click", e => { if (this.openStrip(b)) { e.stopImmediatePropagation(); e.preventDefault() } }, true)
    b.dataset.editorLineParam = line
    b.dataset.editorNameParam = name
    // Reached with Tab, its row lights: a clip may be over the label itself
    for (const [ev, on] of [["focus", true], ["blur", false]]) b.addEventListener(ev, () => {
      this.lanesTarget.children[this.nameEls?.findIndex(n => n.el === b)]?.classList.toggle("tl__lane--named", on && b.matches(":focus-visible"))
    })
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
    // The category-selector's provisional rows live in the lanes/names columns but aren't real laneData; a rebuild's
    // replaceChildren would wipe them mid-pick. Hold off (timelineDirty stays set) and rebuild once the pick closes.
    if (this.picking?.mode === "new") return
    this.timelineDirty = false
    // (drawn afresh, from this code: nothing moved or taken out yet. backToDrawn, an undo back to it)
    this.drawnCode = this.store?.code ?? null
    this.drawnSaid = null
    this.goneEls = null
    const { store } = this
    if (!store) return
    const total = Math.max(1, store.length)
    const px = f => `${this.px(f)}px`
    const lanes = this.lanes()
    this.laneData = lanes

    // (as drawn: a bake under way swaps the store for one with only the plays baked so far, while a run_time's
    // change holds this drawing, previewRetime)
    this.tlSections = store.sections.map(s => ({ start: s.start, end: s.end, line: s.line, groups: s.groups }))
    this.tlLength = store.length
    if (this.rec?.on) this.rec.sections("renderTimeline")
    this.waitEls = []
    this.waitsTarget.replaceChildren(...store.sections.filter(s => isWaitSection(s)).map(s => {
      const w = el("div", "tl__wait")
      w.style.left = px(s.start)
      w.style.width = px(s.end - s.start)
      this.waitEls.push({ el: w, start: s.start, end: s.end, section: store.sections.indexOf(s) })
      return w
    }))
    // (a picked play's bands kept as they are, lit or fading: drawColumnPick moves them)
    this.waitsTarget.prepend(...(this.colPicks ?? []).filter(Boolean))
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
      // (a name for it, read out: the + itself has no words)
      const s = store.sections[section]
      p.setAttribute("aria-label", before ? "Add a play at the start"
        : `Add a play after the ${isWaitSection(s) ? "wait" : "play"} on line ${s?.line}`)
      this.stripTarget.append(p)
      return p
    }
    this.stripTarget.querySelectorAll(".tl__pip").forEach(p => p.remove())
    this.pipPerkKey = null // (perkPips marks the new ones)
    if (store.sections.length) pip(0, true, 0)
    this.dividerEls = store.sections.flatMap((s, i) => {
      const d = el("div", "tl__divider")
      d.style.left = px(s.end)
      this.waitsTarget.append(d)
      return [{ el: d, start: s.end, end: s.end, section: i, edge: true }, { el: pip(i, false, s.end), start: s.end, end: s.end, section: i, edge: true }]
    })
    this.playEls = store.sections.map((s, i) => {
      const wait = isWaitSection(s)
      const label = wait ? "wait" : s.clips.length ? s.label : "empty play"
      const b = el("div", `tl__playblock${wait ? " tl__playblock--wait" : ""}`)
      b.style.left = px(s.start)
      b.title = `line ${s.line}: ${label}. Click to edit it; drag its right edge to change how long it takes.`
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
      handle.setAttribute("aria-label", `How long line ${s.line} takes (${label})`)
      handle.setAttribute("aria-valuemin", "0.1")
      handle.setAttribute("aria-valuenow", String(secs))
      handle.setAttribute("aria-valuetext", `${secs} second${secs === 1 ? "" : "s"}`)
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
    this.redrawEls = [] // (always_redraw lines: previewRetime moves them)
    this.blockedEls = [] // (cells where nothing can be added: shaded dark, static)
    const fresh = [] // the clip just added from the timeline's menu, which grows in
    // (the row picked by its name made picked, so nothing eases in again: draw's toggles find it so already)
    const pickedLane = this.pickedLane
    this.laneNamesTarget.replaceChildren(...lanes.map(l => {
      const name = this.nameButton(l)
      this.nameEls.push({ el: name, line: l.line })
      return name
    }))
    this.fitNames()
    this.lanesTarget.replaceChildren(...lanes.map((l, r) => {
      const row = el("div", `tl__lane${pickedLane && l.name === pickedLane ? " tl__lane--picked" : ""}${l.unnamed ? " tl__lane--blocked" : ""}`)
      if (!l.unnamed && this.editor) {
        for (let i = 0; i < store.sections.length; i++) {
          const s = store.sections[i]
          if (!this.nameUsableAt(l, s.line) || isWaitSection(s) || !this.spotFor(r, l, i)?.join) {
            const b = el("div", "tl__no")
            b.style.left = `${s.start ? this.px(s.start) - 1 : 0}px`
            b.style.width = `${this.px(s.end - s.start) + (s.start ? 1 : 0)}px`
            row.append(b)
            this.blockedEls.push({ el: b, start: s.start, end: s.end, section: i })
          }
        }
      }
      const made = this.madeOf(l)
      // Made with always_redraw: it moves with no clip of its own (a dot following a ValueTracker), so a dotted line
      // marks while it's on screen doing that: from its first clip (where it comes in) to the last play it's still on
      // screen at the end of. Not after a FadeOut, when it's gone.
      const onUntil = Math.max(-Infinity, ...(this.store?.sections ?? []).filter(s => s.on_end?.includes(l.name)).map(s => s.end))
      const firstEnd = l.clips.length ? Math.min(...l.clips.map(c => c.end)) : Infinity
      if (l.redraw && onUntil > firstEnd) {
        const r = el("div", "tl__redraw")
        r.style.left = px(firstEnd)
        r.style.width = px(Math.min(onUntil, total) - firstEnd)
        r.append(el("span", "tl__redraw-label", "always_redraw"), el("span", "tl__redraw-line"))
        row.append(r)
        this.redrawEls.push({ el: r, lane: l.name, from: firstEnd, to: onUntil })
      }
      const first = l.clips.reduce((a, c) => (!a || c.start < a.start ? c : a), null) // where it comes in
      for (const c of l.clips) {
        const clip = el("div", `clip clip--${clipKind(c.label, c === first || !!c.add)}`)
        clip.style.left = px(c.start)
        clip.dataset.editorLineParam = c.line
        const displayName = formatClipChainLabel(c.label, c.animate)
        const label = el("span", "clip__label", displayName) // its length is in the plays bar, with its play's
        const props = this.clipProps(c, l.name)
        const propsEl = props ? el("span", "clip__props", ` ${props}`) : null
        if (propsEl) label.append(propsEl)
        clip.title = `line ${c.line}: ${displayName}${props ? ` ${props}` : ""}` // all of it, however much shows
        clip.append(label)
        // Its own length, by its right edge (retimeClip): shown or not as the code says (markTimed)
        let handle = null
        if (!c.add && c.section != null) {
          handle = el("span", "clip__handle")
          handle.dataset.action = "pointerdown->editor#retimeClip"
          handle.title = `Drag to change how long this takes (its own run_time, line ${c.line})`
          clip.append(handle)
        }
        row.append(clip)
        if (this.newClip && !c.add && l.name === this.newClip.lane && c.line === this.newClip.line) fresh.push(clip)
        const entry = { el: clip, start: c.start, end: c.end, section: c.section, line: c.line, label, lane: l.name, name: c.label, displayName, animate: !!c.animate, add: !!c.add, creates: c === first, parts: props ? props.split(" · ") : [], propsEl, group: c.group ?? null, handle }
        this.clipEls.push(entry)
        // What the add menu is previewing (its preview's own clip): still provisional, as its ghost was (dashed for a
        // new play), only now with what it would add on it
        if (this.isPendingClip(clip)) clip.classList.add("clip--pending", ...(this.picked?.mode === "new" ? ["clip--pending-new"] : []))
        // From the keyboard too: Tab to it, Enter or Space opens its bar (as a click does); one only added has none
        if (!c.add) {
          const fps = store.fps
          clip.tabIndex = 0
          clip.setAttribute("role", "button")
          clip.setAttribute("aria-label", `${displayName} ${l.name}${props ? ` ${props}` : ""}, line ${c.line}, ${(c.start / fps).toFixed(1)} to ${(c.end / fps).toFixed(1)} seconds`)
          clip.addEventListener("keydown", e => {
            if (e.key.startsWith("Arrow")) {
              e.preventDefault()
              e.stopPropagation() // not a frame's step
              return this.focusClipFrom(entry, e.key)
            }
            if (e.key !== "Enter" && e.key !== " ") return
            if (e.key === " " && entry.el.contains(this.clickFocused)) return
            e.preventDefault()
            e.stopPropagation() // Space here opens it, not play
            if (!e.repeat) this.pickSound(entry.el, () => this.openEditMenu(entry))
          })
        }
      }
      return row
    }))
    // The inspector's room among the new rows as it was among the old, before anything measures them: no easing in
    if (this.band.anchor) this.bandSlot(this.band.anchor, this.bandHeight)
    this.band.place()
    this.placePluses()
    this.trackWidth = null
    this.sizeTrack()
    for (const c of this.clipEls) this.sizeClip(c, c.end - c.start)
    for (const b of this.playEls) this.sizePlay(b, b.end - b.start)
    this.markTimed()
    this.previewRetime()
    if (shown) lanes.forEach((l, k) => { if (!shown.has(l.name)) growIn(this.nameEls[k].el, this.lanesTarget.children[k]) })
    if (fresh.length) {
      this.newClip = null
      if (!still()) {
        for (const c of fresh) c.animate([{ opacity: 0, transform: "scaleX(.3)" }, { opacity: 1, transform: "none" }],
          { duration: 260, easing: "cubic-bezier(.2, .7, .3, 1)" })
      }
    }
    // The picked spot, again on the lanes just drawn (if its lane and block are still there)
    if (this.picked && !this.previewing) { // (a preview's timeline is the menu's own doing: the spot stays as it was)
      const row = lanes.findIndex(l => l.name === this.picked.name)
      if (this.picked.replace) {
        const s = store.sections[this.picked.section]
        if (row >= 0 && s?.line === this.picked.replace.line) {
          const turns = store.sections.filter(x => x.line === s.line)
          this.picked.row = row
          this.picked.join = {
            ...this.picked.join,
            start: s.start, end: s.end, label: s.label, shown: s.on_start ?? null,
            repeats: turns.length, blocks: turns.map(x => [x.start, x.end]),
          }
          this.drawGhost()
        } else this.clearPick()
      } else {
        const spot = row >= 0 && store.sections.length > this.picked.section ? this.spotFor(row, lanes[row], this.picked.section) : null
        if (spot && (spot.join || spot.after)) {
          spot.mode = spot[this.picked.mode === "join" ? "join" : "after"] ? this.picked.mode : spot.join ? "join" : "new"
          spot.at = this.picked.at // the moment clicked
          if (spot.after && this.picked.after?.duration != null) {
            spot.after.duration = this.picked.after.duration
            spot.after.runTime = this.picked.after.runTime ?? null
          }
          this.picked = spot
          this.drawGhost()
        } else this.clearPick()
      }
    }
    if (this.mark && this.addMenu) this.drawMark() // the menu's mode on the new clips (after the spot's own ghost)
    this.drawGroups()
    if (this.pipLine != null) this.lightPip(this.pipLine) // (a pip pointed at all the while: its things lit again)
    for (const m of [this.makeMenu, this.editMenu, this.addMenu]) if (m) this.refreshLead(m) // (read off the rows)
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
      const pad = 0 // its dashed edge lies right on its clips' edges, over them (not a margin out)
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
    // A group's bar opened before the bake that has it: its clips answer now it's here (cascadeGroup)
    const p = this.pendingCascade
    if (p && this.bakeIsCurrent()) {
      this.pendingCascade = null
      if (this.makeMenu?.groupKey === `${p.line}:${p.index}`) requestAnimationFrame(() => this.cascadeGroup(p.line, p.index))
    }
    // Rows grow in (a new thing's) and change height (a value's curve): the brackets follow them
    if (!this.groupRowsObserver) {
      this.groupRowsObserver = new ResizeObserver(() => this.placeGroups())
      this.groupRowsObserver.observe(this.lanesTarget)
    }
  }

  // Each bracket from its first row's top to its last row's bottom, as they are now
  placeGroups() {
    const rows = [...this.lanesTarget.children].filter(r => !r.classList.contains("tl__lane--newrow")) // (a row being added: not one of theirs)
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
  openGroupMenu(line, index, { again = false, enter } = {}) {
    const editor = this.editor
    if (!editor || !this.store) return
    if (this.makeMenu?.groupKey === `${line}:${index}` && !again) return // already open on it
    this.closeEditMenu(true)
    this.closeAddMenu(true)
    this.closeMakeMenu(true)
    this.clearPick()
    this.dirty = true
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
    this.menuDone(menu)
    menu.commit = () => { sound("whisper", s => s.chime([4, 2], .06)); this.closeMakeMenu() } // (Done: two bells settling)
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
          editor.change({ from: g.from, to: g.to, insert: inner }, {
            isolate: true,
            historySel: { before: { kind: "group", line, index }, after: { kind: "none" } },
          })
          sound("notable", s => s.chime([7, 4, 9], .06))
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
    } else {
      menu.classList.add("tl__menu--bare") // (nothing to change: the words say why)
      this.menuStage(menu, [])
    }
    // Opened right after grouping, before the run that times the new group: its length was a guess. When that run
    // comes in, the sentence says the real one too (as the chips do), unless it's showing something pointed at.
    const refreshArgs = menu.refreshArgs
    menu.refreshArgs = () => {
      refreshArgs?.()
      if (menu.title === shown) menu.say(menu.settled())
    }
    const say = menu.say
    let shown = null
    menu.say = text => { say(text); shown = text === menu.settled() ? text : null }
    menu.say(menu.settled())
    this.makeMenu = menu
    menu.focusLine = line
    this.showPickedLine(line)
    // (under the last of its rows; before the new group bakes, derive rows from the play's clips so selection moves
    // straight from the plays bar down to the group bracket)
    const sec = this.store.sections.find(s => s.line === line)
    const laneRows = (sec?.clips ?? []).map(c => this.laneData?.findIndex(l => l.name === c.lane) ?? -1).filter(i => i >= 0)
    const rows = this.groupEls?.find(g => g.line === line && g.index === index && g0?.fn === r0?.fn)?.rows
      ?? (laneRows.length ? [Math.min(...laneRows), Math.max(...laneRows)] : null)
    const r = ran() ?? sec
    const anchor = rows ? { at: "under", name: this.laneData[rows[1]]?.name } : { at: "top" }
    if (anchor.name) this.keepLaneInView(anchor.name)
    const targetScroll = r ? this.centerSpanInView(r.start, r.end) : this.tlBodyTarget.scrollLeft
    this.dockMenu(menu, () => this.closeMakeMenu(), anchor, {
      enter,
      pos: r ? (r.start + r.end) / 2 : null,
      onMount: () => {
        const t = this.groupEls?.find(g => g.line === line && g.index === index)?.el ?? this.playEls?.find(p => p.line === line)?.el
        if (t) this.centerBandUnder(t, menu, this.tlBodyTarget.scrollLeft - targetScroll)
      },
    })
    if (r) this.glideTo(r.start)
    this.dirty = true
    this.dock.show("make", ev => this.pressedAway(ev, ".tl__strip, .tl__group-tab", () => this.closeMakeMenu()))
    this.cascadeGroup(line, index)
  }

  // A group picked: what's in it answers one after another, in the order they start, each clip glowing for a
  // moment as its note plucks, walking up the scale (a strum across the group). Any group: LaggedStart's members
  // spread out as they're staggered, an AnimationGroup's (all at once) come in a quick run. Its members are the clips
  // of its play on its rows, inside its span (a group in it, too). Found again at each note, as the timeline may
  // have been drawn anew meanwhile.
  cascadeGroup(line, index) {
    this.stopCascade()
    // Opened right after grouping, the bake is still the code before it (another group, or none, at this index): it
    // waits for the bake of the code as it is (drawGroups)
    if (!this.bakeIsCurrent()) { this.pendingCascade = { line, index }; return }
    const g = this.store?.sections.find(s => s.line === line)?.groups?.[index]
    if (!g) return
    const inside = c => !c.add && c.line === line && g.lanes.includes(c.lane) && c.start >= g.start && c.end <= g.end
    const rowOf = name => (this.laneData ?? []).findIndex(l => l.name === name)
    const members = (this.clipEls ?? []).filter(inside)
      .sort((a, b) => a.start - b.start || rowOf(a.lane) - rowOf(b.lane))
      .map(c => ({ lane: c.lane, start: c.start }))
    if (!members.length) return
    const span = Math.max(1, g.end - g.start)
    // The whole strum resolves within about twice a normal clip flash: squeeze the stagger into roughly half a flash so
    // the last member fires by ~SPREAD and, with its own flash tail (FLASH_MS, .clip--answer in app.css), the ripple is
    // over by ~2× a flash. Keeps LaggedStart/Succession a quick ripple rather than a slow sweep.
    const FLASH_MS = 550 // keep in sync with .clip--answer in app.css
    const SPREAD = FLASH_MS * 0.6 // ~330ms from first flash to last
    const gap = Math.min(30, SPREAD / members.length) // ms between neighbours, at the least
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches
    members.forEach((m, i) => {
      const when = Math.max(i * gap, ((m.start - g.start) / span) * SPREAD) // as staggered as it plays, compressed
      this.cascadeTimers.push(setTimeout(() => {
        const c = this.clipEls?.find(c => inside(c) && c.lane === m.lane && c.start === m.start)
        if (!c) return
        if (i < 12) sound("whisper", s => s.strum(i, panAt(c.el.getBoundingClientRect().left + c.el.offsetWidth / 2)))
        if (reduced) return
        c.el.classList.remove("clip--answer")
        void c.el.offsetWidth // (again from the start, if it was still glowing)
        c.el.classList.add("clip--answer")
        // (its own animation's end: not the fill's, on ::before, nor another's)
        const end = e => {
          if (e.animationName !== "clip-answer" || e.pseudoElement) return
          c.el.removeEventListener("animationend", end)
          c.el.classList.remove("clip--answer")
        }
        c.el.addEventListener("animationend", end)
      }, when))
    })
  }

  stopCascade() {
    for (const t of this.cascadeTimers ?? []) clearTimeout(t)
    this.cascadeTimers = []
    this.pendingCascade = null
  }

  // The bake on show is of the code as it is now (not one still to come, nor a preview's)
  bakeIsCurrent() {
    const st = this.store
    return !!st?.done && !st.preview && st.code === this.editor?.code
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
    const up = ev => {
      handle.removeEventListener("pointermove", move)
      handle.classList.remove("app__split--on")
      main.classList.remove("app__main--resizing")
      document.body.style.cursor = ""
      if (px != null && ev?.type === "pointerup") sound("whisper", s => s.footstep(false)) // (set down: a soft low step)
      if (px != null) {
        const room = size === "left" ? box.width : box.height
        this.paneSizes = { ...this.paneSizes, [size]: Math.round((px / room) * 1000) / 1000 }
      }
      this.sizeTrack?.()
      this.sayDivider(handle, size)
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
    const now = size === "left" ? h.left + h.width / 2 - box.left - rail
      : parseFloat(getComputedStyle(this.mainTarget).getPropertyValue("--tl")) || box.bottom - (h.top + h.height / 2)
    const px = this.clampSize(size, e.key === "Home" ? 0 : e.key === "End" ? Infinity : now + dir * (e.shiftKey ? 96 : 24))
    this.mainTarget.style.setProperty(`--${size}`, `${px}px`)
    if (Math.abs(px - now) > .5) sound("whisper", s => s.footstep(e.key === "ArrowLeft" || e.key === "ArrowDown" || e.key === "Home"), { key: "split-key", gap: 120 })
    const room = size === "left" ? box.width : box.height
    this.paneSizes = { ...this.paneSizes, [size]: Math.round((px / room) * 1000) / 1000 }
    this.sizeTrack?.()
    this.sayDivider(e.currentTarget, size)
  }

  resizeReset({ currentTarget, params: { size } }) {
    const sizes = this.paneSizes
    if (sizes[size] != null) sound("whisper", s => s.tick(2)) // (back where it started; already there, quiet)
    delete sizes[size]
    this.paneSizes = sizes
    this.mainTarget.style.removeProperty(`--${size}`)
    if (currentTarget?.isConnected) this.sayDivider(currentTarget, size)
  }

  // A divider's place, said (a separator that takes focus has a value, read out as it's reached and as it moves): how
  // much of the room its pane has, in percent, between the least and the most it can have (clampSize)
  dividerFocus({ currentTarget, params: { size } }) {
    this.sayDivider(currentTarget, size)
  }

  sayDivider(handle, size) {
    if (this.stacked) return
    const box = this.mainTarget.getBoundingClientRect(), h = handle.getBoundingClientRect()
    const rail = parseFloat(getComputedStyle(this.element).getPropertyValue("--rail")) || 64
    const room = size === "left" ? box.width - rail : box.height
    if (room <= 0) return
    const now = size === "left" ? h.left + h.width / 2 - box.left - rail
      : parseFloat(getComputedStyle(this.mainTarget).getPropertyValue("--tl")) || box.bottom - (h.top + h.height / 2)
    const pct = px => Math.round((px / room) * 100)
    handle.setAttribute("aria-valuemin", pct(this.clampSize(size, 0)))
    handle.setAttribute("aria-valuemax", pct(this.clampSize(size, Infinity)))
    handle.setAttribute("aria-valuenow", pct(now))
    handle.setAttribute("aria-valuetext", `${size === "left" ? "The code" : "The timeline"}: ${pct(now)}% of the ${size === "left" ? "width" : "height"}`)
  }

  // ---------------------------------------------------------------------------
  // Adding a thing: hovering the gap between two lane names fades in a "+" on the column's edge (an overlay, so
  // nothing moves). It opens a menu of what manim can make; the choice goes into the code just after the row above's
  // statement (or first in construct(), above the top row), shows as a new row where you clicked, and its name opens
  // for typing, the generic one (square2, say) selected.
  // ---------------------------------------------------------------------------

  // A "+" in each gap between lane names, above the first and below the last too, centred in the column (an overlay:
  // nothing moves). Subtly visible at rest, brightening when you point at a name around it or at the + itself. Drawn
  // again when the rows change, and once they've made the inspector room or taken it back (bandSlot).
  placePluses() {
    if (this.picking) return // the category-selector is up in place of the +s; they come back when it closes
    if (this.gapHeld) return // (holdGap's end places them)
    const names = this.laneNamesTarget
    names.querySelectorAll(":scope > .tl__gap").forEach(g => g.remove())
    const rows = [...names.querySelectorAll(":scope > .tl__name")]
    // Exact positions (rows can sit between pixels, which offsetTop rounds), down the column
    const origin = names.getBoundingClientRect().top
    const top = r => r.getBoundingClientRect().top - origin, bottom = r => r.getBoundingClientRect().bottom - origin
    const hidden = r => r?.classList.contains("tl__name--folded")
    let lastVisible = null
    for (let j = 0; j <= rows.length && rows.length; j++) {
      const below = rows[j]
      const gap = el("button", "tl__gap") // a heavy plus, drawn in CSS so it sits dead centre (app.css)
      gap.type = "button"
      if (hidden(below)) {
        gap.hidden = true
        names.append(gap)
        continue
      }
      const y = !lastVisible ? top(below) / 2
        : !below ? bottom(lastVisible) + 6
        : (bottom(lastVisible) + top(below)) / 2
      gap.style.top = `${y}px`
      // Pin it to the centre of the column's BASE width, not left:50% — else hovering a name widens the column (--names) and
      // the + drifts right with the moving 50%. A fixed px keeps it put while the row expands. (translate(-50%) still centres.)
      gap.style.left = `${this.namesBase / 2}px`
      gap.title = "Add something here"
      const name = r => r?.dataset.editorNameParam ?? r?.value
      gap.setAttribute("aria-label", lastVisible ? `Add something after ${name(lastVisible)}` : `Add something before ${name(below)}`)
      gap.addEventListener("pointerdown", () => this.holdGap(gap))
      gap.addEventListener("click", e => { e.stopPropagation(); this.gapHeld = null; this.openCategorySelector(j, gap) })
      names.append(gap)
      lastVisible = below
    }
  }

  // One pressed: the +s, and the rows, stay as they are till its click's been (renamed by the press, a row would be drawn
  // again, and the + with it)
  holdGap(gap) {
    this.gapHeld = gap
    const up = () => {
      for (const ev of ["pointerup", "pointercancel"]) window.removeEventListener(ev, up, true)
      setTimeout(() => { if (this.gapHeld === gap) { this.gapHeld = null; this.placePluses() } }, 350) // (a tap's click comes a moment after)
    }
    for (const ev of ["pointerup", "pointercancel"]) window.addEventListener(ev, up, true)
  }

  // The "+" above a row and the one below it
  gapsAround(row) {
    const names = this.laneNamesTarget
    const k = [...names.querySelectorAll(":scope > .tl__name")].indexOf(row)
    const gaps = [...names.querySelectorAll(":scope > .tl__gap")]
    return k < 0 ? [] : [gaps[k], gaps[k + 1]]
  }

  // A pip between two plays (under the plays bar): kept from the press that would scrub; the click opens the new-play
  // bar there, and the pip stays lit while it's open
  newPlayDown(e) {
    e.stopPropagation()
    e.preventDefault()
  }

  newPlayClick(e) {
    e.stopPropagation()
    const pip = e.currentTarget, before = e.params.where === "before", section = e.params.section
    const secs = this.store?.sections
    const range = this.editor?.statementLines(secs?.[section]?.line, { helpers: true })
    const at = range && { line: before ? range[0] : range[1], where: before ? "before" : "after" }
    if (!at || !this.editor || !this.store) return
    let insertAt = null
    if (before && range) {
      const s0 = secs.find(x => x.line >= range[0] && x.line <= range[1]) ?? secs[section]
      insertAt = s0?.start ?? 0
    } else if (range) {
      let j = section
      while (secs[j + 1] && secs[j + 1].line >= range[0] && secs[j + 1].line <= range[1]) j++
      insertAt = secs[j]?.end ?? 0
    }
    const beforeSel = this.captureSelection()
    const keepTop = this.makeMenu?.playLine != null && this.band.now?.anchor.at === "top"
    if (this.picking) this.dropPicking()
    this.closeMenuDrawer(true)
    if (keepTop) {
      this.makeMenu.inert = true
    } else {
      this.closeAddMenu()
      this.closeEditMenu()
      this.closeMakeMenu()
      this.clearPick()
    }
    const beforeCode = this.editor.code
    const beforeLines = this.editor.view.state.doc.lines
    const rangeIdx = secs.reduce((a, x, i) => (x.line >= range[0] && x.line <= range[1] ? (a.push(i), a) : a), [])
    const singlePass = rangeIdx.length > 0 && (rangeIdx.at(-1) - rangeIdx[0] + 1 === rangeIdx.length)
    const line = this.editor.insertStatement("self.play()", at.line, at.where, {
      isolate: true,
      historySel: plan => ({ before: beforeSel, after: { kind: "play", line: plan.line } }),
    })
    if (!line || this.editor.code === beforeCode) {
      if (keepTop && this.makeMenu) this.makeMenu.inert = false
      return
    }
    // Something new made: a glassy plink, at the note of where in the video it goes
    sound("soft", s => s.plink(this.playStep(section) % 3, panAt(pip.getBoundingClientRect().left)))
    this.showPickedLine(line)
    if (singlePass && this.store?.done && !this.store.preview && insertAt != null) {
      const addedLines = this.editor.view.state.doc.lines - beforeLines
      const spliced = this.spliceOptimisticPlay(line, insertAt, addedLines)
      if (this.frame > insertAt) this.frame += spliced.len
      if (keepTop && this.band.now?.anchor.at === "top" && this.band.now.pos != null && insertAt <= this.band.now.pos) {
        this.band.now.pos += spliced.len
      }
      this.renderTimeline()
      this.openPlayMenu(line, { again: true })
      this.animateNewPlayColumn(spliced.start, spliced.end, spliced.idx)
      clearTimeout(this.debounce)
      this.requestRun(this.editor.code)
      return
    }
    this.editNewPlay = { line, code: this.editor.code, insertAt }
    clearTimeout(this.debounce)
    this.requestRun(this.editor.code)
  }

  // Optimistically splice a newly inserted empty self.play() (1.0s) into this.store so the timeline and inspector
  // respond immediately while the background Python bake reconciles the real frames.
  spliceOptimisticPlay(line, insertAt, addedLines) {
    const store = this.store
    const len = Math.max(1, Math.round(store.fps))
    let idx = store.sections.findIndex(s => s.start >= insertAt)
    if (idx < 0) idx = store.sections.length
    const onScreen = idx > 0 ? [...(store.sections[idx - 1].on_end ?? [])] : [...(store.sections[0]?.on_start ?? [])]
    for (const s of store.sections) {
      if (s.line >= line) s.line += addedLines
      for (const c of s.clips ?? []) if (c.line >= line) c.line += addedLines
      if (s.start >= insertAt) {
        s.start += len
        s.end += len
        for (const c of s.clips ?? []) { c.start += len; c.end += len }
        for (const g of s.groups ?? []) { g.start += len; g.end += len }
      }
    }
    store.sections.splice(idx, 0, {
      start: insertAt, end: insertAt + len, line, label: "play()", kind: "play",
      clips: [], groups: [], on_start: [...onScreen], on_end: [...onScreen],
    })
    for (const a of store.adds ?? []) {
      if (a.line >= line) a.line += addedLines
      if (a.frame > insertAt || (a.frame === insertAt && a.line >= line)) a.frame += len
    }
    for (const n of store.names ?? []) {
      if (n.lane_line >= line) n.lane_line += addedLines
    }
    const hold = store.frames[Math.min(store.frames.length - 1, Math.max(0, insertAt - 1))] ?? new Float32Array(0)
    store.frames.splice(Math.min(insertAt, store.frames.length), 0, ...Array(len).fill(hold))
    for (const arr of Object.values(store.values ?? {})) {
      if (!arr?.length) continue
      const v = arr[Math.min(arr.length - 1, Math.max(0, insertAt - 1))]
      arr.splice(Math.min(insertAt, arr.length), 0, ...Array(len).fill(v))
    }
    store.code = this.editor.code
    this.timelineSig = `${timelineSig(store)}|${this.clipsSaid()}`
    return { idx, start: insertAt, end: insertAt + len, len }
  }

  // Smoothly open a newly inserted play column by scaling it from its left edge while sliding everything to its right
  // in exact lockstep so the divider and + pip ride the expanding edge.
  animateNewPlayColumn(start, end, sectionIdx) {
    if (still()) return
    const w = this.px(end - start)
    if (!(w > 0)) return
    const opts = { duration: 320, easing: "cubic-bezier(.22, .72, .25, 1)" }
    const scaleIn = node => {
      if (!node) return
      node.style.transformOrigin = "0 50%"
      const a = node.animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], opts)
      const clear = () => { node.style.transformOrigin = "" }
      a.onfinish = a.oncancel = clear
    }
    const slideRight = node => {
      node?.animate([{ transform: `translateX(${-w}px)` }, { transform: "translateX(0px)" }], opts)
    }
    scaleIn(this.playEls?.[sectionIdx]?.el)
    for (const n of this.blockedEls ?? []) {
      if (n.section === sectionIdx) scaleIn(n.el)
      else if (n.section > sectionIdx || n.start >= end) slideRight(n.el)
    }
    for (const b of this.playEls ?? []) if (b.start >= end) slideRight(b.el)
    for (const c of this.clipEls ?? []) if (c.start >= end) slideRight(c.el)
    for (const wEl of this.waitEls ?? []) if (wEl.start >= end) slideRight(wEl.el)
    for (const d of this.dividerEls ?? []) if (d.start >= end) slideRight(d.el)
    for (const g of this.groupEls ?? []) if (g.section > sectionIdx) slideRight(g.el)
    for (const r of this.redrawEls ?? []) {
      if (r.from >= end) slideRight(r.el)
      else if (r.from < start && r.to >= end) {
        const fullW = this.px(r.to - r.from)
        r.el.animate([{ width: `${Math.max(0, fullW - w)}px` }, { width: `${fullW}px` }], opts)
      }
    }
    for (const el of [this.waitsTarget.querySelector(".tl__end"), this.stripTarget.querySelector(".tl__end")]) slideRight(el)
  }

  // play | wait, as one pill, its thumb sliding to the one picked (←/→ too). pick(kind) when it changes.
  // The shared segswitch owns the structure, motion and keyboard; the --tl variant keeps this switch's blue look.
  playWaitSwitch(on, pick) {
    return segswitch(
      [{ value: "play", label: "play", title: "A play: something animates" },
       { value: "wait", label: "wait", title: "A wait: nothing moves for a while" }],
      { value: on, variant: "tl", ariaLabel: "A play or a wait",
        sound: k => sound("whisper", s => s.tick(k === "wait" ? 0 : 2)), onChange: pick }
    )
  }

  // ---------------------------------------------------------------------------
  // Making a row: the category-selector. Clicking a "+" between names opens a new row where it was, holding the five
  // categories (Shapes, Lines, …) laid across the lanes track — spatially tied to the timeline, so it scrolls with it
  // and its leftmost category sits at the timeline's left edge wherever it's scrolled. Hovering a category's text
  // reveals its pill; clicking the pill opens the type-selector (the column of that category's types). The row and the
  // categories are provisional — not a real lane (no laneData) — so while they're up, the handlers that pair rows with
  // laneData by index (fold, peek, spot) are held off by this.picking.
  // ---------------------------------------------------------------------------
  openCategorySelector(at, anchorEl) {
    if (this.picking?.committing) return // a new-row commit is playing — don't tear it down
    const same = this.picking?.anchor === anchorEl
    this.closeCategorySelector(true)
    // one interface at a time, and creating a new row deselects everything else
    this.closeAddMenu(true)
    this.closeEditMenu(true)
    this.closeMakeMenu(true)
    this.clearPick()
    this.focusOn(null)
    this.cursorUnlit = true
    this.dirty = true
    if (same) return // its + again: just closes

    // The row goes in both columns where the + was. The +s step aside (placePluses, held off while picking, puts them back on close).
    this.laneNamesTarget.querySelectorAll(":scope > .tl__gap").forEach(g => g.remove())
    const nameRow = el("div", "tl__newrow-name")
    const laneRow = el("div", "tl__lane tl__lane--newrow")
    this.laneNamesTarget.insertBefore(nameRow, this.laneNamesTarget.children[at] ?? null)
    this.lanesTarget.insertBefore(laneRow, this.lanesTarget.children[at] ?? null)

    // The categories, laid across from the new row's left edge in the object-selector column. Portalled to .app and fixed
    // (startPickingPlacement keeps it glued to the row as the timeline scrolls) so it clears the names/body scroll clips
    // and the code pane's stacking context.
    const catsel = this.buildCatsel()
    this.bandHost.append(catsel)

    this.picking = { mode: "new", at, anchor: anchorEl, nameRow, laneRow, rowEl: nameRow, catsel, cats: catsel._cats, catselW0: catsel.offsetWidth }
    this.startPickingPlacement()
    const cats = catsel._cats
    anchorEl.classList.add("tl__gap--open")
    this.element.classList.add("app--picking")

    // The row grows in; the categories float in from the left, a touch staggered
    growIn(nameRow, laneRow)
    if (!still()) cats.forEach((cat, i) => cat.animate(
      [{ opacity: 0, transform: "translateX(-10px)" }, { opacity: 1, transform: "none" }],
      { duration: 260, delay: 60 + i * 45, easing: "cubic-bezier(.2, .7, .3, 1)", fill: "backwards" }))
    sound("soft", s => s.arrive())

    this.armCatselKeys(catsel, cats)
    this.armPickingOutside()
    cats[0]?.focus({ preventScroll: true })
  }

  // Each category's button: a pill behind its text (revealed on hover/focus). Built detached so it can be portalled.
  // Returns the catsel with its buttons on `._cats`. `order` lets the edit flow put an element's own category first.
  buildCatsel(order = INSERTABLE) {
    const catsel = el("div", "tl__catsel")
    const cats = order.filter(Boolean).map(([category]) => {
      // A div (role=button), not a <button>, because when its drawer opens its type rows (role=menuitem buttons) become
      // descendants of it — and a <button> may not contain interactive descendants. activateCatKey handles Enter/Space.
      const cat = el("div", "tl__catsel-cat")
      cat.setAttribute("role", "button")
      cat.tabIndex = 0
      cat.dataset.category = category
      cat.setAttribute("aria-label", `${category}: choose a type to add`)
      cat.setAttribute("aria-haspopup", "menu")
      const pill = el("span", "tl__pill")
      pill.append(el("span", "tl__category-label", category))
      cat.append(pill)
      cat.addEventListener("click", e => { e.stopPropagation(); this.openTypeSelector(category, cat) })
      catsel.append(cat)
      return cat
    })
    catsel._cats = cats
    this.armRowScroll(catsel, () => this.picking && !this.picking.committing)
    return catsel
  }

  // Edit flow: show a category pill as the edited element's CURRENT type — its icon + type label, wearing the chosen-type look
  // (CSS .tl__catsel-cat--typed) — instead of the category name. The drawer's collapsed state is the same chip, so collapsing
  // back to it on close/switch is seamless, and the selection stays visible while another category is open.
  markCatPillTyped(catEl, fn, label, { icon = !!fn } = {}) {
    const pill = catEl?.querySelector(".tl__pill")
    if (!pill) return
    for (const n of [...pill.childNodes]) if (!n.classList?.contains("tl__typesel-body")) n.remove()
    if (icon) pill.prepend(iconEl(fn), el("span", "tl__category-label", label))
    else pill.prepend(el("span", "tl__category-label", label))
    catEl.classList.add("tl__catsel-cat--typed")
  }

  // The selector and the inspector are laid over the page, so they aren't inside the timeline's scroll container — but they're
  // part of the timeline: a wheel or a drag ON one (the categories or the open drawer, the inspector's pills, which bubble here)
  // scrolls the timeline, which carries them along (placePicking, carryBand). A wheel goes sideways, unless `wheelRows()`: then
  // it's as anywhere on the rows. `rows`: a drag moves the rows up and down too. ready(): it's not on its way out.
  armRowScroll(node, ready, { rows = false, wheelRows = () => false } = {}) {
    node.addEventListener("wheel", e => {
      if (!ready() || e.ctrlKey || e.metaKey) return
      e.stopPropagation() // (in among the rows, theirs would scroll it again: bodyWheel)
      if (wheelRows()) return this.bodyWheel(e)
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
      if (!d) return
      e.preventDefault()
      this.scrollTimelineBy(d * (e.deltaMode === 1 ? 16 : 1), 0)
    }, { passive: false })
    node.addEventListener("pointerdown", e => {
      // (a value being scrubbed, or a field typed in, has the press to itself)
      if (e.button !== 0 || e.defaultPrevented || !ready() || e.target.closest("input")) return
      if (e.pointerType === "touch" && this.tlBodyTarget.contains(node)) return // (the browser's: app.css .tl__body > .tl__inspector)
      const x0 = e.clientX, y0 = e.clientY
      const pan = e.pointerType === "touch" ? this.startPan() : null
      let lastX = x0, lastY = y0, dragging = false
      const move = ev => {
        if (!dragging && Math.abs(ev.clientX - x0) < 5 && !(rows && Math.abs(ev.clientY - y0) >= 5)) return // a small move is still a click
        if (!dragging) { dragging = true; try { node.setPointerCapture(ev.pointerId) } catch {} }
        const dx = lastX - ev.clientX, dy = rows ? lastY - ev.clientY : 0
        lastX = ev.clientX
        lastY = ev.clientY
        if (pan) return pan.by(dx, dy, ev.timeStamp)
        if (dy) this.userScrolledRows()
        if (dx || dy) this.scrollTimelineBy(dx, dy)
      }
      const up = ev => {
        if (dragging && ev.type === "pointerup") pan?.release(ev.timeStamp)
        node.removeEventListener("pointermove", move)
        node.removeEventListener("pointerup", up)
        node.removeEventListener("pointercancel", up)
        if (dragging) { // swallow the click the drag would otherwise fire on what's under it
          const swallow = ce => { ce.stopPropagation(); ce.preventDefault(); node.removeEventListener("click", swallow, true) }
          node.addEventListener("click", swallow, true)
          setTimeout(() => node.removeEventListener("click", swallow, true), 0)
        }
      }
      node.addEventListener("pointermove", move)
      node.addEventListener("pointerup", up)
      node.addEventListener("pointercancel", up)
    })
  }

  // Keyboard on the (portalled) category selector: ← → walk the categories; ↓ opens the focused one and drops into its
  // types; Escape closes the open drawer first, then the whole thing. (A drawer's own keys are handled on it, and stop here.)
  armCatselKeys(catsel, cats) {
    catsel.addEventListener("keydown", e => {
      if (this.picking?.committing) return // the commit choreography is playing — ignore keys
      if (e.key === "Escape") {
        e.preventDefault(); e.stopPropagation(); sound("whisper", s => s.press(), { key: "dismiss", gap: 200 })
        return this.picking?.typesel ? this.closeTypeSelector() : this.closeCategorySelector()
      }
      const cat = cats.find(c => c === document.activeElement)
      if ((e.key === "Enter" || e.key === " ") && cat) { // the category is a div (role=button): activate it ourselves
        e.preventDefault(); e.stopPropagation()
        return this.openTypeSelector(cat.dataset.category, cat)
      }
      if (e.key === "ArrowDown" && cat) {
        e.preventDefault(); e.stopPropagation()
        if (!(this.picking?.typesel && this.picking.catEl === cat)) this.openTypeSelector(cat.dataset.category, cat)
        return this.picking?.opts?.[0]?.focus({ preventScroll: true }) // drop onto the first type
      }
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
      if (!step) return
      e.preventDefault(); e.stopPropagation()
      const i = cats.indexOf(document.activeElement)
      cats[Math.min(cats.length - 1, Math.max(0, (i < 0 ? 0 : i) + step))]?.focus({ preventScroll: true })
    })
  }

  // A press anywhere but on the row (the provisional new row), its +, the category selector or its drawer:
  // in edit mode, reverses back to the row's normal inspector (including bare light inspector bar outside the pills);
  // in new-row mode, dismisses in two steps. (Escape still steps: drawer, category selector, and then the inspector.)
  armPickingOutside() {
    this.pickingOutside = ev => {
      const p = this.picking
      if (!p || p.committing) return
      if (ev.target === p.anchor) return
      if (ev.target.closest?.(".tl__fold")) return
      // (the new row: a finger on it scrolls too, but it's no press outside)
      if (p.mode === "new" && (p.rowEl?.contains(ev.target) || p.laneRow?.contains(ev.target))) return ev.pointerType === "touch" && this.stacked ? this.unlessScrolling(ev, () => {}, true) : undefined
      if (p.catsel?.contains(ev.target)) return // (the drawer's in it)
      if (p.mode === "edit" || p.mode === "edit-anim") {
        let sync = true
        this.unlessScrolling(ev, () => {
          if (this.picking !== p) return
          if (sync) { ev.stopPropagation(); ev.preventDefault() }
          this.swallowNextClick()
          this.dismissPicking()
        }, true)
        sync = false
        return
      }
      this.unlessScrolling(ev, () => { if (this.picking === p) this.dismissPicking() }, true)
    }
    document.addEventListener("pointerdown", this.pickingOutside, true)
  }

  // Swallow the click that follows an outside press that only reversed the type selector back to the row's inspector.
  swallowNextClick() {
    let timer = null
    const done = () => {
      clearTimeout(timer)
      window.removeEventListener("click", stop, true)
      window.removeEventListener("pointerup", armEnd, true)
      window.removeEventListener("pointercancel", armEnd, true)
      window.removeEventListener("pointerdown", done, true)
    }
    const stop = e => { e.stopPropagation(); e.preventDefault(); done() }
    const armEnd = () => { clearTimeout(timer); timer = setTimeout(done, 400) }
    window.addEventListener("click", stop, true)
    window.addEventListener("pointerup", armEnd, true)
    window.addEventListener("pointercancel", armEnd, true)
    setTimeout(() => window.addEventListener("pointerdown", done, true), 0)
  }

  // A press that puts something away, unless it's how you scroll the timeline: on a scrollbar, or a finger on the rows, which
  // is a press only once it's let go where it landed. pans: the browser isn't scrolling them itself, so this does (the
  // category selector's open: app.css .app--picking).
  unlessScrolling(ev, away, pans = false) {
    if (ev.target.closest?.(".tl__scroll")) return
    if (this.stilled === ev.pointerId && !this.tlBodyTarget.contains(ev.target)) return // (stopCoast)
    if (ev.pointerType !== "touch" || !this.tlBodyTarget.contains(ev.target)) return away()
    // (not stacked, a finger on the track scrubs, as the mouse does; on a clip's handle it retimes)
    if (ev.target.closest(this.stacked ? ".clip__handle" : ".tl__track")) return away()
    const pan = pans && this.stacked ? this.startPan() : null
    let { clientX: x, clientY: y } = ev, moved = this.stilled === ev.pointerId // (stopCoast)
    const on = e => {
      if (e.pointerId !== ev.pointerId) return
      if (e.type === "pointermove") {
        if (!moved && Math.hypot(e.clientX - ev.clientX, e.clientY - ev.clientY) < TAP_PX) return
        moved = true
        pan?.by(x - e.clientX, y - e.clientY, e.timeStamp)
        x = e.clientX
        y = e.clientY
        return
      }
      for (const t of types) window.removeEventListener(t, on, true)
      if (e.type === "pointerup" && moved) pan?.release(e.timeStamp)
      else if (e.type === "pointerup") away() // (cancelled: the browser took it to scroll with)
    }
    const types = ["pointermove", "pointerup", "pointercancel"]
    for (const t of types) window.addEventListener(t, on, true)
  }

  // A press while the timeline's coasting (editor/pan) stops it. On the timeline that's all it does: it's no press on what
  // it landed on (stilled), nor is the click that comes of it, a moment after it's let go.
  stopCoast(ev) {
    this.stilled = null
    if (!this.pan?.coasting) return
    this.pan.stop()
    if (!ev.target.closest?.(".app__timeline, .tl__inspector, .tl__catsel")) return
    this.stilled = ev.pointerId
    const done = () => { window.removeEventListener("click", click, true); window.removeEventListener("pointerdown", done, true) }
    const click = e => { e.stopPropagation(); e.preventDefault(); done() }
    window.addEventListener("click", click, true)
    setTimeout(() => window.addEventListener("pointerdown", done, true), 0) // (the next press's click is its own)
  }

  // A finger about to scroll the timeline by the editor's hand (editor/pan)
  startPan() {
    this.pan?.stop()
    const body = this.tlBodyTarget
    return this.pan = new Pan((dx, dy) => {
      const { scrollLeft: x, scrollTop: y } = body
      if (dy) this.userScrolledRows()
      this.scrollTimelineBy(dx, dy)
      this.placeBand()
      return [body.scrollLeft - x, body.scrollTop - y]
    }, still)
  }

  // Click-out dismissal. Changing a thing's type: reverses back to the row's normal inspector (closing an open drawer
  // first, then collapsing the type selectors and fading properties back in halfway through). A new row: two steps
  // (matching Escape): the drawer open, just that closes, back to the category row; a second click-out closes the whole
  // category selector.
  dismissPicking() {
    const p = this.picking
    if (!p || p.committing) return
    if (p.mode === "add-anim") return this.closeCategorySelector()
    if (p.mode !== "edit" && p.mode !== "edit-anim") return p.typesel ? this.closeTypeSelector() : this.closeCategorySelector()
    if (!p.typesel || p.parked || still()) return this.backToInspector(p)
    this.beginCommit(p)
    const own = p.catEl === p.originCatEl
    const targetRow = own ? (p.current ?? p.headRow) : p.headRow
    const items = [p.headRow, ...(p.opts || [])]
    p.reveal?.setSelected(items.indexOf(targetRow))
    const originEl = p.originEl ?? p.menu.lead?.type
    const targetW = own
      ? (Math.round(originEl?.getBoundingClientRect().width) || this.optPillWidth(targetRow))
      : p.pillW0
    p.drawerEndW = targetW
    this.animatePillWidth(p.catPill, targetW, REVEAL_CLOSE_MS, DRAWER_EASE_CLOSE)
    p.reveal?.close()
    setTimeout(() => { if (this.picking === p) this.backToInspector(p, { keepDrawer: true }) }, Math.round(REVEAL_CLOSE_MS * CASCADE))
  }

  // Keep the portalled category selector (and the open drawer) glued to the row's live position as the timeline scrolls
  // or resizes.
  startPickingPlacement() {
    const p = this.picking
    if (!p) return
    const place = () => this.placePicking()
    this.placePickingFn = place
    place()
    this.tlBodyTarget.addEventListener("scroll", place, { passive: true })
    window.addEventListener("resize", place)
    const ro = new ResizeObserver(place)
    ro.observe(this.tlBodyTarget)
    p.placeRO = ro
    // Constrain (don't forbid) the timeline's vertical scroll while the selector is open, so it can't be scrolled out of
    // view: overflowY:hidden stops native/trackpad scroll from bypassing us, and the custom wheel handlers route their dy
    // through clampPickingDy, which limits a scroll to the range that keeps the selector's row within the band. So the user
    // can still scroll vertically, just not past where the selector would leave view. Horizontal scroll works and the
    // selector rides it (placePicking). closeCategorySelector restores overflowY.
    this.tlBodyTarget.style.overflowY = "hidden"
  }

  // The row the selector hangs off: the provisional new row, or the inspector, changing what a thing is.
  pickingRowRect() {
    const r = this.picking?.rowEl?.getBoundingClientRect()
    return r && r.width ? r : null
  }

  // Keep .tl__band-clip aligned with .tl__frame's left edge even when no InspectorBand is open (e.g. a new-row selector).
  syncBandHostLeft() {
    const left = Math.round(this.tlFrameTarget.getBoundingClientRect().left)
    const pxLeft = `${left}px`
    if (this.bandHost && this.band.hostLeft !== pxLeft) {
      this.bandHost.style.setProperty("--ins-left", pxLeft)
      this.band.hostLeft = pxLeft
    }
    return left
  }

  // Position the category selector horizontally and vertically at the object element's row. The open drawer needs no separate
  // placement — it's a child of the category button (its pill is the drawer's header), so it rides with the selector for free.
  // The base-left is from the natural category-row width (catselW0, captured before any pill widened) so opening a drawer
  // doesn't shove the whole row sideways. When that row FITS the screen it is centred; when it's too WIDE it starts at the
  // screen's left edge instead (so the leftmost categories are visible, not split off both sides by centring).
  placePicking() {
    const p = this.picking
    if (!p) return
    const r = this.pickingRowRect()
    if (!r) return
    const hostLeft = this.syncBandHostLeft()
    const fl = this.tlFrameTarget.getBoundingClientRect()
    const vw = fl.width
    const w0 = p.catselW0 || p.catsel.offsetWidth
    const overflow = w0 > vw - PICK_EDGE
    // Fits: centre it. Too wide, with a drawer open: left-align at the margin so the open type-selector clears the screen edge
    // (scroll-to-fit then refines a right-side drawer). Too wide, resting row (no drawer): tuck the leftmost pill's rounded cap
    // just off screen so no rounded end floats on screen — the cap shows only as the row animates in/out. (cap = the pill's
    // corner radius, half its 20px height; opening a category switches base to the margin, so the row nudges over by cap+edge.)
    const cap = Math.round((p.cats?.[0]?.querySelector(".tl__pill")?.offsetHeight || 20) / 2)
    let base = !overflow ? fl.left + Math.round((vw - w0) / 2) : (p.typesel ? fl.left + PICK_EDGE : fl.left - cap)
    if (p.kind === "anim" && !overflow && p.centerTarget?.isConnected) {
      if (p.anchorCenterX == null) {
        const tr = p.centerTarget.getBoundingClientRect()
        p.anchorCenterX = tr.left + tr.width / 2 - fl.left
      }
      base = Math.max(fl.left + PICK_EDGE, Math.min(fl.right - PICK_EDGE - w0, Math.round(fl.left + p.anchorCenterX - w0 / 2)))
    }
    // The selector is portalled into .tl__band-clip (it has to clear the timeline's overflow clips and the code pane's
    // stacking context while staying clipped past the tab column), so it isn't carried by the timeline on its own — we re-glue
    // it here. It and the timeline move as ONE object: it opens at `base`, then rides (a) the timeline's HORIZONTAL scroll and
    // (b) the timeline body's viewport-left, which shifts right when the label column widens on hover. Only the open-time scroll
    // and body-left are frozen (anchors); `base` is recomputed live so a window resize re-aligns it while both offsets keep
    // riding. Keeping a drawer that opens off-screen in view is done by scrolling the timeline (scrollPickingDrawerIntoView),
    // not by shifting the selector off the timeline.
    const bodyLeft = this.viewLeft
    if (p.anchorScroll == null) p.anchorScroll = this.tlBodyTarget.scrollLeft
    if (p.anchorBodyLeft == null) p.anchorBodyLeft = bodyLeft
    const left = base - (this.tlBodyTarget.scrollLeft - p.anchorScroll) + (bodyLeft - p.anchorBodyLeft)
    p.catsel.style.left = `${Math.round(left - hostLeft)}px`
    p.catsel.style.top = `${Math.round(r.top + (r.height - p.catsel.offsetHeight) / 2)}px` // centred in the row
  }

  // Clicking a category opens its type-selector drawer at the category's own spot in the row — which may be off-screen when the
  // row is wider than the viewport. Since the selector and timeline move as one object, we bring the drawer on screen by SCROLLING
  // THE TIMELINE (not by sliding the selector off it): the scroll listener re-runs placePicking each frame, carrying the whole
  // selector along. We scroll the minimum that lands the drawer's EXPANDED form inside [PICK_EDGE, vw - PICK_EDGE]; one-shot on
  // open, so the user can still scroll the drawer back out afterwards. (catEl.offsetLeft is relative to the catsel; pillW
  // is the open width. Scrolling the timeline right — scrollLeft+ — slides the selector, and so the drawer, left.)
  scrollPickingDrawerIntoView() {
    const p = this.picking
    if (!p || !p.typesel || !p.catEl || !p.pillW) return
    const vw = window.innerWidth
    const hostLeft = Math.round(this.tlFrameTarget.getBoundingClientRect().left)
    const minLeft = hostLeft + PICK_EDGE
    // Measure from the SETTLED position (style.left), not getBoundingClientRect — the latter includes the open-time glide
    // transform still in flight, which would make us compute the scroll from the wrong place and under-shoot the alignment.
    const drawerLeft = hostLeft + (parseFloat(p.catsel.style.left) || 0) + p.catEl.offsetLeft
    const drawerRight = drawerLeft + p.pillW
    let ds = 0
    if (p.pillW > vw - minLeft - PICK_EDGE) ds = drawerLeft - minLeft       // too wide to fully fit: show its left edge
    else if (drawerRight > vw - PICK_EDGE) ds = drawerRight - (vw - PICK_EDGE) // off the right: scroll right, drawer slides left
    else if (drawerLeft < minLeft) ds = drawerLeft - minLeft        // off the left: scroll left, drawer slides right
    if (!ds) return
    const bodyEl = this.tlBodyTarget
    const max = bodyEl.scrollWidth - bodyEl.clientWidth
    const target = Math.max(0, Math.min(max, bodyEl.scrollLeft + ds))
    if (Math.round(target) === Math.round(bodyEl.scrollLeft)) return
    bodyEl.scrollTo({ left: target, behavior: still() ? "auto" : "smooth" })
  }

  // The type drawer IS the category button, opened: the clicked pill rises up out of the row and the category's label ends
  // up at the TOP of a drawer, its types listed below it down to the row — one continuous surface that slides up as a rigid
  // slab. The slab (its first row the category label, then the types) lives behind an overflow clip appended INSIDE the pill
  // — so it's a child of the already-placed, portalled category selector and rides with it for free (no separate panel, no
  // separate placement). While open the pill is an invisible, widened spacer: it keeps the categories to its right pushed
  // aside, and the risen slab covers it. Hovering a type lights it blue and, for a new row, ghosts the code that would be
  // written. (The commit — reverse, slide, write — is handled in commitNewType and commitEditType.)
  openTypeSelector(category, catEl, { park = null, defer = false } = {}) {
    const p = this.picking
    if (!p || p.committing) return
    // Edit flow: (re)opening the edited element's OWN category re-parks to its current type, so switching away and back shows
    // the selection again (its pill keeps showing the type too — see markCatPillTyped) instead of the bare category label.
    const isEdit = p.mode === "edit" || p.mode === "edit-anim"
    if (park == null && isEdit && category === p.editCategory) park = p.editBase
    if (p.catEl === catEl && p.typesel) return this.closeTypeSelector() // its pill again: close the drawer
    // Opening a category while another drawer is already open: animate that one shut (it rides its own deferred restore) so
    // the close transition actually plays as the new drawer opens, instead of the old instant teardown. With nothing open,
    // just settle any still-pending deferred close before reusing a pill.
    if (!defer) {
      if (p.drawerTimer) { clearTimeout(p.drawerTimer); p.drawerTimer = null }
      for (const c of p.cats) for (const a of c.getAnimations()) if (a.id === "fan") { a.onfinish = null; a.cancel() }
    }
    if (p.typesel) this.closeTypeSelector(false)
    else this.flushTypeselClose()
    p.category = category
    p.catEl = catEl
    p.cats.forEach(c => c.classList.toggle("tl__catsel-cat--open", c === catEl))
    const catPill = catEl.querySelector(".tl__pill")
    p.catPill = catPill
    catEl.setAttribute("aria-expanded", "true")

    const items = (p.catalog ?? INSERTABLE).find(([c]) => c === category)?.[1] ?? []
    const body = el("div", "tl__typesel-body")   // the overflow clip, anchored with its bottom at the row
    const inner = el("div", "tl__typesel-inner") // the rigid slab (label on top, then types) that slides up
    inner.setAttribute("role", "menu")
    inner.setAttribute("aria-label", p.kind === "anim" ? `${category}: pick an animation` : `${category}: pick a type`)
    // The category label is the drawer's top row — a non-selectable presentation header risen to the top.
    const head = el("div", "tl__typesel-opt tl__typesel-head")
    head.setAttribute("role", "presentation")
    head.append(el("span", "tl__typesel-label", category))
    head.addEventListener("click", e => e.stopPropagation())
    const opts = items.map((item) => {
      const b = el("button", "tl__typesel-opt")
      b.type = "button"
      b.setAttribute("role", "menuitem")
      if (p.kind === "anim") {
        const w = this.animWrite(p, item)
        b.title = w.code ?? w.statement ?? item.label
        b.dataset.base = item.label
        if (category === "Transform It") b.append(iconEl(this.laneFn(item.label)))
        b.append(el("span", "tl__typesel-label", item.label))
      } else {
        const [label, base, code, what] = item
        const fn = code.match(/^\s*([A-Za-z_]\w*)/)?.[1] ?? label
        b.title = what // (what it is, in plain words)
        b.dataset.base = base
        b.append(iconEl(fn), el("span", "tl__typesel-label", label))
      }
      b._item = item // so the first-move handler (below) can re-run hover for whatever row the cursor woke over
      b.addEventListener("pointerenter", e => { if (e.pointerType === "mouse") this.hoverType(item, b) })
      b.addEventListener("focus", () => { this.wakeDrawer(); this.hoverType(item, b) }) // keyboard focus is intentional: wake
      b.addEventListener("click", e => { e.stopPropagation(); this.chooseType(item, b) })
      return b
    })
    inner.append(head, ...opts)
    body.append(inner)
    catPill.append(body) // the drawer is part of the pill: the button opened
    p.typesel = body
    p.typeselBody = inner
    p.opts = opts
    p.head = catEl
    p.headRow = head
    // The drawer's resting selection is the category label itself — i.e. no type picked yet — UNLESS the edit flow is parking
    // an element's current type here (park=its base): then that type is the selection, shown in the pill, and the label is not.
    const chosenOpt = park != null ? opts.find(o => o.dataset.base === park) : null
    if (chosenOpt) { chosenOpt.classList.add("tl__typesel-opt--chosen"); p.current = chosenOpt }
    else head.classList.add("tl__typesel-opt--chosen")

    // Calm until the user moves: a type must not light up (or preview) just because the drawer opened under a still cursor.
    // The hover highlight is gated in CSS on --calm, and hoverType bails while calm; the first pointer move AFTER the drawer
    // is fully open (openSettled) clears it and highlights whatever the cursor is now over. Keyboard focus wakes it directly.
    p.calm = true
    p.openSettled = false
    body.classList.add("tl__typesel-body--calm")
    if (still()) p.openSettled = true
    else if (!defer) p.calmTimer = setTimeout(() => { if (this.picking === p) p.openSettled = true }, REVEAL_OPEN_MS)
    body.addEventListener("pointermove", e => {
      if (e.pointerType && e.pointerType !== "mouse") return
      if (!p.openSettled || !p.calm) return
      this.wakeDrawer()
      const opt = e.target.closest?.(".tl__typesel-opt")
      if (opt && opt._item) this.hoverType(opt._item, opt)
    })

    // Pointer off the drawer back onto the timeline: the selection slides back to its resting state (the current type in
    // edit mode, else nothing).
    body.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") this.restoreCategories() })
    // Keyboard inside the type list: ↑/↓ walk the rows (↑ off the top returns to the category handle, which toggles the
    // drawer shut); ←/→ are swallowed (so they don't leak to the shortcut that steps the video frame). Escape bubbles to
    // the category selector's handler; Enter on a type is its native button click.
    body.addEventListener("keydown", e => {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); return }
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
      if (!step) return
      e.preventDefault(); e.stopPropagation()
      const i = opts.indexOf(document.activeElement)
      const next = (i < 0 ? -1 : i) + step
      if (next < 0) return catEl.focus({ preventScroll: true }) // back up onto the category handle
      opts[Math.min(opts.length - 1, next)]?.focus({ preventScroll: true })
    })

    // Widen the pill (the spacer) to the natural width of the widest row so the rows fit, pushing the categories to its
    // right aside; the body is left:0/right:0 so it follows. Measure the rows' natural width with the slab free first.
    const w0 = catPill.offsetWidth
    p.pillW0 = w0
    inner.style.width = "max-content"
    const W = Math.max(w0, p.kind === "anim" ? 148 : 184, Math.ceil(inner.offsetWidth)) // 184 keeps a slim category from looking cramped
    inner.style.width = ""
    p.pillW = W // the expanded width, so playCommitOpen can grow the pill out to it as part of the opening motion
    const H = inner.offsetHeight
    const headH = head.offsetHeight
    p.headH = headH

    // Which way does the drawer pull? It should rise UP so the label ends at the top — and the timeline sits in a fixed
    // bottom band (vertical scroll locked, .app fixed, no window scroll) so there's room above (the drawer floats over the
    // code pane). Only when there's genuinely more room below (a top row in a tall timeline) does it open downward instead,
    // so it can't clip off-screen unreachable. Either way the label is the top row.
    const pr = catPill.getBoundingClientRect()
    const roomUp = pr.top, roomDown = window.innerHeight - pr.bottom
    const down = roomUp < H + 12 && roomDown > roomUp
    p.drawerUp = !down
    body.classList.toggle("tl__typesel-body--down", down)

    // Base-anchor the slab inside the clip (so each row's rest position is stable as the clip grows), then drive the open as
    // ONE AxisReveal motion: the collapsed drawer shows just the SELECTED row — the element's current type in the edit flow,
    // else the category label (head) — and every row rides up at a single speed, parking when it reaches its slot (selected
    // first, then the rows below it, then the rows above it last). No opacity. The pill's WIDTH is the cross-axis beat,
    // animated alongside. (playCommitClose runs the reveal in reverse to the chosen type; playCommitOpen reverses the close.)
    inner.style.position = "absolute"
    inner.style.left = inner.style.right = "0"
    inner.style.top = down ? "0" : ""
    inner.style.bottom = down ? "" : "0"
    const selRow = chosenOpt ?? head
    // collapse to the pill height (20px) so the resting drawer matches the sibling category pills exactly, not the 26px rows
    p.reveal = new AxisReveal({ clip: body, items: [head, ...opts], selected: [head, ...opts].indexOf(selRow), grow: down ? "down" : "up", collapsedSize: catPill.offsetHeight })
    if (still()) {
      catPill.style.width = `${W}px`
      p.reveal.setExpanded()
    } else if (defer) {
      // Initial edit open (openTypeChooser only): leave the drawer COLLAPSED to the element's current type AND the pill at its
      // collapsed (selection) width — the slide-in's playCommitOpen then grows the width w0→W alongside the reveal, so the
      // horizontal expansion is part of the opening motion.
      catPill.style.width = `${w0}px`
      p.parked = chosenOpt ?? head
      p.reveal.setCollapsed()
    } else {
      // Any direct open — a new row, or clicking a category (including re-opening the edited element's own, its type chosen):
      // grow the pill to width and reveal the list in one motion.
      catPill.style.width = `${W}px`
      catPill.animate([{ width: `${w0}px` }, { width: `${W}px` }], { duration: REVEAL_OPEN_MS, easing: DRAWER_EASE_OPEN })
      p.reveal.setCollapsed()
      p.reveal.open()
    }
    const prevLeft = parseFloat(p.catsel.style.left) || 0
    this.placePicking() // re-glue now the drawer is open — base shifts from the tucked rest position to the margin
    // New-row flow: opening a category moves the row from its tucked-off-screen rest to the margin. Glide that shift over the
    // open so it doesn't jump. (The edit flow slides the whole selector in instead, and keeps the drawer at the margin throughout.)
    if (!still() && p.mode !== "edit" && p.mode !== "edit-anim") {
      const jump = (parseFloat(p.catsel.style.left) || 0) - prevLeft
      if (Math.abs(jump) > 0.5) p.catsel.animate([{ transform: `translateX(${-jump}px)` }, { transform: "translateX(0)" }], { duration: REVEAL_OPEN_MS, easing: DRAWER_EASE_OPEN })
    }
    this.scrollPickingDrawerIntoView() // then scroll the timeline so the drawer's expanded form is fully on screen
    sound("soft", s => s.arrive())
  }

  // Clear the drawer's just-opened "calm" state: from here on a type lights up on hover and previews. Called on the first
  // pointer move after the drawer is fully open, and on keyboard focus of a type.
  wakeDrawer() {
    const p = this.picking
    if (!p || !p.calm || p.committing) return
    p.calm = false
    p.typesel?.classList.remove("tl__typesel-body--calm")
    if (p.calmTimer) { clearTimeout(p.calmTimer); p.calmTimer = null }
  }

  hoverType(item, b) {
    const p = this.picking
    if (!p || !p.typesel || p.calm || p.committing) return // calm/committing: no highlight/preview yet
    p.hovered = item
    // (the blue highlight on the hovered/focused type is CSS — :hover / :focus-visible; a chosen type keeps its --chosen look)
    this.previewType()
  }

  // No type active: nothing previewed (the pointer left the drawer for the row). The highlight is CSS, and the chosen or
  // current type keeps its --chosen look.
  restoreCategories() {
    const p = this.picking
    if (!p || p.committing) return
    p.hovered = null
    this.endPreview()
    this.editor?.showRange(null)
  }

  // Where the new row's statement goes in the code: after the row above the +, or first in construct() for the top.
  // (The provisional rows aren't in nameEls, so the index still points at the real row above.)
  pickAnchor() {
    const at = this.picking?.at ?? 0
    return at > 0 && this.nameEls[at - 1] ? { line: this.nameEls[at - 1].line, where: "after" } : { line: -1, where: "before" }
  }

  // The code a type writes, with any arguments kept from what the thing was ({ color: "BLUE" })
  typeCode(item, kept = {}) {
    return withArgs(item[2], Object.entries(kept).map(([name, code]) => `${name}=${code}`))
  }

  // Demonstrate the hovered type in the preview pane (and ghost it in the code). A made-but-unadded object draws
  // nothing, so to actually show it we add it to the scene in the preview — it's only a preview; the commit writes the
  // construction alone.
  previewType() {
    const p = this.picking
    if (!p?.hovered || !this.editor) return
    if (p.kind === "anim") {
      const w = this.animWrite(p, p.hovered), plan = this.planAnimation(p.spot, w)
      if (plan) this.previewChange(plan, p.spot.mode === "join" && w.code ? { section: p.spot.section } : { line: plan.line })
      else this.endPreview()
      return
    }
    // Edit mode has no insertion point — previewing here would wrongly ADD a new default object at the scene's top rather
    // than show the in-place type change the commit makes. Skip it (a true in-place preview would need a rewrite-preview API).
    if (p.mode === "edit") return
    const anchor = this.pickAnchor()
    const name = this.uniqueName(p.hovered[1])
    const plan = this.editor.planStatement(`${name} = ${this.typeCode(p.hovered)}\nself.add(${name})`, anchor.line, anchor.where)
    if (plan) this.previewChange(plan)
    else this.endPreview()
  }

  // A type picked: mark it chosen (the darker "this is it" look) and write it to the code. For a new row, insert a fresh
  // statement where the + was and drop into renaming the name; for an existing element, rewrite its constructor in place.
  chooseType(item, b) {
    const p = this.picking
    if (!p || !p.opts || p.committing) return // a commit is already underway: ignore a double-click
    p.headRow?.classList.remove("tl__typesel-opt--chosen") // the selection moves off the category label onto the picked type
    p.opts.forEach(o => o.classList.toggle("tl__typesel-opt--chosen", o === b))
    if (p.mode === "edit") this.commitEditType(item)
    else if (p.mode === "edit-anim") this.commitEditAnim(item)
    else if (p.mode === "add-anim") this.commitAddAnim(item)
    else this.commitNewType(item)
  }

  // New row, with its commit choreography:
  //   1. the drawer collapses, the chosen type riding DOWN to the category-selector row and held there (so it stays
  //      visible once the drawer is fully closed);
  //   2. from midway through that (CASCADE), the category selector goes off to the left the way it came, and what the
  //      inspector has about the new thing comes in after it, on the same light row: written to the code, its name a
  //      field already, for an immediate rename.
  commitNewType(item) {
    const p = this.picking
    if (!p || p.committing) return
    const at = p.at, anchor = this.pickAnchor(), code = this.typeCode(item), base = item[1]
    const chosen = p.opts?.find(o => o.classList.contains("tl__typesel-opt--chosen")) // the clicked type row
    this.endPreview(false) // the insert itself runs the scene
    const reveal = () => this.revealNewRow(p, { base, code }, at, anchor)
    if (!p.typesel || !chosen || still()) { this.closeTypeSelector(true); reveal(); return } // reduced motion / no drawer
    this.beginCommit(p) // lock out further interaction for the commit's duration
    this.playCommitClose(p, chosen, reveal)
  }

  // Shared start-of-commit: freeze interaction (p.committing is checked by every path that could tear the picking down or
  // mutate the drawer). Used by commitNewType, commitEditType and dismissPicking.
  beginCommit(p) {
    p.committing = true
    p.parked = null // so a still-pending edit-open expand() can't reverse-expand the drawer mid-commit
    clearTimeout(p.drawerTimer); p.drawerTimer = null
    document.removeEventListener("pointerdown", this.pickingOutside, true)
  }

  // A drawer row's natural width as a standalone pill (icon + label + padding) — it's normally stretched to the full list
  // width inside the drawer, so measure it free. .tl__typesel-opt and .tl__pill share the same 0 13px padding, so this is
  // the width the pill should take when collapsed to that selection.
  optPillWidth(opt) {
    if (!opt) return null
    const prev = opt.style.width
    opt.style.width = "max-content"
    const w = Math.ceil(opt.getBoundingClientRect().width)
    opt.style.width = prev
    return w
  }

  // Animate the pill's width to a target over the reveal's duration (the cross-axis beat shared by open and close). Clears any
  // in-flight width animation first and pins the end state inline so the pill holds its new width.
  animatePillWidth(catPill, targetW, ms, ease) {
    if (!catPill || targetW == null || still()) return
    const curW = catPill.offsetWidth
    catPill.getAnimations().forEach(a => a.cancel())
    catPill.style.width = `${targetW}px`
    if (curW === targetW) return
    catPill.animate([{ width: `${curW}px` }, { width: `${targetW}px` }], { duration: ms, easing: ease, fill: "both" })
  }

  // The shared closing choreography for a commit (new row OR existing element): run the drawer's AxisReveal in REVERSE to the
  // CHOSEN type (collapse to one row, the chosen type riding down to the category-selector row and held there — selected-first,
  // base-near, base-far parking in reverse). Calls done() at that point through it (CASCADE: midway), when the caller
  // sends the whole selector off, the drawer still closing on it as it goes.
  playCommitClose(p, chosen, done, at = CASCADE) {
    const items = [p.headRow, ...(p.opts || [])]
    p.reveal?.setSelected(items.indexOf(chosen)) // collapse toward the clicked type, whatever the drawer opened on
    // Contract the pill's WIDTH to fit the chosen selection, alongside the vertical collapse — the cross-axis beat of the
    // close (mirrors the open's width beat), so the drawer shrinks to a snug pill around the picked type, not the full list.
    const w = this.optPillWidth(chosen)
    p.drawerEndW = w
    this.animatePillWidth(p.catPill, w, REVEAL_CLOSE_MS, DRAWER_EASE_CLOSE)
    p.reveal?.close()
    setTimeout(() => { if (this.picking === p) done() }, Math.round(REVEAL_CLOSE_MS * at))
  }

  // The REVERSE of playCommitClose: expand a drawer that openTypeSelector left parked (collapsed to the element's current type —
  // see the edit branch, which built the AxisReveal with that type as the selection and left it collapsed). Run the reveal
  // forward (the chosen type rides up to its slot, the rest of the list assembling around it). Used by the edit-open choreography.
  playCommitOpen(p) {
    if (!p.reveal || !p.parked) return
    p.reveal.open()
    // Grow the pill's WIDTH (its collapsed selection width → the full list width) alongside the reveal — the cross-axis beat
    // of the open (mirrors the close). The edit flow parks the pill narrow; this widens it as the list assembles.
    this.animatePillWidth(p.catPill, p.pillW, REVEAL_OPEN_MS, DRAWER_EASE_OPEN)
    p.parked = null
  }

  // The new-row commit's second half: write the code and build the real row where the provisional one was, the inspector
  // on it (same place, same light), then the category selector off and its contents in.
  revealNewRow(p, { base, code }, at, anchor) {
    if (this.picking !== p) return
    this.endPicking(p)
    p.nameRow.remove(); p.laneRow.remove() // (synchronous with the real row's going in: no paint between)
    if (!this.insertThing({ base, code }, at, anchor)) { p.catsel.remove(); this.placePluses(); return } // insert failed: still bring the +s back around the real rows
    this.trade(p, this.makeMenu, false, { fresh: true })
  }

  // The category selector and what the inspector has, trading places: one train, going left as the selector leaves and
  // right as it comes, so the one always pushes the other. As the selector comes in, the inspector's values fade out in a
  // right-to-left stagger (and fade back in left-to-right on return), then hide so sideways scroll never reveals them.
  trade(p, menu, inward = false, { fresh = false } = {}) {
    const { catsel } = p, dist = Math.max(innerWidth, Math.ceil(catsel.offsetWidth + Math.max(0, parseFloat(catsel.style.left) || 0) + 16))
    if (still()) {
      this.clearMenuFade(menu)
      if (!inward) catsel.remove()
      return
    }
    if (inward) {
      this.ride(catsel, 0, -dist)
      this.fadeMenu(menu, true)
      this.ride(menu, dist).onfinish = () => { if (this.picking?.menu === menu) menu.style.visibility = "hidden" }
      return
    }
    this.pickingCloseFlush = () => { this.pickingCloseFlush = null; catsel.remove() }
    const flush = this.pickingCloseFlush
    this.ride(catsel, -dist).onfinish = () => { if (this.pickingCloseFlush === flush) flush(); else catsel.remove() }
    this.ride(menu, 0, dist)
    this.fadeMenu(menu, false, { fromZero: fresh })
  }

  // Every visible pill/item in an inspector menu, in left-to-right DOM order
  menuFadeItems(menu) {
    return [...menu.querySelectorAll(
      ".tl__ins-type, .tl__ins-name, .tl__name-input, .tl__menu-chip, .tl__chain-sep, .tl__chain-add, .tl__drawer-btn, .tl__arg, .tl__menu-item, .tl__menu-note, .tl__menu-head, .tl__menu-words, .tl__menu-delete, .tl__menu-ungroup, .tl__menu-confirm, .tl__seg"
    )].filter(n => !n.hidden && !n.closest("[hidden]") && n.getClientRects().length)
  }

  // Staggered opacity transition for inspector values when trading with or expanding into the category selector:
  // out=true fades right-to-left (far right first, ending on the far left); out=false mirrors it left-to-right.
  // skipType leaves .tl__ins-type out of the fade (the in-place expansion hides and replaces it with the category pill).
  fadeMenu(menu, out, { fromZero = false, skipType = false, skip = null } = {}) {
    const items = this.menuFadeItems(menu).filter(n => skip ? n !== skip : (!skipType || !n.classList.contains("tl__ins-type")))
    if (!items.length) return 0
    const mRect = menu.getBoundingClientRect()
    const base = (parseFloat(menu.style.left) || 0) - (this.band.el?.inside ? this.tlBodyTarget.scrollLeft : 0)
    const resting = items.map(el => {
      const r = el.getBoundingClientRect()
      const left = r.left - mRect.left + base
      return { el, left, right: left + r.width }
    })
    // Compute stagger rank over items actually in the viewport so off-screen pills to the right don't delay visible ones
    const inView = resting.filter(x => x.left < innerWidth && x.right > 0)
    const ordered = (inView.length ? inView : resting)
    const span = ordered.length > 1 ? Math.min(45, Math.floor(200 / (ordered.length - 1))) : 0
    const FADE_MS = 180
    let maxDelay = 0
    resting.forEach(({ el, left, right }) => {
      const prev = el.getAnimations().filter(a => a.id === "trade-fade")
      const cur = fromZero ? 0 : prev.length ? parseFloat(getComputedStyle(el).opacity) : (out ? 1 : 0)
      prev.forEach(a => { a.onfinish = null; a.cancel() })
      const idx = ordered.findIndex(x => x.el === el)
      let delay
      if (out) {
        // Right-to-left: off-screen right starts at 0, rightmost visible starts at 0, leftmost ends last
        delay = idx >= 0 ? (ordered.length - 1 - idx) * span : left >= innerWidth ? 0 : Math.max(0, ordered.length - 1) * span
      } else {
        // Left-to-right mirror on return
        delay = idx >= 0 ? idx * span : right <= 0 ? 0 : Math.max(0, ordered.length - 1) * span
      }
      maxDelay = Math.max(maxDelay, delay)
      const a = el.animate([{ opacity: cur }, { opacity: out ? 0 : 1 }], { id: "trade-fade", duration: FADE_MS, delay, easing: "ease", fill: "both" })
      if (!out) a.onfinish = () => a.cancel()
    })
    return FADE_MS + maxDelay
  }

  // In-place type expansion: sibling category pills slide out from underneath the clicked type pill (left and right)
  // while the other inspector properties fade out right-to-left; halfway through (CASCADE), the category's drawer
  // starts opening upward in usual INSERTABLE order.
  expandChooser(p, menu, origin) {
    const trigger = p.originEl ?? menu.lead?.type
    if (trigger) trigger.style.visibility = "hidden"
    for (const c of p.cats) for (const a of c.getAnimations()) if (a.id === "fan") { a.onfinish = null; a.cancel() }
    const startW = Math.round(origin.width)
    p.catPill.style.width = `${startW}px`
    // Measure at startW so right-side siblings compensate accurately as catPill widens linearly alongside their translateX
    const catRect = p.originCatEl.getBoundingClientRect()
    const siblingRects = new Map(p.cats.filter(c => c !== p.originCatEl).map(c => [c, c.getBoundingClientRect()]))
    const originCenter = origin.left + origin.width / 2

    const selfAnim = p.originCatEl.animate(
      [{ transform: `translateX(${origin.left - catRect.left}px)` }, { transform: "translateX(0)" }],
      { id: "fan", duration: REVEAL_OPEN_MS, easing: DRAWER_EASE_OPEN, fill: "both" }
    )
    selfAnim.onfinish = () => selfAnim.cancel()

    for (const [c, cRect] of siblingRects) {
      const startDx = originCenter - (cRect.left + cRect.width / 2)
      const a = c.animate([
        { transform: `translateX(${startDx}px) scale(.86)`, opacity: 0 },
        { opacity: 1, offset: 0.25 },
        { transform: "translateX(0) scale(1)", opacity: 1 },
      ], { id: "fan", duration: REVEAL_OPEN_MS, easing: DRAWER_EASE_OPEN, fill: "both" })
      a.onfinish = () => a.cancel()
    }

    p.drawerTimer = setTimeout(() => {
      p.drawerTimer = null
      if (this.picking !== p || p.committing || !p.reveal || !p.parked) return
      p.reveal.open()
      this.animatePillWidth(p.catPill, p.pillW, REVEAL_OPEN_MS, DRAWER_EASE_OPEN)
      p.parked = null
      clearTimeout(p.calmTimer)
      p.calmTimer = setTimeout(() => { if (this.picking === p) p.openSettled = true }, REVEAL_OPEN_MS)
    }, Math.round(REVEAL_OPEN_MS * CASCADE))

    const fadeEnd = this.fadeMenu(menu, true, { skip: trigger })
    setTimeout(() => { if (this.picking === p) menu.style.visibility = "hidden" }, Math.max(fadeEnd, REVEAL_OPEN_MS))
  }

  // Reverse of expandChooser: the active category pill shrinks back onto menu.lead.type while the sibling pills slide
  // back underneath it and fade out, and the other inspector properties fade back in left-to-right at the same time.
  // When drawer is passed, its in-flight close animation finishes alongside this collapse without clipping.
  collapseChooser(p, menu, { fresh = false, activeCat = null, liveRects = null, drawer = null, onDone = null } = {}) {
    const startOpacity = new Map(p.cats.map(c => {
      const v = parseFloat(getComputedStyle(c).opacity)
      return [c, Number.isFinite(v) ? v : 1]
    }))
    for (const c of p.cats) for (const a of c.getAnimations()) if (a.id === "fan") { a.onfinish = null; a.cancel() }
    const trigger = p.kind === "anim" ? menu?.querySelector(".tl__menu-chip") : menu.lead?.type
    const target = trigger?.getBoundingClientRect()
    if (!target || !activeCat) {
      drawer?.reveal?.cancel()
      this.fadeMenu(menu, false, { fromZero: fresh, skipType: false })
      if (trigger) trigger.style.visibility = ""
      p.catsel.remove()
      onDone?.()
      return
    }
    activeCat.style.zIndex = "3"
    trigger.style.visibility = "hidden"
    let done = false
    const flush = () => {
      if (done) return
      done = true
      const current = this.pickingCloseFlush === flush
      if (current) this.pickingCloseFlush = null
      drawer?.reveal?.cancel()
      if (trigger) trigger.style.visibility = ""
      p.catsel.remove()
      if (current) onDone?.()
    }
    this.pickingCloseFlush = flush

    const startRest = new Map(p.cats.map(c => [c, c.getBoundingClientRect()]))
    const drawerIdx = drawer ? p.cats.indexOf(drawer.cat) : -1
    const deltaW = drawerIdx >= 0 ? drawer.endW - drawer.pill.getBoundingClientRect().width : 0
    const endOf = (c, i) => {
      const r = startRest.get(c)
      const endLeft = i > drawerIdx && drawerIdx >= 0 ? r.left + deltaW : r.left
      const endWidth = i === drawerIdx ? drawer.endW : r.width
      return { r, endLeft, endCenter: endLeft + endWidth / 2 }
    }

    const activeIdx = p.cats.indexOf(activeCat)
    const { r: restRect, endLeft: activeEndLeft } = endOf(activeCat, activeIdx)
    const liveRect = liveRects?.get(activeCat) ?? restRect
    const startDx = liveRect.left - restRect.left
    const endDx = target.left - activeEndLeft
    const targetCenter = target.left + target.width / 2

    const selfAnim = activeCat.animate(
      [{ transform: `translateX(${startDx}px)` }, { transform: `translateX(${endDx}px)` }],
      { id: "fan", duration: REVEAL_CLOSE_MS, easing: DRAWER_EASE_CLOSE, fill: "both" }
    )
    selfAnim.onfinish = flush

    const pill = activeCat.querySelector(".tl__pill")
    if (pill && !(drawer && activeCat === drawer.cat)) {
      const startW = Math.round(liveRect.width), endW = Math.round(target.width)
      pill.style.transition = "none" // (snap straight from open-drawer transparent spacer to solid pill)
      pill.style.overflow = "hidden"
      if (startW !== endW) {
        pill.animate([{ width: `${startW}px` }, { width: `${endW}px` }], { duration: REVEAL_CLOSE_MS, easing: DRAWER_EASE_CLOSE, fill: "both" })
      }
      pill.animate([{ padding: "0 13px" }, { padding: p.kind === "anim" ? "0 11px" : "0 11px 0 8px" }], { duration: REVEAL_CLOSE_MS, easing: DRAWER_EASE_CLOSE, fill: "both" })
    }

    p.cats.forEach((c, i) => {
      if (c === activeCat) return
      const { r: cRest, endCenter: cEndCenter } = endOf(c, i)
      const cLive = liveRects?.get(c) ?? cRest
      const cStartDx = (cLive.left + cLive.width / 2) - (cRest.left + cRest.width / 2)
      const cEndDx = targetCenter - cEndCenter
      const curOp = startOpacity.get(c) ?? 1
      c.animate([
        { transform: `translateX(${cStartDx}px) scale(1)`, opacity: curOp },
        { opacity: curOp, offset: 0.75 },
        { transform: `translateX(${cEndDx}px) scale(.86)`, opacity: 0 },
      ], { id: "fan", duration: REVEAL_CLOSE_MS, easing: DRAWER_EASE_CLOSE, fill: "both" })
    })

    this.fadeMenu(menu, false, { fromZero: fresh, skip: trigger })
  }

  clearMenuFade(menu) {
    if (!menu) return
    for (const a of menu.getAnimations({ subtree: true })) if (a.id === "trade-fade") { a.onfinish = null; a.cancel() }
  }

  // Slides something sideways to x, from where it is (turned back midway) or from an x given
  ride(node, x, from = null) {
    const was = node.getAnimations().filter(a => a.id === "ride")
    const at = was.length ? getComputedStyle(node).transform : `translateX(${from ?? 0}px)`
    was.forEach(a => { a.onfinish = null; a.cancel() })
    const a = node.animate([{ transform: at }, { transform: `translateX(${x}px)` }], { id: "ride", duration: SLIDE_MS, easing: SLIDE_EASE, fill: "both" })
    if (!x) a.onfinish = () => a.cancel() // (there: nothing left holding it)
    return a
  }

  // The category selector done with, whatever took it away: nothing listening, nothing held, nothing previewed. (Its
  // elements are the caller's to send off.)
  endPicking(p) {
    this.pan?.stop()
    this.flushTypeselClose() // settle any deferred restore now, so it can't steal focus from what opens next
    clearTimeout(p.calmTimer)
    clearTimeout(p.drawerTimer); p.drawerTimer = null
    document.removeEventListener("pointerdown", this.pickingOutside, true)
    this.stopPickingPlacement(p)
    this.tlBodyTarget.style.overflowY = "" // unlock the vertical scroll the selector held
    this.element.classList.remove("app--picking")
    p.anchor?.classList.remove("tl__gap--open")
    this.picking = null
    this.editor?.showPreview(null)
    this.editor?.showRange(null)
  }

  // Drop the placement listeners (scroll / resize / ResizeObserver) that keep the portalled selector glued to its row.
  stopPickingPlacement(p = this.picking) {
    if (this.placePickingFn) {
      this.tlBodyTarget.removeEventListener("scroll", this.placePickingFn)
      window.removeEventListener("resize", this.placePickingFn)
      this.placePickingFn = null
    }
    if (p?.placeRO) { p.placeRO.disconnect(); p.placeRO = null }
  }

  // Editing an element: rewrite just its constructor call — keeping the variable name and any chained .move_to(...) etc. —
  // to the chosen type, in one undoable edit. Re-picking the element's current type is a no-op (its args are left intact);
  // switching type carries over the styling args the new type also understands (color, fill) so they aren't silently lost
  // (type-specific args like a Circle's radius are dropped, since the new type may not accept them).
  commitEditType(item) {
    const p = this.picking
    if (!p || p.committing) return
    const keep = INSERT_ARGS[p.category] ?? [] // (read now: closing the drawer forgets its category)
    const edit = () => {
      const { lead } = p.menu, made = this.editor?.madeAt(lead.line, lead.name), kept = {}
      if (!made?.base || made.fn === item[2].match(/^\s*([A-Za-z_]\w*)/)?.[1]) return false
      for (const a of made.args.items) if (a.name && keep.includes(a.name)) kept[a.name] = a.text
      this.editor.change({ from: made.base.from, to: made.base.to, insert: this.typeCode(item, kept) }, { isolate: true })
      this.timelineDirty = true
      return true
    }
    const chosen = p.opts?.find(o => o.classList.contains("tl__typesel-opt--chosen"))
    if (!p.typesel || !chosen || still()) return this.backToInspector(p, { edit })
    this.beginCommit(p)
    this.playCommitClose(p, chosen, () => this.backToInspector(p, { edit, keepDrawer: true }))
  }

  // From the category selector back to what the inspector had, collapsing the active category pill back onto the type
  // button while siblings slide underneath it and the rest of the inspector fades back in. edit: the change of type, if
  // there was one: then it's what the new type has. instant: something else is opening. keepDrawer: the drawer's close
  // animation is already in flight and finishes alongside collapseChooser.
  backToInspector(p, { edit = null, instant = false, keepDrawer = false } = {}) {
    if (this.picking !== p) return
    const triggerOf = m => p.kind === "anim" ? m?.querySelector(".tl__menu-chip") : m?.lead?.type
    const liveRects = new Map(p.cats.map(c => [c, c.getBoundingClientRect()]))
    const drawer = keepDrawer && !instant && !still() && p.typesel
      ? { cat: p.catEl, pill: p.catPill, reveal: p.reveal, endW: p.drawerEndW ?? p.pillW0 }
      : null
    p.committing = false // (this teardown owns closing the drawer now)
    if (!drawer) this.closeTypeSelector(true)
    else {
      clearTimeout(p.calmTimer); p.calmTimer = null
      clearTimeout(p.drawerTimer); p.drawerTimer = null
      this.restoreCategories()
    }
    const keys = p.catsel.contains(document.activeElement) || document.activeElement === document.body
    this.endPicking(p)
    let { menu } = p, replaced = false
    menu.inert = false
    menu.style.visibility = ""
    if (triggerOf(menu)) triggerOf(menu).style.visibility = ""
    const reopen = edit && (p.mode === "edit-anim"
      ? () => this.openEditMenu(p.clip, { again: true, enter: "none", forceIndex: p.spot.replace.index })
      : menu.retyped?.())
    const didEdit = !!edit?.()
    const activeCat = didEdit && (drawer?.cat ?? p.catEl) ? (drawer?.cat ?? p.catEl) : p.originCatEl
    if (didEdit) {
      sound("soft", s => s.arrive())
      const fresh = reopen?.()
      if (fresh) { menu = fresh; replaced = true }
      else if (p.mode === "edit") this.refreshLead(menu)
    }
    this.placePluses()
    if (!this.band.holds(menu)) {
      drawer?.reveal?.cancel()
      if (triggerOf(p.menu)) triggerOf(p.menu).style.visibility = ""
      return p.catsel.remove() // (nothing of it left to open on again: closed)
    }
    if (p.mode === "edit") this.band.rewind() // (the timeline may have been scrolled along to the drawer: back to the type and name)
    if (instant || still()) {
      drawer?.reveal?.cancel()
      p.catsel.remove()
      menu.getAnimations().forEach(a => a.cancel())
      this.clearMenuFade(menu)
      if (triggerOf(p.menu)) triggerOf(p.menu).style.visibility = ""
      if (triggerOf(menu)) triggerOf(menu).style.visibility = ""
      if (keys) triggerOf(menu)?.focus({ preventScroll: true })
      return
    }
    menu.restore() // (what it was previewing, put away as the category selector came in: back)
    if (activeCat && !(drawer && activeCat === drawer.cat)) {
      if (p.kind === "anim" && didEdit) {
        if (activeCat.dataset.category === "Transform It") {
          const t = triggerOf(menu)?.dataset.transformTarget
          if (t) this.markCatPillTyped(activeCat, this.laneFn(t), t, { icon: true })
        } else {
          this.markCatPillTyped(activeCat, null, triggerOf(menu)?.querySelector(".tl__menu-chip-label")?.textContent ?? "")
        }
      } else if (menu.lead?.fn && (didEdit || activeCat !== p.originCatEl)) {
        const info = typeInfo(menu.lead.fn)
        if (info && didEdit) this.markCatPillTyped(activeCat, menu.lead.fn, info.label)
      }
    }
    this.collapseChooser(p, menu, {
      fresh: replaced,
      activeCat,
      liveRects,
      drawer,
      onDone: keys ? () => triggerOf(menu)?.focus({ preventScroll: true }) : null,
    })
  }

  // Run (and clear) a deferred close's pending restore right now, if one is in flight. Called before reusing the pill
  // (openTypeSelector) or tearing the whole selector down, so a stale 180ms timer can't later collapse a reopened drawer.
  flushTypeselClose() {
    if (this.typeselCloseTimer == null) return
    clearTimeout(this.typeselCloseTimer)
    this.typeselCloseTimer = null
    const r = this.typeselCloseRestore; this.typeselCloseRestore = null
    r?.()
  }

  closeTypeSelector(instant = false) {
    const p = this.picking
    if (!p || !p.typesel || p.committing) return // a commit owns the drawer's teardown; don't interrupt it
    // Settle any EARLIER deferred close before this one runs. The deferred restore lives in single slots
    // (typeselCloseTimer/typeselCloseRestore); without this, closing a second drawer (e.g. switching categories, then
    // committing or switching again) would overwrite the slots and orphan the first timer, which later fires on a
    // since-reopened pill — cancelling its open animation and clearing its width, collapsing a visibly-open drawer.
    this.flushTypeselClose()
    const body = p.typesel, catPill = p.catPill, catEl = p.head, w0 = p.pillW0, reveal = p.reveal
    const hadFocus = body.contains(document.activeElement) // the focused type row is about to be removed
    this.restoreCategories()
    p.cats.forEach(c => c.classList.remove("tl__catsel-cat--open"))
    catEl?.removeAttribute("aria-expanded")
    if (p.calmTimer) { clearTimeout(p.calmTimer); p.calmTimer = null } // the "wait for the open to settle" timer, if still pending
    if (p.drawerTimer) { clearTimeout(p.drawerTimer); p.drawerTimer = null }
    p.calm = p.openSettled = false
    p.typesel = p.typeselBody = p.opts = p.head = p.headRow = p.catEl = p.category = p.hovered = p.catPill = p.pillW0 = p.pillW = p.current = p.drawerUp = p.headH = p.parked = p.fullH = p.reveal = null
    // (the placement listeners belong to the whole picking session — startPickingPlacement — not the drawer; they stay)
    const restore = () => {
      body.remove()
      if (catPill) { catPill.getAnimations().forEach(a => a.cancel()); catPill.style.width = "" }
      // The drawer closed but the category selector remains (two-step close / Escape): return focus to the header so the
      // next arrow/escape keeps working, instead of letting it fall to document.body (where arrows step the video frame).
      if (hadFocus && catEl?.isConnected) catEl.focus({ preventScroll: true })
    }
    if (instant || still()) { reveal?.cancel(); return restore() }
    // Run the drawer's AxisReveal in reverse — collapse back to the current selection (the element's current type in the edit
    // flow, else the category label) — and narrow the pill back to its resting width alongside. The reveal holds the collapsed
    // state on finish; the deferred restore then removes the body and clears the pill width.
    reveal?.close()
    if (catPill) {
      const curW = catPill.offsetWidth
      catPill.getAnimations().forEach(a => a.cancel())
      catPill.animate([{ width: `${curW}px` }, { width: `${w0}px` }], { duration: REVEAL_CLOSE_MS, easing: DRAWER_EASE_CLOSE, fill: "both" })
    }
    this.typeselCloseRestore = restore
    this.typeselCloseTimer = setTimeout(() => { this.typeselCloseTimer = null; this.typeselCloseRestore = null; restore() }, REVEAL_CLOSE_MS)
  }

  closeCategorySelector(instant = false) {
    this.flushPickingClose() // finish any still-animating PREVIOUS close NOW, so it can't linger behind this open/close
    const p = this.picking
    if (!p) return
    if (p.mode === "edit" || p.mode === "edit-anim") return this.backToInspector(p, { instant })
    this.flushTypeselClose() // settle any deferred drawer close first, so its timer can't fire on the removed catsel
    // The open drawer, if any, plays its reverse-reveal collapse as part of the closing motion (not an instant drop); it's
    // torn out when the catsel is removed below. (Instant/reduced-motion still drops it at once.)
    const animated = !instant && !still() && !!p.typesel && !!p.reveal
    this.closeTypeSelector(!animated)
    const settle = this.typeselCloseRestore // (endPicking would settle it at once: the drawer goes with the selector instead)
    if (animated) { clearTimeout(this.typeselCloseTimer); this.typeselCloseTimer = this.typeselCloseRestore = null }
    this.endPicking(p)

    // The removal is held in a single flushable slot so a rapid re-open (openCategorySelector/openTypeChooser, which call
    // flushPickingClose) tears the row down synchronously BEFORE it measures its own — else the next selector is placed
    // against a still-collapsing provisional row and sits a row off for the session.
    let timer = null
    const finish = () => {
      if (this.pickingCloseFlush !== finish) return // already run or superseded
      this.pickingCloseFlush = null
      clearTimeout(timer)
      settle?.()
      p.catsel.remove()
      if (p.mode === "new") {
        p.nameRow.remove(); p.laneRow.remove() // the provisional row
        this.placePluses() // the +s come back around the real rows
      } else if (!p.committed && this.addMenu === p.menu) {
        this.clearPick()
      }
    }
    this.pickingCloseFlush = finish
    if (instant || still()) return finish()

    // The closing animation: the category pills fade out as a staggered group, the provisional row collapsing in step
    const CAT_FADE_MS = 150, CAT_STAGGER = 45
    const fadeEnd = CAT_FADE_MS + Math.max(0, p.cats.length - 1) * CAT_STAGGER
    p.cats.forEach((c, i) => c.animate([{ opacity: 1 }, { opacity: 0 }], { duration: CAT_FADE_MS, delay: i * CAT_STAGGER, easing: "ease", fill: "forwards" }))
    if (p.mode === "new") {
      smoothHeight(p.nameRow, null)
      smoothHeight(p.laneRow, null)
    }
    timer = setTimeout(finish, Math.max(fadeEnd, animated ? REVEAL_CLOSE_MS : 0)) // (not before the drawer's shut)
  }

  // Run a pending animated category-selector close teardown immediately (before a new open measures layout, so a
  // still-collapsing provisional row can't skew the next selector's placement).
  flushPickingClose() {
    this.pickingCloseFlush?.()
  }

  // The category selector gone at once, even midway through a commit: what it was for is closing, or something else opens
  dropPicking() {
    if (this.picking) this.picking.committing = false
    this.closeCategorySelector(true)
  }

  // The inspector's type pressed: the type pill expands in place to become its category's drawer in the usual INSERTABLE
  // order, the other category pills slide out from underneath it (left and right), and the rest of the inspector fades
  // out right-to-left at the same time. The way back is backToInspector.
  openTypeChooser(menu) {
    const { lead } = menu, info = typeInfo(lead?.fn)
    if (!info || this.picking?.committing || !this.band.holds(menu)) return // an unknown constructor: nothing to turn into
    this.flushPickingClose()
    if (this.picking) return
    const origin = lead.type.getBoundingClientRect()
    menu.unlook?.()
    menu.unshowArgs?.()
    this.endPreview()
    const catsel = this.buildCatsel()
    this.bandHost.append(catsel)
    // The thing's own category pill shows its CURRENT type (icon + type label) in its usual INSERTABLE slot, so switching
    // to another category leaves the current type visible there, and switching back re-parks to it (openTypeSelector).
    // Done before catselW0 is measured so the natural width that placePicking centres on accounts for the type pill.
    const ownIndex = INSERTABLE.findIndex(([c]) => c === info.category)
    const catEl = catsel._cats[ownIndex]
    this.markCatPillTyped(catEl, lead.fn, info.label)
    const p = this.picking = { mode: "edit", menu, rowEl: this.band.el, editCategory: info.category, editBase: info.base, ownIndex, originCatEl: catEl, catsel, cats: catsel._cats, catselW0: catsel.offsetWidth }
    this.element.classList.add("app--picking")
    menu.inert = true
    this.startPickingPlacement()
    this.armCatselKeys(catsel, catsel._cats)
    this.armPickingOutside()
    // Its own category's drawer, built PARKED to its current type (collapsed to that type sitting in the pill), then expanded
    // in place alongside the sibling fan-out and inspector fade.
    this.openTypeSelector(info.category, catEl, { park: info.base, defer: true })
    if (still()) { menu.style.visibility = "hidden"; catEl.focus({ preventScroll: true }); return } // (the drawer's open already)
    catEl.focus({ preventScroll: true }) // so the keyboard (↑/↓ types, ←/→ categories, Esc) works at once
    this.expandChooser(p, menu, origin)
  }

  animCatalog(spot, n, { allowAppear = false } = {}) {
    const on = spot.mode === "join" ? spot.join.onScreen : spot.after.onScreen
    if (!on) return [["Bring in", allowAppear && spot.mode === "new" ? [...BRING_IN, APPEAR] : BRING_IN]]
    const at = spot.mode === "join" ? spot.join.line : spot.after.line + 1
    const shown = (spot.mode === "join" ? spot.join : spot.after).shown
    const upTo = (this.store?.sections ?? []).slice(0, Math.max(0, spot.section) + (spot.mode === "join" ? 0 : 1))
    const gone = name => !!shown && !shown.includes(name) && upTo.some(x => x.on_start?.includes(name) || x.on_end?.includes(name))
    const others = (this.laneData ?? []).filter(l => l.name !== n && !l.unnamed && l.line < at && this.nameUsableAt(l, at) && !this.store?.values[l.name] && !gone(l.name)).map(l => l.name)
    return [
      ["Change It", CHANGE],
      ["Highlight It", POINT_AT],
      ...(others.length ? [["Transform It", others.map(transformInto)]] : []),
      ["Remove It", TAKE_OUT],
    ]
  }

  animMatch(catalog, a) {
    if (a?.kind === "call") {
      if (a.fn === "Transform" || /Transform/.test(a.fn)) {
        const other = a.args?.items?.filter(i => !i.name)[1]?.text
        const group = catalog.find(([c]) => c === "Transform It")
        const idx = group && other ? group[1].findIndex(e => e.label === other) : -1
        if (idx >= 0) return { category: "Transform It", entry: group[1][idx], index: idx }
      }
      for (const [category, items] of catalog) {
        const idx = items.findIndex(e => e.fn === a.fn)
        if (idx >= 0) return { category, entry: items[idx], index: idx }
      }
    } else if (a?.kind === "animate" && a.methods?.length === 1) {
      for (const [category, items] of catalog) {
        const idx = items.findIndex(e => e.method === a.methods[0].name)
        if (idx >= 0) return { category, entry: items[idx], index: idx }
      }
    }
    return { category: catalog[0][0], entry: null, index: 0 }
  }

  animWrite(p, entry) {
    const target = p.target ?? p.spot.name, v = entryValues(entry)
    return { code: entryCode(entry, target, v), statement: entry.statement?.(target) }
  }

  openAnimChooser(menu, clip) {
    this.cancelPendingMenuDrawer()
    if (this.menuDrawer) this.closeMenuDrawer()
    const index = this.editing?.index
    const r = this.laneData?.findIndex(l => l.name === clip.lane) ?? -1
    const s = this.store?.sections[clip.section]
    if (index == null || r < 0 || !s || this.picking?.committing || !this.band.holds(menu)) return
    const a = this.editor?.animationsAt(clip.line)?.anims[index]
    if (!a?.target) return
    this.flushPickingClose()
    if (this.picking) return
    const trigger = menu?.querySelector(".tl__menu-chip")
    if (!trigger) return
    const turns = this.store.sections.filter(x => x.line === s.line)
    const spot = this.spotFor(r, this.laneData[r], clip.section) ?? { row: r, name: clip.lane, section: clip.section, join: null, why: null, after: null }
    const isBringIn = a.kind === "call" && BRING_IN.some(e => e.fn === a.fn)
    const onScreen = isBringIn ? false : (a.kind === "animate" || CATALOGUE.some(e => e.fn === a.fn) ? true : !!s.on_start?.includes(clip.lane))
    spot.join = {
      line: s.line, start: s.start, end: s.end, label: s.label, onScreen, shown: s.on_start ?? null,
      repeats: turns.length, blocks: turns.map(x => [x.start, x.end]),
    }
    spot.mode = "join"
    spot.replace = { line: clip.line, index, target: a.target }
    spot.at = this.frame
    const catalog = this.animCatalog(spot, clip.lane)
    const match = this.animMatch(catalog, a)
    const currentLabel = trigger.querySelector(".tl__menu-chip-label")?.textContent ?? match.entry?.label ?? match.category
    const origin = trigger.getBoundingClientRect()
    menu.unlook?.()
    menu.unshowArgs?.()
    this.endPreview()
    const catsel = this.buildCatsel(catalog)
    this.bandHost.append(catsel)
    const ownIndex = catalog.findIndex(([c]) => c === match.category)
    const catEl = catsel._cats[ownIndex]
    if (match.category === "Transform It" && match.entry) {
      this.markCatPillTyped(catEl, this.laneFn(match.entry.label), match.entry.label, { icon: true })
    } else {
      this.markCatPillTyped(catEl, null, currentLabel)
    }
    const p = this.picking = {
      mode: "edit-anim", kind: "anim", menu, clip, spot, target: a.target, catalog,
      rowEl: this.band.el, originEl: trigger, centerTarget: trigger,
      editCategory: match.category, editBase: match.entry?.label ?? null, ownIndex, originCatEl: catEl,
      catsel, cats: catsel._cats, catselW0: catsel.offsetWidth,
    }
    this.element.classList.add("app--picking")
    menu.inert = true
    this.startPickingPlacement()
    this.armCatselKeys(catsel, catsel._cats)
    this.armPickingOutside()
    this.openTypeSelector(match.category, catEl, { park: match.entry?.label ?? null, defer: true })
    if (still()) { menu.style.visibility = "hidden"; catEl.focus({ preventScroll: true }); return }
    catEl.focus({ preventScroll: true })
    this.expandChooser(p, menu, origin)
  }

  commitEditAnim(item) {
    const p = this.picking
    if (!p || p.committing) return
    const cur = this.editor?.animationsAt(p.spot.replace.line)?.anims[p.spot.replace.index]
    const w = this.animWrite(p, item)
    const rt = this.ownTime(cur)?.text
    if (rt != null && w.code && !/\brun_time\s*=/.test(w.code)) {
      if (/\.animate\./.test(w.code)) w.code = w.code.replace(/\.animate\./, `.animate(run_time=${rt}).`)
      else if (/\)\s*$/.test(w.code)) w.code = w.code.replace(/\)\s*$/, `, run_time=${rt})`)
    }
    const sel = this.captureSelection()
    const edit = () => {
      const plan = this.planAnimation(p.spot, w)
      if (!plan || item.label === p.editBase) return false
      this.editor.change({ from: plan.from, to: plan.to, insert: w.code }, { isolate: true, historySel: { before: sel, after: sel } })
      this.timelineDirty = true
      return true
    }
    const chosen = p.opts?.find(o => o.classList.contains("tl__typesel-opt--chosen"))
    if (!p.typesel || !chosen || still()) return this.backToInspector(p, { edit })
    this.beginCommit(p)
    this.playCommitClose(p, chosen, () => this.backToInspector(p, { edit, keepDrawer: true }))
  }

  openAnimAdder(menu, spot, n) {
    if (this.addMenu !== menu || this.picked !== spot || !this.band.holds(menu)) return
    this.flushPickingClose()
    if (this.picking) return
    const catalog = this.animCatalog(spot, n, { allowAppear: true })
    const catsel = this.buildCatsel(catalog)
    this.bandHost.append(catsel)
    const centerTarget = this.lanesTarget.querySelector(".tl__ghost--picked") ?? this.waitsTarget.querySelector(".tl__band--picked")
    const p = this.picking = {
      mode: "add-anim", kind: "anim", menu, spot, target: spot.replace?.target ?? n, catalog,
      rowEl: this.band.el, centerTarget, catsel, cats: catsel._cats, catselW0: catsel.offsetWidth,
    }
    this.element.classList.add("app--picking")
    this.startPickingPlacement()
    this.armCatselKeys(catsel, catsel._cats)
    this.armPickingOutside()
    if (!still()) catsel._cats.forEach((cat, i) => cat.animate(
      [{ opacity: 0, transform: "translateX(-10px)" }, { opacity: 1, transform: "none" }],
      { duration: 260, delay: 60 + i * 45, easing: "cubic-bezier(.2, .7, .3, 1)", fill: "backwards" }))
    sound("soft", s => s.arrive())
    if (catalog.length === 1) this.openTypeSelector(catalog[0][0], catsel._cats[0])
    catsel._cats[0]?.focus({ preventScroll: true })
  }

  commitAddAnim(item) {
    const p = this.picking
    if (!p || p.committing) return
    if (this.renaming && p.menu?.contains(this.renaming.input)) this.renaming.finish(true)
    const w = this.animWrite(p, item)
    const root = this.laneStep(p.spot.name)
    sound("soft", s => s.place([root, root + 2]))
    this.pickedLabel = item.label
    this.drawGhost()
    this.endPreview(false)
    const finish = () => {
      if (this.picking !== p) return
      p.committed = true
      this.endPicking(p)
      p.catsel.remove()
      if (w.code) this.editNewClip = { lane: p.spot.name }
      this.addAnimation(p.spot, w)
    }
    const chosen = p.opts?.find(o => o.classList.contains("tl__typesel-opt--chosen"))
    if (!p.typesel || !chosen || still()) { this.closeTypeSelector(true); finish(); return }
    this.beginCommit(p)
    this.playCommitClose(p, chosen, finish)
  }

  // A name not yet used in the code: the base itself, or base2, base3…
  uniqueName(base) {
    let name = base
    for (let n = 2; this.editor?.usesName(name); n++) name = `${base}${n}`
    return name
  }

  // Every line the timeline says (its clips', plays', groups', rows', and the lines their clicks go to), moved by to
  // (old line -> new) as the code's edited, till the next bake draws it again. Left as drawn, a play pushed down a
  // line by one put in above it lit as the cursor's (the cursor on the new line, the play's old number), and a click
  // on a clip went to the line above its own. What each said as drawn is kept, for backToDrawn.
  moveLines(to) {
    if (this.pickedLine) this.pickedLine = to(this.pickedLine)
    for (const x of [...(this.clipEls ?? []), ...(this.playEls ?? []), ...(this.groupEls ?? []), ...(this.nameEls ?? [])]) {
      if (!x.line) continue
      x.drawnLine ??= x.line
      x.line = to(x.line)
    }
    const said = (this.drawnSaid ??= new Map())
    for (const e of this.tlFrameTarget.querySelectorAll("[data-editor-line-param]")) {
      const n = Number(e.dataset.editorLineParam)
      if (!n || to(n) === n) continue
      if (!said.has(e)) said.set(e, { line: e.dataset.editorLineParam, label: e.getAttribute("aria-label"), title: e.getAttribute("title") })
      e.dataset.editorLineParam = to(n)
      for (const a of ["aria-label", "title"]) {
        const v = e.getAttribute(a)
        if (v) e.setAttribute(a, v.replace(/\bline (\d+)/, (_, k) => `line ${to(Number(k))}`))
      }
    }
    this.dirty = true // (lit as the cursor's line's again, by the lines they're on now)
  }

  // An edit (u: the editor's update, saying where each position went): the timeline's lines where it put them
  followEdit(u) {
    if (!u?.docChanged || !this.clipEls) return
    const a = u.startState.doc, b = u.state.doc
    this.moveLines(n => (n >= 1 && n <= a.lines ? b.lineAt(u.changes.mapPos(a.line(n).from, 1)).number : n))
  }

  // The code back to what the timeline was drawn from (undone): every line as drawn, and what was taken out meanwhile
  // faded back in
  backToDrawn() {
    for (const x of [...(this.clipEls ?? []), ...(this.playEls ?? []), ...(this.groupEls ?? []), ...(this.nameEls ?? [])]) {
      if (x.drawnLine != null) { x.line = x.drawnLine; x.drawnLine = null }
    }
    for (const [e, was] of this.drawnSaid ?? []) {
      e.dataset.editorLineParam = was.line
      for (const [a, v] of [["aria-label", was.label], ["title", was.title]]) if (v != null) e.setAttribute(a, v)
    }
    this.drawnSaid = null
    for (const e of this.goneEls ?? []) e.classList.remove("tl--gone")
    this.goneEls = null
    if (this.timelineSig === "renamed") this.timelineDirty = true
    this.dirty = true
  }

  // Taken out of the code: what it was in the timeline fades out at once (app.css .tl--gone), not left as it was till
  // the bake that draws the timeline without it (the edit's wait, then the whole scene run again: a second or more).
  // The bake's timeline is new elements, so nothing stays faded; a scene that won't run leaves them gone, as they are
  // from the code. Lines: the lines in the timeline taken out, whatever they had there (its clips, plays, groups).
  fadeOut(els = [], lines = null) {
    const on = x => lines && x.line >= lines[0] && x.line <= lines[1]
    const secs = this.store?.sections ?? []
    for (const x of [...(this.clipEls ?? []), ...(this.playEls ?? []), ...(this.groupEls ?? [])]) if (on(x)) els.push(x.el)
    for (const w of this.waitEls ?? []) if (on({ line: secs[w.section]?.line })) els.push(w.el)
    for (const e of els) if (e) { e.classList.add("tl--gone"); (this.goneEls ??= []).push(e) }
  }

  insertThing({ base, code }, at, anchor) {
    if (!this.editor) return null
    const name = this.uniqueName(base)
    const line = this.editor.insertStatement(`${name} = ${code}`, anchor.line, anchor.where, {
      isolate: true,
      historySel: plan => ({ before: { kind: "none" }, after: { kind: "row", name, line: plan.line } }),
    })
    if (!line) return null
    sound("soft", s => s.arrive()) // a new thing in the scene: a little pop
    // Its row, where you clicked, until the next bake draws the timeline again (the rows under it, and every line in
    // the timeline below, moved down a line by the edit itself: followEdit)
    // (A preview of this very line may have drawn its row already: that row is the one)
    const shown = this.nameEls.find(n => n.el.dataset.editorNameParam === name)
    let button = shown?.el
    if (shown) {
      shown.line = line // (a preview's row: drawn on its line already, not moved with the rest)
      shown.el.dataset.editorLineParam = line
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
    this.showPickedLine(line) // the new line, glided into view and highlighted without taking focus
    this.startRename(this.openMakeMenu(name, line, { thenWords: true, enter: "none" }))
    return button
  }

  // ---------------------------------------------------------------------------
  // Adding an animation to a lane. A scene's time is its self.play()s and waits, one after another, so a spot on a
  // lane is one of those blocks: tapping (or clicking) a lane's empty space picks the block there and shows it as a
  // ghost clip and opens the add menu, which offers to join that play (its animations all start together) or to start
  // a new play after it, and then animations that suit whether the thing is on screen at that moment.
  // ---------------------------------------------------------------------------

  // The spot on a lane at a point in time: the block there (the last one, past the end), or null if nothing can go there
  spotAt(row, clientX) {
    if (this.picking) return null // a provisional row is in the lanes: its index doesn't line up with laneData
    const lane = this.laneData?.[row]
    if (!lane || lane.unnamed || !this.store || !this.editor) return null
    let f = frameFromX(clientX, this.timelineTarget.getBoundingClientRect().left, this.pps, this.store.fps)
    // The new play's gap open: a cell in it is that row in the new play; past it, everything's drawn a second later
    const gap = this.gapOf()
    if (gap && f >= gap.at) {
      if (f < gap.at + gap.len) return this.gapSpot(row, lane)
      f -= gap.len
    }
    const secs = this.store.sections
    let i = secs.findIndex(s => f >= s.start && f < s.end)
    if (i < 0) i = f < 0 ? 0 : secs.length - 1
    const spot = this.spotFor(row, lane, i)
    if (spot) spot.at = Math.max(0, Math.min(this.store.length - 1, Math.floor(f))) // the moment pressed (less the gap)
    if (spot && secs.length && f >= secs.at(-1).end) spot.past = true // after the end: what's added comes after it all
    return spot
  }

  // The new play's gap, while it's on the timeline (a new-play bar open, or a spot picked for a new play): from its
  // moment on, the clips are drawn a second later to make room for it (drawMark), so a place on the lanes there means
  // its own time less that second. Null when there's none (or the preview's timeline is showing, which has no gap).
  gapOf() {
    const m = this.mark
    if (m?.mode !== "new" || !m.spot?.after || !this.store || this.previewing) return null
    const dur = m.spot.after.duration ?? 1
    return { at: m.spot.after.at, len: Math.max(1, Math.round(dur * this.store.fps)) }
  }

  // Whether a press at clientX is in the gap
  inGap(clientX) {
    const gap = this.gapOf()
    if (!gap) return false
    const f = frameFromX(clientX, this.timelineTarget.getBoundingClientRect().left, this.pps, this.store.fps)
    return f >= gap.at && f < gap.at + gap.len
  }

  // A row's cell in the gap: that row animated in the new play. The new-play bar's own spots (with where the play goes,
  // before or after its statement); a spot picked for a new play, the same place for this row. Null if it can't be.
  gapSpot(row, lane) {
    const m = this.mark.spot
    const s = m.section != null && this.spotFor(row, lane, m.section)
    if (!s?.after) return null
    // Where the play goes is the picked spot's; whether this row's thing is on screen then is its own
    if (m.section < 0) return { ...s, mode: "new", inGap: true, at: s.after.at }
    const after = { ...m.after, onScreen: m.after.shown ? m.after.shown.includes(lane.name) : s.after.onScreen }
    return { ...s, after, mode: "new", inGap: true, at: after.at }
  }

  // Whether a row's name can be written on a line: in construct(), once the line making it is above; in a helper
  // method construct() calls, only a name the helper itself gives a value (its lines aren't in construct()'s order)
  nameUsableAt(lane, line) {
    const fn = this.editor?.functionAt?.(line)
    if (fn && fn.name !== "construct") return this.editor.namedIn(fn, lane.name, line)
    return !(lane.line && lane.line > line)
  }

  spotFor(row, lane, i) {
    const secs = this.store.sections, s = secs[i], name = lane.name
    // Nothing plays yet: a first play, just after the thing is made
    if (!s) return { row, name, section: -1, join: null, why: "there's no play here yet", after: { line: lane.line, at: 0, onScreen: false } }
    if (!this.nameUsableAt(lane, s.line)) return null
    let join = null, why = null
    if (isWaitSection(s)) why = "this is a wait, not a play"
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
    const range = this.editor.statementLines(s.line, { helpers: true })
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
  // Returns true when it took the press itself: the clip being added, clicked again (its preview's clip, or the spot)
  pickSpot(target, clientX) {
    if (this.picking) return false // the category-selector handles its own presses; the rest just close it
    const row = target?.closest?.(".tl__lane")
    // (only once its preview's on show: a quick second click, a double-click, doesn't add what was never seen)
    if (this.addMenu?.takeFallback && this.store?.preview && (this.isPendingClip(target) || this.onPickedGhost(row, clientX)) && this.addMenu.takeFallback()) return true
    // Anywhere else while its preview's on show: the timeline is the preview's (its lines and moments shifted by
    // what's being added), so the press only cancels it; the scene runs as it is again, ready for the next
    if (this.addMenu && this.store?.preview) {
      sound("whisper", s => s.press(), { key: "dismiss", gap: 200 })
      this.clearPick()
      return true
    }
    const none = () => {
      // Something open (a bar, a picked spot) and a press on the lanes' empty space that picks nothing: taken as letting
      // go of it, as a press on the page's bare parts is (deselectOnPress), not as a try at adding there: no "can't"
      if (row && !target.closest(".clip") && this.somethingOpen()) {
        sound("whisper", s => s.press(), { key: "dismiss", gap: 200 })
        this.hideBlockedWhy()
        this.deselect()
        return true
      }
      // A cell that can't be picked, pressed: show the reason tooltip immediately and play a soft no
      const block = row && !target.closest(".clip") && this.blockedCell([...this.lanesTarget.children].indexOf(row), clientX)
      if (block) {
        this.blockTipKey = `${block.row}:${block.from}:${block.why}`
        this.showBlockedWhy(block, { x: clientX, y: row.getBoundingClientRect().bottom - 6 })
        sound("soft", s => s.note(-5, panAt(clientX)), { key: "nope", gap: 400 })
      } else this.hideBlockedWhy()
      return this.clearPick()
    }
    if (!row || target.closest(".clip")) return none()
    const raw = this.spotFrom(target, row, clientX)
    const spot = this.spotAllowed(raw) ? raw : null
    if (!spot) return none()
    this.hideBlockedWhy()
    spot.at ??= this.frameAtX(clientX) // the moment clicked (spotAt's, less the gap): joining, the playhead stays there
    const same = this.picked && this.addMenu && this.picked.row === spot.row && this.picked.section === spot.section && this.picked.mode === spot.mode
    if (same) return // the spot already being added to
    this.picked = spot
    this.pickedLabel = null // (the last spot's: this one's is the menu's to say)
    this.showSpotMoment()
    this.drawGhost()
    this.drawGhost(null, true)
    this.openAddMenu() // straight to what can go there
    // (a spot to make something in: the faintest glassy plink, at its lane's note, from where it is)
    const lane = this.laneData?.[spot.row]?.name
    sound("whisper", s => s.tick(lane ? this.laneStep(lane) : phrase(), panAt(clientX)))
  }

  // The spot a press on a lane means: joining the play in that cell, a new play in the gap of one being made, or one
  // after it all past the end. A cell that can't be joined (its thing already in that play, a wait, a play written so
  // it can't take more) is no spot: blockedCell says why. A new play anywhere else is the plays bar's: a + either side
  // of a picked play (newPlayClick).
  spotFrom(target, row, clientX) {
    const r = [...this.lanesTarget.children].indexOf(row)
    const spot = this.spotAt(r, clientX)
    if (!spot) return null
    if (spot.inGap) return spot // (the new play's: mode "new")
    // A wait's cell: nothing to join, and a new play is the plays bar's (a picked play's +), not a click here
    if (!spot.past && spot.section >= 0 && isWaitSection(this.store.sections[spot.section])) return null
    if (!spot.past && spot.section >= 0 && !spot.join) return null // (its play can't be joined: blockedCell)
    spot.mode = spot.join && !(spot.past && spot.after) ? "join" : "new" // past the end: a new play there
    return spot
  }

  // While an inspector is open, only allow creating new elements on the same row (element/add/row inspector)
  // or within the same column (play inspector); any other empty cell has no hover highlight and clicks dismiss.
  spotAllowed(spot) {
    if (!spot) return false
    if (this.editMenu && this.editing) return spot.name === this.editing.lane
    if (this.addMenu && this.picked) return spot.name === this.picked.name
    if (this.makeMenu?.playLine != null) {
      return spot.mode === "join" && this.store?.sections?.[spot.section]?.line === this.makeMenu.playLine
    }
    if (this.makeMenu?.groupKey != null) return false
    if (this.makeMenu?.subject != null) return spot.name === this.makeMenu.subject
    return true
  }

  // The playhead on the moment being added to: a play's start, or the end of the block a new play would follow
  // Where in the play being joined the playhead goes: the moment clicked, if it's in that play, else its start
  withinJoin(s) {
    const j = s.join
    return s.at != null && s.at >= j.start && s.at < j.end ? s.at : j.start
  }

  // A press where the picked spot's ghost is: its row, and the stretch of time it covers (as the scene was before the
  // preview ran: with it, that play already has what's being added, and reads as another kind of spot)
  onPickedGhost(row, clientX) {
    const p = this.picked
    if (!p || !row || [...this.lanesTarget.children].indexOf(row) !== p.row || !this.store) return false
    const [from, to] = p.mode === "join" ? [p.join.start, p.join.end] : [p.after.at, p.after.at + Math.max(1, Math.round((p.after.duration ?? 1) * this.store.fps))]
    const f = this.frameAtX(clientX)
    return f >= from && f < to
  }

  // The clip of what the add menu is previewing (its preview's own clip, as the scene runs with it)
  isPendingClip(target) {
    const c = target?.closest?.(".clip"), p = this.addMenu ? this.picked : null // (only the add menu's preview)
    if (!c || !p || !this.store?.preview || !this.previewPlan) return false
    const clip = this.clipEls?.find(x => x.el === c)
    return !!clip && clip.lane === p.name && clip.line === (p.mode === "join" ? p.join.line : this.previewPlan.line)
  }

  showSpotMoment() {
    const s = this.picked
    if (!s || !this.store) return
    const f = s.mode === "join" ? this.withinJoin(s) : Math.max(0, s.after.at - 1)
    this.glideTo(Math.min(this.store.length - 1, f))
  }

  // A press on nothing you can press (the page's bare parts, the timeline's empty space), or in the code on a line
  // with nothing in the timeline (no pip): whatever's selected in the timeline lets go. Its open bar closes, the
  // picked spot goes, and the cursor's line's things aren't lit until the cursor moves on (or one is clicked).
  deselectOnPress(e) {
    if (this.view === "home" || e.button > 0 || this.picking) return // (the category selector has its own way out)
    const t = e.target
    if (!(t instanceof Element)) return
    if (t.closest(".cm-editor")) {
      // (after the code's own handling has put the cursor where the press was)
      if (this.editor?.pipAt?.(e) != null) return // (a pip picks something itself: pipClick)
      if (t.closest(".cm-content, .cm-gutters")) setTimeout(() => { if (!this.timelineLines?.has(this.cursorLine)) this.deselect() })
      return
    }
    if (t.closest(PRESSABLE)) return
    this.deselect()
  }

  // A bar open, or a spot picked: what a press on the lanes' empty space lets go of (pickSpot), and why it isn't shaded
  // as a cell that can't take anything meanwhile (hoverSpot)
  somethingOpen() {
    return !!(this.editMenu || this.makeMenu || this.addMenu || this.picked)
  }

  deselect() {
    this.editNewPlay = null
    this.closeEditMenu()
    this.closeMakeMenu()
    this.clearPick()
    this.pickedLine = null
    if (this.renaming) document.activeElement?.blur?.()
    if (!this.cursorUnlit) { this.cursorUnlit = true; this.dirty = true }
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
    // As long as what's added will run, so the preview's clip lands just where it is: 1s (an animation's own length,
    // Create's to begin with), not the play's (as long as its longest), unless the play's run_time sets all of them
    // to it. (Joining a turn of a loop, each turn's as long.)
    const fps = this.store.fps
    const playTime = spot.mode === "join" && !!this.editor?.animationsAt(spot.join.line)?.play?.items.some(a => a.name === "run_time")
    const runs = (a, b) => (playTime ? b : Math.min(b, a + fps))
    const gapLen = Math.max(1, Math.round((spot.after?.duration ?? 1) * fps))
    const [from, to] = spot.mode === "join" ? [spot.join.start, runs(spot.join.start, spot.join.end)] : [spot.after.at, spot.after.at + gapLen]
    const gap = this.gapOf()
    // A play in a loop: its other turns get a ghost too, as what's added plays in every one of them
    for (const [a, b] of spot.mode === "join" ? spot.join.blocks : []) {
      if (a === from) continue
      const echo = el("div", `tl__ghost ${kind} tl__ghost--echo`)
      echo.style.left = `${this.px(a)}px`
      echo.style.width = `${Math.max(3, this.px(runs(a, b) - a) - 2)}px` // (sizeClip's narrowing, as its clips)
      if (gap && a >= gap.at) echo.classList.add("tl__ghost--later")
      row.append(echo)
    }
    const g = el("div", `tl__ghost ${kind}${spot.mode === "new" ? " tl__ghost--new" : ""}`)
    // (no name on it, as on the preview's clip it turns into: not an animation in the code yet)
    g.style.left = `${this.px(from)}px`
    g.style.width = `${Math.max(3, this.px(to - from) - 2)}px` // (sizeClip's narrowing, as its clips)
    // Past the new play's gap: a second later, as the clips there are (not the gap's own new play)
    if (gap && from >= gap.at && !(spot.mode === "new" && spot.after.at === gap.at)) g.classList.add("tl__ghost--later")
    row.append(g)
  }

  // The mouse over a valid lane cell shows the spot a click would pick; blocked cells have no hover highlight
  hoverSpot(e) {
    const off = () => this.drawGhost(null, true)
    if (this.picking) { this.hideBlockedWhy(); return off() } // no ghost on the provisional row
    if (e.pointerType !== "mouse" || this.scrubbing || this.retiming || e.buttons) return off()
    const row = e.target.closest(".tl__lane")
    if (this.addMenu && this.store?.preview) { this.hideBlockedWhy(); return off() } // (the preview's timeline: pickSpot)
    if (!row || e.target.closest(".clip, .tl__ghost--picked")) { this.hideBlockedWhy(); return off() }
    const raw = this.spotFrom(e.target, row, e.clientX)
    const spot = this.spotAllowed(raw) ? raw : null
    const p = this.picked
    const same = spot && p && p.row === spot.row && p.section === spot.section && p.mode === spot.mode
    this.drawGhost(same ? null : spot, true)
    if (spot) return this.hideBlockedWhy()
    const block = this.blockedCell([...this.lanesTarget.children].indexOf(row), e.clientX)
    const key = block ? `${block.row}:${block.from}:${block.why}` : null
    if (key !== this.blockTipKey) this.hideBlockedWhy()
  }

  unhoverSpot() {
    this.drawGhost(null, true)
  }

  // Why the cell of row r under clientX can't be picked, and where it is ({ row, from, to, later, why }); null if it
  // can (or there's no cell there: before the first play, past the last). As spotAt reads it, the gap and all.
  blockedCell(r, clientX) {
    const lane = this.laneData?.[r], st = this.store
    if (!lane || !st || !this.editor || !st.sections.length) return null
    const name = lane.name
    let f = ((clientX - this.timelineTarget.getBoundingClientRect().left) / this.pps) * st.fps
    const gap = this.gapOf()
    const unnamed = () => `You can't add an animation for ${name} here: it has no name of its own in the code. Give it one (${name} = …) to animate it.`
    if (gap && f >= gap.at && f < gap.at + gap.len) {
      if (!lane.unnamed && this.gapSpot(r, lane)) return null
      const after = this.mark.spot.after
      const why = lane.unnamed ? unnamed()
        : lane.line && after?.line && lane.line > after.line ? `You can't add an animation for ${name} to this new play: ${name} isn't added to the scene until line ${lane.line}, after where this play goes (line ${after.line}).`
        : `You can't add an animation for ${name} to this new play.`
      return { row: r, from: gap.at, to: gap.at + gap.len, later: false, why }
    }
    const later = !!gap && f >= gap.at
    if (later) f -= gap.len
    const i = st.sections.findIndex(x => f >= x.start && f < x.end)
    if (i < 0) return null
    const s = st.sections[i]
    const cell = why => ({ row: r, from: s.start, to: s.end, later, why })
    if (lane.unnamed) return cell(unnamed())
    if (!this.nameUsableAt(lane, s.line)) {
      return cell(lane.line && lane.line > s.line
        ? `You can't add an animation for ${name} here: ${name} isn't added to the scene until line ${lane.line}, after this play (line ${s.line}).`
        : `You can't add an animation for ${name} here: ${name} isn't named in the method this play is in (line ${s.line}).`)
    }
    if (isWaitSection(s)) return cell(`You can't add an animation here: this is a wait (line ${s.line}), not a play. For a new play, use the + beside a play in the plays bar.`)
    const spot = this.spotFor(r, lane, i)
    if (spot?.join) return null
    const why = spot?.why ?? "this play can't take more"
    if (/already animates/.test(why)) return cell(`You can't add another animation for ${name} here: ${why}. Click its clip to change it.`)
    return cell(`You can't add an animation for ${name} here: ${why}.`)
  }

  // The reason, in a tip by the pointer (and read out: it's a live region)
  showBlockedWhy(block, { x, y }) {
    let tip = this.blockTip
    if (!tip?.isConnected) {
      tip = this.blockTip = el("div", "tl__why")
      tip.setAttribute("role", "status")
      document.body.append(tip)
    }
    tip.textContent = block.why
    tip.style.left = tip.style.top = "0px" // (measured where it has all its room: not squeezed by where it was last)
    tip.hidden = false
    // (it goes with the pointer leaving the cell; shown by a tap, with no pointer to leave, after a while)
    this.after("blockTip", BLOCK_TIP_MS, () => this.hideBlockedWhy())
    const w = tip.offsetWidth, h = tip.offsetHeight
    tip.style.left = `${Math.max(8, x + 14 + w > innerWidth - 8 ? x - 14 - w : x + 14)}px`
    tip.style.top = `${Math.max(8, y + 18 + h > innerHeight - 8 ? y - 12 - h : y + 18)}px`
  }

  hideBlockedWhy() {
    this.blockTipKey = null
    if (this.blockTip) this.blockTip.hidden = true
  }

  // The choices for the picked spot (a play joined, or a new one at a border's +), one after another: what to do,
  // then that animation's arguments. Each choice made sits in a box with an x that takes
  // it back. They're in the inspector, out from under the spot's row.
  openAddMenu() {
    const spot = this.picked
    if (!spot) return
    this.closeAddMenu(true, true) // another spot's (its preview handed straight on to this one's)
    this.closeEditMenu(true)
    this.closeMakeMenu(true)
    const menu = this.menuShell(`Animate ${spot.name}`, "tl__menu--add")
    let n = spot.name
    menu.subject = n
    // Just what it does: when is on the timeline already (the band or the gap, the playhead there)
    menu.settled = () => `Animate ${n}`
    menu.unlook = () => this.markMode(spot, spot.mode)
    const textOf = (entry, v) => {
      const said = `${entry.does(n, v)}${v.run_time != null ? `, taking ${say("run_time", v.run_time)}` : ""}`
      return `${capital(said.replace(/,$/, ""))}.`
    }
    const target = () => spot.replace?.target ?? n
    const writes = (entry, v) => ({ code: entryCode(entry, target(), v), statement: entry.statement?.(target()) })
    // Chosen (with these values): said in the header, its tag on the object, and previewed, its moment playing over.
    // Only pointed at: just said.
    const lookAt = (entry, v, preview = true) => {
      menu.say(textOf(entry, v))
      if (!preview) return
      this.focusOn(menu.focusLine, entry.tag(v))
      const w = writes(entry, v), plan = this.planAnimation(spot, w)
      this.previewChange(plan, spot.mode === "join" && w.code ? { section: spot.section } : { line: plan?.line })
    }
    const on = spot.mode === "join" ? spot.join.onScreen : spot.after.onScreen
    let fallback = null
    let committed = false
    if (!on) {
      const entries = spot.mode === "new" ? [...BRING_IN, APPEAR] : BRING_IN
      const buttons = entries.map(entry => {
        const b = this.menuButton(entry.label, writes(entry, entryValues(entry)).code ?? entry.statement?.(n))
        b.addEventListener("pointerenter", e => {
          if (e.pointerType !== "mouse" || committed || menu.inert) return
          this.choiceTo(items, b, "default")
          this.pickedLabel = entry.label
          this.drawGhost()
          lookAt(entry, entryValues(entry))
        })
        b.addEventListener("focus", () => {
          if (committed || menu.inert) return
          this.choiceTo(items, b, "default")
          this.pickedLabel = entry.label
          this.drawGhost()
          lookAt(entry, entryValues(entry))
        })
        b.addEventListener("click", e => {
          e.stopPropagation()
          if (committed || menu.inert) return
          committed = true
          this.choiceTo(items, b, "on")
          if (this.renaming && menu.contains(this.renaming.input)) this.renaming.finish(true)
          const root = this.laneStep(n)
          sound("soft", s => s.place([root, root + 2]))
          this.pickedLabel = entry.label
          this.drawGhost()
          this.endPreview(false)
          const w = writes(entry, entryValues(entry))
          if (w.code) this.editNewClip = { lane: n }
          this.addAnimation(spot, w)
        })
        return b
      })
      const g = this.menuGroup(null, buttons)
      const items = g.querySelector(".tl__menu-items")
      items.classList.add("tl__choice")
      items.prepend(el("span", "tl__choice-thumb"))
      fallback = { entry: BRING_IN[0], b: buttons[0] }
      items.addEventListener("pointerleave", e => {
        if (e.pointerType !== "mouse" || committed || menu.inert) return
        this.choiceTo(items, fallback.b, "default")
        this.pickedLabel = fallback.entry.label
        this.drawGhost()
        menu.restore()
      })
      items.addEventListener("keydown", e => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
        e.preventDefault()
        e.stopPropagation()
        const i = buttons.indexOf(document.activeElement)
        const next = Math.max(0, Math.min(buttons.length - 1, (i < 0 ? 0 : i) + (e.key === "ArrowRight" ? 1 : -1)))
        buttons[next]?.focus({ preventScroll: true })
      })
      this.choiceTo(items, fallback.b, "default")
      menu.choiceSizer = new ResizeObserver(es => {
        for (const e of es) { const c = e.target.closest(".tl__choice"); if (c?.choice) this.choiceTo(c, c.choice.b, c.choice.state, true) }
      })
      for (const x of [items, ...buttons]) menu.choiceSizer.observe(x, { box: "border-box" })
      this.menuStage(menu, [g])
    }
    const chooseFallback = () => {
      if (!fallback || committed) return false
      committed = true
      if (this.renaming && menu.contains(this.renaming.input)) this.renaming.finish(true)
      const root = this.laneStep(n)
      sound("soft", s => s.place([root, root + 2]))
      const w = writes(fallback.entry, entryValues(fallback.entry))
      if (w.code) this.editNewClip = { lane: n }
      if (this.picking?.menu === menu) { this.picking.committed = true; this.dropPicking() }
      this.addAnimation(spot, w)
      return true
    }
    menu.takeFallback = () => chooseFallback()
    this.addMenu = menu
    menu.focusLine = this.laneData?.find(l => l.name === n)?.line
    this.focusOn(menu.focusLine)
    menu.say(menu.settled())
    if (!fallback) this.endPreview() // (the last spot's, handed on: nothing to show here till one's picked)
    else {
      const { entry } = fallback
      menu.current = () => lookAt(entry, entryValues(entry))
      this.pickedLabel = entry.label
      this.drawGhost()
      menu.current()
    }
    this.markMode(spot, spot.mode)
    this.keepLaneInView(n)
    const spotSpan = spot.mode === "join" && spot.join
      ? [spot.join.start, spot.join.end]
      : spot.after ? [spot.after.at, spot.after.at + Math.max(1, Math.round((spot.after.duration ?? 1) * this.store.fps))] : null
    const targetScroll = spotSpan ? this.centerSpanInView(spotSpan[0], spotSpan[1]) : this.tlBodyTarget.scrollLeft
    this.dockMenu(menu, () => this.clearPick(), { at: "under", name: n }, {
      pos: spotSpan ? (spotSpan[0] + spotSpan[1]) / 2 : null,
      onMount: () => {
        const t = this.lanesTarget.querySelector(".tl__ghost--picked") ?? this.waitsTarget.querySelector(".tl__band--picked")
        if (t) this.centerBandUnder(t, menu, this.tlBodyTarget.scrollLeft - targetScroll)
        if (on) this.openAnimAdder(menu, spot, n)
      },
    }) // Esc lets go of the spot too, as a press elsewhere does (and the tip says)
    // A press anywhere else closes it, but not one on the lanes: that picks the spot (and the menu follows it) or a clip
    // (and what it would add goes with it: nothing picked, nothing added)
    this.dock.show("add", ev => this.pressedAway(ev, ".tl__lanes, .tl__strip", () => this.clearPick()))
    // Renamed while it's open: every choice writes the name it has by then, and what says it now says the new one. The
    // choices themselves stay: pressing one is what ended the typing, often, and its click is still to come.
    menu.renamed = to => {
      const was = n
      spot.name = menu.subject = n = to
      if (spot.replace?.target === was) spot.replace.target = to
      menu.setAttribute("aria-label", `Animate ${n}`)
      for (const b of menu.stage.querySelectorAll(".tl__menu-item[title]")) b.title = b.title.replace(new RegExp(`(?<![\\w.])${was}(?!\\w)`, "g"), n)
      if (this.addMenu === menu && !menu.choosing) menu.restore()
    }
  }

  closeAddMenu(instant = false, handOn = false) {
    if (!this.addMenu) return
    this.dock.hide("add")
    const menu = this.addMenu
    menu.unshowArgs?.()
    this.addMenu = null
    menu.current = menu.commit = menu.unlook = null
    menu.restore = () => {} // (its buttons losing focus as it goes: nothing to go back to)
    menu.choiceSizer?.disconnect()
    this.pickedLabel = null
    if (!handOn) this.endPreview() // (what it was showing goes; added, it's gone already: addAnimation)
    this.markMode(null)
    this.undockMenu(menu, instant)
  }

  // ---------------------------------------------------------------------------
  // Editing an animation already in the code: clicking its clip opens the same bar, its arguments all there to change.
  // Each change goes straight into the code (one undo each) and the scene runs again, the clip's play looping.
  // ---------------------------------------------------------------------------

  // A bar opened by a person's press (a clip, a play's block, a lane's name): a whisper of a pluck at what was pressed's
  // note (voice: its lane's, its moment's), from where it is. Only when one opened (pressing what's already open is
  // quiet), and not where bars open by themselves (after a bake, from a click in the code), which is why it wraps the
  // press and not the bars' own openings. `at`: the element pressed, or its voice already worked out.
  pickSound(at, open) {
    const bars = () => [this.editMenu, this.makeMenu, this.addMenu]
    const { step, pan } = at?.step != null ? at : this.voice(at)
    this.auraRang = false
    const was = bars(), r = open()
    if (!this.auraRang && bars().some((b, i) => b && b !== was[i])) sound("whisper", s => s.tick(step, pan), { key: "pick", gap: 150 })
    return r
  }

  // A pip in the code's gutter: what it picks, its lane's or its play's note (it's at the left, so a little left)
  pipVoice(line) {
    const pick = this.pipPick(line)
    const step = pick?.clip ? this.laneStep(pick.clip.lane) : pick?.name ? this.laneStep(pick.name.lane.name)
      : this.playStep(this.store?.sections.findIndex(s => s.line === line))
    return { step, pan: -.4 }
  }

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
  dropFromAdd(name, line, opts = {}) {
    const editor = this.editor, range = editor?.statementLines(line)
    if (!range) return false
    const doc = editor.view.state.doc, from = doc.line(range[0]).from, to = doc.line(range[1]).to
    const text = doc.sliceString(from, to)
    const m = text.match(/^(\s*self\.add\()([\s\S]*)\)\s*$/)
    if (!m) return false
    const items = splitArgs(m[2]), rest = items.filter(i => i.trim() !== name)
    if (rest.length === items.length) return false
    editor.change(rest.length ? { from, to, insert: `${m[1]}${rest.map(i => i.trim()).join(", ")})` } : this.dropStatement(range[0], range[1]), opts)
    return true
  }

  // Which of a play's animations a clip is: the one on its lane that matches its label, else either
  // A clip's own animation in the code as it is now ({ found, index, anim }), or null: an add, or a part of a group
  // that isn't written out on its own
  clipAnim(clip) {
    if (!clip || clip.add) return null
    const found = this.editor?.animationsAt(clip.line)
    if (!found) return null
    let index = this.ownAnimation(found.anims, clip)
    if (index >= 0 && clip.group != null && !found.anims[index].group) index = -1
    // A part of a group squeezed to a run_time (its group's, or the play's): drawn at another length than its own,
    // which is what there'd be to drag. Not offered.
    if (index >= 0 && found.anims[index].group && this.timedAbove(found)) index = -1
    return index < 0 ? null : { found, index, anim: found.anims[index] }
  }

  // Whether a play, or any group in it, has a run_time written
  timedAbove(found) {
    const has = list => !!list?.items?.some(i => i.name === "run_time")
    return has(found.play) || !!found.groups?.some(g => has(g.args))
  }

  // An animation's own run_time, as written ({ from, to, text }), or null
  ownTime(a) {
    return (a?.kind === "call" ? a.args.items : a?.animateArgs?.items ?? []).find(i => i.name === "run_time") ?? null
  }

  // The change that writes an animation's own run_time (code null: takes it out), or null
  ownTimeChange(a, code) {
    if (a?.kind === "call") return kwargChange(a.args, "run_time", code)
    return animateRunTimeChange(a, code)
  }

  // Which handles show without being pointed at, from the code as it is now. A play's: when its run_time is written
  // (a wait's time always is). A clip's: unless its play's run_time is, which sets every animation in it whatever
  // their own say (so too a group's, for its parts). The rest come out when pointed at (app.css --grip). And which
  // one is held.
  markTimed() {
    const parsed = new Map()
    const at = line => { if (!parsed.has(line)) parsed.set(line, this.editor?.animationsAt(line) ?? null); return parsed.get(line) }
    const timed = f => !!f?.play.items.some(i => i.name === "run_time")
    const r = this.retiming?.dragging ? this.retiming : null
    for (const b of this.playEls ?? []) {
      const f = at(b.line)
      b.el.classList.toggle("tl__playblock--timed", !f || timed(f))
      b.el.classList.toggle("tl__playblock--retiming", !!r && !r.clip && r.section === b.section)
    }
    for (const c of this.clipEls ?? []) {
      if (!c.handle) continue
      const f = at(c.line)
      const a = this.clipAnim(c)?.anim
      c.handle.hidden = !a
      const byPlay = !!a && timed(f)
      c.el.classList.toggle("clip--by-play", byPlay)
      c.el.classList.toggle("clip--retiming", !!r?.clip && r.section === c.section && r.clip.lane === c.lane && r.clip.line === c.line)
    }
  }

  // A play's run_time, broken by one of its animations being given a length of its own (the play's would set them
  // all to its own, whatever theirs say): a pop, its handle popping away, and the argument taken out of the code,
  // seen going a character at a time. also: the change that gives the animation its length, made in the same edit
  // (one undo puts both back), from the code as it is now.
  breakPlayTime(line, also = null, section = null) {
    if (!this.editor) return false
    const play = this.editor.animationsAt(line)?.play
    const change = play && play.items.some(i => i.name === "run_time") ? kwargChange(play, "run_time", null) : null
    if (!change) return false
    if (this.rec?.on) this.rec.note("break", { line, from: change.from, to: change.to })
    if (!this.editor.erase({ from: change.from, to: change.to }, { also: also ? [also] : [] })) return false
    sound("notable", s => s.pop(), { key: "break", gap: 200 })
    this.popHandle(line, section)
    this.markTimed()
    return true
  }

  // The pop of a play's handle as its run_time breaks: it swells and is gone
  popHandle(line, section = null) {
    const b = this.playEls?.find(p => p.section === section && p.line === line) ?? this.playEls?.find(p => p.line === line)
    const h = b?.el.querySelector(".tl__playblock-handle")
    if (!h || still()) return
    b.el.classList.add("tl__playblock--popping")
    // (held gone past the grip's own fade, so it doesn't flash back whole)
    const off = () => { b.el.classList.remove("tl__playblock--popping"); setTimeout(() => pop.cancel(), 220) }
    const pop = h.animate([{ transform: "scale(1)", opacity: 1 }, { transform: "scale(3, 1.8)", opacity: 1, offset: .35 }, { transform: "scale(.2)", opacity: 0 }],
      { duration: 420, easing: "cubic-bezier(.3, 1.5, .5, 1)", fill: "forwards" })
    pop.finished.then(off, off)
  }

  // Drag a clip's right edge: its animation's own run_time, written into the code and shown straight away
  // (retimeLayout, for the one clip), baked as it goes. If its play has a run_time, that would set this one too,
  // whatever its own says: so the first move breaks the play's (breakPlayTime), this clip keeping the length it's
  // drawn at, the others in the play going back to their own.
  retimeClip(e) {
    e.stopPropagation()
    if (e.button > 0) return
    e.preventDefault()
    const clip = this.clipEls?.find(c => c.el === e.target.closest(".clip"))
    const its = this.clipAnim(clip)
    const rec = this.rec?.on ? this.rec : null
    rec?.note("retimeClip", { lane: clip?.lane ?? null, line: clip?.line ?? null, section: clip?.section ?? null, found: !!its })
    if (!its || !this.store || clip.section == null || !this.tlSections?.[clip.section]) return
    const fps = this.store.fps, section = clip.section, line = clip.line, index = its.index
    const key = this.clipKey(clip)
    const track = this.timelineTarget, body = this.tlBodyTarget
    const frameAt = x => ((x - track.getBoundingClientRect().left) / this.pps) * fps
    // (grabbed again before the last drag's bake has landed: from the length it's shown at)
    const held = this.retiming?.section === section && this.retiming.clip?.id === key.id && this.retiming.shown != null ? this.retiming : null
    const d0 = held ? held.shown : (clip.end - clip.start) / fps
    const own = evaluate(this.ownTime(its.anim)?.text ?? "")
    const was = held ? held.was : typeof own === "number" && own > 0 ? own : d0
    const anim = () => this.editor.animationsAt(line)?.anims[index]
    const light = () => { const it = this.ownTime(anim()); this.editor.showRange(it ? { from: it.from, to: it.to } : null) }
    // (the change that writes it, null if it can't be; unchanged, an empty one)
    const writing = v => {
      const change = this.ownTimeChange(anim(), Number.isInteger(v) ? String(v) : v.toFixed(1))
      return change && this.editor.code.slice(change.from, change.to) === change.insert ? { from: change.from, to: change.from, insert: "" } : change
    }
    const write = v => {
      const change = writing(v)
      if (!change) return false
      if (change.to > change.from || change.insert) this.editor.change(change)
      return true
    }
    this.unpeek(false)
    this.clearTimer("value")
    const f0 = frameAt(e.clientX), x0 = e.clientX, y0 = e.clientY
    let moved = false, broke = !!held?.broke
    let last = Math.round(d0 * 10) / 10
    document.body.classList.add("scrubbing")
    const move = ev => {
      const box = body.getBoundingClientRect()
      const x = Math.min(Math.max(ev.clientX, box.left), box.left + body.clientWidth - 1) // (over the labels too, where it can be grabbed)
      // Not a drag yet (let go here, it's a click), or more up and down than sideways (a finger scrolling the rows)
      if (!moved && (Math.abs(ev.clientX - x0) < 4 || Math.abs(ev.clientX - x0) <= Math.abs(ev.clientY - y0))) return
      const first = !moved
      moved = true
      const exact = Math.max(0.1, d0 + (frameAt(x) - f0) / fps)
      if (first) {
        // Its play's run_time, if it has one, goes: this one's own written with it, at the length it's drawn at
        const f = this.editor.animationsAt(line), own = writing(last)
        if (f && own && !its.anim.group && f.play.items.some(i => i.name === "run_time")) broke = this.breakPlayTime(line, own, section) || broke
      }
      const r = this.retiming, same = r?.section === section && r.clip?.id === key.id
      this.retiming = { dragging: true, section, preview: exact, shown: exact, clip: key, was: same ? r.was : was, naturals: same ? r.naturals : null, mix: same ? r.mix : 0, broke }
      if (first) { this.markTimed(); sound("whisper", s => s.grab()) } // (picked up: one sound, and one on letting go; none on the way)
      this.easeRetime()
      const next = Math.round(exact * 10) / 10
      if (next === last && !first) return
      const changed = next !== last
      last = next
      const wrote = write(next)
      rec?.note("retimeClip-write", { line, secs: next, wrote, broke, text: this.editor.code.split("\n")[line - 1] ?? null })
      if (!wrote) return
      light()
      this.editMenu?.refreshArgs?.()
      clearTimeout(this.debounce)
      this.requestRun(this.editor.code)
    }
    const up = ev => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      window.removeEventListener("pointercancel", up)
      document.body.classList.remove("scrubbing")
      if (!ev?.target?.closest?.(".tl__lanes")) this.unpeekSoon()
      if (!moved) {
        // Clicked, not dragged: as a click on the clip is
        if (ev?.type === "pointerup") { this.pickLine({ params: { line } }); this.pickSound(clip.el, () => this.openEditMenu(this.clipEls?.find(c => c.lane === clip.lane && c.line === line && c.section === section && c.start === clip.start) ?? clip)) }
        return
      }
      if (this.retiming) {
        this.retiming.preview = last // (onto the run_time written, from where it was let go)
        this.easeRetime()
        this.retiming.dragging = false
      }
      this.markTimed()
      this.endRetime()
      this.editor.releaseWidth()
      this.after("value", VALUE_REST_MS, () => this.editor?.showRange(null))
      if (ev?.type === "pointerup") sound("whisper", s => s.release())
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", up)
  }

  // What tells whether an animation in the code is a clip's: by its name (labelled), by what it's on (on)
  animTests(clip) {
    const chain = a => a.methods.map(m => m.name).join(".") // a clip of x.animate.shift(…).rotate(…) says "shift.rotate"
    const labelled = a => (a.kind === "call" ? a.fn === clip.name || (clip.name === "Transform" && /Transform/.test(a.fn))
      : a.kind === "animate" && [chain(a), `.animate.${chain(a)}`].includes(clip.name))
    const on = a => a.target === clip.lane || (clip.lane === "camera" && a.target === "self.camera.frame")
    return { labelled, on }
  }

  // The one animation that's surely a clip's own, to write into (its run_time: retimeClip): of several alike on its
  // lane, the one in its place among the clips alike; by name or lane alone only when there's just the one. -1 when
  // it can't be told (FadeOut(a, b)'s clip for b).
  ownAnimation(anims, clip) {
    const { labelled, on } = this.animTests(clip)
    const all = f => anims.map((a, i) => (a.kind !== "other" && f(a) ? i : -1)).filter(i => i >= 0)
    const both = all(a => on(a) && labelled(a))
    if (both.length) {
      // (as many clips alike as animations alike, or it's not known whose is whose: FadeOut(a), FadeOut(b, a))
      const alike = (this.clipEls ?? []).filter(c => c.section === clip.section && c.lane === clip.lane && c.line === clip.line && c.name === clip.name && !c.add).sort((x, y) => x.start - y.start)
      if (!alike.includes(clip)) return both.length === 1 ? both[0] : -1 // (one drawn over since)
      return alike.length === both.length ? both[alike.indexOf(clip)] ?? -1 : -1
    }
    for (const f of [on, labelled]) { const m = all(f); if (m.length) return m.length === 1 ? m[0] : -1 }
    return -1
  }

  matchAnimation(anims, clip) {
    const { labelled, on } = this.animTests(clip)
    const pick = [a => on(a) && labelled(a), on, labelled].map(f => anims.findIndex(a => a.kind !== "other" && f(a))).find(i => i >= 0)
    return pick ?? -1
  }

  // again: made afresh, though it's open on it already. enter: how it comes (InspectorBand.show). Returns the menu.
  openEditMenu(clip, { again = false, enter, forceIndex = null } = {}) {
    const editor = this.editor
    const found = editor?.animationsAt(clip.line)
    let index = forceIndex != null && found?.anims[forceIndex] ? forceIndex : found ? this.matchAnimation(found.anims, clip) : -1
    // A clip in a group is one of the group's: never an animation beside it that only shares its name (a dot's
    // FadeOut in a LaggedStart(*[FadeOut(d) for d in dots]) isn't the FadeOut(a) next to it)
    if (index >= 0 && forceIndex == null && clip.group != null && !found.anims[index].group) index = -1
    // Not written out on its own (a LaggedStart(*[FadeIn(d) for d in dots]), a LaggedStartMap): its group's bar
    if (index < 0 && clip.group != null) return this.openGroupMenu(clip.line, clip.group)
    if (index < 0) return this.closeEditMenu()
    if (this.editMenu && this.editing?.line === clip.line && this.editing.index === index && !again) return // already open on it
    this.closeEditMenu(true)
    this.closeAddMenu(true)
    this.closeMakeMenu(true)
    this.clearPick()
    this.dirty = true
    const line = clip.line
    const now = () => editor.animationsAt(line) // read again for every change: the code moves under it
    const anim = () => now()?.anims[index]
    const a = anim()
    const fn = a.kind === "call" ? a.fn : null
    const isBringIn = a.kind === "call" && !!a.target && BRING_IN.some(e => e.fn === a.fn)
    const madeLine = this.laneData?.find(l => l.name === clip.lane)?.line
    const method = name => anim()?.methods?.find(m => (METHOD_ARG[m.name] ?? m.name) === name)
    // run_time: the animation's own if it has one; with none but the play's (which wins), the play's
    const playsTime = () => {
      const x = now(), own = x?.anims[index]
      const mine = own?.kind === "call" ? own.args.items.some(i => i.name === "run_time") : !!own?.animateArgs?.items.some(i => i.name === "run_time")
      // (one in a group isn't timed by the play: the play's run_time is the whole group's; its own is its own)
      return !mine && !own?.group && x?.play.items.some(i => i.name === "run_time")
    }
    const get = name => {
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
      let change = null, playsWas = false
      if (name === "run_time" && code == null && (playsWas = playsTime())) change = kwargChange(x.play, "run_time", null) // (its x: the play's, which is what it shows)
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
        change = animateRunTimeChange(y, code)
      } else {
        const m = method(name), first = m?.args.items.find(i => !i.name)
        if (code == null || !m) return
        change = first ? { from: first.from, to: first.to, insert: code } : { from: m.args.open, to: m.args.open, insert: code }
      }
      if (!change) return
      const before = get(name)
      // A length of its own, in a play that has a run_time: the play's would set this one too, so it goes (breakPlayTime)
      const breaks = name === "run_time" && code != null && !y.group && x.play.items.some(i => i.name === "run_time")
      const broke = breaks && this.breakPlayTime(line, change, clip.section) // (both in the one edit)
      if (!broke) editor.change(change)
      // Its x: the play's taken out, each animation back to its own; or its own, back to its default
      const unset = name === "run_time" && code == null
      if (unset && playsWas) this.unstretch(clip.section)
      else if (name === "run_time") this.stretchEdited(clip, code ?? (y.kind === "animate" ? "1" : defaultOf(y.fn ?? null, "run_time")) ?? "", live, !breaks && playsTime(), evaluate(before ?? defaultOf(y.fn ?? null, "run_time") ?? "1"))
      if (unset) { clearTimeout(this.debounce); this.requestRun(editor.code) } // (baked now, not once the typing's paused)
      if (broke && this.retiming) this.retiming.broke = true // (the others in its play: back to their own, retimeLayout)
      if (name === "run_time") this.markTimed()
      if (!this.playing) this.requestSeek(editor.code, this.frame)
      else if (!this.busy) { clearTimeout(this.debounce); this.requestRun(editor.code) }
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
    this.menuDone(menu)
    menu.commit = () => { sound("whisper", s => s.chime([4, 2], .06)); this.closeEditMenu() }
    // Its x: back to choosing what animation it is, the one chosen taking this one's place
    // Named as the add menu names it ("Move to", "Scale + Color"), not as code
    const methodLabel = m => chainMethodLabel(m.name)
    const makeArgs = () => {
      const cur = anim()
      const curFn = cur?.kind === "call" ? cur.fn : null
      const curNames = cur?.kind === "call"
        ? [...new Set([...(CALL_ARGS[curFn] ?? []), ...cur.args.items.filter(i => i.name).map(i => i.name), "run_time"])]
        : [...new Set([...(cur?.methods ?? []).map(m => METHOD_ARG[m.name] ?? m.name), "run_time"])]
      return this.argPanel(menu, {
        names: curNames, get, set,
        // Unset, a value shows manim's own default (an .animate's duration, 1s, as a call's is)
        base: name => defaultOf(anim()?.kind === "call" ? anim().fn : null, name),
        fallback: name => defaultOf(anim()?.kind === "call" ? anim().fn : null, name),
        note: name => (name === "run_time" && playsTime() ? "This is the whole play's run_time, which sets every animation in it." : null),
        settle: () => { if (this.retiming?.dragging) { this.retiming.dragging = false; this.endRetime() } }, // a run_time let go
        where: name => {
          // The value's own text; unwritten, the call it would go in (the play or the animation)
          const x = now(), y = x?.anims[index]
          if (!y) return null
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
      })
    }
    if (isBringIn) {
      const head = el("div", "tl__menu-items tl__args")
      let unshowArg = null
      const sw = segswitch(
        BRING_IN.map(e => ({ value: e.fn, label: e.label, title: `${e.fn}(${a.target ?? clip.lane})` })),
        {
          value: a.fn, variant: "tl", ariaLabel: "How to bring it in",
          sound: v => sound("whisper", s => s.tick(BRING_IN.findIndex(e => e.fn === v))),
          onChange: nextFn => {
            const x = anim()
            if (!x || x.kind !== "call" || x.fn === nextFn) return
            const entry = BRING_IN.find(e => e.fn === nextFn)
            if (!entry) return
            const v = entryValues(entry)
            const rt = x.args.items.find(i => i.name === "run_time")?.text
            if (rt != null) v.run_time = rt
            const code = entryCode(entry, x.target ?? clip.lane, v)
            const sel = this.captureSelection()
            editor.change({ from: x.from, to: x.to, insert: code }, { isolate: true, historySel: { before: sel, after: sel } })
            const live = this.clipEls?.find(c => c.lane === clip.lane && c.line === line && c.section === clip.section && c.start === clip.start) ?? clip
            if (live) {
              live.name = entry.fn
              if (live.label?.firstChild?.nodeType === 3) live.label.firstChild.data = entry.fn
              if (live.propsEl) live.propsEl.textContent = ""
            }
            clearTimeout(this.debounce)
            this.requestRun(editor.code)
            if (!this.playing) this.requestSeek(editor.code, this.frame)
            menu.say(said())
            renderArgs()
          },
        }
      )
      const renderArgs = () => {
        unshowArg?.()
        const panel = makeArgs()
        unshowArg = menu.unshowArgs
        const refresh = menu.refreshArgs
        if (!sw.el.parentElement) head.append(sw.el)
        for (const c of [...head.children]) if (c !== sw.el) c.remove()
        head.append(...(panel[0]?.childNodes ?? []))
        menu.refreshArgs = () => {
          const curFn = anim()?.kind === "call" ? anim().fn : null
          if (curFn && BRING_IN.some(e => e.fn === curFn)) sw.set(curFn)
          refresh?.()
        }
        menu.unshowArgs = () => { unshowArg?.(); sw.dispose() }
      }
      renderArgs()
      this.menuStage(menu, [head])
    } else if (a.kind === "animate") {
      const plusSvg = () => {
        const s = document.createElementNS("http://www.w3.org/2000/svg", "svg")
        s.setAttribute("viewBox", "0 0 12 12")
        s.setAttribute("width", "11")
        s.setAttribute("height", "11")
        s.setAttribute("aria-hidden", "true")
        s.setAttribute("fill", "none")
        s.setAttribute("stroke", "currentColor")
        s.setAttribute("stroke-width", "1.7")
        s.setAttribute("stroke-linecap", "round")
        s.innerHTML = `<path d="M6 2.2v7.6M2.2 6h7.6"/>`
        return s
      }
      const trashSvg = () => {
        const s = document.createElementNS("http://www.w3.org/2000/svg", "svg")
        s.setAttribute("viewBox", "0 0 12 12")
        s.setAttribute("width", "11")
        s.setAttribute("height", "11")
        s.setAttribute("aria-hidden", "true")
        s.setAttribute("fill", "none")
        s.setAttribute("stroke", "currentColor")
        s.setAttribute("stroke-width", "1.35")
        s.setAttribute("stroke-linecap", "round")
        s.setAttribute("stroke-linejoin", "round")
        s.innerHTML = `<path d="M2 3.2h8M4.5 3.2V2.1a.6.6 0 0 1 .6-.6h1.8a.6.6 0 0 1 .6.6v1.1M3.2 3.2l.5 6.8a.8.8 0 0 0 .8.7h3a.8.8 0 0 0 .8-.7l.5-6.8M5 5.4v3.4M7 5.4v3.4"/>`
        return s
      }
      const syncClipLabel = (cur = anim()) => {
        if (!cur || cur.kind !== "animate") return
        const newChain = cur.methods.map(m => m.name).join(".")
        const live = this.clipEls?.find(c => c.lane === clip.lane && c.line === line && c.section === clip.section && c.start === clip.start) ?? clip
        if (!live) return
        live.name = newChain
        live.displayName = formatClipChainLabel(newChain, true)
        if (live.label?.firstChild?.nodeType === 3) live.label.firstChild.data = live.displayName
        const props = this.clipProps({ ...live, label: newChain }, clip.lane)
        live.parts = props ? props.split(" · ") : []
        if (props) {
          if (!live.propsEl) {
            live.propsEl = el("span", "clip__props", ` ${props}`)
            live.label?.append(live.propsEl)
          } else {
            live.propsEl.textContent = ` ${props}`
            live.propsEl.hidden = false
          }
        } else if (live.propsEl) {
          live.propsEl.textContent = ""
          live.propsEl.hidden = true
        }
        if (live.el) {
          live.el.title = `line ${live.line}: ${live.displayName}${props ? ` ${props}` : ""}`
          this.sizeClip(live, live.end - live.start)
        }
      }
      const bakeNow = () => {
        clearTimeout(this.debounce)
        this.requestRun(editor.code)
        if (!this.playing) this.requestSeek(editor.code, this.frame)
      }
      const previewPlan = plan => {
        if (!plan) return this.endPreview()
        this.previewChange({ ...plan, line }, { section: clip.section })
      }
      const restorePreview = () => {
        this.endPreview()
        this.editor?.showRange(null)
      }
      let unshowChain = null
      let renderedSig = ""
      const chainSigOf = cur => cur?.kind === "animate"
        ? `${cur.target}|${cur.methods.map(m => `${m.name}:${methodArgSpecs(m, METHOD_ARG).map(s => `${s.argName}${s.positional ? "p" : "k"}`).join(",")}`).join(".")}`
        : ""
      const renderChain = ({ animateIndex = null, animateKind = null, initial = false } = {}) => {
        const cur = anim()
        if (!cur || cur.kind !== "animate") return
        if (!initial) this.closeMenuDrawer(true)
        unshowChain?.()
        renderedSig = chainSigOf(cur)
        const row = el("div", "tl__menu-items tl__args tl__chain")
        const state = { chips: new Map(), labels: new Map(), pointed: null, held: null, show: null }
        const whereByKey = new Map()
        state.show = () => this.editor?.showRange(state.held ?? state.pointed ? whereByKey.get(state.held ?? state.pointed)?.() ?? null : null)
        unshowChain = () => { state.pointed = state.held = null; this.editor?.showRange(null) }
        menu.unshowArgs = unshowChain
        const isCamera = cur.target === "self.camera.frame"
        const multi = cur.methods.length >= 2

        cur.methods.forEach((m, mi) => {
          if (mi > 0) row.append(el("span", "tl__chain-sep", "+"))
          const step = el("span", "tl__chain-step")
          step.dataset.methodIndex = String(mi)
          const label = methodLabel(m)
          const linkRange = () => {
            const lm = anim()?.methods?.[mi]
            return lm ? { from: lm.dotFrom ?? lm.from, to: lm.to } : null
          }
          let chip
          if (!multi && !isCamera) {
            chip = el("button", "tl__menu-chip")
            chip.type = "button"
            chip.setAttribute("aria-haspopup", "menu")
            chip.title = `Change ${label}`
            chip.setAttribute("aria-label", `Change ${label}`)
            chip.append(el("span", "tl__menu-chip-label", label))
            chip.addEventListener("click", () => { sound("whisper", s => s.tick(0)); this.openAnimChooser(menu, clip) })
          } else {
            const matched = chainMethodByName(m.name)
            chip = this.menuDrawerButton(menu, {
              label,
              headLabel: matched ? "Change It" : m.name,
              title: multi ? `Change or remove ${label}` : `Change ${label}`,
              className: "tl__menu-chip",
              onRestore: restorePreview,
              options: () => {
                const liveAnim = anim()
                const liveMethod = liveAnim?.methods?.[mi]
                if (!liveAnim || !liveMethod) return []
                const opts = chainMethodsFor(liveAnim.target).map(entry => ({
                  label: entry.label,
                  title: `.${entry.method}(${entry.defaultCode})`,
                  current: entry.method === liveMethod.name,
                  onPreview: entry.method === liveMethod.name ? null : () => previewPlan(replaceChainMethod(anim(), mi, entry.method, entry.defaultCode)),
                  act: () => {
                    const y = anim()
                    const change = replaceChainMethod(y, mi, entry.method, entry.defaultCode)
                    if (!change) return
                    const sel = this.captureSelection()
                    editor.change(change, { isolate: true, historySel: { before: sel, after: sel } })
                    sound("soft", s => s.arrive())
                    syncClipLabel()
                    menu.say(said())
                    bakeNow()
                    renderChain({ animateIndex: mi, animateKind: "swap" })
                    const nextChip = menu.querySelector(`.tl__chain-step[data-method-index="${mi}"] .tl__menu-chip`)
                    nextChip?.focus({ preventScroll: true })
                  },
                }))
                if (liveAnim.methods.length >= 2) {
                  opts.push({
                    label: "Remove",
                    title: `Remove .${liveMethod.name}(…) from this chain`,
                    danger: true,
                    icon: trashSvg(),
                    onPreview: () => previewPlan(removeChainMethod(anim(), mi)),
                    act: () => {
                      const y = anim()
                      const change = removeChainMethod(y, mi)
                      if (!change) return
                      const sel = this.captureSelection()
                      editor.change(change, { isolate: true, historySel: { before: sel, after: sel } })
                      sound("soft", s => s.drop([4, 2]))
                      syncClipLabel()
                      menu.say(said())
                      bakeNow()
                      renderChain()
                      const focusMi = Math.max(0, Math.min(mi, (anim()?.methods?.length ?? 1) - 1))
                      menu.querySelector(`.tl__chain-step[data-method-index="${focusMi}"] .tl__menu-chip`)?.focus({ preventScroll: true })
                    },
                  })
                }
                return opts
              },
            })
          }
          chip.addEventListener("pointerenter", () => { if (!this.menuDrawer && this.drawerOpenTimer == null) this.editor?.showRange(linkRange()) })
          chip.addEventListener("pointerleave", () => { if (!this.menuDrawer && this.drawerOpenTimer == null && !state.held && !state.pointed) this.editor?.showRange(null) })
          chip.addEventListener("focus", () => { if (!this.menuDrawer && this.drawerOpenTimer == null) this.editor?.showRange(linkRange()) })
          chip.addEventListener("blur", () => { if (!this.menuDrawer && this.drawerOpenTimer == null && !state.held && !state.pointed) this.editor?.showRange(null) })
          step.append(chip)

          const specs = methodArgSpecs(m, METHOD_ARG)
          for (const spec of specs) {
            const key = `m:${mi}:${spec.argName}:${spec.positional ? "p" : "k"}`
            const whereFn = () => {
              const lm = anim()?.methods?.[mi]
              if (!lm) return null
              const it = spec.positional ? lm.args.items.find(i => !i.name) : lm.args.items.find(i => i.name === spec.argName)
              return it ? { from: it.from, to: it.to } : { from: lm.dotFrom ?? lm.from, to: lm.to }
            }
            whereByKey.set(key, whereFn)
            const argChip = this.buildArgChip(menu, {
              key,
              name: spec.argName,
              get: () => {
                const lm = anim()?.methods?.[mi]
                if (!lm) return null
                return (spec.positional ? lm.args.items.find(i => !i.name) : lm.args.items.find(i => i.name === spec.argName))?.text ?? null
              },
              set: (code, live = false) => {
                const lm = anim()?.methods?.[mi]
                if (!lm) return
                const liveSpec = spec.positional ? { ...spec, item: lm.args.items.find(i => !i.name) ?? null } : spec
                const change = methodArgChange(lm, liveSpec, code)
                if (!change) return
                editor.change(change)
                syncClipLabel()
                if (!this.playing) this.requestSeek(editor.code, this.frame)
                else if (!this.busy) { clearTimeout(this.debounce); this.requestRun(editor.code) }
                this.editing.tag = `${spec.argName} → ${summary(spec.argName, code) ?? "default"}`
                this.focusOn(menu.focusLine, this.editing.tag)
                menu.say(said())
              },
              base: () => {
                const lm = anim()?.methods?.[mi]
                if (!lm) return null
                return spec.argName === (METHOD_ARG[lm.name] ?? lm.name) ? chainMethodByName(lm.name)?.defaultCode ?? null : defaultOf(null, spec.argName)
              },
              fallback: () => {
                const lm = anim()?.methods?.[mi]
                if (!lm) return null
                return spec.argName === (METHOD_ARG[lm.name] ?? lm.name) ? chainMethodByName(lm.name)?.defaultCode ?? null : defaultOf(null, spec.argName)
              },
              note: () => null,
              settle: () => {},
              where: whereFn,
              clearable: () => spec.clearable,
            }, state)
            step.append(argChip)
          }
          row.append(step)
        })

        if (!this.store?.values?.[clip.lane]) {
          const addBtn = this.menuDrawerButton(menu, {
            label: "Add change",
            headLabel: "Add change",
            ariaLabel: "Add chained change",
            title: "Also change another property at the same time",
            className: "tl__drawer-btn tl__chain-add",
            content: [plusSvg()],
            onRestore: restorePreview,
            options: () => chainMethodsFor(anim()?.target).map((entry, idx) => ({
              label: entry.label,
              title: `Chain .${entry.method}(${entry.defaultCode})`,
              onPreview: () => previewPlan(appendChainMethod(anim(), entry.method, entry.defaultCode)),
              act: () => {
                const y = anim()
                const change = appendChainMethod(y, entry.method, entry.defaultCode)
                if (!change) return
                const newIdx = y.methods.length
                const sel = this.captureSelection()
                editor.change(change, { isolate: true, historySel: { before: sel, after: sel } })
                sound("soft", s => s.plink(idx % 3))
                syncClipLabel()
                menu.say(said())
                bakeNow()
                renderChain({ animateIndex: newIdx, animateKind: "add" })
                const newStep = menu.querySelector(`.tl__chain-step[data-method-index="${newIdx}"]`)
                if (newStep) this.showInBand(newStep)
                newStep?.querySelector(".tl__menu-chip")?.focus({ preventScroll: true })
              },
            })),
          })
          row.append(addBtn)
        }

        const rtWhere = () => {
          const x = now(), y = x?.anims[index]
          if (!y) return null
          if (playsTime()) {
            const it = x.play.items.find(i => i.name === "run_time")
            return { from: it.from, to: it.to }
          }
          const it = y.animateArgs?.items.find(i => i.name === "run_time")
          return it ? { from: it.from, to: it.to } : { from: y.from, to: y.to }
        }
        whereByKey.set("run_time", rtWhere)
        const rtChip = this.buildArgChip(menu, {
          key: "run_time",
          name: "run_time",
          className: "tl__chain-time",
          get: () => get("run_time"),
          set: (c, live) => set("run_time", c, live),
          base: () => "1",
          fallback: () => "1",
          note: () => (playsTime() ? "This is the whole play's run_time, which sets every animation in it." : null),
          settle: () => { if (this.retiming?.dragging) { this.retiming.dragging = false; this.endRetime() } },
          where: rtWhere,
          clearable: () => true,
        }, state)
        row.append(rtChip)

        menu.refreshArgs = () => {
          const next = anim()
          if (!next) return
          if (next.kind !== "animate") return this.openEditMenu(clip, { again: true, enter: "none", forceIndex: index })
          if (chainSigOf(next) !== renderedSig) {
            if (!this.menuDrawer && this.drawerOpenTimer == null && !this.closingDrawers?.size && !this.picking) renderChain()
            return
          }
          for (const [k, labelFn] of state.labels) if (k !== state.held) labelFn()
        }

        if (initial) {
          this.menuStage(menu, [row])
        } else {
          menu.stage.replaceChildren(row)
        }

        if (!still() && animateIndex != null) {
          const stepEl = row.querySelector(`.tl__chain-step[data-method-index="${animateIndex}"]`)
          if (animateKind === "add" && stepEl) {
            const prevSep = stepEl.previousElementSibling?.classList.contains("tl__chain-sep") ? stepEl.previousElementSibling : null
            for (const target of [prevSep, stepEl].filter(Boolean)) {
              target.animate([{ opacity: 0, transform: "translateX(-8px) scale(.94)" }, { opacity: 1, transform: "none" }], { duration: 220, easing: "cubic-bezier(.2, .7, .3, 1)" })
            }
          } else if (animateKind === "swap" && stepEl) {
            for (const argEl of stepEl.querySelectorAll(".tl__arg")) {
              argEl.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: "ease-out" })
            }
          }
        }
      }
      renderChain({ initial: true })
    } else {
      const isTransform = a.kind === "call" && (a.fn === "Transform" || /Transform/.test(a.fn))
      const transformTarget = isTransform ? a.args?.items?.filter(i => !i.name)[1]?.text ?? null : null
      if (transformTarget) {
        const chipLabel = `Transform into ${transformTarget}`
        const chipContent = [el("span", "", "Transform into "), iconEl(this.laneFn(transformTarget)), el("span", "", transformTarget)]
        const chip = this.menuChip(menu, 0, chipLabel, null, () => this.openAnimChooser(menu, clip), chipContent)
        chip.dataset.transformTarget = transformTarget
      } else {
        this.menuChip(menu, 0, a.kind === "call" ? fn : a.methods.map(methodLabel).join(" + "), null, () => this.openAnimChooser(menu, clip))
      }
      this.menuStage(menu, makeArgs())
    }
    this.menuDelete(menu, "Delete", "Take this animation out of the code (Delete key)", () => {
      // Taken out: three bells falling (a whole thing, four)
      const curFn = anim()?.fn ?? fn
      const beforeSel = this.captureSelection()
      if (this.deleteAnimation(line, index, { isolate: true, historySel: { before: beforeSel, after: { kind: "none" } } })) {
        sound("soft", s => s.drop([4, 2]))
        this.closeEditMenu()
        this.offerUndo(`Took out ${curFn ?? clip.lane + ".animate"}`)
      }
    })
    this.editMenu = menu
    this.editing = { lane: clip.lane, line, index, section: clip.section }
    this.clipKey(clip) // (which of its row's clips it is, kept while it's the one drawn: stretchTo)
    menu.focusLine = this.laneData?.find(l => l.name === clip.lane)?.line
    this.focusOn(menu.focusLine)
    menu.renamed = to => { clip.lane = menu.subject = to; if (this.editing) this.editing.lane = to; menu.say(said()) }
    this.showPickedLine(line, { still: true })
    this.keepLaneInView(clip.lane)
    const sec = this.store?.sections[clip.section]
    const targetScroll = sec ? this.centerSpanInView(sec.start, sec.end) : this.centerSpanInView(clip.start, clip.end)
    this.dockMenu(menu, () => this.closeEditMenu(), { at: "under", name: clip.lane }, {
      enter,
      pos: (clip.start + clip.end) / 2,
      onMount: () => {
        const c = this.clipEls?.find(x => x.lane === clip.lane && x.line === line && x.section === clip.section && x.start === clip.start) ?? clip
        if (c?.el?.isConnected) this.centerBandUnder(c.el, menu, this.tlBodyTarget.scrollLeft - targetScroll)
      },
    })
    this.loopEdited()
    this.dock.show("edit", ev => this.pressedAway(ev, ".tl__lanes, .tl__strip", () => this.closeEditMenu()))
    return menu
  }

  // A run_time being scrubbed in the edit bar: the timeline changes as it does (as dragging the play's edge in the
  // plays bar does, previewRetime), not only once the scene has baked again, and as the scene will then be: the play's
  // own run_time (whole) sets every animation in it; an animation's own, that animation alone (retimeLayout).
  // was: the run_time it had before (in seconds), for a group with a run_time of its own (retimeLayout).
  stretchEdited(clip, code, live, whole, was) {
    const t = evaluate(code)
    if (typeof t !== "number" || t <= 0) return
    this.stretchTo(clip.section, t, live, whole ? null : clip, was)
  }

  // The timeline shown with play `section`'s run_time (whole: clip null), or clip's own, made secs: eased there from
  // where it's drawn now, frame by frame (easeRetime), held until the bake it sets off lands (endRetime)
  // A play's run_time taken out (its x): every animation in it back to its own length, the play as long as the
  // longest, shown straight away. The bake would say the same, a moment later: that moment read as lag. Not when
  // one's length can't be told from the code (a Write's): then the bake shows it.
  unstretch(section) {
    const sec = this.tlSections?.[section]
    if (!this.store || !sec) return false
    const lay = this.retimeLayout(section, 1, null, true, true)
    if (lay.unknown) return false
    this.stretchTo(section, (lay.end - sec.start) / this.store.fps, false, null, null, true)
    return true
  }

  stretchTo(section, secs, live, clip = null, was = null, own = false) {
    const sec = this.tlSections?.[section]
    if (!this.store || !sec) {
      if (this.rec?.on) this.rec.note("stretchTo-refused", { section, secs, live, clip: clip ? [clip.lane, clip.line] : null, store: !!this.store, drawnPlays: this.tlSections?.length ?? null, storePlays: this.store?.sections?.length ?? null })
      return
    }
    const key = clip ? this.clipKey(clip) : null
    const r = this.retiming
    const same = r?.section === section && (r.clip?.id ?? null) === (key?.id ?? null)
    // The clip as it's drawn now: the one handed in is the bar's, from when it opened, and every bake since has drawn
    // new ones. Going by its length, a second change in the same bar began from the length it had when the bar
    // opened: the clip sprang back there, then out again, and everything after it with it.
    const drawn = key ? (this.clipEls ?? []).filter(c => c.section === section && c.lane === key.lane && c.line === key.line).sort((x, y) => x.start - y.start)[key.k] ?? clip : null
    // (from where it is: a clip's own run_time is its length, unless a group's run_time squeezed it: then what it was)
    const shown = same ? (r.shown ?? r.preview)
      : drawn ? (drawn.group != null && was > 0 ? was : (drawn.end - drawn.start) / this.store.fps) : (sec.end - sec.start) / this.store.fps
    // (mix: from the timeline as drawn into the layout, eased: a play given a run_time of its own for the first time
    // sets all its animations to it at once, a jump the length alone doesn't ease)
    this.retiming = { bar: true, dragging: live, section, preview: secs, shown, clip: key, was: same ? r.was : was, naturals: same ? r.naturals : null, mix: same ? r.mix : 0, broke: same ? !!r.broke : false, own }
    if (this.rec?.on) this.rec.note("stretchTo", { section, secs, live, clip: key?.id ?? null, was, same, shown, drawn: drawn ? [drawn.start, drawn.end, drawn.group] : null, play: [sec.start, sec.end, sec.line], drawnPlays: this.tlSections.length, storePlays: this.store.sections?.length ?? null })
    this.easeRetime()
    if (!live) this.endRetime() // its bake lands when it lands: until then the stretch holds
  }

  // A clip, found again in a timeline drawn since (a bake makes new ones): its row, its line, and which of that row's
  // clips from that line it is
  clipKey(clip) {
    const same = (this.clipEls ?? []).filter(c => c.section === clip.section && c.lane === clip.lane && c.line === clip.line).sort((x, y) => x.start - y.start)
    // (one drawn over since keeps the place it had while it was drawn)
    const k = same.includes(clip) ? same.indexOf(clip) : clip.keyK ?? 0
    clip.keyK = k
    return { lane: clip.lane, line: clip.line, k, id: `${clip.lane}|${clip.line}|${k}` }
  }

  // The stretch's drawn length (shown) following its length (preview), a frame at a time, until it's there. A drag of
  // the play's edge sets shown itself (it follows the pointer), and eases only once let go, onto the run_time written.
  // One loop, on the frames' own clock: started afresh at each change and timed from performance.now(), a step's
  // time went backwards under a real pointer (its events are handled after the frame's timestamp was taken, so
  // "now" was earlier than the start): the easing then ran the wrong way, as long as the pointer kept moving. The
  // play stood still under a dragged handle, or ran away from a scrubbed value, and caught up only at rest.
  easeRetime() {
    this.previewRetime()
    if (this.retimeEase) return // already going: it takes the change up at its next frame
    let at = null
    const step = now => {
      this.retimeEase = null
      const r = this.retiming
      if (!r || r.shown == null) return
      const dt = at == null ? 16 : Math.max(0, Math.min(64, now - at))
      at = now
      const d = r.preview - r.shown, k = 1 - Math.exp(-dt / 45)
      r.shown = Math.abs(d) < 0.002 ? r.preview : r.shown + d * k
      if (r.mix != null && r.mix < 1) r.mix = 1 - r.mix < 0.003 ? 1 : r.mix + (1 - r.mix) * (1 - Math.exp(-dt / 70))
      this.previewRetime()
      if (r.shown !== r.preview || (r.mix != null && r.mix < 1)) this.retimeEase = requestAnimationFrame(step)
    }
    this.retimeEase = requestAnimationFrame(step)
  }

  // Where play i's clips go, and where it ends, with a run_time of secs: the play's (clip null) or one clip's. As the
  // scene's manim (app/assets/python/manim.py Scene.play, AnimationGroup) times them: a play's run_time is every
  // animation's in it, a group's parts spread through it as they were; an animation's own changes it alone, and the
  // play lasts as long as its longest; inside a group, each part starts lag_ratio of the one before's length after
  // it, all of them squeezed or stretched to the group's own run_time if it has one. From the timeline as last baked.
  retimeLayout(i, secs, key, settled = false, own = !key && !!this.retiming?.own && this.retiming.section === i) {
    const fps = this.store.fps, sec = this.tlSections[i], s0 = sec.start, T = Math.max(1, secs * fps)
    const groups = sec.groups ?? []
    const mine = (this.clipEls ?? []).filter(c => c.section === i)
    const at = new Map(mine.map(c => [c, [c.start, c.end]]))
    const root = g => { while (g != null && groups[g]?.parent != null) g = groups[g].parent; return g }
    // A flat group's parts, from their lengths and its lag_ratio (as AnimationGroup _compute_timings), as fractions of
    // its time; null for a group with groups in it (its parts then scaled as drawn)
    const spread = (gi, len) => {
      const g = groups[gi]
      if (groups.some(h => h.parent === gi)) return null
      let t = 0
      const starts = len.map(l => { const v = t; t += l * (g.lag_ratio ?? 0); return v })
      const span = Math.max(1e-9, ...starts.map((v, k) => v + len[k]))
      return starts.map((v, k) => [v / span, (v + len[k]) / span])
    }
    // A flat group's parts' own run_times, in frames, as the code writes them (each one's run_time=, else its
    // default), in order; null if they can't all be read, or don't match its clips one for one (then as drawn, which
    // rounding to whole frames can put a frame out)
    const written = (gi, n) => {
      const play = this.editor?.animationsAt(sec.line)
      const parts = play?.anims.filter(a => a.group?.index === gi) ?? []
      if (parts.length !== n) return null
      const lens = parts.map(a => {
        const own = a.kind === "call" ? a.args.items.find(x => x.name === "run_time") : a.kind === "animate" ? a.animateArgs?.items.find(x => x.name === "run_time") : null
        const v = evaluate(own?.text ?? (a.kind === "animate" ? "1" : defaultOf(a.fn ?? null, "run_time") ?? ""))
        return typeof v === "number" && v > 0 ? v * fps : NaN
      })
      return lens.every(Number.isFinite) ? lens : null
    }
    const sibs = gi => mine.filter(c => c.group === gi).sort((x, y) => x.start - y.start || groups[gi].lanes.indexOf(x.lane) - groups[gi].lanes.indexOf(y.lane))
    // Settled on a value: whole frames, as the scene's run rounds them (Scene.play), so the bake lands just where it is
    // (Python's round: a half to the even one, 22.5 to 22, where Math.round goes up)
    const py = x => { const f = Math.floor(x); return Math.abs(x - f - 0.5) < 1e-6 ? (f % 2 === 0 ? f : f + 1) : Math.round(x) }
    const done = (out, end) => {
      if (!settled) return { at: out, end }
      for (const [c, [a, b]] of out) { const f = s0 + py(a - s0); out.set(c, [f, Math.max(f + 1, s0 + py(b - s0))]) }
      return { at: out, end: s0 + py(end - s0) }
    }
    // Each one's own length, and each group's, from the code (the play's run_time gone: unstretch); unknown: one
    // couldn't be read, left as drawn
    const owns = parsed => {
      let unknown = !parsed
      for (const c of parsed ? mine : []) {
        if (c.group != null) continue
        const a = parsed.anims[this.ownAnimation(parsed.anims, c)]
        const v = a && !a.group ? evaluate(this.ownTime(a)?.text ?? (a.kind === "animate" ? "1" : defaultOf(a.fn ?? null, "run_time") ?? "")) : null
        if (typeof v === "number" && v > 0) at.set(c, [s0, s0 + v * fps])
        else if (!c.add) unknown = true
      }
      for (const gi of parsed ? new Set(mine.map(c => c.group).filter(gi => gi != null)) : []) {
        if (groups[gi]?.parent != null) { unknown = true; continue }
        const its = sibs(gi), len = written(gi, its.length), f = len && spread(gi, len)
        if (!f) { unknown = true; continue }
        let t = 0
        const span = Math.max(1, ...len.map(l => { const v = t; t += l * (groups[gi].lag_ratio ?? 0); return v + l }))
        const time = evaluate(parsed.groups?.[gi]?.args?.items?.find(x => x.name === "run_time")?.text ?? "")
        const total = typeof time === "number" && time > 0 ? time * fps : span
        its.forEach((c, n) => at.set(c, [s0 + f[n][0] * total, s0 + f[n][1] * total]))
      }
      return unknown
    }
    if (!key && own) {
      if (!mine.length) return { ...done(at, s0 + fps), unknown: false }
      const unknown = owns(this.editor?.animationsAt(sec.line))
      return { ...done(at, Math.max(s0 + 1, ...mine.map(c => at.get(c)[1]))), unknown: unknown || !mine.length }
    }
    if (!key) {
      for (const c of mine) {
        const gi = c.group == null ? null : root(c.group), g = groups[gi]
        if (!g) { at.set(c, [s0, s0 + T]); continue }
        const k = T / Math.max(1, g.end - g.start)
        at.set(c, [s0 + (c.start - g.start) * k, s0 + (c.end - g.start) * k])
      }
      // (a flat group spread afresh from its parts' lengths, not from where rounding put them)
      for (const gi of new Set(mine.map(c => c.group).filter(gi => gi != null && groups[gi]?.parent == null))) {
        const its = sibs(gi), f = spread(gi, written(gi, its.length) ?? its.map(c => c.end - c.start))
        if (f) its.forEach((c, n) => at.set(c, [s0 + f[n][0] * T, s0 + f[n][1] * T]))
      }
      return done(at, s0 + T)
    }
    const clip = mine.filter(c => c.lane === key.lane && c.line === key.line).sort((x, y) => x.start - y.start)[key.k]
    if (!clip) return { at, end: sec.end }
    const g = clip.group == null ? null : groups[clip.group]
    const nested = g && (g.parent != null || groups.some(h => h.parent === clip.group))
    // A play with a run_time of its own sets every animation in it to that (Scene.play): one's own run_time then
    // changes nothing, and a group in it is squeezed to the play's as to a run_time of its own
    const parsed = this.editor?.animationsAt(sec.line)
    const playTime = !!parsed?.play?.items.some(a => a.name === "run_time")
    if (!g && playTime) return done(at, sec.end)
    // The play's run_time broken for this (breakPlayTime) since the timeline was drawn: the others in it, drawn at
    // the play's length, go back to their own (each one's run_time as written, else its default; one that can't
    // be told, a Write's, stays as drawn till the bake)
    if (this.retiming?.broke && parsed) for (const c of mine) {
      if (c === clip || c.group != null) continue
      const a = parsed.anims[this.ownAnimation(parsed.anims, c)]
      if (!a || a.group) continue
      const v = evaluate(this.ownTime(a)?.text ?? (a.kind === "animate" ? "1" : defaultOf(a.fn ?? null, "run_time") ?? ""))
      if (typeof v === "number" && v > 0) at.set(c, [s0, s0 + v * fps])
    }
    // (and its groups, squeezed to the play's: to their own run_time, else as long as their parts make them)
    if (this.retiming?.broke && parsed) for (const gi of new Set(mine.map(c => c.group).filter(gi => gi != null && groups[gi]?.parent == null))) {
      const its = sibs(gi), len = written(gi, its.length), f = len && spread(gi, len)
      if (!f) continue
      let t = 0
      const span = Math.max(1, ...len.map(l => { const v = t; t += l * (groups[gi].lag_ratio ?? 0); return v + l }))
      const own = evaluate(parsed.groups?.[gi]?.args?.items?.find(x => x.name === "run_time")?.text ?? "")
      const total = typeof own === "number" && own > 0 ? own * fps : span
      its.forEach((c, n) => at.set(c, [s0 + f[n][0] * total, s0 + f[n][1] * total]))
    }
    if (!g || nested) at.set(clip, [clip.start, clip.start + T]) // (a group in a group: the clip alone, near enough)
    else {
      const sib = sibs(clip.group)
      const own = playTime || parsed?.groups?.[clip.group]?.args?.items?.some(a => a.name === "run_time")
      // Its parts' own lengths: as drawn, unless the group's run_time squeezed them (by as much as it did this one,
      // before it changed). Taken once, from the timeline as it was then: bakes landing meanwhile squeeze them afresh.
      const r = this.retiming
      if (r && !r.naturals) {
        const was = r.was > 0 ? r.was * fps : clip.end - clip.start
        const squeeze = own ? (clip.end - clip.start) / Math.max(1, was) : 1
        r.naturals = new Map(sib.map(c => [this.clipKey(c).id, (c.end - c.start) / (squeeze || 1)]))
      }
      const code = written(clip.group, sib.length) // (the edited one's as it's being scrubbed: T)
      const len = sib.map((c, n) => (c === clip ? T : code?.[n] ?? r?.naturals?.get(this.clipKey(c).id) ?? c.end - c.start))
      let t = 0
      const starts = len.map(l => { const v = t; t += l * (g.lag_ratio ?? 0); return v })
      const span = Math.max(1, ...starts.map((v, k) => v + len[k]))
      const k = own ? (g.end - g.start) / span : 1
      sib.forEach((c, n) => at.set(c, [g.start + starts[n] * k, g.start + (starts[n] + len[n]) * k]))
    }
    // The play: as long as what's longest in it (its end moved on by as much as that changed, so unchanged it's the same)
    const longest = m => Math.max(s0 + 1, ...mine.map(c => m(c)))
    return done(at, sec.end + longest(c => at.get(c)[1]) - longest(c => c.end))
  }

  // The edited animation's play, playing over and over (again after each bake, which may have moved it)
  loopEdited({ autoplay = true } = {}) {
    const sec = this.store?.sections[this.editing?.section]
    if (!sec) return
    this.setPlayMode("timeline")
    this.loopRange = [sec.start, sec.end]
    this.dirty = true
    if (!autoplay) return
    // From where the clip was clicked: the playhead may still be gliding there, so it plays once it arrives
    const at = this.glide?.target ?? this.frame
    if (at < sec.start || at >= sec.end) {
      this.glide = null
      this.setFrame(sec.start)
    } else if (this.glide) return void (this.playAfterGlide = true)
    this.setPlaying(true)
  }

  // The animation a clip plays, to be chosen again: the add menu for its row, joining its play, whatever's chosen
  // written in its place
  replaceClip(clip) {
    const index = this.editing?.index
    const r = this.laneData?.findIndex(l => l.name === clip.lane) ?? -1
    const s = this.store?.sections[clip.section]
    if (index == null || r < 0 || !s) return
    const a = this.editor?.animationsAt(clip.line)?.anims[index]
    if (!a?.target) return
    const turns = this.store.sections.filter(x => x.line === s.line)
    const spot = this.spotFor(r, this.laneData[r], clip.section) ?? { row: r, name: clip.lane, section: clip.section, join: null, why: null, after: null }
    const isBringIn = a.kind === "call" && BRING_IN.some(e => e.fn === a.fn)
    const onScreen = isBringIn ? false : (a.kind === "animate" || CATALOGUE.some(e => e.fn === a.fn) ? true : !!s.on_start?.includes(clip.lane))
    spot.join = {
      line: s.line, start: s.start, end: s.end, label: s.label, onScreen, shown: s.on_start ?? null,
      repeats: turns.length, blocks: turns.map(x => [x.start, x.end]),
    }
    spot.mode = "join"
    spot.replace = { line: clip.line, index, target: a.target }
    spot.at = this.frame
    this.closeEditMenu(true)
    this.picked = spot
    this.showSpotMoment()
    this.openAddMenu()
  }

  // A thing's own bar (its lane's name clicked, or just made): what it's made with, where it starts (a .move_to()
  // chained on its making), and Delete. Each change goes straight into the code, the preview following at the playhead.
  // Its row's label opens it over the row; an add's clip (addLine) from under it. enter: how it comes (InspectorBand.show).
  // Returns the menu.
  openMakeMenu(name, line, { thenWords = false, addLine = null, enter } = {}) {
    const editor = this.editor
    const cur = { name, line }
    const made = () => editor?.madeAt(cur.line, cur.name)
    const laneOf = () => cur.name
    const first = made()
    this.closeEditMenu(true)
    this.closeAddMenu(true)
    this.closeMakeMenu(true)
    this.clearPick()
    this.dirty = true
    const fn = first?.fn ?? null, positional = MAKE_POSITIONAL[fn] ?? []
    // always_redraw makes it again every frame from its lambda: nothing here to change, and a .shift() on it would
    // be lost the next frame
    const fixed = !first || fn === "always_redraw"
    const names = fixed || addLine != null ? [] : [...new Set([...(MAKE_ARGS[fn] ?? []), ...first.args.items.filter(i => i.name).map(i => i.name)]), "position"]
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
      if (addLine != null) return `${cur.name} comes on screen all at once on line ${addLine}, with self.add().`
      if (!first) return "It isn't made on a line of its own, so its values are changed in the code."
      if (fn === "always_redraw") return `It's drawn again every frame by always_redraw on line ${cur.line}: change it there, in the code.`
      return `It's made on line ${cur.line} with ${fn}(). Changes go into the code as you make them.`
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
    this.menuDone(menu)
    menu.commit = () => { sound("whisper", s => s.chime([4, 2], .06)); this.closeMakeMenu() } // (Done: two bells settling)
    if (addLine != null) {
      this.menuChip(menu, 0, "add", null, null)
      menu.addLine = addLine
      this.menuDelete(menu, "Delete", `Take ${name} out of the self.add() on line ${addLine} (Delete key)`, () => {
        if (this.dropFromAdd(cur.name, addLine, { isolate: true, historySel: { before: { kind: "add", name: cur.name, line: cur.line, addLine }, after: { kind: "none" } } })) {
          sound("soft", s => s.drop([4, 2]))
          this.closeMakeMenu()
          this.offerUndo(`Took ${cur.name} out of self.add()`)
        }
      })
    } else if (first) { // (not made on a line of its own: nothing to take out)
      this.menuDelete(menu, "Delete", `Take ${name} out of the scene: where it's made and every animation of it (Delete key)`, () => {
        if (this.deleteObject(cur.name, cur.line, menu)) {
          sound("soft", s => s.drop([5, 3, 1]))
          this.closeMakeMenu()
          this.offerUndo(`Took out ${cur.name}`)
        }
      })
    }
    menu.classList.toggle("tl__menu--bare", !names.length) // (nothing to change: the words say why)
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
      if (del) Object.assign(del, { title: `Take ${to} out of the scene: where it's made and every animation of it (Delete key)` })
      menu.say(said())
    }
    // Changed to another type: what that one has, made afresh (not on self.add(), which only shows its own chip)
    if (addLine == null) {
      menu.retyped = () => () => this.openMakeMenu(cur.name, cur.line, { enter: "none" })
    }
    menu.madeLine = line
    menu.byName = addLine == null // (closed, the keyboard goes back to its row's label: undockMenu)
    const words = TEXT_ARG[fn]
    if (thenWords && words) {
      menu.afterRename = () => {
        menu.afterRename = null
        const chip = [...menu.querySelectorAll(".tl__arg")].find(c => c.querySelector(".tl__arg-name")?.textContent === labelOf(words))
        setTimeout(() => chip?.querySelector(".tl__arg-val")?.click(), 0)
      }
    }
    this.makeMenu = menu
    menu.laneOf = laneOf
    menu.focusLine = addLine ?? line
    this.pickedLine = addLine ?? line
    this.cursorUnlit = true
    this.focusOn(addLine ?? line)
    const addClip = addLine != null ? this.clipEls?.find(c => c.add && c.lane === name && c.line === addLine) : null
    this.keepLaneInView(name)
    const targetScroll = addClip ? this.centerSpanInView(addClip.start, addClip.end) : this.tlBodyTarget.scrollLeft
    this.dockMenu(menu, () => this.closeMakeMenu(), { at: addLine != null ? "under" : "over", name }, {
      enter,
      pos: addClip ? (addClip.start + addClip.end) / 2 : null,
      onMount: addClip ? () => {
        const c = this.clipEls?.find(x => x.add && x.lane === name && x.line === addLine) ?? addClip
        if (c?.el?.isConnected) this.centerBandUnder(c.el, menu, this.tlBodyTarget.scrollLeft - targetScroll)
      } : null,
    })
    // A press anywhere else closes it, but not one on the labels (another row's opens it there), the lanes or the ruler
    this.dock.show("make", ev => this.pressedAway(ev, ".tl__names, .tl__lanes, .tl__strip", () => this.closeMakeMenu()))
    return menu
  }

  // A play() or wait() picked in the plays bar: a bar to change how long it takes, or take it out. When the column
  // is empty (self.wait() or self.play() with no animations), a play | wait toggle flips it between the two.
  // Everything is read from the code each time: it moves under the bar. (It's in the make bar's place: one bar at a
  // time, and the Delete key works on it.)
  openPlayMenu(line, { again = false, enter } = {}) {
    const editor = this.editor
    if (!editor || !this.store || line < 1 || line > editor.view.state.doc.lines) return
    const doc = () => editor.view.state.doc
    const kindOf = () => (/^\s*self\.wait\(/.test(doc().line(line).text) ? "wait" : /^\s*self\.play\(/.test(doc().line(line).text) ? "play" : null)
    if (!kindOf()) return
    if (this.makeMenu?.playLine === line && !again) return // already open on it
    this.closeEditMenu(true)
    this.closeAddMenu(true)
    this.closeMakeMenu(true)
    this.clearPick()
    this.dirty = true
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
    // An empty play's call (no positional animations): its span and optional run_time, for flipping to self.wait()
    const playCall = () => {
      const p = play()
      if (!p || p.items.some(i => !i.name)) return null
      const l = doc().line(line)
      const m = /self\.play\s*\(/.exec(l.text)
      if (!m) return null
      return {
        from: l.from + m.index,
        to: p.close + 1,
        dur: p.items.find(i => i.name === "run_time")?.text ?? null,
      }
    }
    const isEmptyColumn = () => {
      const k = kindOf()
      if (k === "wait") return !!waitArg() && !/\b(stop_condition|frozen_frame)\s*=/.test(doc().line(line).text)
      if (k === "play") {
        if (!playCall()) return false
        const secs = this.store.sections.filter(s => s.line === line)
        return secs.every(s => !s.clips.length)
      }
      return false
    }
    const get = () => (kindOf() === "wait" ? waitArg()?.text ?? null : play()?.items.find(i => i.name === "run_time")?.text ?? null)
    const set = (n, code, live) => {
      let change = null
      if (kindOf() === "wait") {
        const w = waitArg()
        if (w) change = { from: w.from, to: w.to, insert: code ?? "" }
      } else if (play()) change = kwargChange(play(), "run_time", code)
      if (!change) return
      editor.change(change)
      // The timeline as it'll be, straight away (every animation in the play that long: retimeLayout); unset, the
      // longest of its animations, which only the bake knows
      const t = evaluate(code ?? "")
      if (typeof t === "number" && t > 0) this.stretchTo(section(), t, live)
      else if (code == null && kindOf() !== "wait") this.unstretch(section())
      if (code == null) { clearTimeout(this.debounce); this.requestRun(editor.code) } // (its x: baked now, not once the typing's paused)
      if (!this.playing) this.requestSeek(editor.code, this.frame)
      menu.say(said())
    }
    const said = () => {
      if (kindOf() === "wait") return `Line ${line} waits, nothing moving, for ${seconds(secsNow())}.`
      const s = this.store.sections[section()]
      return s?.clips.length
        ? `Line ${line} plays ${s.label}, taking ${seconds(secsNow())}.`
        : `Line ${line} is an empty play, taking ${seconds(secsNow())}.`
    }
    const kind = kindOf()
    const menu = this.menuShell(`Edit the ${kind} on line ${line}`, "tl__menu--edit")
    menu.playLine = line
    menu.settled = said
    menu.say(said())
    this.menuDone(menu)
    menu.commit = () => { sound("whisper", s => s.chime([4, 2], .06)); this.closeMakeMenu() } // (Done: two bells settling)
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
        this.warnMenu(menu)
        sound("soft", s => s.note(-5), { key: "nope", gap: 400 })
        return
      }
      this.fadeOut([], [first, last])
      editor.change(this.dropStatement(first, last), {
        isolate: true,
        historySel: { before: { kind: "play", line }, after: { kind: "none" } },
      })
      sound("soft", s => s.drop([4, 2]))
      this.closeMakeMenu()
      this.offerUndo(`Took out line ${line}`)
    })
    // Two or more animations side by side in a play: a vertical drawer (like the type selector) to group them as
    // LaggedStart (staggered), AnimationGroup (all at once), or Succession (one after another); then the group's bar
    const groupRow = () => {
      const p = play(), items = p?.items.filter(i => !i.name) ?? []
      if (kindOf() !== "play" || items.length < 2) return []
      return [this.menuDrawerButton(menu, {
        label: "Group",
        title: "Group this play's animations",
        options: [
          ["LaggedStart", "staggered", ", lag_ratio=0.5"],
          ["AnimationGroup", "all at once", ""],
          ["Succession", "one after another", ""],
        ].map(([fn, how, extra]) => ({
          label: fn,
          title: `Put this play's animations in ${fn === "AnimationGroup" ? "an" : "a"} ${fn}: ${how}`,
          act: () => {
            const q = play(), its = q?.items.filter(i => !i.name) ?? []
            if (its.length < 2) return
            // What's written, as written (a *[… for d in dots] keeps its star)
            const from = its[0].from
            const newIdx = editor.animationsAt(line)?.groups?.filter(g => g.from < from).length ?? 0
            editor.change({ from, to: its.at(-1).to, insert: `${fn}(${doc().sliceString(from, its.at(-1).to)}${extra})` }, {
              isolate: true,
              historySel: { before: { kind: "play", line }, after: { kind: "group", line, index: newIdx } },
            })
            sound("notable", s => s.chime([0, 2, 4, 7], .05)) // gathered into one: four bells in a run
            const gi = editor.animationsAt(line)?.groups?.findIndex(g => g.from === from) ?? -1
            this.closeMakeMenu(true)
            if (gi >= 0) this.openGroupMenu(line, gi)
          },
        })),
      })]
    }
    const makeArgs = () => this.argPanel(menu, {
      names: [kindOf() === "wait" ? "duration" : "run_time"], get, set, // (a wait's is self.wait(duration))
      base: () => String(secsNow()), fallback: () => String(secsNow()),
      settle: () => { if (this.retiming?.dragging) { this.retiming.dragging = false; this.endRetime() } }, // let go
      note: () => (kindOf() === "wait" ? "How long it waits." : "How long the whole play takes: every animation in it is stretched to fit."),
      where: () => {
        if (kindOf() === "wait") { const w = waitArg(); return w ? (w.to > w.from ? { from: w.from, to: w.to } : w.call) : null }
        const p = play(), it = p?.items.find(i => i.name === "run_time")
        return it ? { from: it.from, to: it.to } : p ? { from: p.open - 1, to: p.close + 1 } : null
      },
    })
    if (isEmptyColumn()) {
      const head = el("div", "tl__menu-items tl__args")
      let unshowArg = null
      const sw = this.playWaitSwitch(kind, nextKind => {
        const beforeCode = editor.code
        const historySel = { before: { kind: "play", line }, after: { kind: "play", line } }
        if (nextKind === "wait") {
          const c = playCall()
          if (!c) return
          editor.change({ from: c.from, to: c.to, insert: c.dur != null ? `self.wait(${c.dur})` : "self.wait()" }, { isolate: true, historySel })
        } else {
          const w = waitArg()
          if (!w) return
          editor.change({ from: w.call.from, to: w.call.to, insert: w.text != null ? `self.play(run_time=${w.text})` : "self.play()" }, { isolate: true, historySel })
        }
        clearTimeout(this.debounce)
        const wasSynced = !this.busy && this.store?.done && !this.store.preview && this.store.code === beforeCode
        let touched = false
        const dur = secsNow()
        for (const s of this.store?.sections ?? []) {
          if (s.line !== line) continue
          s.kind = nextKind
          s.label = nextKind === "wait" ? `wait(${dur})` : "play()"
          touched = true
        }
        if (touched) {
          if (wasSynced) this.store.code = editor.code
          this.timelineSig = `${timelineSig(this.store)}|${this.clipsSaid()}`
          this.renderTimeline()
          this.dirty = true
        }
        if (!wasSynced || !touched) {
          this.requestRun(editor.code)
          if (!this.playing) this.requestSeek(editor.code, this.frame)
        }
        menu.say(said())
        renderArgs()
      })
      const renderArgs = () => {
        unshowArg?.()
        const panel = makeArgs()
        unshowArg = menu.unshowArgs
        if (!sw.el.parentElement) head.append(sw.el)
        for (const c of [...head.children]) if (c !== sw.el) c.remove()
        head.append(...(panel[0]?.childNodes ?? []))
        menu.unshowArgs = () => { unshowArg?.(); sw.dispose() }
      }
      renderArgs()
      this.menuStage(menu, [head])
    } else {
      this.menuStage(menu, [...makeArgs(), ...groupRow()])
    }
    this.makeMenu = menu
    menu.focusLine = line
    this.showPickedLine(line)
    const s = this.store.sections[section()]
    const targetScroll = s ? this.centerSpanInView(s.start, s.end) : this.tlBodyTarget.scrollLeft
    this.dockMenu(menu, () => this.closeMakeMenu(), { at: "top" }, {
      enter,
      pos: s ? (s.start + s.end) / 2 : null,
      onMount: () => {
        const p = this.playEls?.find(x => x.line === line)
        if (p?.el) this.centerBandUnder(p.el, menu, this.tlBodyTarget.scrollLeft - targetScroll)
      },
    })
    this.glideTo(s?.start ?? this.frame)
    this.dirty = true
    // Keep lanes and names open through pointerdown so clicking an empty cell in this play picks it on pointerup
    this.dock.show("make", ev => this.pressedAway(ev, ".tl__names, .tl__lanes, .tl__strip", () => this.closeMakeMenu()))
  }

  closeMakeMenu(instant = false) {
    this.stopCascade()
    if (!this.makeMenu) return
    this.letGoRetime() // (closed mid-scrub: its stretch isn't held for a let-go that won't come)
    this.dock.hide("make")
    const menu = this.makeMenu
    menu.unshowArgs?.()
    this.makeMenu = null
    this.pickedLine = null
    this.undockMenu(menu, instant)
    this.dirty = true
  }

  // Shows the Done button with a checkmark icon, sitting to the left of Delete
  menuDone(menu) {
    menu.confirm.innerHTML = `<svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2.2 6.4 4.8 9 9.8 3.2"/></svg><span>Done</span>`
    menu.confirm.hidden = false
  }

  // A red Delete button: trash can glyph by default, expanding to "Delete?" on first click, deleting on second click.
  // Exposes b.deleteNow() for the Backspace/Delete keyboard shortcut.
  menuDelete(menu, text, title, act) {
    const b = el("button", "tl__menu-delete")
    b.type = "button"
    b.title = title
    b.setAttribute("aria-label", text)
    b.innerHTML = `<svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3.2h8M4.5 3.2V2.1a.6.6 0 0 1 .6-.6h1.8a.6.6 0 0 1 .6.6v1.1M3.2 3.2l.5 6.8a.8.8 0 0 0 .8.7h3a.8.8 0 0 0 .8-.7l.5-6.8M5 5.4v3.4M7 5.4v3.4"/></svg>`
    const label = el("span", "tl__menu-delete-label")
    label.append(el("span", "", "Delete?"))
    b.append(label)
    let armed = false, savedTitle = ""
    const reset = () => {
      if (!armed) return
      armed = false
      b.classList.remove("tl__menu-delete--armed")
      b.setAttribute("aria-label", text)
      if (savedTitle) b.title = savedTitle
      document.removeEventListener("pointerdown", disarm, true)
    }
    const disarm = ev => { if (!b.isConnected || !b.contains(ev.target)) reset() }
    b.addEventListener("click", () => {
      if (!armed) {
        armed = true
        savedTitle = b.title
        b.classList.add("tl__menu-delete--armed")
        b.setAttribute("aria-label", "Confirm delete")
        b.title = "Click again to delete"
        sound("whisper", s => s.press(), { key: "arm-delete", gap: 150 })
        document.addEventListener("pointerdown", disarm, true)
        return
      }
      reset()
      act()
    })
    b.addEventListener("blur", reset)
    b.deleteNow = () => { reset(); act() }
    menu.heading.append(b) // after Done, so Done sits to the left of Delete
  }

  // A pill button inside the inspector that opens a portalled vertical AxisReveal drawer (like the type selector).
  menuDrawerButton(menu, { label, headLabel = label, title, ariaLabel = null, className = "tl__drawer-btn", content = null, selected = 0, options, onRestore = null }) {
    const btn = el("button", className)
    btn.type = "button"
    btn.dataset.menuDrawer = "1"
    if (content) btn.append(...content)
    else btn.append(el("span", "tl__menu-chip-label", label))
    btn.title = title
    if (ariaLabel) btn.setAttribute("aria-label", ariaLabel)
    btn.setAttribute("aria-haspopup", "menu")
    btn.setAttribute("aria-expanded", "false")
    const openNow = ({ focusMenu = false } = {}) => {
      const optsList = typeof options === "function" ? options() : options
      if (!optsList?.length) return
      const curIdx = optsList.findIndex(o => o.current)
      const selIdx = curIdx >= 0 ? curIdx + 1 : selected
      const w0 = btn.offsetWidth
      const portal = el("div", "tl__drawer-portal")
      const body = el("div", "tl__typesel-body")
      const inner = el("div", "tl__typesel-inner")
      inner.setAttribute("role", "menu")
      inner.setAttribute("aria-label", label)
      const head = el("div", "tl__typesel-opt tl__typesel-head")
      head.setAttribute("role", "presentation")
      head.append(el("span", "tl__typesel-label", headLabel))
      head.addEventListener("click", e => e.stopPropagation())
      const optEls = optsList.map((opt, idx) => {
        const b = el("button", `tl__typesel-opt${opt.current ? " tl__typesel-opt--chosen" : ""}${opt.danger ? " tl__typesel-opt--danger" : ""}`)
        b.type = "button"
        b.title = opt.title
        b.setAttribute("role", "menuitem")
        if (opt.icon) b.append(opt.icon)
        b.append(el("span", "tl__typesel-label", opt.label))
        b._optIndex = idx
        return b
      })
      inner.append(head, ...optEls)
      body.append(inner)
      portal.append(body)
      const hostLeft = this.syncBandHostLeft()
      this.bandHost.append(portal)
      inner.style.width = "max-content"
      const W = Math.max(w0, 148, Math.ceil(inner.offsetWidth))
      inner.style.width = ""
      const H = inner.offsetHeight
      let pr = btn.getBoundingClientRect()
      if (this.band.now) {
        if (pr.left + W > innerWidth - PICK_EDGE) {
          this.band.align((this.band.now.shift ?? 0) - (pr.left + W - (innerWidth - PICK_EDGE)))
          pr = btn.getBoundingClientRect()
          this.placeMenuDrawer()
        } else if (pr.left < hostLeft + PICK_EDGE) {
          this.band.align((this.band.now.shift ?? 0) + (hostLeft + PICK_EDGE - pr.left))
          pr = btn.getBoundingClientRect()
          this.placeMenuDrawer()
        }
      }
      portal.style.left = `${pr.left - hostLeft}px`
      portal.style.top = `${pr.top}px`
      portal.style.width = `${w0}px`
      const down = pr.top < H + 12 && (window.innerHeight - pr.bottom) > pr.top
      body.classList.toggle("tl__typesel-body--down", down)
      inner.style.position = "absolute"
      inner.style.left = inner.style.right = "0"
      inner.style.top = down ? "0" : ""
      inner.style.bottom = down ? "" : "0"
      const reveal = new AxisReveal({ clip: body, items: [head, ...optEls], selected: selIdx, grow: down ? "down" : "up", collapsedSize: btn.offsetHeight })
      btn.classList.add("tl__drawer-btn--open")
      btn.setAttribute("aria-expanded", "true")
      const d = { menu, btn, portal, body, reveal, w0, W, selIdx, onRestore, onDown: null, calmTimer: null, calm: true, openSettled: still(), committing: false, closing: false, done: false, closeStartedAt: null }
      body.classList.add("tl__typesel-body--calm")
      const previewOpt = optEl => {
        if (this.menuDrawer !== d || d.calm || d.committing || d.closing) return
        const opt = optEl?._optIndex != null ? optsList[optEl._optIndex] : null
        if (opt?.onPreview) opt.onPreview()
        else d.onRestore?.()
      }
      const wake = () => {
        if (!d.calm || d.committing || d.closing) return
        d.calm = false
        body.classList.remove("tl__typesel-body--calm")
        if (d.calmTimer) { clearTimeout(d.calmTimer); d.calmTimer = null }
      }
      if (!still()) d.calmTimer = setTimeout(() => { if (this.menuDrawer === d) d.openSettled = true }, REVEAL_OPEN_MS)
      body.addEventListener("pointermove", e => {
        if (e.pointerType && e.pointerType !== "mouse") return
        if (!d.openSettled || !d.calm) return
        wake()
        previewOpt(e.target.closest?.(".tl__typesel-opt"))
      })
      body.addEventListener("pointerleave", e => {
        if (e.pointerType && e.pointerType !== "mouse") return
        if (this.menuDrawer !== d || d.committing || d.closing) return
        d.onRestore?.()
      })
      d.onDown = ev => {
        if (this.menuDrawer !== d || d.committing || d.closing) return
        if (portal.contains(ev.target) || btn.contains(ev.target) || ev.target.closest?.(".tl__fold")) return
        const otherDrawer = ev.target.closest?.("[data-menu-drawer]")
        if (otherDrawer && menu.contains(otherDrawer)) return
        if (ev.target.closest?.(".tl__inspector")) { this.closeMenuDrawer(); return }
        ev.stopPropagation()
        ev.preventDefault()
        this.swallowNextClick()
        this.closeMenuDrawer()
      }
      document.addEventListener("pointerdown", d.onDown, true)
      body.addEventListener("keydown", e => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); return }
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); this.closeMenuDrawer(); btn.focus({ preventScroll: true }); return }
        const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
        if (!step) return
        e.preventDefault(); e.stopPropagation()
        const i = optEls.indexOf(document.activeElement)
        const next = (i < 0 ? -1 : i) + step
        if (next < 0) { btn.focus({ preventScroll: true }); return }
        optEls[Math.min(optEls.length - 1, next)]?.focus({ preventScroll: true })
      })
      optEls.forEach((optEl, i) => {
        const opt = optsList[i]
        optEl.addEventListener("pointerenter", e => {
          if (e.pointerType && e.pointerType !== "mouse") return
          previewOpt(optEl)
        })
        optEl.addEventListener("focus", () => { wake(); previewOpt(optEl) })
        optEl.addEventListener("click", e => {
          e.stopPropagation()
          if (this.menuDrawer !== d || d.committing || d.closing) return
          d.committing = true
          if (d.onDown) { document.removeEventListener("pointerdown", d.onDown, true); d.onDown = null }
          if (d.calmTimer) { clearTimeout(d.calmTimer); d.calmTimer = null }
          if (opt.onPreview) this.endPreview(false)
          optEls.forEach(o => o.classList.toggle("tl__typesel-opt--chosen", o === optEl))
          if (still()) { this.closeMenuDrawer(true); opt.act(); return }
          reveal.setSelected(i + 1)
          const w = opt.danger ? w0 : (this.optPillWidth(optEl) ?? w0)
          this.animatePillWidth(btn, w, REVEAL_CLOSE_MS, DRAWER_EASE_CLOSE)
          this.animatePillWidth(portal, w, REVEAL_CLOSE_MS, DRAWER_EASE_CLOSE)
          reveal.close(() => { if (this.menuDrawer === d) { this.closeMenuDrawer(true); opt.act() } })
        })
      })
      this.menuDrawer = d
      if (still()) {
        btn.style.width = `${W}px`
        portal.style.width = `${W}px`
        reveal.setExpanded()
      } else {
        this.animatePillWidth(btn, W, REVEAL_OPEN_MS, DRAWER_EASE_OPEN)
        this.animatePillWidth(portal, W, REVEAL_OPEN_MS, DRAWER_EASE_OPEN)
        reveal.setCollapsed()
        reveal.open()
      }
      if (focusMenu) {
        const target = portal.querySelector(".tl__typesel-opt--chosen[role='menuitem']")
          ?? portal.querySelector(".tl__typesel-opt[role='menuitem']")
        if (target) setTimeout(() => { if (this.menuDrawer === d) target.focus({ preventScroll: true }) }, 0)
      }
      sound("soft", s => s.arrive())
    }
    const open = ({ focusMenu = false } = {}) => {
      if (this.menuDrawer?.btn === btn && !this.menuDrawer.closing) { this.closeMenuDrawer(); return }
      if (this.drawerOpenBtn === btn && this.drawerOpenTimer != null) return
      this.cancelPendingMenuDrawer()
      for (const cd of [...(this.closingDrawers ?? [])]) if (cd.btn === btn) this.finishMenuDrawer(cd)
      if (still()) {
        this.closeMenuDrawer(true)
        openNow({ focusMenu })
        return
      }
      if (this.menuDrawer && this.menuDrawer.btn !== btn) this.closeMenuDrawer(false)
      let latestCloseStart = null
      for (const cd of this.closingDrawers ?? []) {
        if (cd.btn !== btn && cd.menu === menu && cd.closeStartedAt != null) {
          if (latestCloseStart == null || cd.closeStartedAt > latestCloseStart) latestCloseStart = cd.closeStartedAt
        }
      }
      const delay = latestCloseStart != null
        ? Math.max(0, Math.round(REVEAL_CLOSE_MS * CASCADE) - Math.round(performance.now() - latestCloseStart))
        : 0
      if (delay > 0) {
        this.drawerOpenBtn = btn
        this.drawerOpenTimer = setTimeout(() => {
          this.drawerOpenTimer = null
          this.drawerOpenBtn = null
          if (!btn.isConnected || menu.inert) return
          for (const cd of [...(this.closingDrawers ?? [])]) if (cd.btn === btn) this.finishMenuDrawer(cd)
          openNow({ focusMenu })
        }, delay)
        return
      }
      openNow({ focusMenu })
    }
    btn.addEventListener("click", e => { e.stopPropagation(); open() })
    btn.addEventListener("keydown", e => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault(); e.stopPropagation()
        if (this.menuDrawer?.btn === btn && !this.menuDrawer.closing) {
          const target = this.menuDrawer.portal?.querySelector(".tl__typesel-opt--chosen[role='menuitem']")
            ?? this.menuDrawer.portal?.querySelector(".tl__typesel-opt[role='menuitem']")
          if (target) setTimeout(() => target.focus({ preventScroll: true }), 0)
        } else {
          open({ focusMenu: true })
        }
      }
    })
    return btn
  }

  cancelPendingMenuDrawer() {
    if (this.drawerOpenTimer != null) {
      clearTimeout(this.drawerOpenTimer)
      this.drawerOpenTimer = null
    }
    this.drawerOpenBtn = null
  }

  finishMenuDrawer(d) {
    if (!d || d.done) return
    d.done = true
    if (d.onDown) { document.removeEventListener("pointerdown", d.onDown, true); d.onDown = null }
    if (d.calmTimer) { clearTimeout(d.calmTimer); d.calmTimer = null }
    d.reveal?.cancel()
    d.btn.getAnimations().forEach(a => a.cancel())
    d.portal.getAnimations().forEach(a => a.cancel())
    d.portal.remove()
    d.btn.style.width = ""
    d.btn.classList.remove("tl__drawer-btn--open")
    d.btn.setAttribute("aria-expanded", "false")
    this.closingDrawers?.delete(d)
    if (this.menuDrawer === d) this.menuDrawer = null
  }

  placeMenuDrawer() {
    const active = this.menuDrawer
    const closing = this.closingDrawers ? [...this.closingDrawers] : []
    if (!active && !closing.length) return
    const hostLeft = this.syncBandHostLeft()
    for (const d of [...closing, ...(active ? [active] : [])]) {
      const pr = d.btn.getBoundingClientRect()
      if (!d.btn.isConnected || pr.width === 0) { this.finishMenuDrawer(d); continue }
      d.portal.style.left = `${pr.left - hostLeft}px`
      d.portal.style.top = `${pr.top}px`
    }
  }

  closeMenuDrawer(instant = false) {
    this.cancelPendingMenuDrawer()
    const d = this.menuDrawer
    if (instant || still()) {
      if (d && !d.committing) d.onRestore?.()
      if (d) this.finishMenuDrawer(d)
      for (const cd of [...(this.closingDrawers ?? [])]) this.finishMenuDrawer(cd)
      return
    }
    if (!d) return
    if (d.onDown) { document.removeEventListener("pointerdown", d.onDown, true); d.onDown = null }
    if (d.calmTimer) { clearTimeout(d.calmTimer); d.calmTimer = null }
    if (!d.committing) d.onRestore?.()
    if (d.closing) return
    d.closing = true
    d.closeStartedAt = performance.now()
    d.portal.style.pointerEvents = "none"
    this.menuDrawer = null
    if (!this.closingDrawers) this.closingDrawers = new Set()
    this.closingDrawers.add(d)
    d.reveal.setSelected(d.selIdx ?? 0)
    this.animatePillWidth(d.btn, d.w0, REVEAL_CLOSE_MS, DRAWER_EASE_CLOSE)
    this.animatePillWidth(d.portal, d.w0, REVEAL_CLOSE_MS, DRAWER_EASE_CLOSE)
    d.reveal.close(() => this.finishMenuDrawer(d))
  }

  // Stacked-view Undo/Redo buttons beside the preview: kept in step with CodeMirror's history stack
  syncHistory(state = null) {
    const canUndo = state ? state.canUndo : !!this.editor?.canUndo?.()
    const canRedo = state ? state.canRedo : !!this.editor?.canRedo?.()
    if (this.hasUndoBtnTarget) this.undoBtnTarget.disabled = !canUndo
    if (this.hasRedoBtnTarget) this.redoBtnTarget.disabled = !canRedo
  }

  undoAction() {
    if (!this.editor?.canUndo?.()) return
    if (this.renaming) this.renaming.finish(false)
    if (this.picking) this.dropPicking()
    this.closeMenuDrawer(true)
    this.clearPick()
    this.dropUndo()
    this.editor.undo()
    this.syncHistory()
  }

  redoAction() {
    if (!this.editor?.canRedo?.()) return
    if (this.renaming) this.renaming.finish(false)
    if (this.picking) this.dropPicking()
    this.closeMenuDrawer(true)
    this.clearPick()
    this.dropUndo()
    this.editor.redo()
    this.syncHistory()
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
  deleteAnimation(line, index, opts = {}) {
    const editor = this.editor, found = editor?.animationsAt(line)
    const a = found?.anims[index]
    if (!a) return false
    const change = this.playWithout(found, x => x === a)
    if (!change) return false
    const last = editor.view.state.doc.lineAt(found.play.close).number
    // (its clips: each turn of the play, a loop's; the play's whole column if it was all there was)
    if (change.empty) this.fadeOut([], [found.line, last])
    else this.fadeOut((this.clipEls ?? []).filter(c => c.line === found.line && this.matchAnimation(found.anims, c) === index).map(c => c.el))
    editor.change(change.empty ? this.dropStatement(found.line, last) : change, opts)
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
    // (its row, name and all, its clips, and any play that goes with it)
    const k = (this.laneData ?? []).findIndex(l => l.name === name)
    this.fadeOut([this.lanesTarget.children[k], this.nameEls?.[k]?.el, ...(this.clipEls ?? []).filter(c => c.lane === name).map(c => c.el)].filter(Boolean))
    for (const c of changes) {
      const from = doc.lineAt(c.from).number, to = doc.lineAt(Math.max(c.from, c.to - 1)).number
      if (c.to > c.from && (this.playEls ?? []).some(p => p.line >= from && p.line <= to)) this.fadeOut([], [from, to])
    }
    editor.change(changes, {
      isolate: true,
      historySel: { before: { kind: "row", name, line }, after: { kind: "none" } },
    })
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
      sound("soft", s => s.chime([0, 2, 4], .06), { key: "history", gap: 200 }) // put back: three bells rising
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

  // Clear of the inspector, when one's opened down where it is (which would cover it, and its button with it)
  liftUndo() {
    const pane = this.undoNote.parentElement.getBoundingClientRect(), band = this.band.el?.getBoundingClientRect()
    const under = band && band.bottom > pane.bottom - 18 - this.undoNote.offsetHeight && band.top < pane.bottom - 6
    const bottom = under ? `${Math.round(pane.bottom - band.top + 6)}px` : ""
    if (this.undoNote.style.bottom !== bottom) this.undoNote.style.bottom = bottom
  }

  dropUndo() {
    clearTimeout(this.undoTimer)
    this.undoNote?.remove()
    this.undoNote = null
  }

  // Which occurrence (0-based) of a looped line a section index is
  sectionTurn(section, line) {
    const secs = this.store?.sections ?? []
    let turn = 0
    for (let i = 0; i < section && i < secs.length; i++) if (secs[i].line === line) turn++
    return turn
  }

  // Snapshot the active timeline selection for CodeMirror's undo/redo history.
  captureSelection() {
    if (this.editMenu && this.editing) {
      return { kind: "clip", lane: this.editing.lane, line: this.editing.line, index: this.editing.index, turn: this.sectionTurn(this.editing.section, this.editing.line) }
    }
    if (this.makeMenu?.playLine != null) return { kind: "play", line: this.makeMenu.playLine }
    if (this.makeMenu?.groupKey) {
      const [line, index] = this.makeMenu.groupKey.split(":").map(Number)
      return { kind: "group", line, index }
    }
    if (this.makeMenu?.addLine != null) {
      return { kind: "add", name: this.makeMenu.subject, line: this.makeMenu.madeLine, addLine: this.makeMenu.addLine }
    }
    if (this.makeMenu?.byName) return { kind: "row", name: this.makeMenu.subject, line: this.makeMenu.madeLine }
    return { kind: "none" }
  }

  findClipForRestore(want) {
    const anims = this.editor?.animationsAt(want.line)?.anims ?? []
    if (want.index != null) {
      const same = (this.clipEls ?? []).filter(c => !c.add && !c.el.classList.contains("tl--gone") && c.lane === want.lane && c.line === want.line && this.matchAnimation(anims, c) === want.index)
      if (same.length) return same[want.turn ?? 0] ?? same[0]
    }
    const byLane = (this.clipEls ?? []).filter(c => !c.add && !c.el.classList.contains("tl--gone") && c.lane === want.lane && c.line === want.line)
    return byLane[want.turn ?? 0] ?? byLane[0] ?? null
  }

  // Restore the selection state from an undo/redo step — immediately when the target is already in the DOM/code,
  // or once the bake for that code lands when an edit added/removed/renamed/grouped it.
  applyPendingRestore({ immediate = false } = {}) {
    const want = this.pendingRestore
    if (!want) return
    if (this.editor?.code !== want.code) { this.pendingRestore = null; return }
    if (want.kind === "none") {
      this.pendingRestore = null
      if (this.picking) this.dropPicking()
      this.deselect()
      return
    }
    if (!immediate && (!this.store?.done || this.store.preview || this.store.code !== want.code || this.timelineDirty)) return

    const exists = () => {
      if (want.kind === "clip") {
        const clip = this.findClipForRestore(want)
        if (!clip || !this.labelOf(clip.lane)) return false
        const found = this.editor?.animationsAt(want.line)
        return !!(found?.anims[want.index] || (found && this.matchAnimation(found.anims, clip) >= 0))
      }
      if (want.kind === "row") return !!(this.labelOf(want.name) && this.laneData?.some(l => l.name === want.name))
      if (want.kind === "add") {
        return !!(this.labelOf(want.name) && this.clipEls?.some(c => c.add && c.lane === want.name && c.line === want.addLine && !c.el.classList.contains("tl--gone")))
      }
      if (want.kind === "play") {
        return !!(want.line >= 1 && want.line <= this.editor.view.state.doc.lines
          && /^\s*self\.(play|wait)\(/.test(this.editor.lineText(want.line))
          && this.playEls?.some(p => p.line === want.line && !p.el.classList.contains("tl--gone")))
      }
      if (want.kind === "group") {
        return !!(this.groupEls?.some(g => g.line === want.line && g.index === want.index && !g.el.classList.contains("tl--gone"))
          && this.editor?.animationsAt(want.line)?.groups?.[want.index])
      }
      return false
    }

    if (!exists()) {
      if (immediate) {
        const sameBand =
          (want.kind === "play" && this.makeMenu?.playLine != null && this.band.now?.anchor.at === "top")
          || (want.kind === "clip" && this.editMenu && this.editing?.lane === want.lane && this.band.now?.anchor.at === "under" && this.band.now.anchor.name === want.lane)
        if (sameBand) {
          if (want.kind === "play") want.shiftedRight = want.line <= this.makeMenu.playLine
          ;(this.makeMenu ?? this.editMenu).inert = true
        } else {
          this.closeEditMenu()
          this.closeMakeMenu()
          this.clearPick()
        }
      } else {
        this.pendingRestore = null
      }
      return
    }

    const isSame = !this.makeMenu?.inert && !this.editMenu?.inert && (
      (want.kind === "clip" && this.editMenu && this.editing?.line === want.line && this.editing.index === want.index && this.editing.lane === want.lane)
      || (want.kind === "row" && this.makeMenu?.byName && this.makeMenu.addLine == null && this.makeMenu.subject === want.name && this.makeMenu.madeLine === want.line)
      || (want.kind === "add" && this.makeMenu?.addLine === want.addLine && this.makeMenu.subject === want.name)
      || (want.kind === "play" && this.makeMenu?.playLine === want.line)
      || (want.kind === "group" && this.makeMenu?.groupKey === `${want.line}:${want.index}`)
    )

    const opts = isSame ? { again: true, enter: "none" } : {}
    this.pendingRestore = null
    if (want.kind === "clip") {
      const clip = this.findClipForRestore(want)
      if (clip) this.openEditMenu(clip, { again: true, enter: opts.enter, forceIndex: want.index })
    } else if (want.kind === "add") {
      this.openMakeMenu(want.name, want.line, { addLine: want.addLine, enter: opts.enter })
    } else if (want.kind === "row") {
      this.openMakeMenu(want.name, want.line, { enter: opts.enter })
    } else if (want.kind === "play") {
      if (want.shiftedRight && this.band.now?.anchor.at === "top" && this.band.now.pos != null) {
        const s = this.store.sections.find(x => x.line === want.line)
        if (s) this.band.now.pos += s.end - s.start
      }
      this.openPlayMenu(want.line, { again: true, enter: opts.enter })
    } else if (want.kind === "group") {
      this.openGroupMenu(want.line, want.index, opts)
    }
  }

  cantDelete(menu, name, line) {
    menu?.say(`${name} is also used on line ${line}, which deleting it would break. Change that line first.`)
    if (menu) this.warnMenu(menu)
    sound("soft", s => s.note(-5), { key: "nope", gap: 400 }) // (a low plucked no; Delete held repeats, it doesn't)
    this.showPickedLine(line)
    return false
  }

  // What it says is why something won't do: shown, and brought into view
  warnMenu(menu) {
    menu.classList.add("tl__menu--warn")
    this.showInBand(menu.heading.querySelector(".tl__menu-words"))
  }

  closeEditMenu(instant = false) {
    if (!this.editMenu) return
    this.letGoRetime() // (closed mid-scrub: its stretch isn't held for a let-go that won't come)
    this.dock.hide("edit")
    const menu = this.editMenu
    menu.unshowArgs?.()
    this.editMenu = null
    this.editing = null
    this.pickedLine = null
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
    const play = spot.after?.runTime ? `self.play(${code}, run_time=${spot.after.runTime})` : `self.play(${code})`
    return editor.planStatement(statement ?? play, spot.after.line, spot.after.where ?? "after")
  }

  // ---------------------------------------------------------------------------
  // What the timeline's menus are: each one fills the inspector, the light band in the timeline (editor/inspector_band),
  // from under or over the row it's about (dockMenu). A choice pointed at (or focused, or tapped once on a touch screen)
  // says what it does at its end and is previewed: its edit as ghost text in the code, and the scene run with it, so
  // the timeline and the preview show it (its moment playing over).
  // ---------------------------------------------------------------------------

  menuShell(label, extra = "") {
    const menu = el("div", `tl__menu ${extra}`.trim())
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
      menu.title = text // where the sentence isn't shown (an edit bar, wide), it's the tooltip of what has none of its own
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

  // (head: words, or words and elements, a name in code among them)
  // A group of choices as one switch (openAddMenu): its thumb slides to the one picked. "default": on it to begin
  // with, muted; "on": picked, bright, with a little perk; null: none picked (another group's is)
  choiceTo(items, b, state = null, quiet = false) {
    const thumb = items.querySelector(".tl__choice-thumb")
    items.choice = state && b ? { b, state } : null // (kept for its reflowing: openAddMenu's choiceSizer)
    items.classList.toggle("tl__choice--default", state === "default")
    items.classList.toggle("tl__choice--on", state === "on")
    for (const x of items.querySelectorAll(".tl__menu-item")) x.setAttribute("aria-pressed", String(!!state && x === b))
    if (!state || !b || !thumb) return items.classList.remove("tl__choice--set")
    let tries = 0
    const place = () => {
      // (not on the page or laid out yet, while the stage comes in: a few frames more; gone since, or another
      // picked meanwhile, it's left be)
      if (b.getAttribute("aria-pressed") !== "true") return
      if (!b.isConnected || !b.offsetWidth) { if (tries++ < 60) requestAnimationFrame(place); return }
      // (its first place, it's simply there; after, it slides)
      const first = !items.classList.contains("tl__choice--set") || quiet
      if (first || still()) thumb.style.transition = "none"
      Object.assign(thumb.style, { left: `${b.offsetLeft}px`, top: `${b.offsetTop}px`, width: `${b.offsetWidth}px`, height: `${b.offsetHeight}px` })
      if (first) { void thumb.offsetWidth; thumb.style.transition = "" }
      items.classList.add("tl__choice--set")
      if (state === "on" && !still() && !quiet) {
        thumb.animate([{ transform: "scale(1)" }, { transform: "scale(1.07, 1.18)", offset: 0.45 }, { transform: "scale(1)" }], { duration: 340, delay: first ? 0 : 120, easing: "cubic-bezier(.3, .7, .3, 1)" })
        b.animate([{ transform: "none" }, { transform: "translateY(-1px)", offset: 0.45 }, { transform: "none" }], { duration: 340, delay: first ? 0 : 120 })
      }
    }
    place()
  }

  menuGroup(head, buttons) {
    const row = el("div", "tl__menu-group")
    const items = el("div", "tl__menu-items")
    items.append(...buttons)
    if (head) {
      const h = el("div", "tl__menu-head")
      h.append(...[head].flat())
      row.append(h)
    }
    row.append(items)
    return row
  }

  // A choice: pointing at it (or focusing it, but not by touch, which can't point) says what it does; clicking or
  // tapping picks it, which is when it's previewed
  menuOption(menu, b, look, pick) {
    // (a menu closing, inert as it fades: none of it)
    b.addEventListener("pointerenter", e => { if (e.pointerType === "mouse" && !menu.inert) look() })
    b.addEventListener("pointerleave", e => { if (e.pointerType === "mouse" && b.isConnected && !menu.inert) menu.restore() })
    b.addEventListener("focus", () => { if (menu.pointer !== "touch" && !menu.inert) look() })
    b.addEventListener("blur", () => { if (menu.pointer !== "touch" && b.isConnected && !menu.inert) menu.restore() })
    b.addEventListener("click", () => pick())
  }

  // What's chosen in the trail, at this step (any after it go): a clickable pill when `clear` is given, else fixed.
  menuChip(menu, step, label, from, clear, content = null) {
    const was = from?.getBoundingClientRect()
    ;[...menu.trail.children].slice(step).forEach(c => c.remove())
    const chip = el(clear ? "button" : "span", `tl__menu-chip${clear ? "" : " tl__menu-chip--fixed"}`)
    const labelEl = el("span", "tl__menu-chip-label")
    if (content) labelEl.append(...content)
    else labelEl.textContent = label
    chip.append(labelEl)
    if (clear) {
      chip.type = "button"
      chip.setAttribute("aria-haspopup", "menu")
      chip.title = `Change ${label}`
      chip.setAttribute("aria-label", `Change ${label}`)
      chip.addEventListener("click", () => { sound("whisper", s => s.tick(0)); clear() })
    }
    menu.trail.append(chip)
    if (was && !still()) {
      const now = chip.getBoundingClientRect()
      chip.animate([{ transform: `translate(${was.left - now.left}px, ${was.top - now.top}px)` }, { transform: "none" }],
        { duration: 280, easing: "cubic-bezier(.2, .7, .3, 1)" })
    }
    return chip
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
  // nodes: the new choices, or a function making them as they go in. Made then, a node taken from the choices on
  // show now (the play/wait switch) stays where it is, and keeps its focus, until the swap.
  menuStage(menu, nodes) {
    const stage = menu.stage, token = (menu.stageToken ?? 0) + 1
    menu.stageToken = token
    const keys = menu.pointer === "key" && menu.contains(document.activeElement)
    const show = () => {
      if (menu.stageToken !== token) return
      stage.classList.remove("tl__menu-stage--out")
      const had = document.activeElement, made = typeof nodes === "function" ? nodes() : nodes
      stage.replaceChildren(...made)
      if (had !== document.activeElement && had?.isConnected && menu.contains(had)) had.focus({ preventScroll: true })
      stage.classList.remove("tl__menu-stage--in")
      void stage.offsetWidth // restart its fade in
      stage.classList.add("tl__menu-stage--in")
      if (keys) (stage.querySelector(".tl__menu-item:not([aria-pressed='true'])") ?? stage.querySelector(".tl__menu-item") ?? menu.confirm)?.focus({ preventScroll: true })
    }
    if (!stage.childElementCount || still()) return show()
    stage.classList.add("tl__menu-stage--out")
    setTimeout(show, 120)
  }

  // A chosen animation's (or new thing's) arguments, all at once: a row of their names (manim's own), each with its
  // value beside it, changed right there: drag a number sideways, or click it and type (editor/args scrubValue).
  //   names; get(name) → the code written, or null; set(name, code); base(name) → what's shown (and scrubbed from)
  //   when nothing's written; fallback(name) → manim's default; note(name) → a word on it, in its tooltip
  // where(name): the stretch of code a value is (or, unwritten, what it would go in), lit up and glided to while it's
  // pointed at, scrubbed or typed in
  buildArgChip(menu, { key, name, className = "", get, set, base, fallback = () => null, note = () => null, settle = () => {}, where = () => null, clearable = () => name === "run_time" }, state) {
    const chip = el("span", className ? `tl__arg ${className}` : "tl__arg")
    const tag = el("span", "tl__arg-name", labelOf(name))
    // Dragging the name scrubs the value (its first number), as dragging the number does
    tag.addEventListener("pointerdown", e => {
      const n = chip.querySelector(".tl__arg-num")
      if (!n || e.button || e.pointerType === "touch") return // (a finger there moves the timeline along: armRowScroll)
      n._startScrub?.(e, tag)
    })
    chip.append(tag)
    const label = () => {
      const code = get(), def = fallback()
      // A key on a focused number (↑/↓, Enter after typing) rebuilds it: focus goes back to the same number, so the
      // next key carries on from where it was
      const old = chip.querySelector(".tl__arg-val")
      const focused = old ? [...old.querySelectorAll(".tl__arg-num, .tl__arg-input, .tl__arg-code[tabindex]")].indexOf(document.activeElement) : -1
      old?.remove()
      // Written, a clearable argument has an x that takes it out again: back to what it is unwritten
      chip.querySelector(".tl__arg-x")?.remove()
      const put = (c, live) => {
        set(c, live)
        if (this.rec?.on) this.rec.note("arg-set", { name, code: c, now: get(), live, menu: menu === this.editMenu ? "edit" : "make", retiming: this.retiming ? { section: this.retiming.section, dragging: !!this.retiming.dragging } : null })
        state.held = live ? key : null
        if (!live) label()
        state.show()
      }
      chip.append(scrubValue(name, code, code ?? base() ?? def, {
        // A value typed (or stepped by a key) is done with: its field goes, so the light follows the pointer again
        set: put,
        done: () => { // a drag let go (or typing given up)
          if (this.rec?.on) this.rec.note("arg-done", { name, dragging: !!this.retiming?.dragging })
          settle(name); label(); state.held = null; state.show()
        },
      }))
      if (clearable() && code != null) {
        const x = el("button", "tl__arg-x tl__menu-chip-x")
        x.type = "button"
        x.title = x.ariaLabel = `Take ${name} out of the code`
        x.addEventListener("pointerdown", e => e.stopPropagation()) // (not a press on its chip: nothing's held)
        x.addEventListener("click", e => {
          e.stopPropagation()
          sound("whisper", s => s.tick(0))
          const back = document.activeElement === x
          put(null, false)
          this.markTimed()
          if (back) chip.querySelector(".tl__arg-num, .tl__arg-code[tabindex]")?.focus()
        })
        chip.append(x)
      }
      if (focused >= 0) chip.querySelectorAll(".tl__arg-num, .tl__arg-code[tabindex]")[focused]?.focus()
      chip.title = [note(), code == null ? `${name}: manim's default${def ? ` (${def})` : ""}` : name === "position" ? (/\.shift/.test(note() ?? "") ? `its middle at ${code}` : `.move_to(${code})`) : `${name}=${code}`,
        "Drag the number sideways to change it, click it to type, or use ↑/↓ (with Shift, ten steps at a time)."].filter(Boolean).join("\n")
    }
    chip.addEventListener("pointerenter", () => { state.pointed = key; state.show() })
    chip.addEventListener("pointerleave", () => { if (state.pointed === key) state.pointed = null; state.show() })
    chip.addEventListener("pointerdown", () => { state.held = key; state.show() })
    chip.addEventListener("focusin", () => { state.held = key; state.show() })
    chip.addEventListener("focusout", e => { if (!chip.contains(e.relatedTarget) && state.held === key) { state.held = null; state.show() } })
    state.chips.set(key, chip)
    state.labels.set(key, label)
    label()
    return chip
  }

  argPanel(menu, { names, get, set, base, fallback = () => null, note = () => null, settle = () => {}, where = () => null, clearable = name => name === "run_time" }) {
    if (!names.length) return []
    const row = el("div", "tl__menu-items tl__args")
    const state = { chips: new Map(), labels: new Map(), pointed: null, held: null, show: null }
    state.show = () => this.editor?.showRange(state.held ?? state.pointed ? where(state.held ?? state.pointed) : null)
    menu.unshowArgs = () => { state.pointed = state.held = null; this.editor?.showRange(null) }
    for (const name of names) {
      row.append(this.buildArgChip(menu, {
        key: name,
        name,
        get: () => get(name),
        set: (c, live) => set(name, c, live),
        base: () => base(name),
        fallback: () => fallback(name),
        note: () => note(name),
        settle: n => settle(n),
        where: () => where(name),
        clearable: () => clearable(name),
      }, state))
    }
    menu.refreshArgs = () => { for (const [k, labelFn] of state.labels) if (k !== state.held) labelFn() }
    return [row]
  }

  // The row the inspector's about is scrolled into sight, with the room under it when that's where it comes out (now,
  // and once the room's there)
  keepLaneInView(name) {
    if (this.picking) return // the provisional row throws off the row/laneData indexing this uses
    if (this.retiming || document.documentElement.classList.contains("scrubbing-value")) {
      clearTimeout(this.laneFollowTimer)
      this.laneTween = null
      return
    }
    const fit = () => {
      const k = this.laneData?.findIndex(l => l.name === name) ?? -1
      const row = this.lanesTarget.children[k], body = this.tlBodyTarget
      if (!row) return
      const r = row.getBoundingClientRect(), b = body.getBoundingClientRect()
      const under = this.band.anchor?.at === "under" ? (this.band.el?.offsetHeight ?? 26) + 4 : 0
      if (r.bottom + under > b.bottom - 14) body.scrollTop += r.bottom + under - b.bottom + 18 // (clear of the fade at the bottom)
      else if (r.top < b.top) body.scrollTop -= b.top - r.top + 4
      if (this.tlGlide) this.tlGlide.top = body.scrollTop
    }
    fit()
    clearTimeout(this.laneViewTimer)
    this.laneViewTimer = setTimeout(fit, 340)
  }

  // Scrolls [startFrame, endFrame] to the horizontal center of the visible tracks area (clamped to scroll bounds)
  centerSpanInView(startFrame, endFrame) {
    const body = this.tlBodyTarget
    if (!this.store || !body.clientWidth) return body.scrollLeft
    const view = this.viewWidth, max = Math.max(0, body.scrollWidth - body.clientWidth)
    const left = body.scrollLeft, x0 = this.px(startFrame), x1 = this.px(endFrame)
    const pad = Math.min(28, view * 0.08)
    let to = x1 - x0 <= view ? (x0 + x1) / 2 - view / 2 : x0 - pad
    to = Math.max(0, Math.min(max, to))
    if (Math.abs(to - left) >= 1) {
      this.pageSlide = null
      this.glideTimeline(to, body.scrollTop)
    }
    return to
  }

  // Aligns the visible inspector properties horizontally centered beneath targetEl (clamped inside the timeline frame)
  centerBandUnder(targetEl, menu, shiftX = 0) {
    if (!targetEl || !menu || !this.band.holds(menu)) return
    let minLeft = Infinity, maxRight = -Infinity
    for (const child of menu.children) {
      if (child.hidden) continue
      const r = child.getBoundingClientRect()
      if (r.width > 0) {
        if (r.left < minLeft) minLeft = r.left
        if (r.right > maxRight) maxRight = r.right
      }
    }
    if (!Number.isFinite(minLeft)) return
    const tr = targetEl.getBoundingClientRect()
    const targetW = targetEl.offsetWidth || tr.width
    const targetCenter = tr.left + targetW / 2 + shiftX
    const contentCenter = (minLeft + maxRight) / 2
    const contentW = maxRight - minLeft
    const fl = this.tlFrameTarget.getBoundingClientRect()
    const lo = fl.left + 12, hi = fl.right - 12
    let delta = targetCenter - contentCenter
    if (contentW <= hi - lo) delta = Math.max(lo - minLeft, Math.min(hi - maxRight, delta))
    else delta = lo - minLeft
    this.band.align((this.band.now?.shift ?? 0) + delta)
  }

  // A menu into the inspector, at an anchor (InspectorBand). About a row itself (at: "over"), it starts with what that
  // is: its type and its name, each a button to change it (leadInspector). Element inspectors (under/top) show only their
  // own properties. close: what Escape does.
  dockMenu(menu, close, anchor, { enter, pos = null, onMount = null } = {}) {
    this.pendingRestore = null // (a manual selection supersedes any pending undo-restore)
    this.editNewPlay = null
    this.drawGhost(null, true)
    if (this.picking && this.picking.menu !== menu) this.dropPicking() // (the category selector goes with what it was for)
    menu.close = close
    // What opened it (a clip, a row's name, a + in the ruler): Esc goes back there, so the keyboard keeps its place
    const opener = document.activeElement !== document.body && !this.element.querySelector(".cm-editor")?.contains(document.activeElement) ? document.activeElement : null
    menu.backTo = opener // (undockMenu: however it closes, with the keyboard in it, focus goes back there)
    // (opened by a press that focused nothing, a clip's, or on a clip drawn again since: its row's label; a play's, its
    // length's handle)
    const home = () => [menu.opener, opener, this.labelOf(menu.lead?.name ?? anchor.name), this.playEls?.find(p => p.line === menu.playLine)?.el.querySelector(".tl__playblock-handle")]
      .find(x => x?.isConnected && !x.closest(".tl__menu"))
    menu.addEventListener("keydown", e => {
      menu.pointer = "key"
      // (←/→ walk them all, values too, in the order they sit; ↑/↓ on a value change it, so there they don't walk)
      const items = [...menu.querySelectorAll(".tl__ins-type, .tl__ins-name, .tl__drawer-btn, .tl__menu-item, button.tl__menu-chip, .tl__menu-chip-x, .tl__arg-num, .tl__arg-code[tabindex], .tl__menu-delete, .tl__menu-ungroup, .tl__menu-confirm:not([hidden])")]
        .filter(x => x.offsetParent)
      const i = items.indexOf(document.activeElement)
      const step = { ArrowDown: 1, ArrowUp: -1, ArrowRight: 1, ArrowLeft: -1 }[e.key]
      if (e.key === "Tab") {
        // Past either end of it: back to what it's about. It's last on the page, so left to the browser, Tab would go
        // on out of it, not to the next thing in the timeline it's drawn in.
        const stops = [...menu.querySelectorAll("button, input, [tabindex]")].filter(x => x.tabIndex >= 0 && x.offsetParent && !x.disabled)
        const at = document.activeElement, end = e.shiftKey ? at === menu || at === stops[0] : at === stops.at(-1)
        const to = end && home()
        if (to) { e.preventDefault(); to.focus({ preventScroll: true }) }
      } else if (e.key === "Escape") {
        e.preventDefault()
        if (this.menuDrawer?.menu === menu || this.drawerOpenTimer != null) {
          const btn = this.menuDrawer?.btn ?? this.drawerOpenBtn
          sound("whisper", s => s.press(), { key: "dismiss", gap: 200 })
          this.closeMenuDrawer()
          btn?.focus({ preventScroll: true })
          return
        }
        sound("whisper", s => s.press(), { key: "dismiss", gap: 200 })
        close()
        // (unless the close put focus somewhere itself; the bar, fading, may still hold it)
        const now = document.activeElement, back = home()
        if (back && (!now || now === document.body || menu.contains(now))) back.focus({ preventScroll: true })
      } else if (e.key === "Enter" && menu.commit && !e.target.closest("button")) { e.preventDefault(); menu.commit() }
      else if (step && !e.defaultPrevented) { e.preventDefault(); items[i < 0 ? 0 : Math.min(items.length - 1, Math.max(0, i + step))]?.focus({ preventScroll: true }) } // (brought into view below)
    })
    // A drag or a wheel on it is on the timeline it's part of. (More in it than fits: an up-and-down wheel goes along it,
    // as on the category selector.)
    this.armRowScroll(menu, () => !menu.inert, { rows: true, wheelRows: () => menu.offsetWidth <= innerWidth })
    // The keyboard gone to something in it that's out of view: brought in
    menu.addEventListener("focusin", e => { if (e.target !== menu && e.target.matches(":focus-visible")) this.showInBand(e.target) })
    const lane = anchor.name && this.laneData?.find(l => l.name === anchor.name)
    if (anchor.at === "over" && anchor.name && !lane?.unnamed) this.leadInspector(menu, anchor.name)
    menu.append(menu.heading) // (last, as it's seen: Tab goes through it in that order)
    this.band.show(menu, anchor, {
      enter,
      pos,
      onOpen: () => {
        const active = document.activeElement
        if (!active || active === document.body || (!this.element.querySelector(".cm-editor")?.contains(active) && !active.matches("input, textarea"))) {
          menu.focus({ preventScroll: true })
        }
        onMount?.()
        this.seeBand()
      },
    })
  }

  // The inspector, and the category selector if it's open, where the timeline's got to. Each frame, and again by whatever
  // scrolls it in a frame of its own (a glide, a coasting finger): that can come after the tick, and they'd be a frame behind.
  placeBand() {
    this.carryBand()
    this.band.place()
    if (this.menuDrawer || this.closingDrawers?.size) this.placeMenuDrawer()
    if (this.picking) this.placePicking()
  }

  // The timeline's gone sideways since the last frame, and what's in the inspector with it, as the category selector goes.
  // Not where the timeline goes for what the inspector's doing: to what it's opened on (settling: till it's got there), or keeping the playhead in view as
  // that plays round and round or is previewed, or as a length is dragged or the zoom changed. What's being
  // changed would slide out from under the pointer. Your own scroll (scrolledByYou: timelineScrolled) always counts.
  carryBand() {
    const at = this.tlBodyTarget.scrollLeft, yours = this.scrolledByYou ?? 0, rest = at - (this.bandScroll ?? at) - yours
    const { now } = this.band, moving = this.glide || this.tlGlide || this.viewSpring || this.pageSlide
    if (now && now.wide !== innerWidth) { // just opened; or the window's changed, and all it moves is its own till that's over
      now.settling = true
      now.resized = now.wide && performance.now() + RESIZE_MS
      now.wide = innerWidth
      if (now.resized) this.band.rewind()
    }
    const its = now?.settling || (this.tlGlide ? !this.tlGlide.carries : this.previewing || this.retiming || this.playing && this.loop || this.bandPps !== this.pps)
    const resized = now?.resized
    if (now && !moving && !(resized > performance.now())) now.settling = now.resized = false
    this.bandScroll = at
    this.bandPps = this.pps
    this.scrolledByYou = 0
    if (!resized) this.band.carry(-(yours + (its ? 0 : rest)))
  }

  // Something in the inspector brought into view, by scrolling the timeline (and the row it's on, if that's out of view)
  showInBand(node) {
    if (!node || this.picking || !this.band.el?.contains(node)) return
    // (in among the rows, the browser may have scrolled them to it already as it was focused: counted first, as yours)
    if (this.band.el.inside && this.bandScroll != null) { this.scrolledByYou = this.tlBodyTarget.scrollLeft - this.bandScroll; this.placeBand() }
    this.seeBand()
    // (from where it'll be, not where it is: what's in it may still be sliding in)
    const { menu, shift } = this.band.now, r = node.getBoundingClientRect(), width = r.width
    const viewW = this.band.el.inside ? innerWidth : this.tlFrameTarget.getBoundingClientRect().width
    const left = r.left - menu.getBoundingClientRect().left + shift, right = left + width
    const by = left < PICK_EDGE || width > viewW - 2 * PICK_EDGE ? left - PICK_EDGE : Math.max(0, right - (viewW - PICK_EDGE))
    if (Math.abs(by) < 1) return
    const body = this.tlBodyTarget
    this.sizeTrack()
    // (the view's yours then, as when you scroll it: not pulled back to the playhead)
    if (this.playing && this.loop) { this.loopViewHeld = true; this.loopViewFor = this.loop.join() }
    else if (!this.playing) this.headHeld = this.frame
    this.glideTimeline(body.scrollLeft + by, body.scrollTop, null, { carries: true })
  }

  // The row the inspector's on (and the inspector under it) brought into view, up or down, if it's past an edge: over the
  // edge, the inspector would cover the very thing it's about. Worked out each frame, as rows are still making room.
  // Sideways is left alone, or to a glide already going there (glideTimeline), which this only gives its height.
  seeBand() {
    const menu = this.band.now?.menu, body = this.tlBodyTarget
    const past = () => { // how far to scroll
      const { anchor, el: band } = this.band.now, r = anchor.name && this.bandRect(anchor)
      if (!r?.row) return 0
      const room = anchor.at === "under" ? 4 + band.offsetHeight : 0
      return Math.min(r.row.top - r.view.top, Math.max(0, r.row.bottom + room - r.view.bottom))
    }
    const ms = still() ? 0 : 340, t0 = performance.now(), from = body.scrollTop
    const step = () => {
      if (this.band.now?.menu !== menu || !this.element.isConnected) return
      const by = past(), t = ms ? Math.min(1, (performance.now() - t0) / ms) : 1
      if (Math.abs(by) >= 1) {
        const to = body.scrollTop + by, e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2
        this.laneTween = null
        if (this.tlGlide) this.tlGlide.top = to
        else { body.scrollTop = t < 1 ? from + (to - from) * e : to; this.placeBand() }
      }
      if (t < 1) requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }

  // A press that lets go of what's open: not on the inspector (or the category selector on it), nor on what's given
  // (besides), whose presses go on from it. Nor on a + between the labels: its click closes this and opens its own, and the
  // rows moving under the press would take the + from under the pointer. The category selector up, its own way out has it (armPickingOutside).
  pressedAway(ev, besides, close) {
    if (this.drawerOpenTimer != null && !ev.target.closest?.(".tl__inspector, .tl__drawer-portal")) {
      this.cancelPendingMenuDrawer()
      return
    }
    if (this.picking || this.menuDrawer || ev.target.closest?.(`.tl__inspector, .tl__catsel, .tl__drawer-portal, .tl__gap, .tl__fold, ${besides}`)) return
    const cur = this.band.now?.menu ?? this.band.queued?.menu
    this.unlessScrolling(ev, () => { if ((this.band.now?.menu ?? this.band.queued?.menu) === cur) close() })
  }

  // Where the inspector's row is now, and the part of the page its rows show in (InspectorBand's rect). Null: that row
  // isn't there (taken out, or a run that failed before it).
  bandRect(anchor) {
    const f = this.tlFrameTarget.getBoundingClientRect(), b = this.tlBodyTarget.getBoundingClientRect()
    const row = anchor.name ? this.labelOf(anchor.name)?.getBoundingClientRect() : null
    if (anchor.name && !row) return null
    const at = anchor.name ? this.labelOf(anchor.name) : null // (within: its place among the rows, whatever's scrolled)
    const within = at && { top: at.offsetTop, bottom: at.offsetTop + at.offsetHeight }
    return { row, within, view: { top: b.top, bottom: b.bottom - 10 }, bar: f.top + 42, left: f.left, scrolled: this.tlBodyTarget.scrollLeft } // (10: the scrollbar's strip)
  }

  // The room made for it: under its row (both halves of it: its lane and its label), or above them all; over a row, none
  // (it's a row's height). Again each frame, as the rows are drawn afresh.
  // The rows it moves ease there (tl__row--room), and only as it opens, closes or changes height: a row's height and
  // margins are otherwise the fold's, set outright each frame (foldLanes). The +s between the labels are out of the way
  // till they've stopped, then placed again.
  bandSlot(anchor, height) {
    const frame = this.tlFrameTarget, was = this.bandAt
    const moved = (anchor?.at ?? null) !== (was?.at ?? null) || (anchor?.name ?? null) !== (was?.name ?? null) || !!anchor && height !== was.height
    this.bandAt = anchor ? { at: anchor.at, name: anchor.name, height } : null
    if (anchor && height !== this.bandHeight) frame.style.setProperty("--ins-h", `${this.bandHeight = height}px`)
    frame.classList.toggle("tl__frame--top", anchor?.at === "top")
    const rows = [...this.lanesTarget.children].filter(l => !l.classList.contains("tl__lane--newrow"))
    this.nameEls?.forEach((n, i) => {
      const under = anchor?.at === "under" && n.el.dataset.editorNameParam === anchor.name
      for (const x of [n.el, rows[i]]) {
        if (moved && !still() && (under || x?.matches(".tl__row--under"))) x?.classList.add("tl__row--room")
        x?.classList.toggle("tl__row--under", under)
      }
    })
    if (!moved) return
    this.laneNamesTarget.classList.add("tl__names--moving")
    const settle = () => {
      if (!this.element.isConnected) return
      // (folded away till now, its row takes the room only once the fold's done with it: foldLanes)
      if (!still() && frame.querySelector(".tl__row--room:is(.tl__lane--fold, .tl__name--fold).tl__row--under")) return this.after("bandRoom", ROOM_MS, settle)
      for (const x of frame.querySelectorAll(".tl__row--room")) x.classList.remove("tl__row--room")
      this.laneNamesTarget.classList.remove("tl__names--moving")
      this.placePluses()
    }
    this.after("bandRoom", still() ? 0 : ROOM_MS, settle)
  }

  // The row it's on gone from the code (its line deleted, its name changed there), so nothing's left for it to be about:
  // it closes, rather than sit over whichever row came up into its place. Not while a bake that has the row is on its
  // way (just made, or renamed), nor for a thing that never had one.
  closeRowless() {
    const { now } = this.band, name = !now?.waiting && now?.anchor.name
    if (!name) return
    if (this.labelOf(name)) return void (now.menu.hadRow = true)
    if (!now.menu.hadRow || this.timelineDirty || this.renaming || this.picking || !this.bakeIsCurrent()) return
    this.clearPick()
    this.closeEditMenu()
    this.closeMakeMenu()
    this.closeAddMenu()
  }

  // A row's label, by its name
  labelOf(name) {
    return this.nameEls?.find(n => n.el.dataset.editorNameParam === name && n.el.isConnected)?.el ?? null
  }

  // What the inspector's row holds, at its start: its type (its icon and name, always shown)
  // and its name. The type pressed, the category selector comes in to change it (openTypeChooser); the name, it's a
  // field to type a new one in (startRename).
  leadInspector(menu, name) {
    const lead = el("div", "tl__ins-lead"), type = el("button", "tl__ins-type"), button = el("button", "tl__ins-name", name)
    type.type = button.type = "button"
    type.setAttribute("aria-haspopup", "menu")
    type.addEventListener("click", () => this.openTypeChooser(menu))
    button.addEventListener("click", () => {
      const voice = this.voice(this.labelOf(menu.lead.name))
      sound("whisper", s => s.tick(voice.step + 2, voice.pan)) // (a pluck a little higher than the row's own)
      this.startRename(menu)
    })
    lead.append(type, button)
    menu.lead = { el: lead, type, button, name, fn: undefined }
    menu.prepend(lead)
    this.refreshLead(menu)
  }

  // What it says kept true: a new name, a new type (from here, or from the code)
  refreshLead(menu) {
    const lead = menu.lead
    if (!lead) return
    const line = Number(this.labelOf(lead.name)?.dataset.editorLineParam) || this.laneData?.find(l => l.name === lead.name)?.line
    // (its row not drawn yet, just made or renamed: what it was known to be stands till it is)
    const fn = !line && lead.fn !== undefined ? lead.fn : this.madeOf({ name: lead.name, line: line || menu.madeLine })?.fn ?? null
    lead.line = line || lead.line || menu.madeLine
    lead.button.textContent = lead.name
    lead.button.title = `Rename ${lead.name} everywhere in the code`
    lead.button.setAttribute("aria-label", `${lead.name}: rename it`)
    if (fn === lead.fn) return
    lead.fn = fn
    const info = typeInfo(fn), label = info?.label ?? fn ?? "not made here"
    const word = el("span", "tl__ins-typename")
    word.append(el("span", "", label))
    lead.type.replaceChildren(iconEl(fn), word)
    lead.type.classList.toggle("tl__ins-type--fixed", !info)
    lead.type.setAttribute("aria-disabled", String(!info))
    lead.type.setAttribute("aria-label", info ? `${label}: change what it is` : `${label}: changed only in the code`)
    lead.type.title = info ? `A ${label}. Change what it is` : fn ? `Made with ${fn}(): change that in the code` : "It isn't made on a line of its own: change it in the code"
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
    if (b.left < this.viewLeft || b.left + shown > view.left + body.clientWidth) {
      const left = body.scrollLeft + (b.left - this.viewLeft) - 80
      if (!this.playing) this.headHeld = this.frame // (the app's own move, kept: glideTimeline)
      this.glideTimeline(Math.max(0, left), body.scrollTop)
    }
  }

  drawMark() {
    this.waitsTarget.querySelectorAll(".tl__band").forEach(b => b.remove())
    this.playsTarget.querySelectorAll(".tl__playblock--new").forEach(b => b.remove())
    this.lanesTarget.querySelectorAll(".tl__no--gap").forEach(b => b.remove())
    for (const c of this.clipEls ?? []) c.el.classList.remove("clip--in-play", "clip--later")
    for (const w of this.waitEls ?? []) w.el.classList.remove("tl__wait--later")
    for (const n of this.blockedEls ?? []) n.el.classList.remove("tl__no--later")
    for (const d of this.redrawEls ?? []) d.el.classList.remove("tl__redraw--later", "tl__redraw--through")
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
      const at = spot.after.at, dur = spot.after.duration ?? 1, len = Math.max(1, Math.round(dur * this.store.fps)), shift = `${this.px(len)}px`
      band(at, at + len, "new", true)
      const label = spot.after.runTime ? `play ${seconds(dur)}` : "new play"
      const slot = el("div", "tl__playblock tl__playblock--new", label)
      slot.style.left = `${this.px(at)}px`
      slot.style.width = `${this.px(len)}px`
      slot.setAttribute("aria-hidden", "true")
      this.playsTarget.append(slot)
      this.lanesTarget.style.setProperty("--later", shift)
      this.waitsTarget.style.setProperty("--later", shift)
      for (const c of this.clipEls) if (c.start >= at) c.el.classList.add("clip--later")
      for (const w of this.waitEls) if (w.start >= at) w.el.classList.add("tl__wait--later")
      for (const n of this.blockedEls ?? []) if (n.start >= at) n.el.classList.add("tl__no--later")
      for (let r = 0; r < (this.laneData?.length ?? 0); r++) {
        const lane = this.laneData[r], row = this.lanesTarget.children[r]
        if (!lane || lane.unnamed || !row || this.gapSpot(r, lane)) continue
        const b = el("div", "tl__no tl__no--gap")
        b.style.left = `${at ? this.px(at) - 1 : 0}px`
        b.style.width = `${this.px(len) + (at ? 1 : 0)}px`
        row.append(b)
      }
      // always_redraw lines with their row's clips: moved on after the gap, or stretched over it when they run through
      // (it hangs off the end of its row's first clip: moved when that clip is)
      for (const d of this.redrawEls ?? []) {
        const own = this.clipEls.filter(c => c.lane === d.lane)
        const first = own.reduce((a, c) => (!a || c.end < a.end ? c : a), null)
        const to = parseFloat(d.el.style.left) + parseFloat(d.el.style.width)
        if (first?.start >= at) d.el.classList.add("tl__redraw--later")
        else if (to > this.px(at) + 0.5) { d.el.style.setProperty("--w", d.el.style.width); d.el.classList.add("tl__redraw--through") }
      }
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

  // instant: something else is opening, which may take its place (InspectorBand.hide)
  undockMenu(menu, instant = false) {
    if (this.picking?.menu === menu) this.dropPicking()
    if (this.menuDrawer?.menu === menu || this.drawerOpenTimer != null || [...(this.closingDrawers ?? [])].some(d => d.menu === menu)) this.closeMenuDrawer(true)
    this.endPreview()
    this.focusOn(null)
    const had = menu.contains(document.activeElement)
    menu.inert = true
    // A name still being typed is done with, as when you click away (not left to the field's blur: a browser may fire
    // none for a field taken off the page, and the timeline waits for the rename to end)
    if (this.renaming && menu.contains(this.renaming.input)) this.renaming.finish(true)
    // Closed with focus in it (Done, space letting go of a loop, Esc): back to what opened it, not lost on the page.
    // (Not when another takes its place: that one takes focus. Nor if the close put focus somewhere itself.)
    // (its row's label, drawn again since: the one there now)
    const back = [menu.opener, menu.backTo, menu.byName && this.labelOf(menu.lead?.name)].find(x => x?.isConnected && !x.closest(".tl__menu"))
    if (this.endingLoop) {
      if (had && document.activeElement && menu.contains(document.activeElement)) document.activeElement.blur()
    } else if (had && !instant && back && (document.activeElement === document.body || menu.contains(document.activeElement))) {
      back.focus({ preventScroll: true })
    }
    this.band.hide(menu, instant)
  }

  // Shows a planned edit in the code and, once the pointer rests on it, runs the scene with it
  previewChange(plan, moment) {
    if (!this.editor || !plan) return this.endPreview()
    clearTimeout(this.unloopTimer) // another option: the loop goes on
    const key = `${plan.from}|${plan.to ?? plan.from}|${plan.insert}`
    if (this.previewKey === key) return
    this.previewKey = key
    this.previewPlan = plan
    this.editor.showPreview(plan)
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

  // A new empty self.play() just inserted from a ruler +: opens its play inspector once the bake lands
  openNewPlay() {
    const want = this.editNewPlay
    if (!want?.line || !this.store?.done || this.store.preview || this.store.code !== want.code || this.editor?.code !== want.code) return
    this.editNewPlay = null
    if (this.band.now?.anchor.at === "top" && want.insertAt != null && this.band.now.pos != null) {
      const s = this.store.sections.find(x => x.line === want.line)
      if (s && want.insertAt <= this.band.now.pos) this.band.now.pos += s.end - s.start
    }
    this.openPlayMenu(want.line, { again: true })
    const idx = this.store.sections.findIndex(x => x.line === want.line)
    if (idx >= 0) {
      const s = this.store.sections[idx]
      this.animateNewPlayColumn(s.start, s.end, idx)
    }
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
    this.setPlayMode("timeline")
    this.loopRange = [s.start, s.end]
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
      if (this.previewKey != null || this.loopRange !== loop || (this.editMenu && !this.picked)) return // another preview, someone else's loop, or editing a clip
      this.loopRange = null
      this.setPlaying(false)
      this.showSpotMoment()
    }, rerun ? 500 : 0)
    // What the preview drew in the timeline, not written after all: its clip fades out now, not when the run of the
    // code without it lands (a second or so later). (Taken, rerun is false: the clip stays, as what was written.)
    if (ran && rerun) this.fadeOut([...this.lanesTarget.querySelectorAll(".clip--pending")])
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
      editor.change({ from: plan.from, to: plan.to, insert: code }, { isolate: true })
      ;({ from, line } = plan)
      text = code
    } else if (spot.mode === "join" && code) {
      const afterIdx = editor.animationsAt(spot.join.line)?.anims.length ?? 0
      const turn = this.sectionTurn(spot.section, spot.join.line)
      const r = editor.joinPlay(spot.join.line, code, {
        isolate: true,
        historySel: { before: { kind: "none" }, after: { kind: "clip", lane: spot.name, line: spot.join.line, index: afterIdx, turn } },
      })
      if (!r) return
      ;({ from } = r)
      text = code
      line = spot.join.line
    } else {
      const play = spot.after?.runTime ? `self.play(${code}, run_time=${spot.after.runTime})` : `self.play(${code})`
      text = statement ?? code
      line = editor.insertStatement(statement ?? play, spot.after.line, spot.after.where ?? "after", {
        isolate: true,
        historySel: plan => ({ before: { kind: "none" }, after: statement ? { kind: "none" } : { kind: "clip", lane: spot.name, line: plan.line, index: 0, turn: 0 } }),
      })
      if (!line) return
      const l = editor.view.state.doc.line(line)
      from = l.from + l.text.indexOf(text)
    }
    this.newClip = { lane: spot.name, line }
    if (this.editNewClip) this.editNewClip = { lane: spot.name, line } // its own copy: newClip goes once it's drawn
    this.after("newClip", NEW_CLIP_MS, () => { this.newClip = this.editNewClip = null })
    this.closeAddMenu()
    this.clearPick()
    this.drawGhost(null, true)
    this.unpeek(false)
    const k = select ? text.indexOf(select) : -1
    const atLine = editor.view.state.doc.lineAt(from).number
    if (k >= 0) {
      editor.placeCursor(atLine)
      editor.select(from + k, from + k + select.length)
      if (!this.stacked) editor.view.focus() // a phone's keyboard would cover the timeline just added to
    } else this.showPickedLine(atLine)
    this.adoptPreview() // (what was previewed is what's written: its bake is the scene's)
  }

  // ---------------------------------------------------------------------------
  // Row labels: the column grows to fit the longest name (fitNames) and never shrinks to hide one; clicking a label
  // selects the row and opens the inspector on it (nameClick), where its name is a button that turns into a field (startRename).
  // ---------------------------------------------------------------------------

  // Sizes the row-label column to fit every row's full name (at least the base width for the corner's zoom and fold)
  fitNames() {
    if (!this.hasTlFrameTarget || !this.hasLaneNamesTarget) return
    const base = this.stacked ? 96 : 120
    const col = getComputedStyle(this.laneNamesTarget), px = s => parseFloat(s) || 0
    const pad = px(col.paddingLeft) - 6 + px(col.paddingRight) + 2
    let need = base
    for (const n of this.nameEls ?? []) {
      const text = n.el.querySelector(".tl__name-text")?.textContent ?? ""
      const icon = n.el.querySelector(".tl__type-icon") ? 17 : 0 // (12px icon + 5px gap)
      const w = textWidth(text, getComputedStyle(n.el).font) + icon + 13 + pad // (13: a label's own padding; 6 of it out past the column's)
      if (w > need) need = w
    }
    const width = Math.ceil(need), changed = width !== this.namesWidth
    this.namesWidth = width
    if (width > base) this.tlFrameTarget.style.setProperty("--names", `${width}px`)
    else this.tlFrameTarget.style.removeProperty("--names")
    if (changed) this.placePluses()
  }

  nameHover({ currentTarget }) {
    if (currentTarget.classList.contains("tl__name--fold-strip")) return // (a band: no one name)
    for (const g of this.gapsAround(currentTarget)) g?.classList.add("tl__gap--near")
  }

  nameUnhover({ currentTarget }) {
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

  // A row's label pressed: the inspector slides in over the row, with what it's made with (and where it starts) after its
  // type and its name
  nameClick(e) {
    const { line, name } = e.params, voice = this.voice(e.currentTarget), label = e.currentTarget
    if (label.classList.contains("tl__name--unnamed")) {
      const first = this.clipEls?.filter(c => c.lane === name && c.line === line).sort((x, y) => x.start - y.start)[0]
        ?? this.clipEls?.filter(c => c.lane === name && !c.add).sort((x, y) => x.start - y.start)[0]
      this.pickLine({ params: { line } })
      if (first) this.pickSound(first.el, () => this.openEditMenu(first))
      if (this.editMenu) this.editMenu.opener = label
      return
    }
    if (this.pickedLane === name) return this.makeMenu.focus({ preventScroll: true })
    this.pickLine({ params: { line } })
    this.openMakeMenu(name, line)
    this.makeMenu.opener = label // (picking the row put the cursor in the code: Esc comes back here, not there)
    sound("whisper", s => s.tick(voice.step, voice.pan), { key: "pick", gap: 150 })
    this.dirty = true
  }

  // The row picked by its name (not a clip on it, nor an add): its name, while its bar's open (including while its type
  // chooser is up on it)
  get pickedLane() {
    const m = this.makeMenu
    return m?.byName && (!m.inert || this.picking?.menu === m) ? m.laneOf?.() ?? null : null
  }

  // A play picked (its bar open): a band behind its whole column, each turn of it, easing in and out (app.css
  // .tl__colpick); kept where it was as it fades
  drawColumnPick() {
    const line = this.makeMenu?.playLine
    const secs = line && this.store ? this.store.sections.filter(s => s.line === line) : []
    const pool = this.colPicks ??= []
    secs.forEach((s, i) => {
      let b = pool[i]
      if (!b || !b.isConnected) { b = pool[i] = el("div", "tl__colpick"); this.waitsTarget.prepend(b) }
      const left = `${this.px(s.start)}px`, width = `${Math.max(4, this.px(s.end - s.start))}px`
      if (b.style.left !== left) b.style.left = left
      if (b.style.width !== width) b.style.width = width
      if (!b.classList.contains("tl__colpick--on")) requestAnimationFrame(() => b.classList.add("tl__colpick--on"))
    })
    for (let i = secs.length; i < pool.length; i++) pool[i]?.classList.remove("tl__colpick--on")
  }

  // The inspector's name made a field, to type a new one in: Enter (or clicking away) renames the variable everywhere in
  // the code, Escape keeps it as it was
  startRename(menu) {
    const lead = menu?.lead
    if (!lead || this.renaming) return
    const { name, line, button } = lead
    const input = el("input", "tl__name-input")
    Object.assign(input, { value: name, spellcheck: false, autocomplete: "off", title: `Rename ${name} everywhere in the code` })
    input.setAttribute("aria-label", `Rename ${name}`)
    const renaming = this.renaming = { input, name, line }
    button.replaceWith(input)
    // (as wide as what's typed, pushing what's after it along)
    const font = getComputedStyle(input).font
    const fit = () => { input.style.width = `${Math.ceil(Math.max(28, textWidth(input.value, font))) + 26}px` }
    fit()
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
      window.removeEventListener("resize", placeWhy)
      const typing = document.activeElement === input
      input.replaceWith(button)
      // Left with a name that won't do: it goes back to what it was
      if (keep && to !== name && !problem(to) && this.editor?.renameVariable(name, to, {
        isolate: true,
        historySel: { before: { kind: "row", name, line }, after: { kind: "row", name: to, line } },
      })) {
        this.renameRow(name, to)
        lead.name = to
        this.refreshLead(menu)
        menu.renamed?.(to)
        sound("notable", s => s.meet(midiOf(this.laneStep(to) + 2))) // a new name: the jingle for meeting someone, in its lane's key
      }
      // Ended with Enter or Esc, focus stays in the inspector (Esc closes it, the arrows walk it), not off to the page
      if (typing && button.isConnected && !menu.inert) button.focus({ preventScroll: true })
      if (keep && !menu.inert) menu.afterRename?.()
    }
    renaming.finish = finish // (undockMenu: the inspector closing takes the field with it)
    // Why the name won't do, said under the field (not only in its tooltip): Enter does nothing until it's fixed
    const why = el("div", "tl__name-why")
    why.id = `rename-why-${line}`
    why.setAttribute("role", "status")
    input.setAttribute("aria-describedby", why.id)
    // (fixed to the page: placed again as the window changes, which moves the field)
    const placeWhy = () => {
      if (!why.isConnected) return
      const r = input.getBoundingClientRect(), up = r.bottom + 40 > innerHeight // (no room under it: over it)
      Object.assign(why.style, { left: `${r.left}px`, top: up ? "" : `${r.bottom + 5}px`, bottom: up ? `${innerHeight - r.top + 5}px` : "" })
    }
    window.addEventListener("resize", placeWhy)
    input.addEventListener("input", () => {
      const reason = problem(input.value.trim())
      input.classList.toggle("tl__name-input--bad", !!reason)
      input.setAttribute("aria-invalid", !!reason)
      input.title = reason ?? `Rename ${name} everywhere in the code`
      fit()
      why.textContent = reason ? `${reason}. Esc keeps ${name}.` : ""
      if (!reason) return why.remove()
      if (!why.isConnected) document.body.append(why)
      placeWhy()
    })
    input.addEventListener("keydown", ev => {
      ev.stopPropagation() // (the inspector's own keys, arrows and Enter and Escape, aren't the field's)
      if (ev.key === "Enter") {
        ev.preventDefault()
        if (!problem(input.value.trim())) finish(true) // a name that won't do can't be submitted: the field stays
        else if (!ev.repeat) sound("soft", s => s.note(-5), { key: "nope", gap: 400 })
      }
      else if (ev.key === "Escape") { ev.preventDefault(); sound("whisper", s => s.press(), { key: "dismiss", gap: 200 }); finish(false) }
    })
    input.addEventListener("blur", () => finish(true))
  }

  // A row renamed: everything drawn that goes by its name has the new one, till the next bake draws it all again
  renameRow(name, to) {
    const label = this.labelOf(name)
    if (label) {
      ;(label.querySelector(".tl__name-text") ?? label).textContent = to
      label.dataset.editorNameParam = to
    }
    for (const l of this.laneData ?? []) if (l.name === name) l.name = to
    for (const c of this.clipEls ?? []) if (c.lane === name) c.lane = to
    const open = this.laneOpen?.get(name)
    if (open != null) this.laneOpen.set(to, open)
    if (this.band.anchor?.name === name) this.band.anchor.name = to
    if (this.bandAt?.name === name) this.bandAt.name = to // (nothing's moved)
    if (this.editNewClip?.lane === name) this.editNewClip.lane = to
    if (this.newClip?.lane === name) this.newClip.lane = to
    if (this.picked?.name === name) this.picked.name = to
    this.laneOrder = this.laneOrder?.map(n => (n === name ? to : n)) ?? null // (its row keeps its place: lanes)
    this.timelineSig = "renamed" // (drawn again at the next bake whatever it says: undone by then, the old name's back)
  }

  // Your own scroll of the rows (wheel, bar): it wins over the rows following the playhead
  // (followLanes), now and for a moment after
  userScrolledRows() {
    this.laneTween = null
    this.tlGlide = null
    this.pipHome = null
    this.rowsScrolledAt = performance.now()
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
      const shownName = c.displayName ?? c.name
      const fits = n => textWidth(`${shownName} ${c.parts.slice(0, n).join(" · ")}`, this.clipFont) <= room
      while (k > 0 && !fits(k)) k--
      c.propsEl.textContent = k ? ` ${c.parts.slice(0, k).join(" · ")}` : ` ${c.parts[0]}`
      c.propsEl.hidden = !k && textWidth(`${shownName} ${c.parts[0].slice(0, 6)}…`, this.clipFont) > room
    }
    const text = c.propsEl?.hidden ? (c.displayName ?? c.name) : c.label.textContent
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
    const view = Math.max(1, this.viewWidth)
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
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
    if (!d) return
    e.preventDefault()
    this.scrollTimelineBy(d * (e.deltaMode === 1 ? 16 : 1), 0)
  }

  // The wheel over the lanes: scrolled here rather than by the browser, which scrolls them a frame before any script
  // can answer, so a playhead being pushed (pushBy) would ride off with them for that frame, apart from its piece in
  // the ruler. Here, the scroll, the push and both pieces of the playhead all land in the same frame.
  bodyWheel(e) {
    this.pan?.stop()
    this.userScrolledRows()
    if (e.ctrlKey || e.metaKey) return // (pinch / zoom: the browser's)
    const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.tlBodyTarget.clientHeight : 1
    let dx = e.deltaX * k, dy = e.deltaY * k
    if (e.shiftKey && !dx) [dx, dy] = [dy, 0]
    if (!dx && !dy) return
    e.preventDefault()
    this.scrollTimelineBy(dx, dy)
  }

  scrollTimelineBy(dx, dy) {
    const body = this.tlBodyTarget
    if (this.picking && dy) dy = this.clampPickingDy(dy) // let it scroll vertically, but not far enough to push the selector off
    if (dx) body.scrollLeft += dx
    if (dy) body.scrollTop += dy
    this.timelineScrolled()
    this.placeHead()
  }

  // While a selector is open, limit a vertical scroll of `dy` px so the picking row (and the category selector glued to it)
  // stays fully within the timeline band — you can still scroll up/down, just not past where it would start to leave view.
  // A +dy scrolls down (content, and the row, move up); it's capped so the row's top can't rise above the band top. A −dy
  // scrolls up; it's capped so the row's bottom can't fall below the band bottom.
  clampPickingDy(dy) {
    const r = this.pickingRowRect()
    if (!r) return dy
    const b = this.tlBodyTarget.getBoundingClientRect()
    return Math.max(r.bottom - b.bottom, Math.min(r.top - b.top, dy))
  }

  // Where the playhead's drawn, in frames: not only whole ones, so it moves as smoothly as the view does. Playing, as
  // far as the clock's got through the frame on screen; gliding, where the glide is; pushed by a scroll, where the
  // push put it (pushAt). Otherwise the frame itself.
  headAt() {
    const f = this.frame, store = this.store
    if (!store) return f
    if (this.playing && this.playClock) {
      const at = projectFrame(this.playClock, performance.now(), store.fps)
      return Math.max(f, Math.min(f + 0.999, at))
    }
    if (this.glide) return Math.max(0, Math.min(store.length - 1, this.glide.x))
    const p = this.pushAt
    if (p && p.frame === f && p.pps === this.pps) return Math.max(f - 1, Math.min(f + 1, p.pos * store.fps / this.pps))
    return f
  }

  // The playhead, and the fill of the clip and the play it's in, both drawn from the same place (headAt), each frame
  // it moves, so they stay together
  placeHead() {
    if (!this.hasPlayheadTarget) return
    const at = this.headAt()
    if (at === this.headDrawnAt) return
    this.headDrawnAt = at
    const x = this.px(at)
    this.playheadTarget.style.left = this.rulerHeadTarget.style.left = `${x}px`
    // How far the fill's got, in pixels, not in time: its front (the 2px edge, app.css .clip::before) just left of the
    // playhead's line, wherever it is. (By time alone, across the clip's inside, which is narrower than its span by its
    // border and the gap after it, the front fell behind the playhead, more the further it went.)
    for (const list of [this.clipEls, this.playEls]) for (const item of list ?? []) {
      if (this.frame < item.start || this.frame >= item.end) continue
      const left = parseFloat(item.el.style.left), width = parseFloat(item.el.style.width)
      const pass = Number.isFinite(left) && width > 2 ? (x - 1 - (left + 1)) / (width - 2) : (at - item.start) / Math.max(1, item.end - item.start)
      item.el.style.setProperty("--pass", Math.max(0, Math.min(1, pass)).toFixed(4))
    }
  }

  // Folding on (this.folding, the toggle by the zoom: on unless turned off): a row with nothing in the part of the
  // timeline in view (a clip, or its always_redraw line) folds away, as the code's lines do in a peek, and opens
  // again as something of its comes into view. Not all at once: how open it is follows how near its nearest thing is
  // to the view's edge, so scrolling sideways folds and opens rows as it goes, the scroll itself driving them, a row
  // whole while anything of it is in view and gone FOLD_RAMP_PX past it (laneOpenness). A row being worked on stays
  // open whatever's in view (keptOpen). Folding off: every row open. A change that isn't the view moving (the toggle,
  // a row picked, new rows) eases there instead (FOLD_LANES_MS). anchor: a row (or its name) that stays where it is
  // on screen while the rows above it open or close.
  foldLanes(anchor = null) {
    if (this.picking?.mode === "edit" || this.picking?.mode === "edit-anim" || this.picking?.mode === "add-anim" || this.retiming?.bar) return // edit/anim drawer or run_time drag: keep rows steady
    // Skip the provisional new-row lane (it has no laneData): folding pairs rows with laneData by index, so with the provisional
    // filtered out the pairing holds and folding stays LIVE while a new row is being created (and as scroll-to-fit scrolls).
    const rows = [...this.lanesTarget.children].filter(r => !r.classList.contains("tl__lane--newrow"))
    const names = this.nameEls ?? []
    const body = this.tlBodyTarget
    const data = this.laneData ?? []
    const now = performance.now()
    const target = this.laneOpenness()
    // How open each row is drawn: kept by name across redraws (a bake rebuilds the rows), so a row the same as before
    // carries on from where it was, and a new one starts as it should be
    const open = (this.laneOpen ??= new Map())
    const left = body.scrollLeft, view = `${left}|${this.tlViewWidth()}|${this.pps}`
    const moved = view !== this.foldView
    this.foldView = view
    const dt = Math.min(100, now - (this.foldAt ?? now))
    this.foldAt = now
    const ease = still() ? 1 : 1 - Math.exp(-dt / (FOLD_LANES_MS / 4)) // (nine tenths of the way in a little over half of it)
    let easing = false
    const o = data.map((l, i) => {
      const want = target[i]
      const was = open.get(l.name)
      if (was == null || moved) return want // (the view moving drives it: exactly where it puts it)
      const v = Math.abs(want - was) < 0.002 ? want : was + (want - was) * ease
      if (v !== want) easing = true
      return v
    })
    this.foldEasing = easing
    data.forEach((l, i) => open.set(l.name, o[i]))
    // A run of rows folded away leaves a thin strip where it was (as the code's folded lines do), at its first row,
    // saying how many. Smoothly: each row is as much a strip as it's more folded than the row above it (a row closing
    // under an open one turns into the strip as it goes; one opening in the middle of a run splits it in two as it does).
    const f = o.map(v => 1 - v)
    const strip = f.map((v, k) => Math.max(0, v - (k ? f[k - 1] : 0)))
    const key = o.map((v, k) => `${v.toFixed(3)}:${strip[k].toFixed(3)}`).join(",")
    if (key === this.foldKey) return
    this.foldKey = key
    this.foldCode(o.map(v => v > 0))
    // The row kept still on screen while the rows around it change height, and where (at, from the view's top): one
    // row, the same one, until you scroll up or down yourself (timelineScrolled lets go of it), so scrolling sideways
    // and back puts everything back just where it was, however far the view had to be held at the top or bottom of
    // the rows meanwhile. Chosen afresh from the rows as they are then: given (the toggle keeps the row at the top of
    // the view), or else the most open one nearest the middle of the view. Held by name: a bake rebuilds the rows.
    // (or { bottom: true }: the bottom of the rows held where it is, everything above it opening upward)
    if (anchor?.bottom) this.foldHold = { bottom: true, at: body.scrollHeight - body.scrollTop }
    const given = anchor?.classList ? (anchor.classList.contains("tl__lane") ? rows.indexOf(anchor) : names.findIndex(n => n.el === anchor)) : -1
    let i = given >= 0 ? given : this.foldHold?.name ? data.findIndex(l => l.name === this.foldHold.name) : -1
    if (given >= 0 || !this.foldHold?.top && !this.foldHold?.bottom && (i < 0 || !rows[i])) {
      if (!rows[i]) {
        const mid = body.scrollTop + body.clientHeight / 2
        let best = Infinity
        rows.forEach((r, k) => {
          const d = Math.abs(r.offsetTop + r.offsetHeight / 2 - mid) + (1 - o[k]) * 1e4
          if (d < best) { best = d; i = k }
        })
      }
      // (scrolled right to the top: the top stays put, so the first row, or strip, never slides under the bars above)
      this.foldHold = body.scrollTop <= 0.5 && given < 0 ? { top: true } : rows[i] ? { name: data[i].name, at: rows[i].offsetTop - body.scrollTop } : null
    }
    const row = this.foldHold?.top || this.foldHold?.bottom ? null : rows[i], at = this.foldHold?.at ?? 0
    // Each row's room (its height and margins, the 4px gap included: app.css .tl__lane--fold): open, 26 + its gap 4;
    // folded, 0 (its margin takes back its gap); a strip 12 across both its gaps, 8 in all. In between, in proportion.
    // (the rows it stands for: those after it more folded than open, up to the next strip; one opening and mostly
    // there already shows for itself)
    const label = (k, n = 1) => { while (k + n < o.length && o[k + n] < 0.5 && strip[k + n] < 0.5) n++; return `${n} ${n === 1 ? "row" : "rows"}` }
    o.forEach((v, k) => {
      const sv = strip[k]
      const h = 26 * v + 12 * sv * (1 - v), top = 4 * (v - 1) + 12 * sv * v, bottom = -4 * sv
      const whole = v >= 1 && sv === 0, gone = v <= 0 && sv <= 0.001
      for (const [e, base] of [[rows[k], "tl__lane"], [names[k]?.el, "tl__name"]]) {
        if (!e) continue
        e.classList.toggle(`${base}--fold`, !whole)
        e.classList.toggle(`${base}--folded`, gone)
        e.classList.toggle(`${base}--fold-strip`, v <= 0 && sv > 0.5)
        if (whole) {
          for (const p of ["height", "margin-top", "margin-bottom", "--o", "--s", "--ot", "--st"]) e.style.removeProperty(p)
          delete e.dataset.folded
          continue
        }
        e.style.height = `${h}px`
        e.style.marginTop = `${top}px`
        e.style.marginBottom = `${bottom}px`
        e.style.setProperty("--o", v.toFixed(3))
        e.style.setProperty("--s", sv.toFixed(3))
        // What's in it and the strip's words take turns rather than showing over each other half way: the one
        // fading as the other comes (a row with no strip coming: what's in it simply fades as it closes)
        e.style.setProperty("--ot", Math.max(0, Math.min(1, (v - sv) / (1 - sv || 1))).toFixed(3))
        e.style.setProperty("--st", Math.max(0, Math.min(1, (sv - v) / (1 - v || 1))).toFixed(3))
        if (sv > 0.35) e.dataset.folded = label(k)
        else delete e.dataset.folded
        if (base === "tl__name" && v <= 0 && sv > 0.5) e.setAttribute("aria-label", `${label(k)} folded away: show every row`)
        else if (base === "tl__name") e.removeAttribute("aria-label")
      }
    })
    // (the groups' outlines with the rows: their ResizeObserver only hears the rows' box change size, and with
    // openStrip's room, or rows opening as others close, it may not while the rows inside it move)
    this.placeGroups()
    if (row) body.scrollTop = row.offsetTop - at
    else if (this.foldHold?.top) body.scrollTop = 0
    else if (this.foldHold?.bottom) body.scrollTop = body.scrollHeight - at
    if (this.foldHold?.give) this.foldHold.at = row ? row.offsetTop - body.scrollTop : body.scrollHeight - body.scrollTop
    if (!easing && this.lanesTarget.style.minHeight) { // (openStrip's room: theirs now)
      this.lanesTarget.style.minHeight = ""
    }
    this.foldScrollTop = body.scrollTop // (timelineScrolled: this scroll is the fold's, not yours)
    // The +s between names go where the names end up, once they've stopped moving
    clearTimeout(this.foldPlusTimer)
    this.foldPlusTimer = setTimeout(() => this.placePluses(), 120)
  }

  // How open each row should be (0 to 1), from how far its nearest thing (a clip, or its always_redraw line) is from
  // the view: open while any of it is in view, folding over FOLD_RAMP_PX past either edge (eased, so it starts and
  // ends gently), and gone beyond. Kept-open rows, and every row with folding off: 1.
  laneOpenness() {
    const rows = [...this.lanesTarget.children].filter(r => !r.classList.contains("tl__lane--newrow")) // align with laneData during new-row creation
    const body = this.tlBodyTarget
    const left = body.scrollLeft - this.namesBase, right = body.scrollLeft + this.tlViewWidth()
    const kept = this.folding ? this.keptOpen() : null
    const gap = (a, b) => (b <= left ? left - b : a >= right ? a - right : 0)
    return (this.laneData ?? []).map((l, i) => {
      if (!this.folding || kept.has(l.name)) return 1
      let d = Infinity
      for (const c of l.clips) d = Math.min(d, gap(this.px(c.start), this.px(c.end)))
      const r = rows[i]?.querySelector(".tl__redraw")
      const x = r ? parseFloat(r.style.left) : NaN
      if (!Number.isNaN(x)) d = Math.min(d, gap(x, x + parseFloat(r.style.width)))
      const t = Math.min(1, d / FOLD_RAMP_PX)
      return 1 - t * t * (3 - 2 * t)
    })
  }

  // The code follows the rows: a line whose things in the timeline are all in rows folded away (a row's thing made
  // there, a clip of it, a play whose clips are all in such rows) folds in the code too. Lines about rows in view, a
  // wait (always in the plays bar), and lines with nothing in the timeline stay. Folding off: nothing folds.
  foldCode(seen) {
    if (!this.editor?.setRowFolds || this.folding) return // (folding on, the code follows the playhead: foldPlaying)
    if (!CODE_FOLDS) return this.editor.setRowFolds([])
    const hidden = new Set((this.laneData ?? []).flatMap((l, i) => (seen[i] ? [] : [l.name])))
    if (!this.folding || !hidden.size) return this.editor.setRowFolds([])
    const rows = new Map() // line -> the rows its things are in
    const add = (line, lane) => { if (!line) return; if (!rows.has(line)) rows.set(line, new Set()); if (lane) rows.get(line).add(lane) }
    for (const l of this.laneData ?? []) { add(l.line, l.name); for (const c of l.clips) add(c.line, l.name) }
    for (const s of this.store?.sections ?? []) { add(s.line, null); for (const c of s.clips ?? []) add(s.line, c.lane) }
    const fold = [...rows].filter(([, lanes]) => lanes.size && [...lanes].every(n => hidden.has(n))).map(([line]) => line)
    this.editor.setRowFolds(fold)
  }

  // Folding on: the code folds to the timeline's columns in view (each play, or wait, any of which is in sight): all
  // of it but those plays' own statements and the statements making the things they animate (their rows'), the
  // code holding still as it changes (editor setRowFolds keep). Paused, the cursor's statement stays open too, so
  // what you're typing never folds. Playing straight through (not going round a loop), as each play starts the code
  // brings the nearest of its lines into view, smoothly, if none is (editor bringNear). Each frame; only a change
  // does anything. Folding off: nothing folded.
  foldPlaying() {
    const ed = this.editor
    if (!ed?.setRowFolds) return
    if (!this.folding) {
      if (this.playFoldKey != null) { this.playFoldKey = this.playLineKey = null; ed.setRowFolds([]) }
      return
    }
    const body = this.tlBodyTarget, left = body.scrollLeft - this.namesBase, right = body.scrollLeft + this.tlViewWidth()
    const linesOf = s => [s.line, ...(s.clips ?? []).map(c => c.lane_line ?? this.laneData?.find(l => l.name === c.lane)?.line)]
    const shown = (this.store?.sections ?? []).filter(s => this.px(s.end) > left && this.px(s.start) < right)
    const cursor = this.playing ? null : this.cursorLine
    const key = `${shown.map(s => `${s.line}@${s.start}`).join(",")}|${cursor ?? ""}`
    let refolded = false
    // (not while you're scrolling the timeline: each play coming into view or going out of it refolded the code, over
    // and over, the code jumping about under the scroll. It folds to what's in view once the scroll rests.)
    const scrolling = performance.now() - (this.scrolledAt ?? -Infinity) < 220
    if (key !== this.playFoldKey && !scrolling) {
      this.playFoldKey = key
      refolded = true
      ed.setRowFolds(CODE_FOLDS ? [...shown.flatMap(linesOf), cursor].filter(Boolean) : [], { keep: CODE_FOLDS })
    }
    // Each new play (and each time the folds change under it), the highest of its lines is checked on: bringNear
    const now = this.playing && !this.loop ? this.store?.sectionAt(this.frame) : null
    const playKey = now ? `${now.line}@${now.start}` : null
    if (playKey !== this.playLineKey || (now && refolded)) {
      this.playLineKey = playKey
      // (not while the code's in use: codeIn; let go of, it follows again from here: codeLetGo)
      // (and the next play, the way the code drifts meanwhile, timed to get there as it starts)
      const next = now && this.store.sections.filter(s => s.start >= now.end).reduce((a, s) => (!a || s.start < a.start ? s : a), null)
      const ahead = next ? { line: next.line, from: now.line, ms: ((next.start - this.frame) / (this.store.fps || 30)) * 1000 } : null
      if (now && !this.codeEngaged) ed.bringNear?.(linesOf(now).filter(Boolean), ahead)
    }
    if (!now) ed.coast?.()
  }

  // As the playhead goes into each play (playing, or moved there), the timeline brings the nearest of that play's rows
  // into view up or down, smoothly, if none of them is: as the code brings its lines (foldPlaying). Once the rows
  // have folded and opened for it; not while you're scrolling.
  followLanes() {
    if (this.picking) return // the provisional row throws off the row/laneData indexing this uses
    if (this.retiming || document.documentElement.classList.contains("scrubbing-value")) {
      clearTimeout(this.laneFollowTimer)
      this.laneTween = null
      return
    }
    const s = this.store?.sectionAt(this.frame)
    const key = s ? `${s.line}@${s.start}` : null
    if (key === this.laneFollowKey) return
    this.laneFollowKey = key
    clearTimeout(this.laneFollowTimer)
    if (!s?.clips?.length) return
    const names = new Set(s.clips.map(c => c.lane))
    this.laneFollowTimer = setTimeout(() => {
      if (this.laneFollowKey !== key) return // (gone on past it)
      const t = performance.now()
      if (t - (this.scrolledAt ?? -Infinity) < 600 || t - (this.rowsScrolledAt ?? -Infinity) < 1200) return
      const body = this.tlBodyTarget, rows = [...this.lanesTarget.children]
      const mine = (this.laneData ?? []).flatMap((l, i) => (names.has(l.name) && rows[i] ? [rows[i]] : []))
      if (!mine.length) return
      const top = body.scrollTop, bottom = top + body.clientHeight - 16 // (above the bottom bar's fade)
      if (mine.some(r => r.offsetTop >= top && r.offsetTop + r.offsetHeight <= bottom)) return
      const mid = top + body.clientHeight / 2
      const r = mine.reduce((a, b) => (Math.abs(b.offsetTop - mid) < Math.abs(a.offsetTop - mid) ? b : a))
      const to = Math.max(0, Math.min(r.offsetTop - body.clientHeight / 3, body.scrollHeight - body.clientHeight))
      if (still()) { body.scrollTop = to; return }
      // Eased here, frame by frame (the browser's own smooth scroll is cut short by the playhead's sideways one)
      const from = body.scrollTop, t0 = performance.now(), ms = 320
      const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
      const tween = this.laneTween = { raf: 0 }
      const step = () => {
        if (this.laneTween !== tween) return
        const t = Math.min(1, (performance.now() - t0) / ms)
        body.scrollTop = from + (to - from) * ease(t)
        if (t < 1) tween.raf = requestAnimationFrame(step)
        else this.laneTween = null
      }
      tween.raf = requestAnimationFrame(step)
    }, FOLD_LANES_MS + 40)
  }

  // The new-play pips either side of the playhead's play (or wait) perk up into round + buttons (app.css
  // .tl__pip--near), as a new play could go just before or after what's playing
  perkPips() {
    const secs = this.store?.sections
    if (!secs?.length) return
    const i = secs.findIndex(s => this.frame >= s.start && this.frame < s.end)
    if (i === this.pipPerkKey) return
    this.pipPerkKey = i
    for (const p of this.stripTarget.querySelectorAll(".tl__pip")) {
      const at = +p.dataset.editorSectionParam, before = p.dataset.editorWhereParam === "before"
      const near = i >= 0 && (before ? i === 0 && at === 0 : at === i || at === i - 1)
      p.classList.toggle("tl__pip--near", near)
    }
  }

  // ---------------------------------------------------------------------------
  // The panes (code or docs, the video, the timeline): each shows round its edge, faintly, when it's pointed at
  // (CSS: :hover), and in a little more colour when it holds the focus (pane--focus): the code with its cursor in it,
  // the timeline with something picked or open in its bar, the docs with a control focused (:focus-within).
  //
  // The code is "in use" (codeEngaged) while the pointer's over it, or it's scrolled, pressed or typed in: then it
  // doesn't follow the playing lines (foldPlaying). Left (the pointer gone off it, or the keys quiet for a second with
  // the pointer elsewhere), its focus look fades out slowly over 3 seconds (pane--fading), coming straight back if the
  // pointer returns; once those 3 seconds are up its cursor's let go and it follows the playing lines again.
  // ---------------------------------------------------------------------------
  watchPanes() {
    const code = this.codeTarget.closest(".app__pane--code")
    if (!code) return
    this.codePane = code
    code.addEventListener("pointerenter", e => { if (e.pointerType !== "touch") { this.pointerInCode = true; this.codeByTouch = false; this.codeIn() } })
    code.addEventListener("pointerleave", e => { if (e.pointerType !== "touch") { this.pointerInCode = false; this.codeOut() } })
    // (A touch has no leaving: it's in use till a touch lands somewhere else, or the cursor leaves it)
    const there = e => { if (e.pointerType === "touch") this.codeByTouch = true; else { this.pointerInCode = true; this.codeByTouch = false } this.codeIn() }
    code.addEventListener("wheel", () => this.codeIn(), { passive: true }) // (a wheel's events can come on after the pointer's gone)
    code.addEventListener("pointerdown", there)
    code.addEventListener("focusin", () => this.codeIn())
    code.addEventListener("focusout", () => requestAnimationFrame(() => {
      this.showCodeFocus()
      if (!this.codePane.contains(document.activeElement)) this.codeOut()
    }))
    code.addEventListener("keydown", () => this.codeIn())
    this.touchElsewhere = e => { if (this.codeByTouch && !this.codePane.contains(e.target)) { this.codeByTouch = false; this.codeOut() } }
    document.addEventListener("pointerdown", this.touchElsewhere, true)
  }

  // (In use from elsewhere, the pointer not over it and its cursor not in it, such as a cursor put there from the
  // timeline: the countdown starts once that's been quiet a second. Typing in it keeps it till the cursor or the
  // pointer leaves: never taken from under someone writing)
  codeIn() {
    clearTimeout(this.codeAwayTimer)
    this.codeAwayTimer = null
    this.codeEngaged = true
    this.editor?.stopFollowing?.()
    this.codePane.classList.remove("pane--fading")
    this.showCodeFocus()
    if (!this.pointerInCode && !this.codeByTouch && !this.codePane.contains(document.activeElement)) this.codeAwayTimer = setTimeout(() => this.codeOut(), 1000)
  }

  codeOut() {
    clearTimeout(this.codeAwayTimer)
    if (!this.codeEngaged || this.pointerInCode || this.codeByTouch) return
    this.codePane.classList.add("pane--fading")
    this.codeAwayTimer = setTimeout(() => this.codeLetGo(), 3000)
  }

  codeLetGo() {
    this.codeAwayTimer = null
    this.codeEngaged = false
    if (this.codePane.contains(document.activeElement)) document.activeElement.blur()
    this.codePane.classList.remove("pane--focus", "pane--fading") // (both at once: neither look showing, nothing to flash)
    this.playLineKey = null // (foldPlaying follows the playing lines again, from the next frame)
  }

  showCodeFocus() {
    this.codePane?.classList.toggle("pane--focus", this.codePane.contains(document.activeElement))
  }

  // The timeline's focus: something picked, or open in its bar, or a stretch of it looping
  showTimelineFocus() {
    const tl = this.timelineFocusEl ??= this.tlFrameTarget.closest(".app__timeline")
    if (!tl) return
    const on = this.band.open || !!this.loopRange
    if (on !== tl.classList.contains("pane--focus")) tl.classList.toggle("pane--focus", on)
  }

  // ---------------------------------------------------------------------------
  // Opening: a shroud over the editor (show.html.erb) until the first bake is in and drawn, nothing under it moving
  // meanwhile (app--loading: still()), its colours drifting like an aurora. Then the mark bursts in a flash, and it
  // opens like an iris from the middle with a turning rainbow rim, the panes rising into place one after another. Arriving
  // from the onboarding, the once (AURA_KEY), the play button wears a magic aura (swirling wisps of colour, stars
  // twinkling off it) until the video's first played straight through (not a loop in the timeline): then it flares out in a burst of stars, with a chime.
  // ---------------------------------------------------------------------------
  shrouded() {
    return this.element.classList.contains("app--loading")
  }

  // The loading line: one silly remark after another, picked at random (never the same twice running), each going up
  // and out as the next comes up in its place
  // (first: put straight in, the page's own being empty till then)
  muse(first = false) {
    const line = this.element.querySelector(".app-shroud__status")
    if (!line || !this.shrouded()) return clearInterval(this.musing)
    let next
    do next = MUSINGS[Math.floor(Math.random() * MUSINGS.length)]
    while (next === line.textContent && MUSINGS.length > 1)
    // (not still(): the shroud's own line is seen, moving or not)
    if (first || matchMedia("(prefers-reduced-motion: reduce)").matches) { line.textContent = next; return }
    line.animate([{ opacity: 1, transform: "none", filter: "none" }, { opacity: 0, transform: "translateY(-6px)", filter: "blur(3px)" }], { duration: 180, easing: "ease-in" }).onfinish = () => {
      line.textContent = next
      line.animate([{ opacity: 0, transform: "translateY(6px)", filter: "blur(3px)" }, { opacity: 1, transform: "none", filter: "none" }], { duration: 260, easing: "cubic-bezier(.2, .8, .3, 1)" })
    }
  }

  // Another scene opened: the shroud again over it till its first bake's in and drawn (tick lifts it, as on
  // opening). Not the aura again: that's the first scene after the onboarding's, the once (AURA_KEY), and it goes
  // with it, played or not.
  shroud() {
    this.auraDone = true
    if (this.shrouded() || !this.hasShroudTarget) return
    this.element.querySelector(".app-intro")?.remove()
    this.revealPending = false
    this.element.prepend(this.shroudTarget.content.cloneNode(true))
    this.element.classList.remove("app--revealing")
    this.element.classList.add("app--loading")
    for (const part of this.element.querySelectorAll(".app__bar, .app__main")) part.inert = true
    if (this.aura) { this.aura.remove(); this.aura = null; clearInterval(this.auraTimer) } // (the last scene's: a new one at the lifting)
    this.clearTimer("auraWait")
    clearInterval(this.musing)
    this.after("shroud", SHROUD_MAX_MS, () => this.liftShroud())
    this.muse(true)
    this.musing = setInterval(() => this.muse(), 1700)
  }

  liftShroud() {
    if (!this.shrouded()) return
    this.clearTimer("shroud")
    clearInterval(this.musing)
    for (const part of this.element.querySelectorAll(".app__bar, .app__main")) part.inert = false
    const intro = this.element.querySelector(".app-intro")
    this.element.classList.remove("app--loading")
    this.startProofAura()
    if (!intro || still()) { intro?.remove(); return this.startAura() }
    intro.setAttribute("aria-busy", "false")
    this.after("auraWait", AURA_WAIT_MS, () => this.startAura()) // (as the panes settle: over the page, it'd show on the shroud)
    this.element.classList.add("app--revealing")
    intro.classList.add("app-intro--open")
    // Lifting on a scene you opened (not the page's first): a harp running up as it washes away
    if (this.shroudByUser) sound("soft", s => s.reveal(.9))
    this.shroudByUser = false
    setTimeout(() => { intro.remove(); this.element.classList.remove("app--revealing") }, 1500)
  }

  // The Proof tab's aura, from the story's last step (PROOF_AURA_KEY): on its rail item till it's first opened, then
  // gone for good with a burst of stars
  startProofAura() {
    if (this.proofAura || load(PROOF_AURA_KEY, null) == null) return
    if (this.element.dataset.view === "proof") return this.endProofAura() // (opened on it: that's it seen)
    const item = this.element.querySelector('.app__rail-item[data-view="proof"]')
    if (item) this.proofAura = auraOn(item.querySelector(".app__glyph") ?? item, { behind: true })
  }

  endProofAura() {
    forget([PROOF_AURA_KEY])
    this.proofAura?.out()
    this.proofAura = null
  }

  // The aura: over the page (not in the button, whose text play and pause rewrite), kept on the button by tick
  startAura() {
    if (this.aura || this.auraDone) return
    const a = this.aura = el("div", "play-aura")
    a.setAttribute("aria-hidden", "true")
    a.append(el("span", "play-aura__core"), el("span", "play-aura__wisp"), el("span", "play-aura__wisp play-aura__wisp--2"), el("span", "play-aura__wisp play-aura__wisp--3"),
      el("span", "play-aura__flame"), el("span", "play-aura__flame play-aura__flame--2"), el("span", "play-aura__flame play-aura__flame--3"))
    document.body.append(a)
    this.placeAura()
    if (!still()) this.auraTimer = setInterval(() => this.auraStar(), 150)
  }

  placeAura() {
    const a = this.aura
    if (!a) return
    const r = this.playTarget.getBoundingClientRect()
    const shown = r.width > 0 && this.view !== "home" && !this.element.hidden
    a.style.display = shown ? "" : "none"
    if (!shown) return
    const x = r.left + r.width / 2, y = r.top + r.height / 2
    if (a.dataset.at === `${x},${y},${r.width}`) return
    a.dataset.at = `${x},${y},${r.width}`
    a.style.setProperty("--x", `${x}px`)
    a.style.setProperty("--y", `${y}px`)
    a.style.setProperty("--s", `${r.width}px`)
  }

  // A spark off the aura. Rising (out false): from the top half of the button's rim it climbs like a spark off a fire,
  // swaying side to side, an ember (a glowing dot) or now and then a twinkling star. Bursting (out: the aura going):
  // stars thrown every way.
  auraStar(out = false) {
    const a = this.aura ?? out
    if (!a || a.style.display === "none" || document.hidden) return
    const size = parseFloat(a.style.getPropertyValue("--s")) || 26
    const colors = out ? ["#58C4DD", "#5CD0B3", "#9A72AC", "#F4D345", "#ffffff", "#D147BD"] : ["#6fd3ea", "#5CD0B3", "#F4D345", "#ffb86b", "#ffffff", "#c38be0"]
    const star = out || Math.random() < 0.3
    const spark = el("span", star ? "play-aura__star" : "play-aura__ember")
    spark.style.setProperty("--c", colors[Math.floor(Math.random() * colors.length)])
    a.append(spark)
    const pos = (x, y) => `translate(calc(-50% + ${x}px), calc(-50% + ${y}px))`
    if (out) {
      const ang = Math.random() * Math.PI * 2, r0 = size * 0.5, r1 = r0 + size * (1.4 + Math.random() * 1.8)
      spark.style.setProperty("--d", `${Math.max(6, size * (0.3 + Math.random() * 0.3))}px`)
      const turn = (Math.random() < 0.5 ? -1 : 1) * (90 + Math.random() * 120)
      spark.animate([
        { transform: `${pos(Math.cos(ang) * r0, Math.sin(ang) * r0)} scale(0) rotate(0deg)`, opacity: 0 },
        { transform: `${pos(Math.cos(ang) * (r0 * 2 + r1) / 3, Math.sin(ang) * (r0 * 2 + r1) / 3)} scale(1) rotate(${turn / 3}deg)`, opacity: 1, offset: 0.3 },
        { transform: `${pos(Math.cos(ang) * r1, Math.sin(ang) * r1)} scale(.15) rotate(${turn}deg)`, opacity: 0 },
      ], { duration: 600 + Math.random() * 400, easing: "cubic-bezier(.1, .8, .3, 1)" }).onfinish = () => spark.remove()
      return
    }
    // (from the rim's top half, mostly near the top.) It pops out from the button, quick, then slows, floating up
    // and swaying as it goes, fading
    const ang = -Math.PI / 2 + (Math.random() + Math.random() - 1) * Math.PI * 0.45
    const ux = Math.cos(ang), uy = Math.sin(ang)
    const x0 = ux * size * 0.5, y0 = uy * size * 0.5
    const pop = size * (0.3 + Math.random() * 0.25), px = x0 + ux * pop, py = y0 + uy * pop
    const rise = size * (1.4 + Math.random() * 1.6), sway = size * (0.12 + Math.random() * 0.22) * (Math.random() < 0.5 ? -1 : 1)
    const drift = ux * size * 0.35 + (Math.random() - 0.5) * size * 0.3
    spark.style.setProperty("--d", `${Math.max(star ? 6 : 3, size * (star ? 0.2 + Math.random() * 0.15 : 0.08 + Math.random() * 0.12))}px`)
    const spin = star ? (Math.random() < 0.5 ? -1 : 1) * (120 + Math.random() * 120) : 0
    spark.animate([
      { transform: `${pos(x0, y0)} scale(.3) rotate(0deg)`, opacity: 0, easing: "cubic-bezier(.05, .9, .25, 1)" },
      { transform: `${pos(px, py)} scale(1.15) rotate(${spin * 0.2}deg)`, opacity: 1, offset: 0.12, easing: "cubic-bezier(.4, 0, .6, 1)" },
      { transform: `${pos(px + sway, py - rise * 0.45)} scale(.85) rotate(${spin * 0.55}deg)`, opacity: 0.85, offset: 0.55, easing: "cubic-bezier(.3, 0, .7, 1)" },
      { transform: `${pos(px + drift - sway * 0.5, py - rise)} scale(.2) rotate(${spin}deg)`, opacity: 0 },
    ], { duration: 2000 + Math.random() * 1200, easing: "linear" }).onfinish = () => spark.remove()
  }

  // The aura's last flourish: its wisps flare out and fade, a ring of light rushes outward, stars burst every way,
  // the button bounces, and a little rising chime
  auraOut() {
    const a = this.aura, b = this.playTarget
    if (!a) return
    this.aura = null
    clearInterval(this.auraTimer)
    if (still() || a.style.display === "none") return a.remove()
    a.classList.add("play-aura--out")
    a.append(el("span", "play-aura__wave"))
    for (let i = 0; i < 26; i++) this.auraStar(a)
    b.classList.add("tl__play--burst")
    setTimeout(() => b.classList.remove("tl__play--burst"), 700)
    setTimeout(() => a.remove(), 1200)
    this.chime()
  }

  // A soft, bright rising arpeggio, C E G C (editor/sounds.js: quiet when sound's off)
  chime() {
    this.auraRang = true // (it did ring: a press that brought it on says nothing of its own, userToggle and pickSound)
    sound("notable", s => s.chime([0, 2, 3, 5], .055))
  }

  // Going round a loop in the timeline (the play worked on, or, something selected, the one the playhead's in): the play
  // button's triangle turns round and round. Pressing it then, or space, lets go of what's selected and plays straight
  // on (endLoop), as a play button would.
  showLoop() {
    const on = this.playing && !!this.loop
    if (on === this.loopShown) return
    this.loopShown = on
    const b = this.playTarget
    b.classList.toggle("tl__play--loop", on)
    if (on) {
      this.spinPlay(true)
      b.setAttribute("aria-label", "Looping: play straight through")
      b.title = "Going round the selection: click (or space) to let it go and play straight on"
    } else {
      this.spinPlay(false)
      this.playGlyph(this.playing ? "❚❚" : "▶")
      b.setAttribute("aria-label", this.playing ? "Pause" : "Play")
      b.title = `${this.playing ? "Pause" : "Play"} (space; ⌘/Ctrl+Enter in the code)`
    }
  }

  // The play button's glyph (in its own span, to turn). While the triangle is still turning back upright, what it
  // becomes waits till it's there
  playGlyph(g) {
    const icon = this.playIcon()
    if (this.playSettle) this.playSettleGlyph = g
    else icon.textContent = g
  }

  playIcon() {
    let icon = this.playTarget.querySelector(".tl__play-icon")
    if (!icon) {
      icon = el("span", "tl__play-icon", this.playTarget.textContent.trim() || "▶")
      this.playTarget.replaceChildren(icon)
    }
    return icon
  }

  // The triangle turning (a turn every 2s) while it loops; let go, it carries on round to upright, slowing, from
  // wherever it was, and doesn't snap back
  spinPlay(on) {
    const icon = this.playIcon()
    const m = new DOMMatrix(getComputedStyle(icon).transform === "none" ? undefined : getComputedStyle(icon).transform)
    const at = (Math.atan2(m.b, m.a) * 180 / Math.PI + 360) % 360 // (0 to 360, where it is now)
    this.playSpin?.cancel()
    this.playSettle?.cancel()
    this.playSpin = this.playSettle = null
    if (on) {
      this.playSettleGlyph = null
      icon.textContent = "▶"
      if (still()) return
      this.playSpin = icon.animate([{ transform: `rotate(${at}deg)` }, { transform: `rotate(${at + 360}deg)` }], { duration: 2000, iterations: Infinity })
      return
    }
    const settled = () => {
      this.playSettle = null
      if (this.playSettleGlyph != null) icon.textContent = this.playSettleGlyph
      this.playSettleGlyph = null
    }
    if (at < 1 || at > 359 || still()) return settled()
    // (on round at the speed it was going, easing to a stop: about as long as that would take, at most .6s)
    const ms = Math.min(600, Math.max(250, (360 - at) / 360 * 2000 * 1.6))
    this.playSettleGlyph = null
    const a = icon.animate([{ transform: `rotate(${at}deg)` }, { transform: "rotate(360deg)" }], { duration: ms, easing: "cubic-bezier(.25, .6, .35, 1)" })
    this.playSettle = a
    a.onfinish = () => { if (this.playSettle === a) settled() }
  }

  endLoop() {
    if (this.loopViewHeld) this.loopLetGo = true // (releaseLoopView: the view springs back to it, a third in)
    this.loopAtPress = false
    this.endingLoop = true
    try { this.deselect() } finally { this.endingLoop = false }
    this.loopRange = null
    this.setPlayMode("preview")
    this.setPlaying(true)
  }

  // Code -> timeline, from a pip by a line number. Pointed at: what it's for lights up (clips and plays as the code's
  // hover lights them, and the row names), and, once the pointer rests, if none of it's in view the timeline glides
  // over to show it, gliding back when the pointer goes. Pressed: the likeliest one of them is picked (pipPick) and
  // the timeline glides to it and stays.
  pipHover(line) {
    if (this.pipLine === line) return
    this.pipLine = line
    this.hoverLine = line
    this.dirty = true
    this.lightPip(line)
    clearTimeout(this.pipTimer)
    this.pipTimer = setTimeout(() => {
      if (this.pipLine !== line) return
      const to = this.pipView(line)
      if (!to) return
      const body = this.tlBodyTarget
      // (from one pip straight to the next, mid-glide back: where it was before either)
      this.pipFrom ??= this.pipHome ?? { left: body.scrollLeft, top: body.scrollTop }
      this.pipHome = null
      this.glideTimeline(to.left, to.top)
    }, PEEK_REST_MS)
  }

  pipLeave() {
    if (this.pipLine == null) return
    this.pipLine = null
    if (this.hoverLine != null) { this.hoverLine = null; this.dirty = true }
    this.lightPip(null)
    clearTimeout(this.pipTimer)
    const back = this.pipFrom
    this.pipFrom = null
    if (back) { this.pipHome = back; this.glideTimeline(back.left, back.top, () => { if (this.pipHome === back) this.pipHome = null }) }
  }

  lightPip(line) {
    for (const c of this.clipEls ?? []) c.el.classList.toggle("clip--peek", line != null && c.line === line)
    for (const n of this.nameEls ?? []) n.el.classList.toggle("tl__name--peek", line != null && n.line === line)
  }

  // What a line has in the timeline: its clips, its plays (or waits), and the rows whose thing it makes
  pipThings(line) {
    const rows = [...this.lanesTarget.children]
    return {
      clips: (this.clipEls ?? []).filter(c => c.line === line),
      plays: (this.playEls ?? []).filter(b => b.line === line),
      names: (this.laneData ?? []).flatMap((l, i) => (l.line === line ? [{ lane: l, i, row: rows[i], el: this.nameEls?.[i]?.el }] : [])),
    }
  }

  // Where the view goes to show a line's things: null if one's in view already. A clip (else a play): the one nearest
  // the playhead, a little in from the left; its row a third of the way down.
  pipView(line, pick = null) {
    const body = this.tlBodyTarget, { clips, plays, names } = this.pipThings(line)
    const left = body.scrollLeft, w = this.viewWidth, top = body.scrollTop, h = body.clientHeight
    const near = list => list.reduce((a, x) => (Math.abs(x.start - this.frame) < Math.abs(a.start - this.frame) ? x : a))
    const xSeen = x => this.px(x.end) > left && this.px(x.start) < left + w
    const rowSeen = r => r && r.offsetTop >= top && r.offsetTop + r.offsetHeight <= top + h - 16
    const fit = (t, r) => {
      const x = t ? (xSeen(t) ? left : Math.max(0, this.px(t.start) - w * 0.15)) : left
      const y = !r || rowSeen(r) ? top : Math.max(0, Math.min(r.offsetTop - h / 3, body.scrollHeight - h))
      return Math.abs(x - left) < 1 && Math.abs(y - top) < 1 ? null : { left: x, top: y }
    }
    if (pick?.clip) return fit(pick.clip, pick.clip.el.closest(".tl__lane"))
    if (pick?.play) return fit(pick.play, null)
    if (pick?.name) return fit(null, pick.name.row)
    if (clips.length) return clips.some(c => xSeen(c) && rowSeen(c.el.closest(".tl__lane"))) ? null : (c => fit(c, c.el.closest(".tl__lane")))(near(clips.filter(c => xSeen(c)).length ? clips.filter(xSeen) : clips))
    if (plays.length) return plays.some(xSeen) ? null : fit(near(plays), null)
    if (names.length) return names.some(n => rowSeen(n.row)) ? null : fit(null, names[0].row)
    return null
  }

  // The one thing a pip's press means: a clip of its line (the one in view nearest the playhead, else the nearest),
  // else its play (or wait), else the row whose thing it makes
  pipPick(line) {
    const { clips, plays, names } = this.pipThings(line)
    const body = this.tlBodyTarget, left = body.scrollLeft, w = this.viewWidth
    const seen = x => this.px(x.end) > left && this.px(x.start) < left + w
    const near = list => list.reduce((a, x) => (Math.abs(x.start - this.frame) < Math.abs(a.start - this.frame) ? x : a))
    if (clips.length) return { clip: near(clips.some(seen) ? clips.filter(seen) : clips) }
    if (plays.length) return { play: near(plays.some(seen) ? plays.filter(seen) : plays) }
    if (names.length) return { name: names[0] }
    return null
  }

  // A click into the code: the timeline's thing for that line picked, as its pip's press would (the clip of the
  // animation clicked in, if the play has several), the cursor staying just where the click put it, in the code
  codeClicked(line, pos) {
    if (this.addMenu || this.retiming || !this.editor) return
    const editor = this.editor, view = editor.view
    const first = editor.innerStatementLines(line)?.[0] ?? line
    const { clips } = this.pipThings(first)
    let clip = null
    if (clips.length > 1) {
      const anims = editor.animationsAt(first)?.anims ?? []
      const k = anims.findIndex(a => a.kind !== "other" && pos >= a.from && pos <= a.to)
      if (k >= 0) clip = clips.find(c => this.matchAnimation(anims, c) === k) ?? null
    }
    if (!clip && !this.pipPick(first)) return
    const sel = view.state.selection
    if (clip) {
      if (this.editMenu && this.editing?.line === clip.line && this.editing.index === this.matchAnimation(editor.animationsAt(first)?.anims ?? [], clip)) return
      clearTimeout(this.pipTimer)
      this.pipFrom = this.pipHome = null
      this.headHeld = this.frame
      const to = this.pipView(first, { clip })
      this.editClipAt(clip.el)
      if (to) this.glideTimeline(to.left, to.top)
    } else this.pipClick(first)
    // (the bar opening may have moved the cursor to the play's first line, or taken the focus: both back)
    if (!view.state.selection.eq(sel)) view.dispatch({ selection: sel })
    if (!view.hasFocus) view.focus()
    // What's picked in the timeline is what plays, round and round: as if picked there (the press in the code, and
    // the focus coming back to it, had set it to play the whole video). Last, so nothing after puts that back.
    this.setPlayMode("timeline")
  }

  pipClick(line) {
    const pick = this.pipPick(line)
    if (!pick) return
    clearTimeout(this.pipTimer)
    this.pipFrom = this.pipHome = null // (where it glides now, it stays: keepHead leaves it, till the playhead moves)
    this.headHeld = this.frame
    const to = this.pipView(line, pick)
    if (pick.clip) this.editClipAt(pick.clip.el)
    else if (pick.play) this.openPlayMenu(line)
    else if (pick.name) { this.pickLine({ params: { line } }); this.openMakeMenu(pick.name.lane.name, line) }
    if (to) this.glideTimeline(to.left, to.top)
  }

  // The timeline's view eased to a place, both ways at once (the browser's own smooth scroll is cut short by the
  // playhead's sideways one). The playhead's not kept in view meanwhile (keepHead), nor while a pip's peek holds it.
  // carries: what's in the inspector goes with it (carryBand).
  glideTimeline(left, top, done = null, { carries = false } = {}) {
    const body = this.tlBodyTarget
    const maxL = body.scrollWidth - body.clientWidth, maxT = body.scrollHeight - body.clientHeight
    left = Math.max(0, Math.min(left, maxL)); top = Math.max(0, Math.min(top, maxT))
    const from = { left: body.scrollLeft, top: body.scrollTop }
    this.laneTween = null
    this.pageSlide = null
    this.viewSpring = null
    if (still()) {
      if (carries) this.scrolledByYou = (this.scrolledByYou ?? 0) + left - body.scrollLeft
      this.scrollTimelineTo(left); body.scrollTop = top; done?.(); return
    }
    const t0 = performance.now(), ms = 340
    const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
    const glide = this.tlGlide = { raf: 0, left, top, carries } // (top: moved by seeBand, making sure of the inspector's row)
    const step = () => {
      if (this.tlGlide !== glide) return
      const t = Math.min(1, (performance.now() - t0) / ms), e = ease(t)
      this.scrollTimelineTo(from.left + (left - from.left) * e)
      body.scrollTop = from.top + (glide.top - from.top) * e
      this.placeBand()
      if (t < 1) glide.raf = requestAnimationFrame(step)
      else { this.tlGlide = null; done?.() }
    }
    glide.raf = requestAnimationFrame(step)
  }

  // The rows being worked on, by name: never folded. The row picked (a spot on it, its name's bar, being renamed),
  // the row of the clip whose bar is open, every row of a play or group whose bar is open, and the row (or name)
  // focus is in.
  keptOpen() {
    const keep = new Set()
    const add = n => { if (n) keep.add(n) }
    add(this.picked?.name)
    add(this.editing?.lane)
    add(this.renaming?.name)
    add(this.makeMenu?.subject)
    const sections = this.store?.sections ?? []
    const play = this.makeMenu?.playLine
    if (play != null) for (const s of sections) if (s.line === play) s.clips.forEach(c => add(c.lane))
    const group = this.makeMenu?.groupKey
    if (group) {
      const [line, i] = group.split(":").map(Number)
      for (const s of sections) if (s.line === line) (s.groups?.[i]?.lanes ?? s.clips.map(c => c.lane)).forEach(add)
    }
    const at = document.activeElement?.closest?.(".tl__lane, .tl__name")
    if (at) {
      const k = at.classList.contains("tl__lane") ? [...this.lanesTarget.children].indexOf(at) : this.nameEls?.findIndex(n => n.el === at)
      add(this.laneData?.[k]?.name ?? at.dataset?.editorNameParam)
    }
    return keep
  }

  // The toggle by the zoom: rows with nothing in view fold away, or every row shows. Kept for next time. The row at
  // the top of the view stays there while the others open or close (or anchor: foldLanes's, held instead).
  toggleFold(anchor = null) {
    this.folding = !this.folding
    sound("whisper", s => s.tick(this.folding ? 0 : 2)) // (lower folding up, higher opening out)
    try { localStorage.setItem(FOLD_KEY, this.folding ? "on" : "off") } catch { /* not kept: fine */ }
    this.showFold()
    const body = this.tlBodyTarget
    const top = [...this.lanesTarget.children].find(r => r.offsetTop + r.offsetHeight > body.scrollTop && !r.classList.contains("tl__lane--folded"))
    this.foldKey = null
    this.foldLanes(anchor ?? top)
  }

  // A band of folded rows (the strip, its row's side or its name's) clicked: every row shows, as the toggle does,
  // the rows it stands for opening out of it away from the nearer edge of the view. In the lower half of it they
  // grow downward, the row before the band staying put; in the upper half, upward, the row after it staying put (or,
  // with none after it, the bottom of the rows). Whatever's on the other side of the band keeps still.
  openStrip(target) {
    const el = target?.closest?.(".tl__lane--fold-strip, .tl__names > .tl__name--fold-strip")
    if (!el || !this.folding) return false
    const rows = [...this.lanesTarget.children]
    let k = rows.indexOf(el)
    if (k < 0) k = (this.nameEls ?? []).findIndex(n => n.el === el)
    const row = rows[k]
    if (!row) return false
    const body = this.tlBodyTarget
    const down = row.offsetTop + row.offsetHeight / 2 - body.scrollTop > body.clientHeight / 2
    // (held by the row either side of it that's showing: the band itself takes back its gaps as it opens)
    const shows = r => !r.classList.contains("tl__lane--folded")
    const before = rows.slice(0, k).findLast(shows), after = rows.slice(k + 1).find(shows)
    // The view scrolls down as rows open above the row held (all of them, growing upward): room for that from the
    // start, the rows as tall as they'll be once open (folded, shorter than the view, there'd be nothing to scroll
    // into at first, and the row held would be pushed down). Taken off once they're open (foldLanes): theirs then.
    const room = r => r.classList.contains("tl__lane--folded") ? 0 : r.classList.contains("tl__lane--fold-strip") ? 8 : r.classList.contains("tl__lane--fold") ? r.offsetHeight + 4 : 30
    const lanes = this.lanesTarget
    const more = rows.reduce((n, r) => n + 30 - room(r), 0)
    lanes.style.minHeight = `${lanes.offsetHeight + more}px`
    this.toggleFold(down ? before ?? row : after ?? { bottom: true })
    // (where the view can't scroll that far even so, nothing to scroll into past the rows' ends, the held row gives
    // way as little as it has to, and stays there: not pushed off and pulled back)
    if (this.foldHold) this.foldHold.give = true
    return true
  }

  showFold() {
    if (!this.hasFoldTarget) return
    const b = this.foldTarget
    b.setAttribute("aria-pressed", String(this.folding))
    b.setAttribute("aria-label", this.folding ? "Rows collapsed: expand all rows" : "Rows expanded: collapse rows with nothing in view")
    const label = b.querySelector(".tl__fold-label")
    if (label) label.textContent = this.folding ? "Collapsed" : "Expanded"
    b.title = this.folding ? "Rows with nothing in view are collapsed: click to expand all rows" : "All rows are expanded: click to collapse rows with nothing in view"
  }

  timelineScrolled() {
    // Scrolled up or down by anything but the fold holding its row (you, or the timeline bringing rows into view): the
    // fold holds whichever row is where then (foldLanes)
    // (the browser pulling it back as the rows get shorter, at the bottom, isn't you: the row stays held)
    const body0 = this.tlBodyTarget
    const clamped = body0.scrollTop < (this.foldScrollTop ?? 0) && body0.scrollTop >= body0.scrollHeight - body0.clientHeight - 1
    if (this.foldHold && !clamped && Math.abs(body0.scrollTop - (this.foldScrollTop ?? body0.scrollTop)) > 0.5) this.foldHold = null
    this.foldScrollTop = body0.scrollTop
    if (this.folding) this.foldLanes()
    const body = this.tlBodyTarget
    this.levelRuler()
    if (body.scrollLeft + this.viewWidth > (this.trackWidth ?? 0) - 40) this.sizeTrack()
    // Scrolled by you (not by the view's own moves, which set ownScrollLeft): any slide or spring of the view stops,
    // and the playhead's pushed along by how far the view went (pushBy). Not while you drag it (it stays under your
    // pointer), and not while it goes round a loop (the view's yours till the loop ends: keepHead, releaseLoopView).
    const prev = this.headLeft
    if (Math.abs(body.scrollLeft - (this.ownScrollLeft ?? NaN)) < 1) { this.headLeft = body.scrollLeft; return }
    // (up or down only: nothing to push or stop. Less than a pixel sideways is kept against `prev` till it adds up)
    if (prev != null && Math.abs(body.scrollLeft - prev) < 1) return
    // Brought along by focus going to something in the timeline (Tab, the arrow keys): the app's, not yours. The view
    // stays where it brought it, paused, till the playhead moves.
    if (performance.now() - (this.focusedAt ?? -Infinity) < 80) {
      if (this.rec?.on) this.rec.note("scroll-taken", { as: "focus", left: body.scrollLeft, prev, own: this.ownScrollLeft ?? null })
      this.ownScrolled()
      if (!this.playing) this.headHeld = this.frame
      return
    }
    if (this.rec?.on) this.rec.note("scroll-taken", { as: this.scrubbing ? "scrub" : "yours", left: body.scrollLeft, prev, own: this.ownScrollLeft ?? null, frame: this.frame, playing: !!this.playing, slide: !!this.pageSlide, spring: !!this.viewSpring, retiming: this.retiming ? { bar: !!this.retiming.bar, dragging: !!this.retiming.dragging } : null })
    if (prev != null) this.scrolledByYou = (this.scrolledByYou ?? 0) + body.scrollLeft - prev // (carryBand)
    this.headLeft = body.scrollLeft
    this.ownScrollLeft = null
    this.cornerHeld = false
    this.pageSlide = null
    this.viewSpring = null
    this.scrolledAt = performance.now()
    if (this.scrubbing) { if (this.scrubX != null) this.scrubTo(this.scrubX); return }
    if (this.playing && this.loop) { this.loopViewHeld = true; this.loopViewFor = this.loop.join(); return }
    if (prev == null) this.holdHead()
    else this.pushBy(prev, body.scrollLeft)
  }

  // Focus going into the timeline: the browser may scroll it to bring what's focused into view (timelineScrolled)
  timelineFocused() {
    this.focusedAt = performance.now()
  }

  // Focus going from the keyboard to something in the ruler's row: to the zoom or the fold, the timeline goes back to the
  // start, where they are, and stays there, playing on, till focus leaves them (or you scroll). To a play's handle, the
  // browser scrolls the row to it (rulerScrolled). Paused, the view stays where that puts it till the playhead moves.
  rulerFocused({ target }) {
    if (!target.matches(":focus-visible")) return
    this.stopView()
    if (!this.playing) this.headHeld = this.frame
    if (!target.closest(".tl__corner")) return
    this.cornerHeld = !!this.playing
    if (this.tlBodyTarget.scrollLeft) this.showFrom(0)
  }

  rulerBlurred() {
    this.cornerHeld = false
  }

  // The ruler's row scrolled by the browser, to show what's focused (nothing else scrolls it but levelRuler): the lanes
  // go along. In Safari that's some time after the focus.
  rulerScrolled() {
    const at = this.rulerBoxTarget.scrollLeft
    if (Math.abs(at - (this.rulerAt ?? 0)) < 1) return
    if (!this.playing) this.headHeld = this.frame
    this.showFrom(at)
  }

  // The view moved by the app, everything that goes by it with it
  showFrom(left) {
    this.scrollTimelineTo(left)
    this.timelineScrolled()
    this.placeBand()
  }

  // The ruler's row scrolled to where the lanes are
  levelRuler() {
    this.rulerBoxTarget.scrollLeft = this.tlBodyTarget.scrollLeft
    this.rulerAt = this.rulerBoxTarget.scrollLeft
  }

  // A scroll of the view from `from` to `to` (scrollLeft) pushes the playhead along the same way, by a share of it that
  // depends on how far the playhead is from the edge it's heading toward (only that edge: pushShare), and, paused, on
  // where it was when this scroll began (pushGesture: anew after a pause, or turning back). Taken a few px at
  // a time, so a jump (a click along the scrollbar) comes out as the same scroll done smoothly would. What's less than
  // a frame is kept for the next scroll (pushAt), so a slow scroll still moves it. A glide on its way (a click on the
  // timeline) is pushed as where it's going, and goes on there.
  pushBy(from, to) {
    const body = this.tlBodyTarget, store = this.store
    if (!store || !body.clientWidth || to === from) return
    if (this.rec?.on) this.rec.note("pushBy", { from, to, frame: this.frame })
    const view = this.viewWidth, fpp = store.fps / this.pps, end = this.px(Math.max(0, store.length - 1))
    const glide = this.glide, at = glide ? glide.target : this.frame
    const kept = this.pushAt
    const start = kept && kept.frame === at && kept.pps === this.pps ? kept.pos : this.px(at)
    let pos = start
    const steps = Math.ceil(Math.abs(to - from) / 4), step = (to - from) / steps
    // (scrolling on, the view goes right and everything in it left: it's heading for the left edge)
    const toEdge = x => (step > 0 ? x : view - x) / view
    const now = performance.now(), dir = Math.sign(step), g = this.pushGesture
    if (!g || g.dir !== dir || now - g.at > PUSH_GESTURE_MS) this.pushGesture = { dir, from: toEdge(pos - from) }
    this.pushGesture.at = now
    const d0 = this.pushGesture.from
    let left = from
    for (let i = 0; i < steps; i++) {
      pos += this.pushShare(toEdge(pos - left), d0) * step
      left += step
    }
    // never past the edge it's heading for (it can start nearer than that: it stays where it is on screen)
    const lo = to + (to > 0 ? HEAD_EDGE : 0), hi = to + view - HEAD_EDGE
    if (step > 0) pos = Math.max(pos, lo)
    else pos = Math.min(pos, hi)
    pos = Math.max(0, Math.min(end, pos))
    if (Math.abs(pos - start) < 1e-6) return // (not pushed: playing, in the middle; nothing to touch)
    // (to a whole frame, but at an edge toward the inside, so it isn't left just past it)
    let f = Math.round(pos * fpp)
    if (step > 0 && this.px(f) < lo) f = Math.ceil(lo * fpp)
    else if (step < 0 && this.px(f) > hi) f = Math.floor(hi * fpp)
    f = Math.max(0, Math.min(store.length - 1, f))
    this.pushAt = { pos, frame: f, pps: this.pps }
    if (glide) { glide.target = f; glide.near = Math.max(1, Math.abs(f - glide.x) / 100); return }
    const before = this.frame
    this.setFrame(f)
    // (playing: on from there, the time it's been going kept)
    if (this.playing && this.frame !== before) this.playClock = { t: this.playClock.t, frame: this.playClock.frame + (this.frame - before) }
  }

  // What share of a scroll the playhead's pushed by, d its distance from the edge it's heading toward (a share of the
  // view), d0 that distance when the scroll began. Paused: none at first, wherever it was, rising evenly to all of it
  // 5% from that edge; so it comes in toward that 5% more and more slowly, never quite reaching it. Nearer than 5%
  // (it began there), more than all of it, so it's carried back out to that line. Playing: none till it's within a quarter of the view of the edge, then slow at
  // first and quick near it, all of it again at 5%.
  pushShare(d, d0) {
    // (nearer the edge than that: more than all of it, so it's carried back out to the 5% line, twice the scroll's
    // speed at the very edge, easing to just the scroll's as it gets there)
    if (d <= PUSH_FULL) return 1 + Math.max(0, (PUSH_FULL - d) / PUSH_FULL)
    if (this.playing) {
      if (d >= PUSH_PLAYING) return 0
      return ((PUSH_PLAYING - d) / (PUSH_PLAYING - PUSH_FULL)) ** 2
    }
    if (d0 <= PUSH_FULL) return 1
    return Math.max(0, Math.min(1, (d0 - d) / (d0 - PUSH_FULL)))
  }

  // The playhead kept inside the view (playing carrying it toward an edge you're scrolling to, or a first scroll):
  // brought in to just inside it
  holdHead() {
    const body = this.tlBodyTarget, store = this.store
    if (!store || !body.clientWidth) return
    const view = this.viewWidth, at = body.scrollLeft
    const lo = at > 0 ? HEAD_EDGE : 0, hi = view - HEAD_EDGE
    const x = this.px(this.glide?.target ?? this.frame) - at
    if (x >= lo && x <= hi) return
    const perPx = store.fps / this.pps
    const f = x < lo ? Math.ceil((at + lo) * perPx) : Math.floor((at + hi) * perPx)
    this.glide = null
    this.playAfterGlide = false
    const before = this.frame
    this.setFrame(f)
    if (this.playing && this.frame !== before) this.playClock = { t: this.playClock.t, frame: this.playClock.frame + (this.frame - before) }
  }

  // Dragging the playhead pushes the view the way it's going, as scrolling pushes the playhead turned around: always
  // a little (a tenth of the drag), rising evenly to all of it 15% from the edge it's heading for. It stays under your
  // pointer. (What's less than a pixel is kept for the next move, dragScroll.)
  dragPush(clientX, dx) {
    const body = this.tlBodyTarget
    const view = this.viewWidth, max = body.scrollWidth - body.clientWidth
    if (!view || !dx || max <= 0) return
    const x = clientX - this.viewLeft
    const d = (dx > 0 ? view - x : x) / view
    const k = d <= DRAG_FULL ? 1 : Math.max(PUSH_MIN, 1 - (1 - PUSH_MIN) * (d - DRAG_FULL) / (1 - DRAG_FULL))
    const was = this.dragScroll != null && Math.abs(this.dragScroll - body.scrollLeft) < 1 ? this.dragScroll : body.scrollLeft
    let to = Math.max(0, Math.min(max, was + k * dx))
    // (going on, not past where the scene's end comes under the pointer: the playhead can't go further than that)
    if (dx > 0 && this.store) to = Math.min(to, Math.max(body.scrollLeft, this.px(this.store.length - 1) - x))
    this.dragScroll = to
    if (Math.abs(to - body.scrollLeft) < 0.01) return
    this.pageSlide = null
    this.viewSpring = null
    this.scrollTimelineTo(to)
    this.timelineScrolled() // (the names, the folding and the track's length: its own scroll, so no push)
  }

  // Playing, how near the right edge of the view the playhead gets before the view pages on, and where it lands from
  // the left after. Wider for a faster playhead (zoomed in), never more than a third of the view.
  headBuffers() {
    const view = this.viewWidth
    const play = Math.min(view / 3, 2 * Math.min(view / 6, Math.max(16, this.pps * 0.12)))
    return { play }
  }

  // The timeline's own scrollbars (they stand in for the system's): each thumb as long as the share of the timeline
  // in view, where the view is along it. Each frame, touching them only when something's changed.
  placeBars() {
    if (!this.hasVbarTarget) return
    const b = this.tlBodyTarget
    const key = `${b.scrollLeft}|${b.scrollTop}|${b.scrollWidth}|${b.scrollHeight}|${b.clientWidth}|${b.clientHeight}`
    if (key === this.barsKey) return
    this.barsKey = key
    for (const [bar, y] of [[this.vbarTarget, true], [this.hbarTarget, false]]) {
      const track = (y ? bar.clientHeight : bar.clientWidth) - 6 // (inside the groove's ends)
      const view = y ? b.clientHeight : b.clientWidth, all = y ? b.scrollHeight : b.scrollWidth
      const at = y ? b.scrollTop : b.scrollLeft
      const full = all - view <= 1
      const size = full ? track : Math.max(24, (track * view) / all)
      const pos = full ? 0 : ((track - size) * at) / (all - view)
      bar.classList.toggle("tl__scroll--full", full)
      const t = bar.firstElementChild.style
      if (y) { t.top = `${3 + pos}px`; t.height = `${size}px` } else { t.left = `${3 + pos}px`; t.width = `${size}px` }
      bar.bar = { track, size }
    }
  }

  // A press on a scrollbar: on its thumb, dragging it; elsewhere along it, the thumb jumps to be centred there, then
  // drags on. Its scroll is the timeline's own (scrollTimelineBy: the playhead's pushed along with it, as by the wheel).
  barDown(e) {
    if (e.button !== 0) return
    const bar = e.currentTarget, y = bar.dataset.axis === "y", b = this.tlBodyTarget
    this.placeBars()
    const { track, size } = bar.bar ?? {}
    const room = (y ? b.scrollHeight - b.clientHeight : b.scrollWidth - b.clientWidth)
    if (!track || room <= 1) return
    e.preventDefault()
    this.userScrolledRows()
    const per = room / Math.max(1, track - size) // scroll px per thumb px
    const r = bar.getBoundingClientRect()
    const along = ev => (y ? ev.clientY - r.top : ev.clientX - r.left) - 3
    const thumb = bar.firstElementChild
    if (e.target !== thumb) {
      const at = y ? b.scrollTop : b.scrollLeft
      const want = (along(e) - size / 2) * per
      this.scrollTimelineBy(y ? 0 : want - at, y ? want - at : 0)
    }
    let last = along(e)
    bar.classList.add("tl__scroll--dragging")
    try { bar.setPointerCapture(e.pointerId) } catch {}
    const move = ev => {
      const now = along(ev), d = (now - last) * per
      last = now
      this.userScrolledRows()
      if (d) this.scrollTimelineBy(y ? 0 : d, y ? d : 0)
    }
    const up = () => {
      bar.classList.remove("tl__scroll--dragging")
      bar.removeEventListener("pointermove", move)
      bar.removeEventListener("pointerup", up)
      bar.removeEventListener("pointercancel", up)
    }
    bar.addEventListener("pointermove", move)
    bar.addEventListener("pointerup", up)
    bar.addEventListener("pointercancel", up)
  }

  // The playhead going round a loop: not moved back across the timeline. A copy of it fades out where it was, and it
  // fades in at the loop's start; what it lit (the clips' fills) goes over at once, and the view, if the start's out
  // of it, jumps there instead of sliding.
  headJump() {
    if (still()) return
    for (const h of [this.playheadTarget, this.rulerHeadTarget]) {
      const ghost = h.cloneNode(true)
      ghost.removeAttribute("data-editor-target")
      h.after(ghost)
      ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, easing: "ease-out" }).onfinish = () => ghost.remove()
      h.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: "ease-in" })
    }
    this.element.classList.add("app--head-jump")
    this.headJumped = true
    requestAnimationFrame(() => requestAnimationFrame(() => this.element.classList.remove("app--head-jump")))
  }

  // The view moved from here by setting its scrollLeft (a zoom, a resize, a new scene): kept, as scrollTimelineTo
  // does, so the scroll event it makes isn't taken for yours (and doesn't push the playhead)
  ownScrolled() {
    const body = this.tlBodyTarget
    if (this.rec?.on && Math.abs(body.scrollLeft - (this.ownScrollLeft ?? NaN)) >= 1) this.rec.note("own-scrolled", { left: body.scrollLeft, was: this.ownScrollLeft ?? null })
    this.ownScrollLeft = body.scrollLeft
    this.headLeft = body.scrollLeft
    this.levelRuler()
  }

  // The view set from here (keepHead, a recipe's reveal): kept, so the scroll it makes isn't taken for yours
  scrollTimelineTo(left) {
    const body = this.tlBodyTarget
    if (this.rec?.on && Math.abs(left - body.scrollLeft) >= 1) this.rec.note("view-moved", { from: body.scrollLeft, to: left, by: this.tlGlide ? "glide" : this.scrubbing ? "scrub" : this.pageSlide ? "slide" : this.viewSpring ? "spring" : this.retiming?.bar ? "bar" : "other" })
    body.scrollLeft = Math.max(0, Math.min(left, body.scrollWidth - body.clientWidth))
    this.ownScrollLeft = body.scrollLeft
    this.headLeft = body.scrollLeft
    this.levelRuler()
  }

  // Each frame: the playhead kept in the view by moving the view. Playing, as the playhead comes to within the left
  // buffer of the right edge (headBuffers), the view slides on a whole view's width,
  // easing in and out, timed so the playhead, still moving, ends that same room from the left edge: the slide takes as
  // long as the playhead takes to go twice that. (Eased so, it
  // never comes nearer either edge than a few px on the way.) While you're scrolling, no slide: it's pushed as the
  // view goes (pushBy), and playing, kept inside it (holdHead). Otherwise (a jump, a glide, a loop going round, playing from out of view): it's
  // brought to a little way in from the left, sliding there briefly.
  keepHead(now) {
    const body = this.tlBodyTarget, store = this.store
    if (!store || !body.clientWidth) return
    const view = this.viewWidth
    // Scrolled away while it went round a loop: the view stays yours while it does (no push, no following), and once
    // it stops, the view springs back to it (releaseLoopView)
    const looping = this.playing && !!this.loop
    if (this.loopViewHeld && (!looping || this.loop.join() !== this.loopViewFor)) this.releaseLoopView()
    if (this.loopViewHeld) { this.pageSlide = null; this.headJumped = false; this.headX = this.px(this.frame) - body.scrollLeft; return }
    // (the view taken elsewhere on purpose: glideTimeline, pipHover; or left where a pip's press put it, till the
    // playhead moves)
    if (this.headHeld != null && (this.playing || this.headHeld !== this.frame)) this.headHeld = null
    if (!this.playing) this.cornerHeld = false
    if (this.tlGlide || this.pipFrom || this.zoomHeld || this.cornerHeld || this.headHeld != null) { this.pageSlide = null; this.viewSpring = null; this.headX = this.px(this.frame) - body.scrollLeft; return }
    if (this.viewSpring) return this.stepViewSpring(now)
    // (the playhead held under your pointer: the view's moved by the drag, dragPush, not slid from here)
    // (so too a play's edge held, retime: its drag reads the pointer against the track, and a view slid under it by
    // the playhead, playing on, ran the play's length away)
    if (this.scrubbing || (this.retiming?.dragging && !this.retiming.bar)) { this.pageSlide = null; this.headX = this.px(this.frame) - body.scrollLeft; return }
    // A run_time being changed in a bar (stretchTo), the playhead held on the play's end, which goes as it does: the
    // view isn't slid a whole view's width under the change (everything in it leaping away, and back as the value
    // comes back). It goes along just as far as the end passes its edge, so the end stays in sight.
    if (this.retiming?.bar && !this.playing) {
      this.pageSlide = null
      const x = this.px(this.frame), left = body.scrollLeft, room = Math.min(RETIME_EDGE, view / 4)
      const to = Math.max(0, Math.min(body.scrollWidth - body.clientWidth, x > left + view - room ? x - view + room : x < left + room ? x - room : left))
      if (Math.abs(to - left) >= 1) this.scrollTimelineTo(to)
      this.headX = x - body.scrollLeft
      return
    }
    const slide = this.pageSlide
    if (slide) {
      const u = slide.ms > 0 ? Math.min(1, (now - slide.t) / slide.ms) : 1
      const e = u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2
      this.scrollTimelineTo(slide.from + (slide.to - slide.from) * e)
      if (u >= 1) this.pageSlide = null
      return
    }
    // (paused, gliding somewhere: where it's going, so the view doesn't chase it on the way)
    const x = this.px(this.playing ? this.frame : this.glide?.target ?? this.frame), left = body.scrollLeft
    const jumped = this.headJumped // (round a loop, this frame: headJump)
    this.headJumped = false
    if (now - (this.scrolledAt ?? -Infinity) < 400) {
      if (this.playing) this.holdHead()
      this.headX = this.px(this.frame) - body.scrollLeft
      return
    }
    this.headX = x - left
    if (looping) {
      const a = this.px(this.loop[0]), b = this.px(this.loop[1])
      if (a >= left - 1 && b <= left + view + 1) {
        this.pageSlide = null
        this.headX = this.px(this.frame) - left
        return
      }
    }
    const { play: bl } = this.headBuffers()
    const speed = this.pps // px a second, playing
    const max = body.scrollWidth - body.clientWidth
    if (this.playing && x >= left + view - bl && x <= left + view && left < max - 1) {
      // (the track's right end near: the slide goes as far as there is)
      this.pageSlide = { from: left, to: Math.min(max, left + view), t: now, ms: ((2 * bl) / speed) * 1000 }
    } else if ((left > 0 && x < left + HEAD_EDGE) || x > left + view - HEAD_EDGE) {
      const to = Math.max(0, Math.min(max, x - (this.playing ? bl : view * 0.15)))
      if (Math.abs(to - left) < 1) return
      this.pageSlide = { from: left, to, t: now, ms: jumped || still() ? 0 : 220 }
    }
  }

  // A loop gone round with the view scrolled away from it, and now stopped. Let go to play straight on (endLoop): the
  // view springs to put the playhead a third of the way in from the left. Stopped any other way (paused, picked
  // elsewhere) with the playhead out of view: to whichever third of the view is nearer it (a third in from the side
  // it's off).
  releaseLoopView() {
    const letGo = this.loopLetGo || this.loopAtPress // (pressed ↻: the press itself already lets the loop go)
    this.loopViewHeld = false
    this.loopLetGo = false
    const body = this.tlBodyTarget
    const x = this.px(this.glide?.target ?? this.frame) - body.scrollLeft
    if (letGo) this.springView(1 / 3)
    else if (x < 0) this.springView(1 / 3)
    else if (x > this.viewWidth) this.springView(2 / 3)
  }

  // The view springs to put the playhead `at` (a share of the view) from its left, following it if it's playing.
  // Your own scroll, a glide of the view or a drag stops it.
  springView(at) {
    const body = this.tlBodyTarget
    this.pageSlide = null
    const target = this.springTarget(at)
    if (still()) { this.viewSpring = null; return this.scrollTimelineTo(target) }
    this.viewSpring = { at, err: body.scrollLeft - target, v: 0, t: performance.now() }
  }

  springTarget(at) {
    const body = this.tlBodyTarget
    return Math.max(0, Math.min(body.scrollWidth - body.clientWidth, this.px(this.glide?.target ?? this.frame) - this.viewWidth * at))
  }

  // (a spring on how far the view is from where it's going, so it follows a playing playhead and settles on it)
  stepViewSpring(now) {
    const sp = this.viewSpring, body = this.tlBodyTarget
    const dt = Math.min(0.05, Math.max(0, (now - sp.t) / 1000))
    sp.t = now
    const k = 140, c = 2 * Math.sqrt(k) * 0.85 // (a touch under critical: it arrives with a little life, barely past)
    sp.v += (-k * sp.err - c * sp.v) * dt
    sp.err += sp.v * dt
    const target = this.springTarget(sp.at)
    const done = Math.abs(sp.err) < 0.5 && Math.abs(sp.v) < 8
    this.scrollTimelineTo(done ? target : target + sp.err)
    if (done) this.viewSpring = null
    this.headX = this.px(this.frame) - body.scrollLeft
  }

  // A video's first whole bake sets what the slider's left end means (the whole video in view), keeping where the
  // slider is. Only then, not as plays are stretched, so the timeline doesn't rescale under a drag.
  savedZoom(id) {
    const at = id ? Number(load(zoomKey(id), ZOOM_DEFAULT)) : ZOOM_DEFAULT
    return Number.isFinite(at) ? Math.min(100, Math.max(0, at)) : ZOOM_DEFAULT
  }

  // The lanes run under the row labels, which stay pinned at their left (app.css .tl__names), so the timeline's body is
  // wider than its view: time 0 starts leadWidth in from its left. Scrolled along, the clips and the ruler run on
  // over the labels' width, still to be seen there, but the view that the playhead's kept in and the zoom measures is the part past
  // them: at scrollLeft n, what's drawn n px along the track is at the view's left edge (viewLeft, on screen).
  get leadWidth() {
    return this.hasLaneNamesTarget ? this.laneNamesTarget.clientWidth : 0
  }

  get viewWidth() {
    return this.tlBodyTarget.clientWidth - this.leadWidth
  }

  get viewLeft() {
    return this.tlBodyTarget.getBoundingClientRect().left + this.leadWidth
  }

  // The labels' width (app.css --names, grown by fitNames so long names are never hidden)
  get namesBase() {
    return this.namesWidth || (this.stacked ? 96 : 120)
  }

  // The view's width as if the labels had their resting width. A name widening (on hover) pushes time 0 along, but that
  // must not drive the zoom or what folds, or hovering a label would rescale and refold the whole timeline.
  tlViewWidth() {
    return this.tlBodyTarget.clientWidth - this.namesBase
  }

  // The width the zoom's shares are of: the timeline's visible part (less its right padding), or a guess before it's laid out
  zoomWidth() {
    const view = this.hasTlBodyTarget ? this.tlViewWidth() - 20 : 0
    return view > 100 ? view : 800
  }

  // The slider's place, at the timeline's width now (on the first bake, and when the timeline gets wider or narrower)
  fitZoom() {
    this.sayZoom()
    const pps = ppsFromSlider(Number(this.zoomTarget.value), this.zoomWidth())
    if (Math.abs(pps - this.pps) < 1e-6) return
    this.pps = pps
    this.timelineDirty = true
  }

  // The slider's value, read out: how many seconds the timeline's width shows (the same at any width), not its 0–100
  sayZoom() {
    const secs = 1 / ppsFromSlider(Number(this.zoomTarget.value), 1)
    const shown = secs < 10 ? Math.round(secs * 10) / 10 : Math.round(secs)
    this.zoomTarget.setAttribute("aria-valuetext", `Shows ${shown} second${shown === 1 ? "" : "s"} across`)
  }

  // The slider: it's on the timeline itself, just before 0s, so while it's in sight the view stays where it is and the
  // rest grows or shrinks to the right of 0s. (Zooming about anything else would scroll the slider out from under the
  // pointer.) Out of sight, worked from the keyboard: about the playhead when that's in view, else the middle of the view.
  zoom() {
    const body = this.tlBodyTarget
    const view = this.viewWidth
    const inSight = body.scrollLeft < this.leadWidth
    if (inSight && !this.zoomHeld) this.holdForZoom()
    const head = this.px(this.frame) - body.scrollLeft
    const anchor = inSight ? -body.scrollLeft : head >= 0 && head <= view ? head : view / 2
    const at = (body.scrollLeft + anchor) / this.pps
    this.pps = ppsFromSlider(Number(this.zoomTarget.value), this.zoomWidth())
    this.sayZoom()
    if (this.scene?.id) try { localStorage.setItem(zoomKey(this.scene.id), String(Math.round(Number(this.zoomTarget.value) * 10) / 10)) } catch { /* not kept: fine */ }
    if (!this.store) return
    this.renderTimeline()
    body.scrollLeft = Math.max(0, at * this.pps - anchor)
    this.sizeTrack()
    this.ownScrolled()
    this.draw()
  }

  // The view held where it is (keepHead) while the slider's held, playing or not: following the playhead would take the
  // slider away from the pointer. From the press (e), before it's moved, to that pointer's letting go; changed any other
  // way (a key), till that's done. Then it stays there till the playhead moves.
  holdForZoom(e = null) {
    if (e && e.button !== 0) return
    this.zoomHeld?.abort() // (a key's, and now it's pressed)
    const hold = this.zoomHeld = new AbortController()
    this.stopView()
    const letGo = ev => {
      if (e && ev.pointerId !== e.pointerId) return
      hold.abort()
      this.zoomHeld = null
      if (!this.playing) this.headHeld = this.frame
    }
    // (a drag that ends where it began makes no change)
    for (const type of e ? ["pointerup", "pointercancel"] : ["change", "pointerup", "pointercancel", "keyup"]) window.addEventListener(type, letGo, { capture: true, signal: hold.signal })
  }

  // The view's own moves stopped where they are: a glide, a slide, a spring
  stopView() {
    this.tlGlide = this.pageSlide = this.viewSpring = this.pipHome = null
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
    const clipSeen = c => this.px(c.end) > body.scrollLeft && this.px(c.start) < body.scrollLeft + this.viewWidth
    const seen = clips.length ? clips.some(c => clipSeen(c) && rowSeen(c.el.closest(".tl__lane"))) : rows.some(rowSeen)
    if (seen) return
    let left = body.scrollLeft, top = body.scrollTop
    if (clips.length && !clips.some(clipSeen)) left = Math.max(0, this.px(Math.min(...clips.map(c => c.start))) - this.viewWidth * 0.15)
    if (!rows.some(rowSeen)) {
      const r = rows.reduce((a, x) => (rowTop(x) < rowTop(a) ? x : a))
      const room = body.clientHeight
      top = rowTop(r) - Math.max(0, (room - r.offsetHeight) / 3) // a little way down, not jammed at the top
      top = Math.max(0, Math.min(top, body.scrollHeight - body.clientHeight))
    }
    // (the app's own move: not a scroll of yours that pushes the playhead; paused, the view stays there till it moves)
    if (!this.playing) this.headHeld = this.frame
    if (instant) { this.viewSpring = null; this.pageSlide = null; this.scrollTimelineTo(left); body.scrollTop = top }
    else this.glideTimeline(left, top)
  }

  // Mid-change, the timeline as it will be, straight away, instead of waiting for a bake (each step of a drag
  // interrupts the one before, so none lands until the pointer rests): the play's clips where its new run_time puts
  // them (retimeLayout), and everything drawn after it, along by as much as its end moved: clips, waits, plays, the
  // lines between them and their +s, groups' outlines, always_redraw lines, the picked play's bands and the scene's end.
  // The next bake draws them for real, the same.
  previewRetime() {
    const r = this.retiming
    const sec = r?.preview != null && this.tlSections?.[r.section] // held after release too, until the last bake lands
    if (!sec || !this.store) return
    const fps = this.store.fps
    const m = r.mix ?? 1, settled = (r.shown ?? r.preview) === r.preview && !r.dragging && m >= 1
    const secs = r.shown ?? r.preview
    // Every play on the same line changes with it: a play in a loop is one run_time, written once, each time round
    // drawn as a play of its own. Only the one dragged stretched (the others moved on, as long as they were) until the
    // bake landed with all of them stretched, the timeline leaping on by the rest. (One animation's own run_time, a
    // clip's edge, only its own play.)
    const lineOf = j => this.playEls?.find(p => p.section === j)?.line ?? this.tlSections[j]?.line
    const own = !r.clip && !!r.own
    const its = lineOf(r.section)
    // (not a wait() with a play on one line, nor two plays: `self.play(a); self.wait(1)` is a section each, its line
    // the same, and only the one dragged has its time written)
    const kind = j => !!this.tlSections[j]?.clips?.length
    const text = this.editor?.code.split("\n")[its - 1] ?? ""
    const lone = (text.match(/\bself\.(play|wait)\s*\(/g) ?? []).length <= 1
    const alike = r.clip || !lone ? [r.section] : this.tlSections.map((_, j) => j).filter(j => j === r.section || (lineOf(j) === its && kind(j) === kind(r.section)))
    const at = new Map(), ends = new Map(), finals = new Map()
    for (const j of alike) {
      const s = this.tlSections[j], lay = this.retimeLayout(j, secs, r.clip, settled, own)
      // (part way from where it was drawn, while it mixes in)
      for (const [c, [a, b]] of lay.at) at.set(c, m < 1 ? [c.start + (a - c.start) * m, c.end + (b - c.end) * m] : [a, b])
      ends.set(j, s.end + (lay.end - s.end) * m)
      finals.set(j, this.retimeLayout(j, r.preview, r.clip, false, own).end) // (what it says: the length it's going to)
    }
    const end = ends.get(r.section)
    r.end = end
    // How far on each frame goes: by every changed play that ends at or before it
    const moves = alike.map(j => [this.tlSections[j].end, ends.get(j) - this.tlSections[j].end])
    const delta = moves.reduce((a, [, d]) => a + d, 0)
    const off = f => moves.reduce((a, [e, d]) => (f >= e - 0.5 ? a + d : a), 0)
    const shift = f => f + off(f)
    // (a changed play: from where it now starts, as long as it's now; its clips by as much as it moved)
    const own0 = j => off(this.tlSections[j].start)
    const range = j => [this.tlSections[j].start + own0(j), ends.get(j) + own0(j)]
    r.drawn = range(r.section) // (where it's drawn)
    const span = (item, se) => {
      const [start, stop] = se ?? (ends.has(item.section) ? range(item.section) : [shift(item.start), shift(item.end)])
      item.el.style.left = `${this.px(start)}px`
      return Math.max(0, stop - start)
    }
    const shown = new Map()
    for (const c of this.clipEls ?? []) {
      const lay = at.get(c), o = ends.has(c.section) ? own0(c.section) : 0
      const se = lay ? [lay[0] + o, lay[1] + o] : [shift(c.start), shift(c.end)]
      shown.set(c, se)
      this.sizeClip(c, span(c, se))
    }
    for (const w of this.waitEls ?? []) w.el.style.width = `${this.px(span(w))}px`
    for (const n of this.blockedEls ?? []) {
      const len = span(n)
      const left = parseFloat(n.el.style.left) || 0
      if (left > 0) n.el.style.left = `${left - 1}px`
      n.el.style.width = `${this.px(len) + (left > 0 ? 1 : 0)}px`
    }
    for (const b of this.playEls ?? []) {
      if (finals.has(b.section)) b.dur.textContent = seconds(Math.round(((finals.get(b.section) - this.tlSections[b.section].start) / fps) * 10) / 10)
      this.sizePlay(b, span(b))
    }
    for (const d of this.dividerEls ?? []) span(d, ends.has(d.section) ? [range(d.section)[1], range(d.section)[1]] : null)
    // Groups round what's in them: in a changed play, from their clips where they are now
    for (const g of this.groupEls ?? []) {
      let se = null
      const groups = this.tlSections[g.section]?.groups ?? []
      if (ends.has(g.section)) {
        const inIt = c => { let k = c.group; while (k != null && k !== g.index) k = groups[k]?.parent; return k === g.index }
        const its = (this.clipEls ?? []).filter(c => c.section === g.section && inIt(c)).map(c => shown.get(c))
        if (its.length) se = [Math.min(...its.map(x => x[0])), Math.max(...its.map(x => x[1]))]
      }
      const b = this.tlSections[g.section]?.groups?.[g.index]
      if (!b) continue
      const [start, stop] = se ?? [shift(b.start), shift(b.end)]
      g.el.style.left = `${this.px(start) - g.pad}px`
      g.el.style.width = `${this.px(stop - start) + 2 * g.pad}px`
    }
    // always_redraw lines: from the end of the row's first clip to the end of the last play it's on screen through
    // (the scene's length as drawn, not the store's: mid-bake that's only as long as what's baked so far, and the
    // scene's end, and the ruler dimmed past it, would leap back there and creep on as it bakes)
    const length = (this.tlLength ?? this.store.length) + delta
    for (const d of this.redrawEls ?? []) {
      const outs = [...shown].filter(([c]) => c.lane === d.lane).map(([, se]) => se[1])
      const from = outs.length ? Math.min(...outs) : d.from, to = Math.min(shift(d.to), length)
      d.el.style.left = `${this.px(from)}px`
      d.el.style.width = `${this.px(Math.max(0, to - from))}px`
    }
    // The picked play's bands, and the scene's end, shaded past it (sizeTrack)
    const line = this.makeMenu?.playLine
    if (line != null) this.tlSections.filter(s => s.line === line).forEach((s, k) => {
      const b = this.colPicks?.[k], n = this.tlSections.indexOf(s)
      if (!b) return
      const [start, stop] = ends.has(n) ? range(n) : [shift(s.start), shift(s.end)]
      b.style.left = `${this.px(start)}px`
      b.style.width = `${Math.max(4, this.px(stop - start))}px`
    })
    for (const e of [this.waitsTarget, this.stripTarget]) { const x = e.querySelector(":scope > .tl__end"); if (x) x.style.left = `${this.px(length)}px` }
    for (const t of this.rulerTarget.children) t.classList.toggle("tl__tick--after", parseFloat(t.style.left) / this.pps * fps > length)
  }

  // After a clip-edge drag, once the last bake it set off has landed, the timeline draws from the bake again
  // A run_time's scrub in a bar that's closing: let go, as at the end of the drag
  letGoRetime() {
    if (!this.retiming?.dragging) return
    if (this.rec?.on) this.rec.note("letGoRetime")
    this.retiming.dragging = false
    this.easeRetime()
    this.endRetime()
  }

  // (Held until the scene's baked from the code as it is now, not just until nothing's baking: the last value's bake
  // may not have been asked for yet, and the timeline drawn from the one before would jump back, then on again. A
  // scene that won't run, or one stopped, lets it go: force.)
  endRetime(force = false) {
    if (this.rec?.on && this.retiming) this.rec.note("endRetime", { force, held: this.retiming.dragging ? "dragging" : this.busy ? "busy" : this.pendingCode != null ? "pending" : !force && !this.bakeIsCurrent() ? "bake not current" : null })
    if (!this.retiming || this.retiming.dragging || this.busy || this.pendingCode != null) return
    if (!force && !this.bakeIsCurrent()) return
    this.retiming = null
    this.timelineDirty = true
    this.dirty = true
  }

  // Drag a play's right edge (in the plays bar): rewrites run_time= (or wait()) on that line and re-bakes live
  retime(e) {
    e.stopPropagation()
    const rec = this.rec?.on ? this.rec : null
    rec?.note("retime", { section: e.params.section, button: e.button, x: e.clientX, drawnPlays: this.tlSections?.length ?? null, store: !!this.store, editor: !!this.editor, was: this.retiming ? { ...this.retiming, clip: this.retiming.clip?.id ?? null, naturals: undefined } : null })
    if (e.button > 0) return // (the main button's, as the panes' borders are: a right-drag isn't a retime)
    e.preventDefault()
    // The play as it's drawn (not the store's: a bake under way has only the plays baked so far, and the handle of
    // one further on did nothing until it caught up), on the line it's on now (moveLines)
    const drawn = this.tlSections?.[e.params.section]
    if (!drawn || !this.store || !this.editor) return
    const sec = { ...drawn, line: this.playEls?.find(p => p.section === e.params.section)?.line ?? drawn.line }
    const fps = this.store.fps
    // Grabbed again before the last drag's bake has landed: from the length it's shown at, held there (previewRetime),
    // not the one last baked, which it would spring back to
    // (any pass of the same line, as a loop draws it: previewRetime draws them all at the length it's going to)
    const was = this.retiming, wasLine = was && (this.playEls?.find(p => p.section === was.section)?.line ?? this.tlSections[was.section]?.line)
    const held = was && !was.clip && was.end != null && (was.section === e.params.section || wasLine === sec.line) ? was : null
    const d0 = held ? (held.end - this.tlSections[held.section].start) / fps : (sec.end - sec.start) / fps
    const track = this.timelineTarget
    const frameAt = x => ((x - track.getBoundingClientRect().left) / this.pps) * fps
    this.retiming = held
      ? { dragging: true, section: e.params.section, preview: d0, shown: d0, mix: held.mix ?? 1 }
      : { dragging: true, section: e.params.section, preview: null, mix: 0 }
    // Dragging the handle only resizes the play; clicking without dragging selects it on pointerup
    this.unpeek(false)
    this.clearTimer("value")
    this.editor.showValue(sec.line) // its run_time, lit up and in view while it changes
    const f0 = frameAt(e.clientX), line = sec.line, x0 = e.clientX
    let moved = false
    let last = Math.round(d0 * 10) / 10
    this.markTimed() // (held: its grip stays out)
    rec?.note("retime-begun", { section: e.params.section, line, held: !!held, d0, f0, x0, play: [sec.start, sec.end], pps: this.pps, fps, trackLeft: track.getBoundingClientRect().left, text: this.editor.code.split("\n")[line - 1] ?? null })
    document.body.classList.add("scrubbing")
    // No fixed upper bound, but the drag stops at the timeline's visible edge: to go further, scroll it and drag again
    const body = this.tlBodyTarget
    const move = ev => {
      const box = body.getBoundingClientRect()
      const x = Math.min(Math.max(ev.clientX, box.left), box.left + body.clientWidth - 1) // (over the labels too, where it can be grabbed)
      if (!moved && Math.abs(ev.clientX - x0) < 4) return // not a drag yet: let go here, it's a click
      if (!moved) sound("whisper", s => s.grab()) // (picked up: one sound, and one on letting go; none on the way)
      moved = true
      const exact = Math.max(0.1, d0 + (frameAt(x) - f0) / fps)
      rec?.note("retime-move", { cx: ev.clientX, x, exact, last, gone: !this.retiming, trackLeft: track.getBoundingClientRect().left, pps: this.pps })
      this.retiming.preview = this.retiming.shown = exact // (with the pointer, not eased; mixed in from as drawn)
      this.easeRetime()
      const next = Math.round(exact * 10) / 10
      if (next === last) return
      last = next
      const wrote = this.writeRunTime(line, next)
      rec?.note("retime-write", { line, secs: next, wrote, text: this.editor.code.split("\n")[line - 1] ?? null })
      if (!wrote) return
      this.markTimed() // (its run_time's written now: its grip stays)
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
      rec?.note("retime-up", { how: ev?.type ?? null, moved, last, d0, gone: !this.retiming })
      this.retiming.preview = last // land on the run_time actually written: eased onto it from where it was let go
      this.easeRetime()
      this.retiming.dragging = false
      this.markTimed()
      this.endRetime()
      this.editor.releaseWidth()
      this.after("value", VALUE_REST_MS, () => this.editor?.showValue(null)) // the light stays a moment after letting go
      // Let go of a drag: the pluck that ends a press (picked up, the press: one each, none on the way)
      if (moved && ev?.type === "pointerup") sound("whisper", s => s.release())
      // Clicked, not dragged: its play picked, as a click on the block is
      if (!moved && ev?.type === "pointerup") {
        this.editor.showValue(null)
        this.pickSound(e.target, () => this.openPlayMenu(line))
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
    // A play: its own run_time, as the code's read (not the first run_time= on the line, which may be one
    // animation's own: the play's handle then changed that animation alone, the timeline showing the whole play
    // stretched until the bake said otherwise). A wait: its time (setRunTime).
    const play = this.editor.animationsAt(line)?.play
    if (!play) return this.editor.setRunTime(line, secs)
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
      if (e.key === " " && e.currentTarget.contains(this.clickFocused)) return
      e.preventDefault()
      e.stopPropagation()
      return e.repeat ? undefined : this.pickSound(e.currentTarget, () => this.openPlayMenu(this.store?.sections[e.params.section]?.line))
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
    if (e.key === "Home") sound("whisper", s => s.tick(0))
    else detent(next * 10)
    this.retimeTo = { section: i, secs: next } // keys faster than the bakes count from what was last written
    this.retimeFocus = i
    const h = e.currentTarget
    h.setAttribute("aria-valuenow", String(next))
    h.setAttribute("aria-valuetext", `${next} second${next === 1 ? "" : "s"}`)
    h.closest(".tl__playblock")?.querySelector(".tl__playblock-dur")?.replaceChildren(seconds(next))
    this.clearTimer("value")
    this.editor.showValue(sec.line)
    this.after("value", VALUE_HOLD_MS, () => this.editor?.showValue(null))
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
    if (x < body.scrollLeft || x > body.scrollLeft + this.viewWidth - 40) this.scrollTimelineTo(x - this.viewWidth * 0.25)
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

  // Scrolls the code to a timeline selection's line and highlights it without moving the text cursor or taking focus.
  showPickedLine(line, opts) {
    this.pickedLine = line || null
    if (line) {
      this.cursorUnlit = true
      this.editor?.showLine(line, opts)
    }
    this.dirty = true
  }

  // Clicking a clip (see scrub) or a lane name: scrolls to and highlights its line in the code without moving the cursor.
  pickLine({ params: { line } }) {
    this.unpeek(false)
    this.showPickedLine(line, { still: true })
  }

  // Timeline -> code: the pointer over a clip or a lane name scrolls the code smoothly to its line and lights it up,
  // without moving the cursor; off the timeline, the code scrolls back to where it was. Delegated from the lanes and
  // names containers (not each clip), since the timeline rebuilds its clips under a resting pointer on every bake.
  peekTimeline(e) {
    if (e.pointerType === "touch" || this.retiming || !this.editor || this.picking) return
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
    this.clearTimer("peek")
    if (!line) return this.unpeekSoon()
    this.stopUnpeek()
    if (line === this.peekedLine) return
    this.after("peek", PEEK_REST_MS, () => this.peek(line))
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
    this.clearTimer("peek") // left before resting: that peek never happens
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
    this.clearTimer("peek")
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
    // The shared host owns the blob-wrap + revoke + init (the COEP workaround: an asset-served
    // module worker won't instantiate on this cross-origin-isolated page). The editor keeps its
    // own bespoke message loop — interrupt, progressive swap, stuck watch — via onMessage.
    this.worker = spawnPythonWorker({
      workerUrl: this.workerValue, manimUrl: this.manimValue, texUrl: this.texValue,
      interrupt: this.interrupt, onMessage: msg => this.onWorkerMessage(msg),
    })
  }

  // The style this scene renders in (Style tab), or null for manim's plain defaults.
  currentStyle() { return this.styleById?.get(this.styleId) || null }

  // That style as the JSON the bake wants (manim.py applies it), or null.
  currentStyleJson() {
    const p = renderPayload(this.currentStyle())
    return p ? JSON.stringify(p) : null
  }

  // The Style tab applied a style, or edited the one in use: follow it on the main stage (so the export matches too).
  styleChanged({ detail }) {
    const style = detail?.style ?? null
    if (style) this.styleById.set(style.id, style)
    if (detail?.apply) this.styleId = style?.id ?? null
    if ((style?.id ?? null) !== this.styleId) return // an edit to a style this video isn't using: nothing to redo
    clearTimeout(this.styleDebounce)
    this.styleDebounce = setTimeout(() => {
      this.readyStyleFont().then(() => { if (this.editor) this.requestRun(this.editor.code) })
    }, 350)
  }

  // The scene's style's font, loaded: drawn again with it, any widths measured in the font standing in for it forgotten.
  async readyStyleFont() {
    const style = this.currentStyle()
    if (!style) return
    const redraw = () => {
      this.renderer.widthCache.clear()
      this.thumbRenderer.widthCache.clear()
      this.dirty = true
    }
    await loadStyleFont(style, { onLate: redraw })
    redraw()
  }

  // preview: a menu choice pointed at. It shows like any other run, but isn't the scene's: nothing hears it rendered
  requestRun(code, preview = false) {
    if (this.rec?.on) this.rec.note("requestRun", { preview, busy: !!this.busy, ready: !!this.ready, seek: this.runSeek != null, chars: code?.length ?? null, same: code === this.store?.code })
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
    if (this.rec?.on) this.rec.note("requestSeek", { frame, busy: !!this.busy, seek: this.runSeek != null })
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
      if (this.rec?.on) this.rec.note("seek-begun", { id, frame: seek.frame, isNow: seek.code === this.editor?.code, pending: this.pendingCode != null })
      this.worker.postMessage({ type: "run", id, code: seek.code, fps: Number(this.fpsTarget.value), scene: this.sceneToPlay(), seek: seek.frame, style: this.currentStyleJson() })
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
    this.incoming.code = this.runCode // what it's a bake of
    if (this.rec?.on) this.rec.note("bake-begun", { id, preview: this.runIsPreview, isNow: this.runCode === this.editor?.code })
    this.worker.postMessage({ type: "run", id, code: this.pendingCode, fps: Number(this.fpsTarget.value), scene: this.sceneToPlay(), style: this.currentStyleJson() })
    this.watchStuck(id)
    this.pendingCode = null
  }

  // A whole bake landed (msg: the worker's "done"), the incoming store now the one shown
  landBake(msg) {
    this.clearTimer("error")
    this.incoming.done = true
    this.store = this.incoming
    if (this.rec?.on) this.rec.note("bake-landed", { id: this.store.runId, length: this.store.length, plays: this.store.sections?.length ?? null, isNow: this.store.code === this.editor?.code, retiming: !!this.retiming })
    this.setFrame(this.frame) // a shorter bake than where the playhead was: it comes back to the new end
    // The error you heard, fixed: the same two bells, stepping back up
    if (this.errorHeard && !this.runIsPreview && this.errorTarget.classList.contains("app__error--on")) sound("soft", s => s.chime([-1, 1], .1), { key: "error-resolved", gap: 600 })
    this.clearError()
    // An open bar's values that are read off the bake (where a thing starts) show it now, unless a value in it
    // is being typed or dragged: the bar opened by a stage drag came up before its bake and said "(0, 0)"
    for (const m of [this.makeMenu, this.editMenu]) {
      if (m?.isConnected && !m.inert && !m.querySelector(".tl__arg-input") && !document.documentElement.classList.contains("scrubbing-value")) {
        if (this.rec?.on && m.refreshArgs) this.rec.note("args-refreshed", { menu: m === this.editMenu ? "edit" : "make", held: document.documentElement.classList.contains("scrubbing-value"), retiming: this.retiming ? { bar: !!this.retiming.bar, dragging: !!this.retiming.dragging } : null })
        m.refreshArgs?.()
        this.refreshLead(m)
      }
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
        this.ownScrolled()
      }
      this.zoomFitFor = key
      this.fitZoom()
    }
    if (this.view === "home") this.renderHome()
    // (the shroud's: the bake of the code under it, not the last scene's finishing as it went up)
    if (this.shrouded()) { if (this.runCode === this.editor?.code) this.revealPending = true }
    else if (this.view !== "home") this.startAura() // (opened from home: the first video's in)
    if (!this.runIsPreview) this.dispatch("rendered", { detail: { code: this.runCode, frames: msg.frames } })
    if (!this.runIsPreview) this.keepThumb()
    if (!this.runIsPreview && this.showAdded) this.showAddedPart()
    else if (!this.runIsPreview && this.editMenu) this.loopEdited({ autoplay: this.playing || this.playAfterGlide })
    else if (this.previewing) this.loopPreview()
  }

  // The preview's bake is of the code just written (a pending clip clicked, say: the animation it previewed taken):
  // it's the scene's bake now, at once, not baked again, which took a second or more with the clip still drawn as
  // only previewed and its bar not yet open. (Not one cut short, or of other code: that bakes as ever.)
  adoptPreview() {
    const st = this.store
    if (!st?.done || !st.preview || !st.landed || st !== this.incoming || this.busy || st.code !== this.editor?.code) return false
    clearTimeout(this.debounce) // (the edit's own bake: the same code, already baked)
    if (this.pendingCode === st.code) this.pendingCode = null
    st.preview = false
    this.runIsPreview = false
    this.runCode = st.code
    this.timelineSig = null // drawn again: as the scene's now, not the preview's
    this.landBake({ type: "done", id: st.id, ...st.landed })
    return true
  }

  onWorkerMessage(msg) {
    switch (msg.type) {
      case "ready":
        if (this.rec?.on) this.rec.note("worker-ready", { pending: this.pendingCode != null, pendingSeek: !!this.pendingSeek })
        this.ready = true
        this.dispatchRun()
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
        if (this.store !== this.incoming && (!this.store || (this.store.code !== this.runCode && this.incoming.length > this.frame))) {
          this.store = this.incoming
          if (this.rec?.on) this.rec.note("bake-part-shown", { id: msg.id, length: this.incoming.length, plays: this.incoming.sections?.length ?? null, frame: this.frame })
          this.setFrame(this.frame)
          this.dropPoster()
        }
        // The timeline waits for the whole bake (a part-baked one would blink clips out and back), unless it has
        // nothing to show yet
        if (!this.timelineSig) this.timelineDirty = true
        this.dirty = true
        return
      case "done":
        if (this.rec?.on) this.rec.note("worker-done", { id: msg.id, runSeq: this.runSeq, seek: this.runSeek != null, lands: !this.runSeek && msg.id === this.runSeq && !!this.incoming, pending: this.pendingCode != null, pendingSeek: !!this.pendingSeek, retiming: !!this.retiming })
        this.busy = false
        this.unstuck()
        if (this.runSeek) {
          this.runSeek = null
          return this.dispatchRun()
        }
        if (msg.id === this.runSeq && this.incoming) {
          this.incoming.landed = { scenes: msg.scenes, scene: msg.scene, frames: msg.frames } // (adoptPreview's)
          this.landBake(msg)
        }
        this.dispatchRun()
        this.endRetime()
        return
      case "cancelled":
        if (this.rec?.on) this.rec.note("bake-cancelled", { id: msg.id, runSeq: this.runSeq, stopping: !!this.stopping })
        this.busy = false
        this.runSeek = null
        this.unstuck()
        if (this.stopping) { // Stop pressed: what was running when it stopped
          this.stopping = false
          if (this.shrouded()) this.liftShroud() // (not a bake cut short for a newer one: the shroud waits for that)
          this.showError(msg.line ? "Stopped: this line was still running. A loop that never ends?" : "Stopped: the scene never finished. A loop that never ends?", msg.line, msg.traceback ?? "")
          this.endRetime(true)
        }
        this.dispatchRun()
        this.endRetime()
        return
      case "error":
        if (this.rec?.on) this.rec.note("bake-error", { id: msg.id, runSeq: this.runSeq, line: msg.line ?? null, message: String(msg.message ?? msg.error ?? "").slice(0, 300) })
        this.busy = false
        this.unstuck()
        if (this.runSeek) { this.runSeek = null; return this.dispatchRun() } // a value mid-scrub that doesn't run: the bake says why
        if (msg.id === this.runSeq || msg.id === -1) this.showErrorWhenQuiet(msg)
        // (a scene that doesn't run: shown as it is, the error saying why; not the last scene's, as the shroud went up)
        if (this.shrouded() && (msg.id === -1 || (msg.id === this.runSeq && this.runCode === this.editor?.code))) this.liftShroud()
        this.dispatchRun()
        this.endRetime(true)
        return
    }
  }

  // A bake that's gone quiet (no frame for STUCK_MS) says so in the error bar, with Stop: until then the old bake
  // stays on screen and in the timeline as if it were this code's
  watchStuck(id) {
    clearTimeout(this.stuckTimer)
    this.stuckTimer = setTimeout(() => {
      if (!this.busy || this.runSeq !== id || this.runSeek) return
      this.clearTimer("error")
      this.showError("Still running, with nothing new for 5 seconds. A loop that never ends?", null, "")
      this.errorTarget.classList.add("app__error--stuck")
      const stop = el("button", "app__error-stop", "Stop")
      stop.type = "button"
      stop.addEventListener("click", e => { e.stopPropagation(); if (this.busy) sound("soft", s => s.press()); this.stopRun() })
      this.errorTarget.querySelector(".app__error-head").append(stop)
      if (this.shrouded()) this.liftShroud() // (its Stop is under the shroud)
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
    this.clearTimer("error")
    const show = () => {
      // An error your edit made, as it shows (not one already showing, nor one on opening a scene): two bells
      // stepping down, quiet. Heard, so its going away can be heard too (the bake done)
      const fresh = !this.errorTarget.classList.contains("app__error--on")
      if (fresh && !this.shrouded() && Date.now() - (this.editedAt ?? 0) < ERROR_QUIET_MS + 8000) {
        sound("whisper", s => s.chime([1, -1], .12), { key: "error", gap: 1500 })
        this.errorHeard = true
      }
      this.showError(message, line, traceback)
      this.dispatch("failed", { detail: { message, line } })
    }
    const wait = ERROR_QUIET_MS - (Date.now() - (this.editedAt ?? 0))
    if (wait > 0) this.after("error", wait, show)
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
        // Fixed for you: a little pop (a whole new scene, bells writing themselves on)
        sound("notable", s => fix.at === null ? s.write(.7) : s.arrive())
        this.editor?.view.dispatch({ changes: fix.changes })
        const at = fix.at === null ? /^class\s/m.exec(this.editor?.code ?? "") : null
        this.editor?.placeCursor(at ? this.editor.view.state.doc.lineAt(at.index).number : fix.at ?? line)
      })
      head.append(use)
    }
    if (line) head.addEventListener("click", e => {
      if (e.target.closest(".app__error-caret, .app__error-fix")) return
      if (!this.element.classList.contains("app--error-open") || e.target.closest(".app__error-text")) sound("whisper", s => s.tick(1), { key: "error-bar", gap: 200 })
      this.editor?.placeCursor(line)
    })
    const had = box.contains(document.activeElement)
    box.replaceChildren(head, el("pre", null, traceback))
    // Rebuilt under the keyboard (Stop pressed, and the stopped line said in its place): focus stays in the bar, on
    // its message (which goes to the line), not lost on the page with the button it was on
    if (had && !box.contains(document.activeElement)) (line ? text : caret).focus({ preventScroll: true })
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
    sound("whisper", s => s.tick(open ? 0 : 2), { key: "error-bar", gap: 200 }) // (opening up, closing down)
    this.errorTarget.querySelector(".app__error-caret")?.setAttribute("aria-expanded", String(!open))
  }

  clearError() {
    this.errorHeard = false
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
    // The inspector belongs to the code view's timeline: it goes with it, at once (there's nothing left to slide over)
    this.closeAddMenu(true)
    this.closeEditMenu(true)
    this.closeMakeMenu(true)
    if (view === "code") requestAnimationFrame(() => this.placePluses()) // laid out again now the timeline shows
    if (view === "style") this.dispatch("switched", { detail: { id: this.scene.id, styleId: this.styleId, code: this.editor?.code ?? null } })
    if (view === "proof") this.endProofAura()
    // Home hides the video: it stops there, so going back into the scene doesn't find it playing on by itself
    if (view === "home") { if (this.playing) this.setPlaying(false); this.renderHome() }
    else this.editor?.view.requestMeasure()
    // (opened from home, with no shroud: the aura's first showing, once there's a video to play)
    if (view !== "home" && !this.shrouded() && this.store) this.startAura()
    this.placeAura()
  }

  renderHome() {
    // Muted subtext: how long the scene runs, and how long you've spent making it.
    const runs = this.store?.length ? `${(this.store.length / this.store.fps).toFixed(1)}s long` : null
    const spent = this.scene?.seconds ? `${duration(this.scene.seconds)} spent` : null
    const edited = this.editedAt ? `edited ${ago(this.editedAt)}` : null
    this.resumeMetaTarget.textContent = [runs, spent, edited].filter(Boolean).join(" · ") || "a fresh scene"

    // The scrubber spans the whole scene; the preview advances on its own (stepHome) and the thumb follows it.
    if (this.hasScrubTarget) this.scrubTarget.max = String(Math.max(0, (this.store?.length ?? 1) - 1))
    this.homeClock = null // re-anchor the preview clock to wherever the frame is now
    this.drawHomeThumb()
  }

  // The home preview plays by itself: each frame, advance homeFrame (unless the scrubber's being dragged) and redraw.
  stepHome(now) {
    if (this.view !== "home") return
    const store = this.store
    if (!store || !store.length || !this.hasThumbTarget) return
    if (this.homeDragging) { this.homeClock = null; return }
    if (!this.homeClock) this.homeClock = { t: now, frame: this.homeFrame ?? 0 }
    let f = this.homeClock.frame + Math.floor((Math.max(0, now - this.homeClock.t) / 1000) * store.fps)
    if (f >= store.length) {
      if (store.done) { f = 0; this.homeClock = { t: now, frame: 0 } } // loop from the top
      else { f = store.length - 1; this.homeClock = { t: now, frame: f } } // hold while the rest bakes
    }
    if (f === this.homeFrame) return
    this.homeFrame = f
    if (this.hasScrubTarget) this.scrubTarget.value = String(f)
    this.drawHomeThumb()
  }

  drawHomeThumb() {
    if (!this.hasThumbTarget || !this.store?.length) return
    const { width } = this.thumbTarget.getBoundingClientRect()
    if (!width) return
    this.thumbRenderer.resize(Math.floor(width), Math.floor((width * 9) / 16))
    const f = Math.min(this.store.length - 1, Math.max(0, this.homeFrame ?? 0))
    const frame = this.store.frames[f]
    this.thumbRenderer.setBodyFont(this.store.font ?? "") // the style's, as on the stage
    if (frame) this.thumbRenderer.draw(frame, this.store.strings, this.store.background, { hoverLine: null })
  }

  // Dragging the scrubber seeks the preview; letting go, it keeps playing from there (homeClock re-anchors in stepHome).
  scrubFrame(value) {
    return Math.min(this.store?.length ? this.store.length - 1 : 0, Math.max(0, parseInt(value, 10) || 0))
  }
  homeScrubStart() { this.homeDragging = true }
  homeScrub({ target }) { this.homeDragging = true; this.homeFrame = this.scrubFrame(target.value); this.drawHomeThumb() }
  homeScrubEnd({ target }) { this.homeFrame = this.scrubFrame(target.value); this.homeDragging = false; this.homeClock = null; this.drawHomeThumb() }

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
    // (not playing by itself: opened, it's there at its start, ready, as a scene you open is)
    if (EXAMPLES[name]) this.replaceCode(EXAMPLES[name], { play: false })
  }

  // Your other scenes, newest first, to switch to. Example scenes (FeatureDemo) stay available even after you've
  // made more than five scenes of your own.
  renderOthers() {
    const rest = this.scenes.filter(s => s.id !== this.scene.id)
    const others = [...rest.slice(0, 5), ...rest.slice(5).filter(s => s.example)]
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
      b.setAttribute("aria-label", b.title) // (its two spans would read run together: "Scene1d ago")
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
      sound("whisper", s => s.press()) // (armed: one more to do it)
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
      sound("soft", s => s.chime([3, 1], .12)) // (something didn't go: two bells, falling)
      return
    }
    const scene = await response.json()
    button.disabled = false // (this scene's own button stays, not drawn again as the cards are: ready for next time)
    try { localStorage.removeItem(THUMB_KEY + id) } catch {} // its picture was of the old code
    this.scenes = this.scenes.map(s => (s.id === id ? { ...s, name: scene.name, edited_at: scene.edited_at } : s))
    if (id === this.scene.id) {
      this.scene.base = scene.edited_at
      this.editedAt = Date.parse(scene.edited_at)
      this.cursorLine = null
      this.laneOrder = this.laneOrderFor = null
      this.opening = true // the code as the server has it now: not an edit to save
      this.auraRang = false
      // (paused at its start: reset from Home, it'd otherwise be playing already when you go back into it)
      try { this.replaceCode(scene.code, { play: false }) } finally { this.opening = false }
    }
    this.renderOthers()
    // Back as it was made: four bells falling home (unless the open scene's first play just rang out for it)
    if (!(id === this.scene.id && this.auraRang)) sound("notable", s => s.chime([5, 4, 2, 0], .07))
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
      r.setBodyFont(store.font ?? "")
      r.draw(store.frames[store.length - 1], store.strings ?? [], store.background ?? "#000", {})
      localStorage.setItem(THUMB_KEY + id, canvas.toDataURL("image/jpeg", 0.7))
    } catch {} // storage full or the frame unreadable: the card keeps its plain picture
  }

  // Before another scene takes this one's place: what's unsaved is saved. If it can't be (offline, or changed in
  // another tab), you're asked, as signing out does, since switching drops it. Whether to go ahead.
  async mayLeaveScene() {
    await this.save()
    if (!this.unsaved) return true
    if (!confirm("Your latest changes to this scene couldn’t be saved. Leave it anyway, and lose them?")) return false
    this.unsaved = this.saveFailed = false
    this.retryIn = 0
    clearTimeout(this.saveTimer)
    this.clearTimer("retry") // (else it'd save the scene that comes next, as if you'd edited it)
    return true
  }

  // A blank scene, named apart from your others (Scene2, Scene3, …: its class is its name)
  async newScene(e) {
    if (!await this.mayLeaveScene()) return
    const taken = new Set([...(this.scenes ?? []).map(s => s.name), this.sceneName].filter(Boolean))
    let k = Math.max(2, (this.scenes?.length ?? 0) + 1)
    while (taken.has(`Scene${k}`)) k++
    if (!pressable(e)) sound("notable", s => s.arrive()) // a new scene: a little pop (a button sounds itself)
    this.shroudByUser = true
    const blank = BLANK.replace("class MyScene", `class Scene${k}`)
    this.switchTo({ id: null, code: blank })
    // Not saved until it's changed: a "New scene" clicked and left alone isn't one more blank scene in your list for
    // good (there's no deleting one). The first edit makes it (save's POST)
    this.shroud()
    this.opening = true
    try { this.replaceCode(blank, { play: false }) } finally { this.opening = false }
  }

  async openScene({ params: { id }, currentTarget }) {
    // (the one you're leaving stops now: not playing on under the shroud while it saves and the next one comes)
    if (this.playing) this.setPlaying(false)
    await this.save()
    const scene = await fetch(`${this.scenesUrlValue}/${id}`, { headers: { Accept: "application/json" } })
      .then(response => (response.ok ? response.json() : null)).catch(() => null)
    if (!scene) { sound("soft", s => s.chime([3, 1], .12)); return this.setSaved("couldn’t open that scene", "red") }
    if (!await this.mayLeaveScene()) return // (after it's here: nothing's lost for a scene that didn't come)
    if (!pressable({ currentTarget })) sound("soft", s => s.wake()) // another scene: a low bell under a breath of air (a button sounds itself)
    this.shroudByUser = true
    this.shroud()
    this.switchTo(scene)
    this.cursorLine = scene.cursor_line ?? null
    this.laneOrder = this.laneOrderFor = null // another scene: its rows in their own order
    this.editedAt = Date.parse(scene.edited_at)
    // Opening isn't an edit: no save, and it stays where it is in your list. Nor does it play by itself: it's there
    // at its start, ready, the button's aura asking
    this.opening = true
    try { this.replaceCode(scene.code, { play: false }) } finally { this.opening = false }
    if (this.cursorLine) this.editor.revealLine(this.cursorLine)
  }

  switchTo(scene) {
    this.scene = { id: scene.id ?? null, status: scene.status ?? "making", seconds: scene.seconds ?? 0, base: scene.edited_at ?? null, example: !!scene.example }
    // Each scene keeps its own style; the bake that follows (replaceCode) renders it.
    this.styleId = scene.style_id ?? null
    this.readyStyleFont()
    this.conflict = null
    this.cursorMoved = false
    this.showSceneInUrl()
    this.renderOthers()
    this.setSaved("saved", "green")
    this.showShip()
    // So whatever goes by the open scene catches up now: its time (heartbeat_controller), its look (style_controller)
    this.dispatch("switched", { detail: { id: this.scene.id, styleId: this.styleId } })
  }

  // ---------------------------------------------------------------------------
  // Export: the whole video, every scene in order, as an MP4 (editor/exporter)
  // ---------------------------------------------------------------------------

  // What a video is called when saved: the scene's (its class, as in the header), not "video"
  videoName() {
    return (this.sceneName || this.sceneNameTargets[0]?.textContent || "").trim().replace(/[^\w.-]+/g, "_") || "video"
  }

  openExport() {
    sound("soft", s => s.plink(0))
    if (!this.exporting) this.exportProgressTarget.textContent = ""
    this.exportDialogTarget.showModal()
  }

  closeExport() {
    sound("whisper", s => s.press(), { key: "dismiss", gap: 200 })
    this.exportDialogTarget.close() // one already going goes on: the Export button says how it's getting on
  }

  changeResolution() {
    sound("whisper", s => s.tick(this.resolutionTarget.selectedIndex))
    try { localStorage.setItem(RESOLUTION_KEY, this.resolutionTarget.value) } catch { /* not kept: fine */ }
  }

  // The export dialog's Export MP4: every scene in the file at the size and frame rate picked, downloaded. Its
  // progress is said in the dialog and on the Export button, so it can be closed while it goes.
  async exportVideo() {
    if (this.exporting || !this.editor) return
    this.exporting = true
    sound("notable", s => s.launch()) // off it goes: a sparkle up
    const button = this.exportButtonTarget, go = this.exportGoTarget
    clearTimeout(this.exportedTimer)
    const say = text => { this.exportProgressTarget.textContent = text; button.textContent = text }
    const code = this.editor.code, look = this.currentStyleJson()
    const scene = this.scene
    const name = this.videoName() // now: another scene opened while it renders doesn't rename this one's file
    button.disabled = go.disabled = true
    this.fpsTarget.disabled = this.resolutionTarget.disabled = true
    try {
      const { exportVideo } = await import("editor/exporter")
      const { blob, seconds } = await exportVideo({
        code, workerUrl: this.workerValue, manimUrl: this.manimValue, texUrl: this.texValue,
        fps: Number(this.fpsTarget.value), height: Number(this.resolutionTarget.value), style: this.currentStyle(), onProgress: say,
      })
      // Kept for shipping: what was exported, from which code and in which style
      this.exported = { blob, seconds, code, look, sceneId: scene.id }
      this.dispatch("exported", { detail: this.exported })
      const link = document.createElement("a")
      link.href = URL.createObjectURL(blob)
      link.download = `${name}.mp4`
      link.click()
      sound("big", s => s.burst(.6)) // made: a rush of air and a chord
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
      this.exportProgressTarget.textContent = `Exported ${seconds.toFixed(1)}s as ${name}.mp4`
      button.textContent = `Exported ${seconds.toFixed(1)}s`
      // Said a moment, then it's the button again (else it reads "Exported" for good, edits and all)
      this.exportedTimer = setTimeout(() => { if (!this.exporting) button.textContent = "Export" }, 3000)
    } catch (error) {
      sound("soft", s => s.chime([3, 1], .12))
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
    sound("soft", s => s.plink(1))
    this.shipDialogTarget.showModal()
    this.shipNoteTarget.focus()
  }

  closeShip() {
    if (this.shipping) return
    sound("whisper", s => s.press(), { key: "dismiss", gap: 200 })
    this.shipDialogTarget.close()
  }

  async ship() {
    if (this.shipping || this.exporting) return
    const scene = this.scene
    const note = this.shipNoteTarget.value.trim()
    if (!note) { sound("whisper", s => s.note(-5), { key: "nope", gap: 400 }); return this.shipNoteTarget.focus() }
    this.shipping = true
    sound("notable", s => s.launch())
    this.shipGoTarget.disabled = true
    const progress = text => { this.shipProgressTarget.textContent = text }
    try {
      await this.save()
      // Shipping locks the scene, so the code it keeps has to be the code in the video
      if (this.unsaved) throw new Error("Your latest changes aren’t saved yet, so it can’t ship. Try again once they are.")
      const code = this.editor.code, look = this.currentStyleJson(), made = this.exported
      const base = scene.base, styleId = this.styleId // the server ships it only if it's still this version (Scene#ship!)
      let video = made?.code === code && made.look === look && made.sceneId === scene.id ? made.blob : null
      if (!video) {
        const { exportVideo } = await import("editor/exporter")
        ;({ blob: video } = await exportVideo({ code, workerUrl: this.workerValue, manimUrl: this.manimValue, texUrl: this.texValue, fps: Number(this.fpsTarget.value), style: this.currentStyle(), onProgress: progress }))
      }
      progress(`uploading ${(video.size / 1e6).toFixed(1)} MB`)
      const form = new FormData()
      form.append("video", video, `${this.videoName()}.mp4`)
      form.append("note", note)
      form.append("base", base ?? "")
      form.append("style_id", styleId ?? "")
      const response = await fetch(`${this.scenesUrlValue}/${scene.id}/ship`, {
        method: "POST", body: form,
        headers: { Accept: "application/json", "X-CSRF-Token": document.querySelector("meta[name=csrf-token]")?.content },
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error ?? `couldn't ship (${response.status})`)
      Object.assign(scene, { status: body.status, seconds: body.seconds })
      this.shipping = false
      // Shipped: the biggest moment there is. The pond's landing, and bells climbing after it
      sound("big", s => { s.land(); s.rise(5) })
      this.shipDialogTarget.close()
      if (scene === this.scene) this.showShip()
      this.dispatch("shipped", { detail: { id: scene.id } })
    } catch (error) {
      sound("soft", s => s.chime([3, 1], .12))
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
    if (response.ok) { this.scene.status = "approved"; this.showShip(); sound("notable", s => s.chime([0, 2, 4, 5, 7], .07)) }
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
    this.clearTimer("retry")
    if (!this.editor || !(this.unsaved || (this.cursorMoved && this.scene.id))) return this.saving
    // A shipped video stays as it shipped
    if (this.scene.status !== "making") { this.unsaved = this.cursorMoved = false; return this.saving }
    const scene = this.scene
    const edit = { code: this.editor.code, cursor_line: this.cursorLine }
    this.unsaved = this.cursorMoved = false
    const turn = this.saveTurn = (this.saveTurn || 0) + 1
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
      if (this.saveFailed && scene === this.scene) sound("whisper", s => s.chime([1, 3], .1)) // saving again: two bells up
      this.saveFailed = false
      this.retryIn = 0
      scene.base = saved.edited_at
      if (!scene.id) {
        scene.id = saved.id
        forget(OLD_KEYS)
        if (scene === this.scene) { this.dispatch("switched", { detail: { id: scene.id, made: true } }); this.showShip() }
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
      if (turn !== this.saveTurn) return // a later save is queued behind this one, with all of it: that one's result counts
      this.unsaved = true
      if (!this.saveFailed && !keepalive) sound("soft", s => s.chime([3, 1], .12)) // (once, as it starts failing: not each retry)
      this.saveFailed = true
      this.retryIn = Math.min(60, (this.retryIn || 2.5) * 2)
      this.after("retry", this.retryIn * 1000, () => this.save())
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

  replaceCode(code, { play = true } = {}) {
    if (!this.editor) return
    this.loopViewHeld = this.loopLetGo = false // (the last scene's view, scrolled away from its loop: gone with it)
    this.viewSpring = null
    this.pushAt = this.pushGesture = null
    this.errorHeard = false // (an error heard in the code that's going: its bar clearing isn't a fix)
    this.sceneName = null
    this.playedScene = null // another file: its own last class, until one is chosen
    // (a recipe added, or a clip just made, waiting for its bake to show it: that was the code going, not this; its
    // bake landing on this code would play it from there, or open a bar on it)
    this.showAdded = null
    this.newClip = this.editNewClip = this.editNewPlay = null
    this.clearTimer("newClip")
    // Its name from its class at once, not when (if) it first bakes: else the last scene's stays, or "scene"
    const name = /^class\s+(\w+)\s*\(/m.exec(code)?.[1]
    if (name) {
      this.sceneNameTargets.forEach(t => t.textContent = name)
      document.title = `${name} · Manimator`
    }
    this.pendingRestore = null
    this.editor.setDoc(code)
    this.setFrame(0)
    this.setPlaying(play)
  }

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------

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

  toggle(e) {
    // Looping when it was pressed (the press itself has already made it the preview's play, with no loop): a
    // pointer's press on this button only, used once (a key's click has detail 0)
    const atPress = this.loopAtPress && e?.detail > 0
    this.loopAtPress = false
    if (atPress || this.loopShown) return this.userToggle(true)
    this.userToggle()
  }

  // Played or paused by a person (the button, Space, ⌘/Ctrl+Enter): a soft upward flick for go, a wooden tock for stop.
  // Not in setPlaying, which stops at the end, for a scrub, an edit… by itself. The first play of a scene has the
  // aura's flourish instead (auraOut). Letting go of a loop (`loose`) runs on up a little further.
  userToggle(loose = false) {
    this.auraRang = false
    if (loose) this.endLoop()
    else this.setPlaying(!this.playing)
    if (this.auraRang) return
    // (from where the playhead is: low at the start, higher toward the end)
    const at = this.timeStep(this.frame)
    sound("whisper", s => this.playing ? s.flick(loose ? [at, at + 2, at + 3] : [at, at + 2]) : s.press(), { key: "play", gap: 120 })
  }

  // Musical, as the onboarding is (editor/sounds.js): each lane its own note, down the lanes up the scale; a moment of
  // the video its note by how far along it is; and left to right on screen, the sound a little left to right.
  laneStep(name) {
    const i = (this.laneData ?? []).findIndex(l => l.name === name)
    return i < 0 ? phrase() : i % 8
  }

  timeStep(frame) {
    return stepAt(frame / Math.max(1, (this.store?.length ?? 1) - 1))
  }

  // A play's note: one after another up the scale, as the onboarding's choices are (wrapping after an octave and a half)
  playStep(i) {
    return Number.isInteger(i) && i >= 0 ? i % 8 : phrase()
  }

  // What an element of the timeline sounds like: { step, pan }. A clip or a lane's name, its lane's note; a play's
  // block, its moment's; anything else, the next note of the phrase.
  voice(target) {
    const r = target?.getBoundingClientRect?.(), pan = r ? panAt(r.left + r.width / 2) : 0
    const clip = target?.closest?.(".clip"), c = clip && this.clipEls?.find(x => x.el === clip)
    if (c) return { step: this.laneStep(c.lane), pan }
    const name = target?.closest?.("[data-editor-name-param]")
    if (name) return { step: this.laneStep(name.dataset.editorNameParam), pan }
    const block = target?.closest?.(".tl__playblock"), p = block && this.playEls?.find(b => b.el === block)
    if (p) return { step: this.playStep(p.section), pan }
    return { step: phrase(), pan }
  }

  key(e) {
    if (this.view === "home" || this.shrouded() || e.target.closest(".cm-editor, select, input, textarea")) return
    // A dialog open (Sound, Export, Ship): its keys are its own, not the timeline's behind it
    if (document.querySelector("dialog[open]:modal")) return
    // A key a control took for itself (a docs number's arrows) isn't also a step of the video
    if (e.defaultPrevented) return
    // Space on a button reached with Tab presses it (Export, Ship, a row's name…), as it does everywhere, not play. One
    // just clicked keeps focus too: there Space still plays (a key press makes it :focus-visible, so that can't tell).
    const control = e.target.closest?.("button, a[href], summary, [role=button], [role=slider], [role=checkbox]")
    if (e.code === "Space" && control && !control.contains(this.clickFocused)) return
    if (e.key === "Escape" && this.picking && !this.picking.committing) { // a commit in flight can't be interrupted
      sound("whisper", s => s.press(), { key: "dismiss", gap: 200 })
      return this.picking.typesel ? this.closeTypeSelector() : this.closeCategorySelector()
    }
    if (e.key === "Escape" && this.band.queued) {
      sound("whisper", s => s.press(), { key: "dismiss", gap: 200 })
      return this.band.queued.menu.close?.()
    }
    if (e.key === "Escape" && this.picked) {
      sound("whisper", s => s.press(), { key: "dismiss", gap: 200 })
      return this.clearPick()
    }
    // Undo and redo work wherever you are, not only in the code: what the timeline does is an edit to it.
    const mod = e.metaKey || e.ctrlKey
    if (mod && !e.altKey && (e.key.toLowerCase() === "z" || (e.ctrlKey && e.key.toLowerCase() === "y"))) {
      e.preventDefault()
      if (e.shiftKey || e.key.toLowerCase() === "y") this.redoAction()
      else this.undoAction()
      return
    }
    // Delete or Backspace takes out what's selected: the animation, or the thing, whose bar is open (one undo puts it back)
    // (not from the category selector, the inspector out of sight behind it)
    if ((e.key === "Backspace" || e.key === "Delete") && !mod) {
      if (this.picking || this.menuDrawer || this.drawerOpenTimer != null) return
      const del = (this.editMenu ?? this.makeMenu)?.querySelector(".tl__menu-delete")
      if (del) { e.preventDefault(); if (!e.repeat) (del.deleteNow ? del.deleteNow() : del.click()) } // (held, once: not a "no" over and over)
      return
    }
    // (a key held down plays and pauses over and over: only its first press does)
    const from = this.frame
    if (e.code === "Space") {
      e.preventDefault()
      if (this.scrubbing) return // (the playhead's held by the pointer: playing would pull it from under it)
      if (!e.repeat) this.userToggle(!!this.loopShown)
    } else if (e.code === "ArrowRight" || e.code === "ArrowLeft") {
      e.preventDefault()
      this.setPlaying(false)
      const step = (e.shiftKey ? 10 : 1) * (e.code === "ArrowRight" ? 1 : -1)
      this.setFrame(this.frame + step)
      this.showPlayhead()
      // A step: the softest footfall, unless it was at the end already (held, they come no faster than this); and
      // stepping into another play, a soft bell at its note, as the onboarding's walk rings at each place it reaches
      if (this.frame !== from) {
        const pan = (this.frame / Math.max(1, this.store.length - 1) - .5) * 1.2 // (from the start, left, to the end, right)
        sound("whisper", s => s.footstep(step > 0, pan), { key: "frame-step", gap: 70 })
        const lo = Math.min(from, this.frame), hi = Math.max(from, this.frame)
        const into = this.store?.sections.findIndex(s => s.start > lo && s.start <= hi)
        if (into >= 0) sound("whisper", s => s.bell(this.playStep(into) + 3, { gain: .05, decay: 1.2, pan }), { key: "frame-bell", gap: 120 })
      }
    } else if ((e.key === "Home" || e.key === "End") && this.store) {
      e.preventDefault()
      this.setPlaying(false)
      this.glide = null
      this.setFrame(e.key === "Home" ? 0 : this.store.length - 1)
      this.showPlayhead()
      if (this.frame !== from && !e.repeat) sound("whisper", s => s.tick(e.key === "Home" ? 0 : 7)) // (the bottom of the scale, and the top)
    }
  }

  // Stepped by a key off the part of the timeline in view (zoomed in): the view goes along, so you see where it is
  showPlayhead() {
    const body = this.tlBodyTarget
    const x = this.px(this.frame), view = this.viewWidth
    if (x < body.scrollLeft + 16 || x > body.scrollLeft + view - 16) { body.scrollLeft = Math.max(0, x - view / 2); this.ownScrolled() }
  }

  // Timeline scrubbing
  // (glide: springs there, playing through the frames on the way, as for a click; a drag follows the pointer exactly)
  frameAtX(clientX) {
    if (!this.store) return null
    const f = frameFromX(clientX, this.timelineTarget.getBoundingClientRect().left, this.pps, this.store.fps)
    return Math.max(0, Math.min(this.store.length - 1, Math.floor(f)))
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
    if (still() || f === this.frame && !this.glide) {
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
    if (this.scrubbing) return // (a second finger while one's held)
    // A press on the row-creation UI (the category-selector, the type-selector drawer, or anywhere on the provisional
    // new row) belongs to that interaction. Bail before setPointerCapture, or the track would swallow the pointer and
    // the category/type button's own click would retarget to the track and never fire.
    if (this.picking && (this.picking.mode === "edit" || e.target.closest(".tl__catsel, .tl__typesel, .tl__lane--newrow"))) return
    if (this.stilled != null && this.stilled === e.pointerId) return // (stopCoast)
    const track = this.timelineTarget
    this.viewSpring = null // (the view stays put under a press)
    this.pageSlide = null
    const line = Number(e.target.closest("[data-editor-line-param]")?.dataset.editorLineParam) || null
    const x0 = e.clientX, y0 = e.clientY
    // A band of folded rows pressed: the playhead stays where it is, and a click (not a drag) shows every row
    const strip = e.target.closest(".tl__lane--fold-strip")
    if (strip) {
      const up = ev => {
        track.removeEventListener("pointerup", up)
        track.removeEventListener("pointercancel", up)
        if (ev.type === "pointerup" && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 10) this.openStrip(strip)
      }
      track.addEventListener("pointerup", up)
      track.addEventListener("pointercancel", up)
      return
    }
    // Stacked, a finger dragging over the track scrolls the lanes (up and down, or sideways), so only a tap moves the
    // playhead there and picks the clip under it. On the ruler, a finger scrubs, as the mouse does.
    if (e.pointerType === "touch" && this.stacked && !e.target.closest(".tl__strip")) {
      let went = false // (there and back is no tap)
      const far = ev => Math.hypot(ev.clientX - x0, ev.clientY - y0) >= TAP_PX
      const move = ev => { went ||= ev.pointerId === e.pointerId && far(ev) }
      const tap = ev => {
        track.removeEventListener("pointermove", move)
        track.removeEventListener("pointerup", tap)
        track.removeEventListener("pointercancel", tap)
        if (ev.type !== "pointerup" || went || far(ev)) return
        this.setPlaying(false)
        this.scrubTo(ev.clientX, true)
        if (this.pickSpot(e.target, ev.clientX)) return
        if (line) this.pickLine({ params: { line } })
        this.pickSound(e.target, () => this.editClipAt(e.target))
      }
      track.addEventListener("pointermove", move)
      track.addEventListener("pointerup", tap)
      track.addEventListener("pointercancel", tap)
      return
    }
    this.setPlaying(false)
    this.scrubbing = true
    this.scrubX = e.clientX // (a scroll while it's held: the playhead stays under it, timelineScrolled)
    let lastX = e.clientX
    try { track.setPointerCapture(e.pointerId) } catch { /* not a live pointer */ }
    this.scrubTo(e.clientX, true)
    // The ruler pressed: a tiny pluck where the playhead went (a lane, a clip or a play says so by what it opens)
    if (e.target.closest(".tl__strip") && !e.target.closest(".tl__playblock, .tl__pip")) sound("whisper", s => s.tick(this.timeStep(this.frame), panAt(e.clientX)), { key: "ruler", gap: 80 })
    let dragged = false
    // A clip dragged sideways goes to another play: it follows the pointer, the play it would join lit up above
    const held = e.target.closest(".clip") ? this.clipEls?.find(c => c.el === e.target.closest(".clip") && !c.add) : null
    let moving = false, dropAt = null
    const move = ev => {
      if (ev.pointerId !== e.pointerId) return
      if (!dragged && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return // a click's jitter: the glide goes on
      dragged = true
      if (held && (moving || Math.abs(ev.clientX - x0) > 8)) {
        if (!moving) sound("whisper", s => s.press()) // (lifted)
        moving = true
        this.scrubX = null // (a clip carried, not the playhead)
        this.glide = null
        held.el.classList.add("clip--moving")
        held.el.style.transform = `translateX(${ev.clientX - x0}px)`
        const was = dropAt
        dropAt = this.moveTarget(held, ev.clientX)
        // Over a new place it could go: a soft footfall
        if (dropAt && (dropAt.section !== was?.section || !!dropAt.after !== !!was?.after)) {
          const at = this.playStep(dropAt.section) + (dropAt.after ? 1 : 0)
          sound("whisper", s => s.tick(at, panAt(ev.clientX)), { key: "clip-drop-target", gap: 60 })
        }
        for (const b of this.playEls ?? []) {
          b.el.classList.toggle("tl__playblock--drop", b.section === dropAt?.section && !dropAt.after)
          b.el.classList.toggle("tl__playblock--dropafter", b.section === dropAt?.section && !!dropAt.after)
        }
        return
      }
      // The playhead dragged: it pushes the view the way it's going (dragPush), and stays under the pointer
      const dx = ev.clientX - lastX
      lastX = ev.clientX
      this.scrubX = ev.clientX
      if (dx && !held) this.dragPush(ev.clientX, dx) // (a clip pressed only lifts, past 8px: never a playhead drag)
      this.scrubTo(ev.clientX)
    }
    const up = ev => {
      if (ev.pointerId !== e.pointerId) return
      track.removeEventListener("pointermove", move)
      track.removeEventListener("pointerup", up)
      track.removeEventListener("pointercancel", up)
      this.scrubbing = false
      this.scrubX = null
      this.dragScroll = null
      if (moving) {
        held.el.classList.remove("clip--moving")
        held.el.style.transform = ""
        for (const b of this.playEls ?? []) b.el.classList.remove("tl__playblock--drop", "tl__playblock--dropafter")
        // Into another play: it arrives with a pop. Nowhere it can go: a low footfall as it settles back
        if (ev.type === "pointerup" && dropAt && this.moveAnimation(held, dropAt)) sound("notable", s => s.arrive())
        else if (ev.type === "pointerup") sound("whisper", s => s.footstep(false, panAt(ev.clientX)))
        return
      }
      // A play's (or wait's) block in the plays bar, clicked: its bar
      const block = ev.type === "pointerup" && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5 && e.target.closest(".tl__playblock")
      if (block) {
        const p = this.playEls?.find(b => b.el === block)
        if (p) this.pickSound(block, () => this.openPlayMenu(p.line))
        return
      }
      // On the ruler, only the playhead moves: whatever's picked or open stays as it is
      const click = ev.type === "pointerup" && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5 && !e.target.closest(".tl__strip")
      // a lane's empty space picks a spot to add to; a clip lets it go (the one being added, clicked again, adds it)
      if (click && this.pickSpot(e.target, ev.clientX)) return
      if (click && line) this.pickLine({ params: { line } })
      if (click) this.pickSound(e.target, () => this.editClipAt(e.target))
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
    const after = isWaitSection(sec) || raw >= secs.at(-1).end
    if (sec.line === clip.line) return null
    const lane = this.laneData?.find(l => l.name === clip.lane)
    if (!lane || lane.unnamed || !this.nameUsableAt(lane, sec.line)) return null
    const from = this.editor?.animationsAt(clip.line)
    if (!from?.anims[this.matchAnimation(from.anims, clip)]) return null
    if (!after && !this.editor.animationsAt(sec.line)) return null
    // Not into a play that already animates the same thing: the two would run on it at once, and the later one wins
    // (Indicate(made) dropped into Write(made)'s play left the text unwritten, gone for the whole play)
    if (!after && sec.clips.some(c => c.lane === clip.lane)) return null
    return { section: i, line: sec.line, after }
  }

  // An animation out of its play (or its group) and into another, or into a new play after a line, as one edit (one
  // undo puts it back): the play it left goes if it's left empty, and dropping it leaves selection alone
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
      const plan = editor.planJoin(toLine, text)
      if (!plan) return false
      put = { from: plan.from, to: plan.from, insert: plan.insert }
      landed = toLine
    }
    const leftLast = doc.lineAt(from.play.close).number
    const unlit = this.cursorUnlit
    const beforeSel = this.captureSelection()
    const closing = this.editing?.lane === clip.lane && this.editing?.line === clip.line
    editor.change([out.empty ? this.dropStatement(from.line, leftLast) : out, put].sort((x, y) => x.from - y.from), {
      isolate: true,
      historySel: { before: beforeSel, after: closing ? { kind: "none" } : beforeSel },
    })
    if (unlit) this.cursorUnlit = true
    // Close a stale inspector if this very clip was open on the old play
    if (closing) this.closeEditMenu(true)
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
      const unlit = this.cursorUnlit
      if (ev.type !== "pointerup" || (!drag.dx && !drag.dy) || !this.moveThing(drag)) { this.stageDrag = null; this.dirty = true; return }
      if (unlit) this.cursorUnlit = true
      drag.code = this.editor.code // held where it was let go until a bake of this code is on screen
      if (this.makeMenu?.laneOf?.() === drag.name) this.makeMenu.refreshArgs?.()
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

// Whether a point is on an element's text itself, not the empty room beside or after its lines
function overText(el, x, y) {
  const range = document.createRange()
  range.selectNodeContents(el)
  return [...range.getClientRects()].some(r => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)
}

// A new timeline row (its name, its lane) opens from nothing: height and opacity, and the gap under it with them
function growIn(...els) {
  if (still()) return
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

// Everything the timeline draws from a bake, to tell whether a new bake would draw it any differently
function timelineSig(store) {
  return JSON.stringify([store.fps, store.length, store.sections, store.adds, store.names, store.values])
}
