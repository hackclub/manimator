import { Controller } from "@hotwired/stimulus"
import { capture } from "analytics"
import { Mascot } from "mascot"
import { Renderer } from "editor/renderer"
import { play as sound } from "editor/sounds"

// Today's goal, and what meeting it gets you. It's all driven by heartbeat:tick (heartbeat_controller), which says
// how long you've worked today, the goal, your streak and your time in all.
//
// The goal is one full turn. When the editor opens π says the session has started, and a clock in the bar runs while
// you work and says "paused" when you stop. An arc around π in the bar grows from 0 to 2π, the way angles go (from the right,
// counterclockwise), and reads out θ as it does. The moment it closes while you're here, π says so once ("Day 1 ✓"),
// the frame on the stage is saved as the scene's picture (Scene#frame) and shown as a postcard in pencil, on your
// first day you've earned a π sticker (Sticker) and ∞ asks when you'll sit down next (Pledge#next_session_at, which π messages you at). An hour in, all
// told, the postcard is made: the pencil turns to colour and it's stamped.
const DONE_KEY = "manimator:goal" // the day π last said you'd met the goal
const MADE_KEY = "manimator:postcard" // "made" once π's said the postcard is made
const START_KEY = "manimator:session" // the day π last said your session had started
// The clock in the bar runs on its own between heartbeats, while you're working: the same signs and the same two
// minutes the heartbeat goes by (heartbeat_controller), and never further ahead of the server than AHEAD seconds.
const SIGNS = ["keydown", "pointermove", "pointerdown", "wheel", "scroll"]
const IDLE_AFTER = 120_000
const AHEAD = 45
const START_FOR = 9_000
const SNAP_EVERY = 60_000
const WIDTH = 960
const MAX_FRAME = 380_000 // characters of data URL; the server takes 400 KB

const read = key => { try { return localStorage.getItem(key) } catch { return null } }
const write = (key, value) => { try { localStorage.setItem(key, value) } catch { /* storage unavailable */ } }
const today = () => new Date().toDateString()
const minutes = seconds => Math.floor(seconds / 60)
// "0:42", "10:00"
const mmss = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`

// 0.25 of a turn is "0.5π"; a half is "π"; all of it is "2π".
function theta(turn) {
  const halves = Math.round(turn * 20) / 10
  return halves === 0 ? "0" : `${halves === 1 ? "" : halves}π`
}

// "7pm", "3:30pm"
function clock(date) {
  const h = date.getHours(), m = date.getMinutes()
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`
}

export default class extends Controller {
  static targets = ["dial", "arc", "hand", "minutes", "theta", "shade", "card", "pi", "bubble", "postcard", "picture",
    "caption", "next", "question", "times", "start", "sticker", "stickerLine"]
  static values = { poses: Object, scenesUrl: String, pledgeUrl: String, slot: String, frame: String, needsAddress: Boolean }

  connect() {
    this.last = null // the tick before this one
    this.met = false // today's goal has been met, now or before the page opened
    this.snappedAt = 0
    this.picture = null // the frame as last snapped here, a data URL
    this.shown = 0 // today's seconds as the bar shows them, running ahead of the last heartbeat
    this.activeAt = Date.now() // opening the editor counts as being here
    this.noteActivity = () => { this.activeAt = Date.now() }
    SIGNS.forEach(sign => window.addEventListener(sign, this.noteActivity, { capture: true, passive: true }))
    this.clock = setInterval(() => this.run(), 1000)
  }

  disconnect() {
    this.mascot?.stop()
    clearTimeout(this.inking)
    clearTimeout(this.stamping); clearTimeout(this.rising); clearTimeout(this.meeting)
    clearTimeout(this.starting)
    if (this.hasStartTarget) this.startTarget.hidden = true
    if (this.hasDialTarget) this.dialTarget.classList.remove("goal__dial--pop")
    clearInterval(this.clock)
    SIGNS.forEach(sign => window.removeEventListener(sign, this.noteActivity, { capture: true }))
  }

