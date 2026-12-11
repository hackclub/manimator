import { Controller } from "@hotwired/stimulus"
import { sfx } from "sfx"

// Step 3: slide the hours along and the curve fills in; each prize ticks off as you pass the hours it takes, with a chime.
export default class extends Controller {
  static targets = ["input", "clip", "total", "chip"]

  connect() {
    this.h = Number(this.inputTarget.value)
    this.render()
  }

  change() {
    const h = Number(this.inputTarget.value), was = this.h
    this.chipTargets.forEach((chip, j) => { const at = Number(chip.dataset.hours); if (was < at && h >= at) sfx.chime([j * 2 + 4, j * 2 + 6, j * 2 + 9]) })
    if (Math.floor(h * 4) !== Math.floor(was * 4)) sfx.note(Math.floor(h * 2))
    this.h = h
    this.render()
  }

  render() {
    const minutes = Math.round(this.h * 60)
    this.clipTarget.setAttribute("width", (10 + this.h / 4.5 * 380).toFixed(1))
    this.totalTarget.textContent = `${Math.floor(minutes / 60)} h ${minutes % 60} m sent in`
    this.chipTargets.forEach(chip => {
      const at = Number(chip.dataset.hours), done = this.h >= at, left = Math.ceil((at - this.h) * 60)
      chip.classList.toggle("is-done", done)
      chip.textContent = done ? `${chip.dataset.name} ✓` : `${chip.dataset.name}, ${left >= 60 ? `${Math.floor(left / 60)} h ${left % 60} m` : `${left} m`} to go`
    })
  }
}
