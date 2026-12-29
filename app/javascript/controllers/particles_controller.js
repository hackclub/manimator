import { Controller } from "@hotwired/stimulus"
import { sfx } from "sfx"
import { prefersReducedMotion } from "editor/reduced_motion"

// One manim colour per letter of Manimator, for the ring a strummed letter sends out.
const RING_COLORS = ["88,196,221", "92,208,179", "131,193,103", "244,211,69", "252,98,85", "154,114,172", "88,196,221", "131,193,103", "244,211,69"]

// Hero field: ~2400 short strokes that drift in a flow field and settle into
// the shape of the "Manimator" wordmark. The pointer stirs them; a click scatters them.
// Until the first click, the letter nearest the pointer stretches toward it like a pulled
// string, and clicking lets it snap back with its note (that click is also what lets the
// browser play sound).
// Press and hold to charge: the strokes spiral in under the pointer while a tone rises, and letting go bursts them
// out, further the longer you held. Hold on past full and it wails like a siren, then goes off.
// Without a title target the strokes just drift.
export default class extends Controller {
  static targets = ["canvas", "title"]

  connect() {
    this.particles = Array.from({ length: 2400 }, () => ({ x: Math.random() * 1440, y: Math.random() * 900, vx: 0, vy: 0, ti: 0, w: -.3 - Math.random() * 1.4 }))
    this.targetsPts = []
    this.cursor = null
    this.visible = true
    this.hovering = false
    this.lean = -1
    this.leanAmt = 0
    this.rings = []
    // Trails fade toward the section's own background colour.
    const [r, g, b] = (getComputedStyle(this.element).backgroundColor.match(/\d+/g) || [14, 15, 17]).map(Number)
    this.trail = `rgba(${r},${g},${b},.16)`

    this.size()
    this.resizeObserver = new ResizeObserver(() => this.size())
    this.resizeObserver.observe(this.element)
    this.visibilityObserver = new IntersectionObserver(entries => { this.visible = entries[0].isIntersecting })
    this.visibilityObserver.observe(this.element)

    document.fonts?.ready.then(() => { this.buildTimer = setTimeout(() => this.build(), 300) })
    document.fonts?.load("italic 200px 'Computer Modern Serif'").then(() => this.build(), () => {})

    this.still = prefersReducedMotion()
    // (the next frame asked for first: a throw in one tick doesn't stop it for good)
    if (!this.still) {
      const loop = now => { this.raf = requestAnimationFrame(loop); if (this.visible) this.tick(now / 1000) }
      this.raf = requestAnimationFrame(loop)
    }
  }

  disconnect() {
    cancelAnimationFrame(this.raf)
    clearTimeout(this.buildTimer)
    sfx.hush()
    this.resizeObserver?.disconnect()
    this.visibilityObserver?.disconnect()
  }

  // Touch has no hover, so a drag starts stirring from where the finger lands. Pressing anywhere but a link or button
  // starts a charge.
  press(event) {
    if (!this.width) return
    if (event.pointerType === "touch") this.cursor = this.point(event)
    if (!this.hasTitleTarget || event.target.closest("a, button, img")) return
    const [x, y] = this.point(event)
    this.charge = { t0: performance.now() / 1000, x, y, amt: 0 }
    try { this.element.setPointerCapture(event.pointerId) } catch {}
  }

  release() {
    const charge = this.charge
    if (!charge) return
    this.charge = null
    sfx.hush()
    if (this.alarming) { this.alarming = false; this.dispatch("alarm", { detail: { on: false } }) }
    if (charge.amt > .12) { this.released = true; this.clicked = true; this.burst(charge.amt) }
  }

  // Held on past full: a flash, a shockwave from the pointer, the page shakes, and the strokes fly further than ever.
  detonate() {
    const { x, y } = this.charge
    this.charge = null
    this.alarming = false
    this.released = true
    sfx.hush()
    sfx.boom()
    this.shock = { x, y, t0: performance.now() / 1000 }
    this.burst(3.2, { quiet: true })
    const flash = document.createElement("div")
    flash.className = "hero__flash"
    this.element.append(flash)
    setTimeout(() => flash.remove(), 1700)
    if (!this.still) this.element.animate([{ translate: "0 0" }, { translate: "-9px 6px" }, { translate: "9px -5px" }, { translate: "-6px 4px" }, { translate: "4px -3px" }, { translate: "0 0" }], { duration: 900, easing: "ease-out" })
    this.dispatch("boom")
  }

