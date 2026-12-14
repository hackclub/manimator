import { Controller } from "@hotwired/stimulus"

// How often the editor beats, and how long after your last key, pointer or scroll it stops
const EVERY = 30_000
const IDLE_AFTER = 120_000
const SIGNS = ["keydown", "pointermove", "pointerdown", "wheel", "scroll"]

// Counts your time in the editor. While the tab's showing and you've typed, moved the pointer or scrolled in the last
// two minutes, it tells the server you're still here every 30 seconds; the server does the counting
// (HeartbeatsController). Whatever comes back (today's seconds, the goal, your streak) goes out on window as
// heartbeat:tick, for anything that shows it, and the bar's streak and total are filled in here.
export default class extends Controller {
  static values = { url: { type: String, default: "/heartbeat" } }
  static targets = ["streak", "total", "week", "video"]

  connect() {
    this.activeAt = 0
    this.noteActivity = () => { this.activeAt = Date.now() }
    // Capturing, so a scroll inside a panel or a key the editor swallows still counts
    SIGNS.forEach(sign => window.addEventListener(sign, this.noteActivity, { capture: true, passive: true }))
    this.timer = setInterval(() => this.beat(), EVERY)
    // Opening the editor is the first beat, so the clock starts now and the next beat has something to count from
    this.beat({ opening: true })
  }

  disconnect() {
    clearInterval(this.timer)
    SIGNS.forEach(sign => window.removeEventListener(sign, this.noteActivity, { capture: true }))
  }

  get working() {
    return document.visibilityState === "visible" && Date.now() - this.activeAt < IDLE_AFTER
  }

  get timezone() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "" } catch { return "" }
  }

  // The video you're working on: the one open in the editor, while the code is showing
  get sceneId() {
    if (this.element.dataset.view !== "code") return null
    return this.application.getControllerForElementAndIdentifier(this.element, "editor")?.scene?.id ?? null
  }

  // Where you stand, without counting anything
  ask() {
    const params = new URLSearchParams({ timezone: this.timezone })
    if (this.sceneId) params.set("scene_id", this.sceneId)
    return this.tick(fetch(`${this.urlValue}?${params}`, { headers: { Accept: "application/json" } }))
  }

  beat({ opening = false } = {}) {
    if (!opening && !this.working) return
    return this.tick(fetch(this.urlValue, {
      method: "POST", body: JSON.stringify({ timezone: this.timezone, scene_id: this.sceneId }),
      headers: { "Content-Type": "application/json", Accept: "application/json",
        "X-CSRF-Token": document.querySelector("meta[name=csrf-token]")?.content },
    }))
  }

  // A beat that doesn't get through is just a missed beat: the next one makes up for it
  async tick(request) {
    try {
      const response = await request
      if (!response.ok) return
      const standing = await response.json()
      this.show(standing)
      window.dispatchEvent(new CustomEvent("heartbeat:tick", { detail: standing }))
    } catch {}
  }

  // Your streak in days, all your time, the time on the open video and your last seven days, wherever the page shows them
  show({ streak, total_seconds, scene_seconds, week = [] }) {
    this.streakTargets.forEach(target => { target.textContent = streak })
    this.totalTargets.forEach(target => { target.textContent = duration(total_seconds) })
    // The time on the video you have open, or nothing when there isn't one. Only the code view counts toward it (and
    // asks for it), but in docs the same video is still on screen: its time stays up rather than blinking out and back.
    const open = this.application.getControllerForElementAndIdentifier(this.element, "editor")?.scene?.id ?? null
    if (scene_seconds != null) this.videoFor = open
    const keep = scene_seconds == null && open != null && open === this.videoFor && this.element.dataset.view !== "code"
    if (!keep) this.videoTargets.forEach(target => {
      target.textContent = scene_seconds == null ? "" : `${duration(scene_seconds)} on this video`
    })
    this.weekTargets.forEach(target => {
      target.querySelectorAll(".home__weekday").forEach(day => day.remove())
      week.forEach(({ day, done }, i) => {
        const el = document.createElement("div")
        el.className = "home__weekday"
        // Its dot says whether that day's goal was reached by colour alone: in words too, to a screen reader (by how
        // long ago, as its letter alone can't tell a Tuesday from a Thursday)
        const back = week.length - 1 - i
        el.setAttribute("role", "img")
        el.setAttribute("aria-label", `${back === 0 ? "Today" : back === 1 ? "Yesterday" : `${back} days ago`}: ${done ? "goal reached" : "goal not reached"}`)
        el.innerHTML = `<span class="home__pip${done ? " home__pip--done" : ""}"></span><span class="mono-xs c-faint"></span>`
        el.lastChild.textContent = day
        target.append(el)
      })
    })
  }
}

// "2h 05m", or "40m" under an hour
function duration(seconds) {
  const minutes = Math.floor(seconds / 60)
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`
}
