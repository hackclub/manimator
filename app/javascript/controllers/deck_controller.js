import { Controller } from "@hotwired/stimulus"
import { sfx } from "sfx"

// Step 1's question cards, fanned out. Clicking one sends the front card to the back, with a bell.
export default class extends Controller {
  static targets = ["card"]

  connect() {
    this.order = this.cardTargets.map((_, i) => i)
    this.render()
  }

  next(event) {
    const i = this.cardTargets.indexOf(event.currentTarget)
    sfx.chime([this.order.indexOf(i) + 5], 0)
    this.order.unshift(this.order.pop())
    this.render()
  }

  render() {
    this.cardTargets.forEach((card, i) => { card.dataset.slot = this.order.indexOf(i) })
  }
}