  move(event) {
    if (!this.width) return
    this.cursor = this.point(event)
    this.strum()
    if (!this.hovering) { this.hovering = true; this.dispatch("hover", { detail: { on: true } }) }
  }

  leave() {
    this.cursor = null
    this.hovering = false
    this.setLean(-1)
    this.dispatch("hover", { detail: { on: false } })
  }

  scatter(event) {
    if (this.released) { this.released = false; return }
    if (event.target.closest("a, button, img")) return
    const first = !this.clicked
    this.clicked = true
    if (first && this.lean >= 0 && this.leanAmt > .2) return this.snap(this.lean)
    this.burst(0)
  }

  // Throw the strokes out; power above 0 (from a charge) throws them further and plays a chord.
  burst(power, { quiet = false } = {}) {
    this.setLean(-1)
    this.particles.forEach(p => {
      p.w = -.2 - Math.random() * (1.1 + power * .8)
      const a = Math.random() * 6.283, v = (4 + Math.random() * 10) * (1 + power * 1.4)
      p.vx += Math.cos(a) * v
      p.vy += Math.sin(a) * v
    })
    if (power > 0 && !quiet) sfx.burst(power)
    this.dispatch("scatter")
  }

  size() {
    const W = this.element.clientWidth, H = this.element.clientHeight
    if (!W || !H || (W === this.width && H === this.height)) return
    const first = !this.width
    this.width = W; this.height = H
    const d = Math.min(2, window.devicePixelRatio || 1)
    this.canvasTarget.width = Math.round(W * d)
    this.canvasTarget.height = Math.round(H * d)
    this.canvasTarget.getContext("2d").setTransform(d, 0, 0, d, 0, 0)
    if (first) this.particles.forEach(p => { p.x = Math.random() * W; p.y = Math.random() * H })
    this.build()
  }

  // Rasterise the wordmark offscreen and sample its filled pixels as particle homes.
  build() {
    if (!this.width) return
    if (!this.hasTitleTarget) { this.drift = true; this.count = Math.min(900, Math.round(this.width * this.height / 1600)); return }
    const W = this.width, H = this.height
    const cr = this.canvasTarget.getBoundingClientRect(), k = cr.width / W || 1, r = this.titleTarget.getBoundingClientRect()
    const fs = parseFloat(getComputedStyle(this.titleTarget).fontSize) || 200
    const cx = (r.left + r.width / 2 - cr.left) / k, cy = (r.top + r.height / 2 - cr.top) / k
    const off = document.createElement("canvas"); off.width = W; off.height = H
    const g = off.getContext("2d")
    g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle"
    g.font = `italic ${fs}px 'Computer Modern Serif', 'Latin Modern Roman', Georgia, serif`
    g.fillText("Manimator", cx, cy)
    const word = "Manimator", x0 = cx - g.measureText(word).width / 2
    this.letters = [...word].map((_, i) => [x0 + g.measureText(word.slice(0, i)).width, x0 + g.measureText(word.slice(0, i + 1)).width])
    this.mid = cy
    this.fs = fs
    const data = g.getImageData(0, 0, W, H).data, step = Math.max(2, Math.round(fs / 80)), pts = []
    for (let y = 0; y < H; y += step) for (let x = 0; x < W; x += step) if (data[(y * W + x) * 4 + 3] > 140) pts.push([x, y])
    if (!pts.length) return
    this.targetsPts = pts
    this.count = Math.max(700, Math.min(W < 720 ? 1300 : 2400, Math.round(pts.length * .9)))
    this.particles.forEach(p => { p.ti = Math.floor(Math.random() * pts.length); p.li = this.letterAt(pts[p.ti][0]) })
    if (this.still) this.drawStatic()
  }