  get working() {
    return document.visibilityState === "visible" && Date.now() - this.activeAt < IDLE_AFTER
  }

  get editor() {
    return this.application.getControllerForElementAndIdentifier(this.element.closest(".app"), "editor")
  }

  // Where you stand, every half minute you're working and once when the page opens.
  tick({ detail }) {
    const was = this.last
    this.last = detail
    this.met ||= detail.completed
    // The server's count is the truth; the bar only keeps its own if it's a few seconds ahead, so it never ticks back
    const ahead = this.shown - detail.today_seconds
    this.shown = was && ahead > 0 && ahead < 20 ? this.shown : detail.today_seconds
    this.draw({ ...detail, today_seconds: this.shown })
    if (!was && !detail.completed && read(START_KEY) !== today()) this.start(detail)

    const made = detail.total_seconds >= detail.postcard_seconds
    const justMet = was && !was.completed && detail.completed && read(DONE_KEY) !== today()
    const justMade = was && was.total_seconds < was.postcard_seconds && made && read(MADE_KEY) !== "made"
    if (justMet) this.celebrate(detail, made)
    else if (justMade) this.celebrate(detail, true, { hour: true })
  }

  // Every second: while you're working the clock runs, so you can see the session is on; when you stop, it says so.
  run() {
    const tick = this.last
    if (!tick || tick.completed) return
    const working = this.working
    this.element.classList.toggle("goal--paused", !working)
    if (working) this.shown = Math.min(this.shown + 1, tick.today_seconds + AHEAD, tick.goal_seconds - 1)
    this.draw({ ...tick, today_seconds: this.shown })
    if (!working) this.thetaTarget.textContent = "paused"
  }

  // The session's on: π says so once a day, under the dial, and the dial pops.
  start({ first_day, goal_seconds }) {
    write(START_KEY, today())
    this.startTarget.textContent = first_day ? `Your first session has started. ${minutes(goal_seconds)} minutes in here and a π sticker is in the post.`
      : `Today’s session has started. ${minutes(goal_seconds)} minutes closes the circle.`
    this.startTarget.hidden = false
    this.dialTarget.classList.add("goal__dial--pop")
    this.starting = setTimeout(() => this.dismissStart(), START_FOR)
    capture("editor_session_started", { first_day })
  }

  dismissStart() {
    clearTimeout(this.starting)
    this.startTarget.hidden = true
    if (this.shadeTarget.hidden) this.dialTarget.classList.remove("goal__dial--pop")
  }

  draw({ today_seconds, goal_seconds, completed }) {
    const turn = completed ? 1 : Math.min(today_seconds / goal_seconds, 1)
    this.arcTarget.style.strokeDasharray = `${turn} 1`
    this.handTarget.style.transform = `rotate(${-turn * 360}deg)`
    this.element.classList.toggle("goal--met", completed)
    this.minutesTarget.textContent = completed ? `${minutes(today_seconds)} min today` : `${mmss(today_seconds)} of ${mmss(goal_seconds)}`
    this.thetaTarget.textContent = `θ = ${theta(turn)}${completed ? " ✓" : ""}`
    this.dialTarget.title = completed ? "Full turn. Today’s goal is met."
      : `Today’s goal is one full turn: ${minutes(goal_seconds)} minutes in the editor.`
  }

