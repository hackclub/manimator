import { Controller } from "@hotwired/stimulus"

// The rail creatures (FriendsHelper) look around the page. Each one:
//   - on load, and then every 1–15s, picks a random spot and shifts its gaze there (pupil displacement);
//   - has a 180° field of view around its gaze (everything in front of it). When it starts to see the cursor move inside that cone — whether
//     because its own gaze swept onto the cursor, or because the cursor began moving while already in view — it may
//     "lock on" and follow the cursor until it stops. The chance is linear in distance: 1.0 right on top of the
//     creature, 0.0 at the farthest screen corner from it.
//   - when anything is clicked or tapped, it may jump its gaze to that spot (same distance chance, FOV ignored).
//
// The pupil offset grows as the target gets nearer, so a close thing pulls the eyes harder than a far one.

const FOV_COS = Math.cos((180 / 2) * Math.PI / 180) // half-angle of the 180° cone (everything in front of the gaze)
const STOP_MS = 140                                // cursor idle this long counts as "stopped"
const MIN_GAP = 1000                               // next random shift: 1–15s
const MAX_GAP = 15000
const REMEASURE_MS = 1200                           // the rail barely moves; re-measure its geometry now and then

const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v)
const hypot = (dx, dy) => Math.hypot(dx, dy)
const randPoint = () => ({ x: Math.random() * window.innerWidth, y: Math.random() * window.innerHeight })
const randGap = () => MIN_GAP + Math.random() * (MAX_GAP - MIN_GAP)

export default class extends Controller {
  connect() {
    this.cursor = { x: window.innerWidth / 2, y: window.innerHeight / 2 }
    this.mouseMoving = false

    this.creatures = Array.from(this.element.querySelectorAll("svg.friend")).map(svg => ({
      svg,
      eyes: Array.from(svg.querySelectorAll(".look")).map(look => ({
        look,
        ex: parseFloat(look.dataset.ex),
        ey: parseFloat(look.dataset.ey),
        er: parseFloat(look.dataset.er),
        tilt: parseFloat(look.dataset.tilt) * Math.PI / 180,
        sx: 0, sy: 0,
      })),
      midX: 0, midY: 0, maxDist: 1,
      gaze: null,      // {x, y} on screen it's aiming at
      mode: "idle",    // "idle" (on a timer) or "locked" (following the cursor)
      timer: null,
      seeing: false,   // currently seeing the cursor move inside the FOV (edge-triggered)
    })).filter(c => c.eyes.length)

    this.onMove = this.pointerMove.bind(this)
    this.onDown = this.pointerDown.bind(this)
    this.onResize = this.measureAll.bind(this)
    window.addEventListener("pointermove", this.onMove)
    window.addEventListener("pointerdown", this.onDown, true)
    window.addEventListener("resize", this.onResize)
    this.remeasure = setInterval(() => this.measureAll(), REMEASURE_MS)

    // measureAll starts each creature looking around once its eyes have a real position. Run it now, again on the next
    // paint (fonts/layout settled), and then on the interval — whichever first finds the geometry gets them going.
    this.measureAll()
    requestAnimationFrame(() => this.measureAll())
  }

  disconnect() {
    window.removeEventListener("pointermove", this.onMove)
    window.removeEventListener("pointerdown", this.onDown, true)
    window.removeEventListener("resize", this.onResize)
    clearInterval(this.remeasure)
    for (const c of this.creatures) clearTimeout(c.timer)
  }

  // --- geometry -------------------------------------------------------------

  measureAll() {
    const corners = [[0, 0], [window.innerWidth, 0], [0, window.innerHeight], [window.innerWidth, window.innerHeight]]
    for (const c of this.creatures) {
      const m = c.svg.getScreenCTM()
      if (!m) continue
      let sx = 0, sy = 0
      for (const e of c.eyes) {
        // The eye centre (ex, ey) lives inside the rotate(tilt) group; place it in the svg's own coords, then screen.
        const ox = e.ex + 0.6 * e.er * Math.sin(e.tilt)
        const oy = e.ey + 0.6 * e.er * (1 - Math.cos(e.tilt))
        e.sx = m.a * ox + m.c * oy + m.e
        e.sy = m.b * ox + m.d * oy + m.f
        sx += e.sx; sy += e.sy
      }
      c.midX = sx / c.eyes.length
      c.midY = sy / c.eyes.length
      c.maxDist = Math.max(...corners.map(([x, y]) => hypot(x - c.midX, y - c.midY))) || 1
      // Geometry is now real (it may have only just become so — e.g. the rail was hidden). An idle creature that's
      // never looked anywhere starts looking around; one already with a gaze re-aims from the fresh positions.
      if (c.mode === "idle") { c.gaze ? this.aim(c, c.gaze) : this.lookAround(c) }
    }
  }

