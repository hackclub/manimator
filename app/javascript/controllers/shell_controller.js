import { Controller } from "@hotwired/stimulus"
import { play as sound } from "editor/sounds"

const VIEW_KEY = "manimator:view"
// Buddy, board and examples are hidden for now (show.html.erb): one left open last time opens home instead
const VIEWS = ["home", "code", "docs", "proof", "style"]

// The app shell: the rail switches between home and the editor's side panels.
export default class extends Controller {
  static targets = ["date"]

  connect() {
    // A ?view= in the address wins (a link or a reload opens where it says), else where you were last time
    let view = new URL(location.href).searchParams.get("view")
    if (!VIEWS.includes(view)) {
      view = "home"
      try { view = localStorage.getItem(VIEW_KEY) ?? view } catch { /* storage unavailable */ }
    }
    this.set(VIEWS.includes(view) ? view : "home")
    const now = new Date()
    const day = now.toLocaleDateString("en-US", { weekday: "long" }).toLowerCase()
    const date = now.toLocaleDateString("en-US", { month: "short", day: "numeric" }).toLowerCase()
    this.dateTargets.forEach(el => el.textContent = `${day} · ${date}`)
  }

  show({ params: { view }, currentTarget }) {
    // Another view from the rail: a whisper of a pluck, its own note for each (the cards and buttons that switch view
    // as well say so their own way)
    if (view && view !== this.element.dataset.view && currentTarget?.classList?.contains("app__rail-item")) {
      sound("whisper", s => s.tick(VIEWS.indexOf(view)), { key: "rail" })
    }
    if (view) this.set(view)
  }

  set(view) {
    if (!VIEWS.includes(view)) view = "home" // a hidden one (examples) isn't opened by anything left pointing at it
    this.element.dataset.view = view
    // The views are all laid out in a row (app.css .app__screen); the off-screen ones are inert so the keyboard and
    // screen readers skip them.
    for (const screen of this.element.querySelectorAll(".app__screen")) {
      screen.inert = !screen.classList.contains(`app__screen--${view}`)
    }
    // Which view is open, said as well as shown (on a phone the other tabs are only icons: their names are aria-labels)
    for (const el of this.element.querySelectorAll(".app__rail-item")) {
      el.classList.toggle("app__rail-item--on", el.dataset.view === view)
      el.toggleAttribute("aria-current", el.dataset.view === view)
      if (el.dataset.view === view) el.setAttribute("aria-current", "page")
    }
    try { localStorage.setItem(VIEW_KEY, view) } catch { /* storage unavailable */ }
    // The address says where you are, so a reload or a shared link opens there
    const url = new URL(location.href)
    if (url.searchParams.get("view") !== view) {
      url.searchParams.set("view", view)
      history.replaceState(history.state, "", url)
    }
    this.dispatch("changed", { detail: { view } })
  }
}
