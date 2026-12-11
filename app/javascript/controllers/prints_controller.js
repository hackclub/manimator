import { Controller } from "@hotwired/stimulus"
import { sfx } from "sfx"

// Made by Hack Club: three photos lying on the table. Click one to bring it to the front, with a note. They drop onto
// the table, with soft thuds, the first time you scroll to them.
export default class extends Controller {
  static targets = ["print"]

  connect() {
    this.observer = new IntersectionObserver(entries => {
      if (!entries[0].isIntersecting) return
      this.observer.disconnect()
      this.element.classList.add("is-dropped")
      sfx.thuds(this.printTargets.length)
    }, { threshold: .35 })
    this.observer.observe(this.element)
  }

  disconnect() { this.observer?.disconnect() }

  front(event) {
    const i = this.printTargets.indexOf(event.currentTarget)
    this.printTargets.forEach((print, j) => print.classList.toggle("is-front", j === i))
    sfx.note(i + 4)
  }
}
