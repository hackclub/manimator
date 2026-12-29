import { Controller } from "@hotwired/stimulus"
import { sfx } from "sfx"
import { prefersReducedMotion } from "editor/reduced_motion"

// The footer's vector field: the same one π lands in at the start of onboarding (story_controller#draw), F = (sin y,
// sin x), arrows coloured by how strong it is, with teal dust drifting along it. It wakes with a ripple when it scrolls
// into view; the pointer swirls it, and a click sends out another ripple with a chime.
export default class extends Controller {
  static targets = ["canvas"]

  connect() {
    this.dust = Array.from({ length: 420 }, () => ({ x: 0, y: 0, age: 0, life: 1 }))
    this.pointer = null
    this.clock = 0
    this.reduced = prefersReducedMotion()
    if (this.reduced) this.awake = true
    this.resizeObserver = new ResizeObserver(() => this.size())
    this.resizeObserver.observe(this.canvasTarget)
    if (!this.reduced) {
      this.observer = new IntersectionObserver(entries => {
        this.visible = entries[0].isIntersecting
        if (this.visible && this.landAt === undefined) setTimeout(() => { this.ripple(0, -1.6, true); sfx.wake() }, 350)
      }, { threshold: .25 })
      this.observer.observe(this.canvasTarget)
      const loop = now => { this.tick(now); this.raf = requestAnimationFrame(loop) }
      this.raf = requestAnimationFrame(loop)
    }
  }

  disconnect() {
    cancelAnimationFrame(this.raf)
    this.resizeObserver?.disconnect()
    this.observer?.disconnect()
  }

  size() {
    const c = this.canvasTarget, W = c.clientWidth, H = c.clientHeight
    if (!W || !H) return
    const d = Math.min(2, window.devicePixelRatio || 1)
    c.width = Math.round(W * d); c.height = Math.round(H * d)
    c.getContext("2d").setTransform(d, 0, 0, d, 0, 0)
    const first = !this.W
    this.W = W; this.H = H; this.s = Math.min(W / 14.2, H / 8); this.ux = W / 2 / this.s; this.uy = H / 2 / this.s
    if (first) this.dust.forEach(p => this.spawn(p))
    if (this.reduced) this.draw()
  }

  spawn(p) {
    p.x = (Math.random() - .5) * 2 * (this.ux + .5); p.y = (Math.random() - .5) * 2 * (this.uy + .5)
    p.age = 0; p.life = 2 + Math.random() * 3
  }

  world(event) {
    const r = this.canvasTarget.getBoundingClientRect()
    return [(event.clientX - r.left - this.W / 2) / this.s, (r.top + this.H / 2 - event.clientY) / this.s]
  }

  stir(event) {
    if (!this.s || this.reduced) return
    const [x, y] = this.world(event), now = performance.now(), p = this.pointer
    if (!p) { this.pointer = { x, y, vx: 0, vy: 0, at: now }; return }
    const dt = Math.max(8, now - p.at) / 1000
    p.vx = p.vx * .5 + (x - p.x) / dt * .5; p.vy = p.vy * .5 + (y - p.y) / dt * .5
    p.x = x; p.y = y; p.at = now
  }

  leave() { this.pointer = null }

  poke(event) {
    if (!this.s || this.reduced || event.target.closest("a, button, input, label")) return
    const [x, y] = this.world(event)
    this.ripple(x, y)
  }

  ripple(x, y, first) {
    if (!first && (!this.awake || this.clock - this.landAt < .4)) return
    this.landAt = this.clock; this.landX = x; this.landY = y
    if (!first) sfx.chime([Math.floor(Math.random() * 5), 4 + Math.floor(Math.random() * 3)], .05)
  }

  F(x, y) {
    let fx = Math.sin(y), fy = Math.sin(x)
    const p = this.pointer
    if (p) {
      const dx = x - p.x, dy = y - p.y, g = Math.exp(-(dx * dx + dy * dy) / 2.2)
      if (g > .01) { const swirl = 1 + Math.min(2, Math.hypot(p.vx, p.vy) / 8); fx += (p.vx * .12 - dy * swirl) * g; fy += (p.vy * .12 + dx * swirl) * g }
    }
    return [fx, fy]
  }