  // The goal's met (or the hour's up): π says so, with your frame as the postcard.
  celebrate(tick, made, { hour = false } = {}) {
    if (!hour) write(DONE_KEY, today())
    const firstMade = made && read(MADE_KEY) !== "made"
    if (made) write(MADE_KEY, "made")

    this.snap({ force: true })
    this.showPicture(this.picture || this.frameValue)
    // Just made: it opens in pencil and the colour comes in. Made a while ago: it's in colour already.
    this.postcardTarget.classList.toggle("goal__postcard--made", made && !firstMade)
    if (firstMade) this.inking = setTimeout(() => {
      this.postcardTarget.classList.add("goal__postcard--made")
      // The pencil turning to colour: a harp running up, then the stamp coming down (if the card's still open)
      if (this.shadeTarget.hidden) return
      sound("soft", s => s.reveal(.9))
      this.stamping = setTimeout(() => { if (!this.shadeTarget.hidden) sound("soft", s => s.thuds(1)) }, 700)
    }, 900)
    // Day one earns the sticker (Sticker): we post it once we know who they are and where they live
    this.stickerTarget.hidden = hour || !tick.first_day
    this.stickerLineTarget.textContent = this.needsAddressValue ? "A π sticker is yours. Add your address at auth.hackclub.com, sign in here again, and we’ll post it."
      : "A π sticker is yours. We’ll post it to the address Hack Club has for you."
    const left = Math.max(1, Math.ceil((tick.postcard_seconds - tick.total_seconds) / 60))
    this.captionTarget.textContent = made
      ? "Your postcard is made. It’s mailed free with whatever prize you earn, or on its own when you ship."
      : `Your frame, in pencil for now. At 1 hour it’s made into your postcard: ${left} ${left === 1 ? "minute" : "minutes"} to go.`

    const asking = !hour && tick.first_day && this.hasNextTarget && this.slotValue
    if (this.hasNextTarget) this.nextTarget.hidden = !asking
    if (asking) this.offerTimes()

    this.returnTo = document.activeElement // (where focus goes back to, if you go into the card and close it from there)
    this.shadeTarget.hidden = false
    this.mascot ||= new Mascot(this.piTarget, this.bubbleTarget, this.posesValue)
    this.mascot.say(hour ? "One hour in. That’s a postcard!" : this.cheer(tick), "hooray")
    this.mascot.dance()
    this.dialTarget.classList.add("goal__dial--pop")
    // The day's goal closed: the biggest sound the editor makes, a rush of air and a full chord, then a bell for each
    // day of the streak climbing after it (to a week's worth); the sticker, on day one, its own little jingle. An hour
    // in (the postcard), bells in a run.
    if (hour) sound("notable", s => s.chime([0, 2, 4, 7], .11))
    else {
      sound("big", s => s.burst(1))
      if (tick.streak > 1) this.rising = setTimeout(() => { if (!this.shadeTarget.hidden) sound("big", s => s.rise(Math.min(tick.streak, 7))) }, 450)
      if (tick.first_day) this.meeting = setTimeout(() => { if (!this.shadeTarget.hidden) sound("soft", s => s.meet(84)) }, 650)
    }
    capture(hour ? "editor_postcard_made" : "editor_goal_met", { first_day: tick.first_day, streak: tick.streak, asked_next: !!asking })
  }

  cheer({ first_day, streak }) {
    if (first_day) return "Day 1 ✓ That’s a full turn, and your streak has started."
    return streak > 1 ? `${streak}-day streak ✓ Today’s turn is closed.` : "Today ✓ A new streak starts here."
  }

  close(event) {
    if (this.shadeTarget.hidden) return
    // (Keep going is a button that sounds itself: application.js)
    if (!event?.currentTarget?.classList?.contains("goal__on")) sound("whisper", s => s.bell(0, { gain: .04, decay: 1 }))
    clearTimeout(this.stamping); clearTimeout(this.rising); clearTimeout(this.meeting)
    const inside = this.shadeTarget.contains(document.activeElement), back = this.returnTo
    this.returnTo = null
    this.shadeTarget.hidden = true
    // Closed from inside it (×, Keep going, Escape on one of them): back where you were, not lost on the page
    if (inside && back?.isConnected && back !== document.body) back.focus({ preventScroll: true })
    this.dialTarget.classList.remove("goal__dial--pop")
    this.mascot?.stop()
  }

  closeOutside(event) {
    if (event.target === this.shadeTarget) this.close()
  }

  // The picture of your scene
  // ---------------------------------------------------------------------------

