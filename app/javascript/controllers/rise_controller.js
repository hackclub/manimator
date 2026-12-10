import { Controller } from "@hotwired/stimulus"
import { sfx } from "sfx"

// The prize grid: the first time it scrolls into view, the prizes rise in one after another, a note each, climbing.
export default class extends Controller {
  connect() {
    this.element.classList.add("is-waiting")
    this.observer = new IntersectionObserver(entries => {
      if (!entries[0].isIntersecting) return
      this.observer.disconnect()
      this.element.classList.replace("is-waiting", "is-risen")
      sfx.rise(this.element.children.length)
    }, { threshold: .3 })
    this.observer.observe(this.element)
  }

  disconnect() { this.observer?.disconnect() }
}
