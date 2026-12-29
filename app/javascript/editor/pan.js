// A finger moving the timeline where the editor does the scrolling rather than the browser (the category selector's open:
// it's held to the rows from here, and would trail behind a scroll of the browser's own). One way or the other, whichever it
// sets off in, and on a little once it's let go.

const COAST_MS = 325 // how quickly it slows, let go: iOS's own
const STOP = 0.02 // px a ms
const RECENT_MS = 80 // held still this long before letting go, it stays where it is

export class Pan {
  // scroll(dx, dy) → [dx, dy], how far it really went; calm(): no coasting
  constructor(scroll, calm = () => false) {
    Object.assign(this, { scroll, calm })
    this.axis = null
    this.moves = [] // the last few: { at, d }
    this.owed = 0 // (less than the scroller can go, kept for the next)
  }

  // The finger's gone this far since the last
  by(dx, dy, at) {
    if (this.over) return
    this.axis ??= Math.abs(dx) >= Math.abs(dy) ? "x" : "y"
    const d = this.axis === "x" ? dx : dy
    this.moves.push({ at, d })
    this.moves = this.moves.filter(m => at - m.at <= RECENT_MS)
    this.go(d)
  }

  // px a ms, over the last moves
  speed(at) {
    const m = this.moves.filter(m => at - m.at <= RECENT_MS)
    return m.length < 2 ? 0 : m.slice(1).reduce((n, { d }) => n + d, 0) / Math.max(1, m.at(-1).at - m[0].at)
  }

  // Scrolled d, and whether it could be
  go(d) {
    const want = d + this.owed, went = this.axis === "x" ? this.scroll(want, 0)[0] : this.scroll(0, want)[1]
    this.owed = want - went
    if (Math.abs(this.owed) < 1) return true
    this.owed = 0 // (an end: nothing saved up against it)
    return false
  }

  // Let go: on from there, slowing, till it's stopped or something stops it
  release(at) {
    let v = this.speed(at), last = null
    if (this.over || this.calm() || Math.abs(v) < STOP) return
    const step = now => {
      const ms = last == null ? 16 : Math.min(50, now - last)
      last = now
      const slow = Math.exp(-ms / COAST_MS), d = v * COAST_MS * (1 - slow)
      v *= slow
      this.raf = this.go(d) && Math.abs(v) >= STOP ? requestAnimationFrame(step) : null
    }
    this.raf = requestAnimationFrame(step)
  }

  get coasting() { return this.raf != null }

  // For good: another finger has it, or what it was for is done
  stop() {
    this.over = true
    if (this.raf) cancelAnimationFrame(this.raf)
    this.raf = null
  }
}
