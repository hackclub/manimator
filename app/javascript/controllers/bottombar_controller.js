import { Controller } from "@hotwired/stimulus"
import { prefersReducedMotion } from "editor/reduced_motion"

// Narrow (vertical) screens have no room for the top bar, so its bits move down into the preview's bottom control
// bar: the sound button at the left, play + time in the middle, the goal dial at the right. The scene's name isn't shown.
// There's no top bar and no "Manimator" label in this view. Tapping the goal dial slides the Ship button in from the
// right edge, packing the bar to fit it; touching anything else slides it back out.
//
// The home view has no preview bar; there the sound button moves into the home content instead. On a wide screen
// every moved element goes back to the top bar where it started.
export default class extends Controller {
  static targets = ["bar", "controls", "left", "right", "homeSound"]

  connect() {
    // Each movable: the node, a stable anchor comment left at its home spot in the top bar (so it goes back in the
    // right order no matter what else moved), and dest(narrow, home) → the slot target name it belongs in for that
    // state (or null = back home to its anchor). Array order is the order within a shared slot.
    const spot = (sel, dest) => {
      const node = this.element.querySelector(sel)
      if (!node) return null
      const anchor = document.createComment("bottombar")
      node.parentNode.insertBefore(anchor, node)
      return { node, anchor, dest }
    }
    const editorBar = (narrow, home) => narrow && !home // the preview's bottom bar
    this.movables = [
      // Sound: the preview bar when editing, the home content on home, the top bar when wide.
      spot(".app__sound-box", (n, h) => (!n ? null : h ? "homeSound" : "left")),
      spot(".goal", (n, h) => (editorBar(n, h) ? "right" : null)),
      spot(".app__ship", (n, h) => (editorBar(n, h) ? "right" : null)), // rightmost: slides in from the right edge
    ].filter(Boolean)

    this.query = matchMedia("(max-width: 960px)")
    this.onQuery = () => this.relayout()
    this.query.addEventListener("change", this.onQuery)

    // The goal dial opens the Ship reveal (only while it lives in the preview bar).
    this.dial = this.element.querySelector(".goal__dial")
    this.onDial = (e) => { if (this.inBar) { e.stopPropagation(); this.toggleShip() } }
    this.dial && this.dial.addEventListener("click", this.onDial)

    // Any other interaction slides Ship back out.
    this.onElsewhere = (e) => {
      if (!this.shipOpen) return
      const t = e.target
      if (t && t.closest && (t.closest(".app__ship") || t.closest(".goal__dial"))) return
      this.closeShip()
    }
    document.addEventListener("pointerdown", this.onElsewhere, true)

    this.state = null
    this.relayout()
  }

  disconnect() {
    this.query.removeEventListener("change", this.onQuery)
    this.dial && this.dial.removeEventListener("click", this.onDial)
    document.removeEventListener("pointerdown", this.onElsewhere, true)
    this.clearDefer()
    this.restore() // leave the DOM the way it started
    for (const m of this.movables) m.anchor.remove()
  }

  // Ship lives in the preview bar — narrow, and not on the home view.
  get inBar() { return this.query.matches && this.element.dataset.view !== "home" }

  clearDefer() {
    if (this.deferTimer) { clearTimeout(this.deferTimer); this.deferTimer = null }
    if (this.deferStrip && this.onDeferEnd) this.deferStrip.removeEventListener("transitionend", this.onDeferEnd)
    this.deferStrip = this.onDeferEnd = null
  }

  relayout() {
    const prev = this.state
    const narrow = this.query.matches
    const home = this.element.dataset.view === "home"
    const key = `${narrow}|${home}`
    if (prev === key) return
    const [prevNarrow, prevHome] = prev ? prev.split("|").map(x => x === "true") : [narrow, home]
    this.state = key
    this.clearDefer()
    const apply = () => {
      if (!this.inBar) this.closeShip()
      for (const m of this.movables) {
        const slot = m.dest(narrow, home)
        const target = slot && this[`${slot}Target`]
        if (target) target.appendChild(m.node)
        else m.anchor.after(m.node) // back to its home spot, right after its anchor
      }
    }
    const strip = this.element.querySelector(".app__screen--home") ?? this.element.querySelector(".app__screen")
    if (prev !== null && prevNarrow && narrow && prevHome !== home && strip && !prefersReducedMotion()) {
      const finish = () => { this.clearDefer(); apply() }
      this.onDeferEnd = e => { if (e.target === strip && e.propertyName === "transform") finish() }
      this.deferStrip = strip
      strip.addEventListener("transitionend", this.onDeferEnd)
      this.deferTimer = setTimeout(finish, 420)
      return
    }
    apply()
  }

  restore() {
    for (const m of this.movables) m.anchor.after(m.node)
  }

  toggleShip() { this.shipOpen ? this.closeShip() : this.openShip() }

  openShip() {
    this.shipOpen = true
    this.hasControlsTarget && this.controlsTarget.classList.add("app__controls--ship")
  }

  closeShip() {
    this.shipOpen = false
    this.hasControlsTarget && this.controlsTarget.classList.remove("app__controls--ship")
  }
}
