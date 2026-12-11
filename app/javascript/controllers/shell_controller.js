import { Controller } from "@hotwired/stimulus"

const VIEW_KEY = "manimator:view"
// Buddy, board and examples are hidden for now (show.html.erb): one left open last time opens home instead
const VIEWS = ["home", "code", "docs"]

// The app shell: the rail switches between home and the editor's side panels.
export default class extends Controller {
  static targets = ["date"]

  connect() {
    let view = "home"
    try { view = localStorage.getItem(VIEW_KEY) ?? view } catch { /* storage unavailable */ }
    this.set(VIEWS.includes(view) ? view : "home")
    const now = new Date()
    const day = now.toLocaleDateString("en-US", { weekday: "long" }).toLowerCase()
    const date = now.toLocaleDateString("en-US", { month: "short", day: "numeric" }).toLowerCase()
    this.dateTargets.forEach(el => el.textContent = `${day} · ${date}`)
  }

  show({ params: { view } }) {
    if (view) this.set(view)
  }

  set(view) {
    this.element.dataset.view = view
    for (const el of this.element.querySelectorAll(".app__rail-item")) el.classList.toggle("app__rail-item--on", el.dataset.view === view)
    try { localStorage.setItem(VIEW_KEY, view) } catch { /* storage unavailable */ }
    this.dispatch("changed", { detail: { view } })
  }
}