  drawStatic() {
    if (!this.width) return
    const ctx = this.canvasTarget.getContext("2d"), W = this.width, H = this.height
    ctx.clearRect(0, 0, W, H)
    ctx.lineWidth = 1.7; ctx.lineCap = "round"; ctx.strokeStyle = "rgba(236,233,226,.9)"
    for (let i = 0; i < this.count; i++) {
      const p = this.particles[i]
      const [x, y] = this.drift ? [p.x, p.y] : (this.targetsPts[p.ti] || this.targetsPts[0])
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 2.5, y + 0.5); ctx.stroke()
    }
  }

  letterAt(x) {
    const i = this.letters.findIndex(([, right]) => x < right)
    return i < 0 ? this.letters.length - 1 : i
  }

  // Which letter the pointer is close enough to pull, and how hard.
  reach() {
    const cur = this.cursor
    if (this.clicked || !cur || !this.letters) return this.setLean(-1)
    const span = this.fs * 1.1, dy = Math.abs(cur[1] - this.mid), L = this.letters
    if (dy > span || cur[0] < L[0][0] - 60 || cur[0] > L[L.length - 1][1] + 60) return this.setLean(-1)
    this.setLean(this.letterAt(cur[0]))
    this.leanAmt = Math.min(1 - dy / span, this.leanAmt + .03)
  }

  // After the first click, the title is a harp: each letter the pointer crosses shivers, rings, and plays its note.
  strum() {
    const cur = this.cursor
    let i = -1
    if (this.clicked && this.letters && cur && Math.abs(cur[1] - this.mid) < this.fs * .42) {
      const L = this.letters
      if (cur[0] > L[0][0] - 10 && cur[0] < L[L.length - 1][1] + 10) i = this.letterAt(cur[0])
    }
    if (i >= 0 && i !== this.lastLetter && !this.charge) {
      const [left, right] = this.letters[i], x = (left + right) / 2
      this.particles.forEach(p => { if (p.li === i) { p.vx += (Math.random() - .5) * 2.4; p.vy += (Math.random() - .5) * 2.4 } })
      this.rings.push({ x, y: this.mid, t0: performance.now() / 1000, color: RING_COLORS[i] })
      this.dispatch("strum", { detail: { letter: i, pan: (x / this.width - .5) * 1.4 } })
    }
    this.lastLetter = i
  }

  setLean(i) {
    if (i === this.lean) return
    this.lean = i
    this.leanAmt = 0
    this.element.style.cursor = i >= 0 ? "grab" : ""
  }

  // Let go of the pulled letter: its strokes shiver, a ring spreads, and it plays its note.
  snap(i) {
    const [left, right] = this.letters[i], x = (left + right) / 2
    this.particles.forEach(p => { if (p.li === i) { p.vx += (Math.random() - .5) * 5; p.vy += (Math.random() - .5) * 5 } })
    this.rings.push({ x, y: this.mid, t0: performance.now() / 1000 })
    this.setLean(-1)
    this.dispatch("pluck", { detail: { letter: i, pan: (x / this.width - .5) * 1.4 } })
  }

  tick(t) {
    if (!this.drift && !this.targetsPts.length) return
    const ctx = this.canvasTarget.getContext("2d"), W = this.width, H = this.height, cur = this.cursor, dt = 1 / 60
    ctx.fillStyle = this.trail; ctx.fillRect(0, 0, W, H)
    ctx.lineWidth = 1.7; ctx.lineCap = "round"
    if (!this.drift) this.reach()
    // A quick click isn't a charge: nothing gathers until the press has lasted a moment.
    const charge = this.charge && t - this.charge.t0 > .15 ? this.charge : null
    if (charge) {
      charge.amt = Math.min(1, (t - charge.t0) / 2.2)
      const over = Math.max(0, (t - charge.t0 - 2.6) / 3.4)
      sfx.hum(charge.amt, Math.min(1, over))
      if (over > 0 && !this.alarming) { this.alarming = true; this.dispatch("alarm", { detail: { on: true } }) }
      if (over >= 1) this.detonate()
    }
    const lean = this.charge ? -1 : this.lean, pull = this.leanAmt * .012, amt = this.charge?.amt || 0
    for (let i = 0; i < this.count; i++) {
      const p = this.particles[i]
      p.w = Math.min(1, p.w + dt * .5)
      const w = this.drift || p.w <= 0 ? 0 : p.w * p.w, tg = this.drift ? [0, 0] : this.targetsPts[p.ti] || this.targetsPts[0]
      const fx = .9 + .35 * Math.sin(p.y / 140 + t * .6) + .3 * Math.sin(p.x / 90 + t)
      const fy = .45 * Math.cos(p.x / 160 - t * .5) + .3 * Math.cos(p.y / 70 - t * .8)
      p.vx = p.vx * .86 + fx * (1 - w) * .5 + (tg[0] - p.x) * .02 * w + fx * .05 * w
      p.vy = p.vy * .86 + fy * (1 - w) * .5 + (tg[1] - p.y) * .02 * w + fy * .05 * w
      if (charge && this.charge) {
        p.w = -.25
        const dx = charge.x - p.x, dy = charge.y - p.y, r = Math.hypot(dx, dy) + 1, k = (.25 + 1.1 * amt) * Math.min(1, 220 / r)
        p.vx += (dx / r * .9 - dy / r * 1.3) * k; p.vy += (dy / r * .9 + dx / r * 1.3) * k
      } else if (lean >= 0) {
        if (p.li === lean) { p.vx += (cur[0] - p.x) * pull * .5; p.vy += (cur[1] - p.y) * pull }
      } else if (cur) {
        const dx = p.x - cur[0], dy = p.y - cur[1], r2 = dx * dx + dy * dy
        if (r2 < 25600) { const r = Math.sqrt(r2) + 1, f = (1 - r / 160) * 2.4; p.vx += (dx / r - dy / r * 1.4) * f; p.vy += (dy / r + dx / r * 1.4) * f }
      }
      let ox = p.x, oy = p.y
      p.x += p.vx; p.y += p.vy
      if (p.x > W + 20) { p.x = -10; ox = p.x; oy = p.y } else if (p.x < -40) { p.x = W + 10; ox = p.x; oy = p.y }
      if (p.y > H + 30) { p.y = -10; ox = p.x; oy = p.y } else if (p.y < -30) { p.y = H + 10; ox = p.x; oy = p.y }
      const m = Math.hypot(p.vx, p.vy)
      ctx.strokeStyle = m < .5 ? "rgba(236,233,226,.95)" : this.color(m * .6)
      ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(p.x + .01, p.y); ctx.stroke()
    }
    if (this.shock) {
      // (t0 is a press's time, which can be later than this frame's: never negative, a radius the arc throws at)
      const u = Math.max(0, t - this.shock.t0)
      if (u > 1.6) this.shock = null
      else {
        ctx.strokeStyle = `rgba(255,248,220,${(1 - u / 1.6) * .9})`; ctx.lineWidth = 6 * (1 - u / 1.6) + 1
        ctx.beginPath(); ctx.arc(this.shock.x, this.shock.y, u * Math.max(W, H) * 1.1, 0, 6.283); ctx.stroke()
      }
    }
    this.rings = this.rings.filter(r => {
      const u = Math.max(0, (t - r.t0) / .8)
      if (u >= 1) return false
      // Faint and thin: the canvas's trails echo each ring a few times as it grows.
      ctx.strokeStyle = `rgba(${r.color || "244,211,69"},${(1 - u) * .3})`
      ctx.lineWidth = 1.2
      ctx.beginPath(); ctx.arc(r.x, r.y, 10 + (1 - (1 - u) ** 3) * this.fs * .62, 0, 6.283); ctx.stroke()
      return true
    })
  }

  // Speed ramps blue → yellow → red.
  color(m) {
    const u = Math.min(1, m / 3), A = [88, 196, 221], B = [244, 211, 69], C = [252, 98, 85]
    const [p, q, w] = u < .5 ? [A, B, u * 2] : [B, C, (u - .5) * 2], L = (a, b) => Math.round(a + (b - a) * w)
    return `rgba(${L(p[0], q[0])},${L(p[1], q[1])},${L(p[2], q[2])},.85)`
  }

  point(event) {
    const r = this.canvasTarget.getBoundingClientRect(), k = r.width / (this.width || r.width)
    return [(event.clientX - r.left) / k, (event.clientY - r.top) / k]
  }
}
