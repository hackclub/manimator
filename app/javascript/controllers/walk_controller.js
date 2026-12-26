import { Controller } from "@hotwired/stimulus"
import { sfx } from "sfx"
import { prefersReducedMotion } from "editor/reduced_motion"

// How it works: one line drops into the top of each step's picture and leaves from its bottom, curving across to the
// next. As you scroll, π walks it from the question to the prize, the line drawn up to where π stands. Soft footsteps
// while π moves, and a bell (and a small bump) as π reaches each picture.
export default class extends Controller {
  static targets = ["svg", "base", "ink", "walker", "stop"]

  connect() {
    this.arrived = -1
    this.reduced = prefersReducedMotion()
    this.resizeObserver = new ResizeObserver(() => this.measure())
    this.resizeObserver.observe(this.element)
    this.measure()
    if (!this.reduced) {
      const loop = () => { this.walk(); this.raf = requestAnimationFrame(loop) }
      this.raf = requestAnimationFrame(loop)
    }
  }

  disconnect() {
    cancelAnimationFrame(this.raf)
    this.resizeObserver?.disconnect()
  }

  measure() {
    const R = this.element.getBoundingClientRect()
    if (!R.width || this.stopTargets.length < 2) return
    let x0 = R.width / 2, y0 = -40, d = `M ${x0} ${y0}`
    this.tops = this.stopTargets.map(el => {
      const r = el.getBoundingClientRect(), x = r.left - R.left + r.width / 2, top = r.top - R.top - 10, bottom = r.bottom - R.top + 10
      d += ` C ${x0} ${y0 + 100}, ${x} ${top - 100}, ${x} ${top} L ${x} ${bottom}`
      x0 = x; y0 = bottom
      return top
    })
    this.svgTarget.setAttribute("width", Math.round(R.width))
    this.svgTarget.setAttribute("height", Math.round(R.height))
    this.svgTarget.querySelector("linearGradient")?.setAttribute("y2", Math.round(R.height))
    this.baseTarget.setAttribute("d", d)
    this.inkTarget.setAttribute("d", d)
    this.length = this.inkTarget.getTotalLength()
    if (this.reduced && this.length) this.renderStatic()
  }

  renderStatic() {
    this.inkTarget.style.strokeDashoffset = "0"
    const pt = this.inkTarget.getPointAtLength(this.length)
    this.walkerTarget.style.transform = `translate(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px)`
  }

  walk() {
    if (!this.length) return
    const r = this.element.getBoundingClientRect(), vh = window.innerHeight || 800
    if (r.bottom < -200 || r.top > vh + 200) return
    const p = r.height <= vh + 40 ? 1 : Math.min(1, Math.max(0, (vh * .6 - r.top) / r.height))
    this.inkTarget.style.strokeDashoffset = String(1 - p)
    const pt = this.inkTarget.getPointAtLength(p * this.length), ahead = this.inkTarget.getPointAtLength(Math.min(this.length, p * this.length + 2))
    const moving = p > 0 && p < 1 && Math.abs(p - (this.lastP ?? p)) > .0002
    const tilt = Math.max(-14, Math.min(14, (ahead.x - pt.x) * 6)), bob = moving ? Math.sin(performance.now() / 90) * 4 : 0
    this.lastP = p
    this.walkerTarget.style.transform = `translate(${pt.x.toFixed(1)}px, ${(pt.y + bob).toFixed(1)}px) rotate(${tilt.toFixed(1)}deg)`
    this.steps(pt)
  }

  steps(pt) {
    if (this.lastPt) {
      this.walked = (this.walked || 0) + Math.hypot(pt.x - this.lastPt.x, pt.y - this.lastPt.y)
      if (this.walked > 42) { this.walked = 0; this.alt = !this.alt; sfx.footstep(this.alt) }
    }
    this.lastPt = { x: pt.x, y: pt.y }
    let at = -1
    ;(this.tops || []).forEach((y, i) => { if (pt.y >= y) at = i })
    if (at > this.arrived) {
      sfx.bell([5, 7, 9, 12][at] ?? 12, { gain: .06, decay: 1.8 })
      const el = this.stopTargets[at]
      el.classList.remove("arrive"); void el.offsetWidth; el.classList.add("arrive")
    }
    this.arrived = at
  }
}