  // Once the goal's been met, each save of the scene takes its picture again, a minute apart at most.
  saved() {
    if (this.met || this.frameValue) this.snap()
  }

  // Draws the frame you're on (or one from the middle, at the very start) onto a canvas of its own, 960 across
  // whatever size the stage is, and saves it as the scene's frame.
  snap({ force = false } = {}) {
    const editor = this.editor, store = editor?.store
    if (!store?.length || (!force && Date.now() - this.snappedAt < SNAP_EVERY)) return
    try {
      const canvas = document.createElement("canvas"), renderer = new Renderer(canvas)
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      renderer.resize(WIDTH / dpr, (WIDTH * 9) / 16 / dpr)
      const frame = store.frames[editor.frame || Math.floor(store.length * 0.45)] ?? store.frames[store.length - 1]
      renderer.setBodyFont(store.font ?? "") // the style's, as on the stage
      renderer.draw(frame, store.strings, store.background, { hoverLine: null })
      // Line drawings come out small; a busy frame gets squeezed harder until it fits
      let url
      for (const quality of [.82, .6, .4]) {
        url = canvas.toDataURL("image/jpeg", quality)
        if (url.length <= MAX_FRAME) break
      }
      if (url.length > MAX_FRAME || !url.startsWith("data:image/jpeg")) return
      this.picture = url
      this.snappedAt = Date.now()
      if (!this.shadeTarget.hidden) this.showPicture(url)
      // A scene that's never been saved has nowhere to keep it yet: its first save comes back through saved()
      if (editor.scene?.id) this.send(`${this.scenesUrlValue}/${editor.scene.id}`, { scene: { frame: url } }).catch(() => { this.snappedAt = 0 })
      else this.snappedAt = 0
    } catch { /* no picture this time */ }
  }

  showPicture(url) {
    this.pictureTarget.hidden = !url
    if (url) this.pictureTarget.src = url
  }

  // Your next sit-down
  // ---------------------------------------------------------------------------

  // Tomorrow, the day after, and the weekend if that's neither, each at the time of day you pledged.
  offerTimes() {
    const [hour, minute] = this.slotValue.split(":").map(Number)
    const at = days => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(hour, minute, 0, 0); return d }
    const day = date => date.toLocaleDateString("en-US", { weekday: "long" })
    const saturday = (6 - new Date().getDay() + 7) % 7
    const weekend = [saturday, saturday + 1].find(days => days > 2 && days < 7)
    const times = [["Tomorrow", at(1)], [day(at(2)), at(2)], ...(weekend ? [[day(at(weekend)), at(weekend)]] : [])]
    this.timesTarget.replaceChildren(...times.map(([name, date]) => {
      const button = document.createElement("button")
      button.className = "goal__time"
      button.textContent = `${name} at ${clock(date)}`
      button.addEventListener("click", () => this.book(button, date))
      return button
    }))
  }

  async book(button, date) {
    const buttons = [...this.timesTarget.children]
    sound("whisper", s => s.tick(buttons.indexOf(button)))
    buttons.forEach(b => { b.disabled = true })
    try {
      await this.send(this.pledgeUrlValue, { pledge: { next_session_at: date.toISOString() } })
      this.questionTarget.textContent = `${button.textContent} it is. π will message you then.`
      sound("soft", s => s.chime([2, 4, 7], .08)) // a date: three bells
      this.timesTarget.hidden = true
      capture("editor_next_session_booked", { days_out: Math.round((date - Date.now()) / 86_400_000) })
    } catch {
      buttons.forEach(b => { b.disabled = false })
      this.questionTarget.textContent = "That didn’t save. Try once more?"
    }
  }

  async send(url, body) {
    const response = await fetch(url, {
      method: "PATCH", body: JSON.stringify(body),
      headers: { "Content-Type": "application/json", Accept: "application/json",
        "X-CSRF-Token": document.querySelector("meta[name=csrf-token]")?.content },
    })
    if (!response.ok) throw new Error(`${url}: ${response.status}`)
  }
}