  // Slide each pupil so the eye points at `target` (screen coords). Closer targets displace it more.
  aim(c, target) {
    const near = clamp01(1 - hypot(target.x - c.midX, target.y - c.midY) / c.maxDist)
    for (const e of c.eyes) {
      let dx = target.x - e.sx, dy = target.y - e.sy
      const d = hypot(dx, dy) || 1
      dx /= d; dy /= d
      const mag = e.er * 0.52 * (0.4 + 0.6 * near)   // user units; stays inside the white of the eye
      const gx = dx * mag, gy = dy * mag             // the svg's CTM is pure scale, so screen dir == svg dir
      // Undo the eye's tilt, since the .look group sits inside the rotate(tilt) group.
      const c0 = Math.cos(-e.tilt), s0 = Math.sin(-e.tilt)
      const lx = gx * c0 - gy * s0, ly = gx * s0 + gy * c0
      const tx = lx - 0.44 * e.er, ty = ly + 0.43 * e.er // relative to the pupil's resting offset
      e.look.style.transform = `translate(${tx}px, ${ty}px)`
    }
  }

  // --- gaze behaviour -------------------------------------------------------

  lookAt(c, target) { c.gaze = target; this.aim(c, target) }

  scheduleShift(c) {
    clearTimeout(c.timer)
    c.timer = setTimeout(() => this.lookAround(c), randGap())
  }

  lookAround(c) {
    this.lookAt(c, randPoint())
    this.reevaluate(c)        // its own gaze may have swept onto the moving cursor
    this.scheduleShift(c)
  }

  inFOV(c, pt) {
    if (!c.gaze) return false
    let gx = c.gaze.x - c.midX, gy = c.gaze.y - c.midY
    let vx = pt.x - c.midX, vy = pt.y - c.midY
    const gl = hypot(gx, gy), vl = hypot(vx, vy)
    if (!gl || !vl) return true
    return (gx * vx + gy * vy) / (gl * vl) >= FOV_COS
  }

  chance(c, pt) { return clamp01(1 - hypot(pt.x - c.midX, pt.y - c.midY) / c.maxDist) }

  lockOn(c) {
    c.mode = "locked"
    c.seeing = false
    clearTimeout(c.timer)
    this.lookAt(c, this.cursor)
  }

  unlock(c) {
    c.mode = "idle"      // keeps looking at the last cursor spot until the new timer fires
    this.scheduleShift(c)
  }

  // Edge-triggered: the moment a creature starts seeing the cursor move inside its FOV, roll to lock on.
  reevaluate(c) {
    const seeing = c.mode === "idle" && this.mouseMoving && this.inFOV(c, this.cursor)
    if (seeing && !c.seeing) {
      c.seeing = true
      if (Math.random() < this.chance(c, this.cursor)) this.lockOn(c)
    } else if (!seeing) {
      c.seeing = false
    }
  }

  // --- input ----------------------------------------------------------------

  pointerMove(e) {
    this.cursor = { x: e.clientX, y: e.clientY }
    this.mouseMoving = true
    clearTimeout(this.stopTimer)
    this.stopTimer = setTimeout(() => this.mouseStopped(), STOP_MS)
    for (const c of this.creatures) {
      if (c.mode === "locked") this.lookAt(c, this.cursor)
      else this.reevaluate(c)
    }
  }

  mouseStopped() {
    this.mouseMoving = false
    for (const c of this.creatures) {
      if (c.mode === "locked") this.unlock(c)
      else c.seeing = false
    }
  }

  pointerDown(e) {
    const pt = { x: e.clientX, y: e.clientY }
    for (const c of this.creatures) {
      if (Math.random() < this.chance(c, pt)) {
        c.mode = "idle"
        c.seeing = false
        this.lookAt(c, pt)
        this.scheduleShift(c)
      }
    }
  }
}