  tick(now) {
    const dt = Math.min(.05, (now - (this.last || now)) / 1000)
    this.last = now
    if (!this.W || !this.visible) return
    this.clock += dt
    const p = this.pointer
    if (p) { const k = Math.exp(-dt * 5); p.vx *= k; p.vy *= k }
    for (const q of this.dust) {
      const [fx, fy] = this.F(q.x, q.y)
      q.x += fx * dt * .9; q.y += fy * dt * .9; q.age += dt
      if (q.age > q.life || Math.abs(q.x) > this.ux + 1 || Math.abs(q.y) > this.uy + 1) this.spawn(q)
    }
    this.draw()
  }

  draw() {
    const ctx = this.canvasTarget.getContext("2d"), { W, H, s, ux, uy } = this
    const px = (x, y) => [W / 2 + x * s, H / 2 - y * s], clamp = (v, a, b) => v < a ? a : v > b ? b : v, smooth = k => k * k * (3 - 2 * k)
    ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1; ctx.clearRect(0, 0, W, H)
    ctx.lineWidth = 1; ctx.strokeStyle = "rgba(88,196,221,.06)"; ctx.beginPath()
    for (let x = -Math.floor(ux); x <= ux; x++) { const [X] = px(x, 0); ctx.moveTo(X, 0); ctx.lineTo(X, H) }
    for (let y = -Math.floor(uy); y <= uy; y++) { const [, Y] = px(0, y); ctx.moveTo(0, Y); ctx.lineTo(W, Y) }
    ctx.stroke()
    const since = this.landAt === undefined ? -1 : this.clock - this.landAt, reach = since * 9
    if (since >= 0 && reach > 40) this.awake = true
    ctx.lineCap = "round"; ctx.lineWidth = clamp(s / 40, 1, 1.8)
    for (let gx = -Math.floor(ux * 2) / 2 + .25; gx < ux; gx += .5) for (let gy = -Math.floor(uy * 2) / 2 + .25; gy < uy; gy += .5) {
      const [fx, fy] = this.F(gx, gy), mag = Math.hypot(fx, fy) + 1e-6, d = Math.hypot(gx - this.landX, gy - this.landY)
      const wake = this.awake ? 1 : since < 0 ? 0 : smooth(clamp((reach - d) / 1.4, 0, 1))
      const ring = since < 0 ? 0 : Math.exp(-(((d - reach) / .45) ** 2)) * Math.exp(-since * .6)
      const len = Math.min(.46, .4 * (1 - Math.exp(-mag * 1.5))) * (.6 + .4 * wake) * (1 + ring * .4)
      if (len < .04) continue
      const u = fx / mag, v = fy / mag, [cx, cy] = px(gx, gy), hx = u * len * s / 2, hy = -v * len * s / 2, head = Math.min(5, len * s * .38)
      ctx.globalAlpha = clamp((.22 + .4 * wake) + ring * .6, 0, 1)
      ctx.strokeStyle = ctx.fillStyle = ring > .35 ? "#fff" : mag > 1.05 ? "#F4D345" : mag > .55 ? "#5CD0B3" : "#58C4DD"
      ctx.beginPath(); ctx.moveTo(cx - hx, cy - hy); ctx.lineTo(cx + hx - u * head * .7, cy + hy + v * head * .7); ctx.stroke()
      const tx = cx + hx, ty = cy + hy
      ctx.beginPath(); ctx.moveTo(tx, ty)
      ctx.lineTo(tx - u * head + v * head * .55, ty + v * head + u * head * .55)
      ctx.lineTo(tx - u * head - v * head * .55, ty + v * head - u * head * .55)
      ctx.closePath(); ctx.fill()
    }
    ctx.globalAlpha = .3; ctx.globalCompositeOperation = "lighter"; ctx.strokeStyle = "#5CD0B3"; ctx.lineWidth = 1.2; ctx.beginPath()
    for (const q of this.dust) { const [X, Y] = px(q.x, q.y), [fx, fy] = this.F(q.x, q.y); ctx.moveTo(X - fx * s * .12, Y + fy * s * .12); ctx.lineTo(X, Y) }
    ctx.stroke(); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over"
    if (since > 0) for (let n = 0; n < 3; n++) {
      const tn = since - n * .25, a = .35 * Math.exp(-tn * 1.4) * (1 - n * .3)
      if (tn <= 0 || a < .01) continue
      const [cx, cy] = px(this.landX, this.landY)
      ctx.strokeStyle = `rgba(255,255,255,${a})`; ctx.lineWidth = 1.5
      ctx.beginPath(); ctx.arc(cx, cy, tn * 9 * s * (1 - n * .12), 0, Math.PI * 2); ctx.stroke()
    }
  }
}
