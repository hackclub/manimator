import { Controller } from "@hotwired/stimulus"
import { sfx } from "sfx"

// Something small that makes its own sound when you press it: a prize (the plushie squeaks), a photo, a π in the
// footer's choir (a bell), an answer opening. It hops when it plays.
export default class extends Controller {
  static values = { step: Number, kind: { type: String, default: "note" } }

  play(event) {
    if (event?.type === "toggle" && !this.element.open) return
    if (this.kindValue === "squeak") sfx.squeak()
    else if (this.kindValue === "bell") sfx.bell(this.stepValue, { gain: .08 })
    else sfx.note(this.stepValue)
    if (event?.type === "toggle") return
    this.element.classList.remove("pop"); void this.element.offsetWidth; this.element.classList.add("pop")
  }
}
