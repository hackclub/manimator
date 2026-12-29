import { Controller } from "@hotwired/stimulus"
import { sfx } from "sfx"

// Step 2's little scene.py: drag the radius sideways (or use the arrow keys) and the circle grows; tap the colour and
// the dot changes. Each change plucks a note.
const COLORS = [["YELLOW", "#F4D345"], ["BLUE", "#58C4DD"], ["GREEN", "#83C167"], ["RED", "#FC6255"], ["PURPLE", "#9A72AC"]]

export default class extends Controller {
  static targets = ["radius", "color", "circle", "dot", "wave"]

  connect() {
    this.r = 1.5
    this.c = 0
    this.render()
  }

  down(event) {
    try { event.currentTarget.setPointerCapture(event.pointerId) } catch {} // (throws for a pointer that's gone)
    this.drag = { x: event.clientX, r: this.r }
  }

  move(event) {
    if (this.drag) this.set(this.drag.r + (event.clientX - this.drag.x) * .01)
  }

  up() { this.drag = null }

  key(event) {
    if (["ArrowRight", "ArrowUp"].includes(event.key)) { event.preventDefault(); this.set(this.r + .1) }
    if (["ArrowLeft", "ArrowDown"].includes(event.key)) { event.preventDefault(); this.set(this.r - .1) }
  }

  set(r) {
    r = Math.round(Math.min(2.5, Math.max(.5, r)) * 10) / 10
    if (r === this.r) return
    this.r = r
    sfx.note(Math.round(r * 4))
    this.render()
  }

  recolor() {
    this.c = (this.c + 1) % COLORS.length
    sfx.note(this.c + 3)
    this.render()
  }

  render() {
    const [name, hex] = COLORS[this.c], px = this.r * 25
    this.radiusTarget.textContent = this.r.toFixed(1)
    this.radiusTarget.setAttribute("aria-valuenow", this.r)
    this.colorTarget.textContent = name
    this.colorTarget.style.color = this.colorTarget.style.borderColor = hex
    this.circleTarget.setAttribute("r", px)
    this.dotTarget.setAttribute("cx", 90 + px)
    this.dotTarget.setAttribute("fill", hex)
    this.waveTarget.setAttribute("stroke", hex)
  }
}
