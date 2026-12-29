import { Controller } from "@hotwired/stimulus"
import { audio } from "audio"
import { play as sound } from "editor/sounds"

// The editor's sound: its options (a dialog from the speaker in the bar) and its music.
//
// The options are three channels, each with its own volume and mute: the UI's sounds (editor/sounds.js and the
// buttons' clicks), the music, and the video's own sounds. A switch over them turns all sound on or off, the same
// switch as the landing page's "sound on". All of it is kept per browser (audio.js).
//
// The music is one of its own tracks, picked at random each time the editor loads and rolling on to the next as each
// ends, much quieter than the landing page's: crossfaded from the last page's piano bed if that's playing, else started
// by your first click or key (browsers allow audio only after one).
const CHANNELS = ["ui", "music", "video"]

export default class extends Controller {
  static targets = ["dialog", "button", "all", "row", "volume", "mute", "track"]
  static values = { bed: String, level: { type: Number, default: .12 } }

  connect() {
    audio.join()
    // When a track is ending, roll on to the next one (the engine calls this XFADE seconds before the end, so they
    // cross over). Only the editor streams tracks, so it's the only one that sets this hook.
    this.onBedEnd = () => this.advance()
    this.wake = () => { this.unwake(); this.start() }
    this.unwake = () => ["pointerdown", "keydown"].forEach(ev => window.removeEventListener(ev, this.wake, true))
    if (audio.on) {
      ;["pointerdown", "keydown"].forEach(ev => window.addEventListener(ev, this.wake, true))
      // Already playing (the music came with you), or arriving by a click, which counts as the gesture
      if (audio.ctx || navigator.userActivation?.hasBeenActive) this.wake()
    }
    this.render = this.render.bind(this)
    window.addEventListener("audio:change", this.render)
    this.render()
  }

  disconnect() {
    this.unwake()
    clearTimeout(this.previewTimer)
    window.removeEventListener("audio:change", this.render)
    audio.leave()
  }

  start() {
    if (!audio.unlock()) return
    // A different track each time the editor loads. changeBed, not startBed: if music came with you from the last page
    // (the onboarding's piano bed), this crossfades from it into the one we picked.
    const opt = this.randomTrack()
    if (opt) this.play(opt)
    else audio.changeBed(this.bedValue, this.levelValue) // no tracks compressed yet: fall back to the piano bed
  }

  // A track at random, so the editor opens on something different each visit.
  randomTrack() {
    if (!this.hasTrackTarget) return null
    const opts = [...this.trackTarget.options]
    return opts[Math.floor(Math.random() * opts.length)] || null
  }

  // Plays an option: shows it in the picker and crossfades to it — handing the engine the hook that rolls on to the
  // next track when this one ends.
  play(opt) {
    if (!opt) return
    this.trackTarget.value = opt.value
    audio.changeBed(opt.dataset.src, this.levelValue, { stream: opt.dataset.stream === "true", onEnd: this.onBedEnd })
  }

  // A different track picked: crossfade to it (for now: the next load picks its own). A soft note to confirm.
  track({ target }) {
    this.play(target.selectedOptions[0])
    sound("soft", s => s.plink(2))
  }

  // The track that's playing is ending: crossfade into the next one, wrapping back to the top after the last.
  advance() {
    if (!this.hasTrackTarget) return
    const opts = [...this.trackTarget.options]
    const i = opts.findIndex(o => o.value === this.trackTarget.value)
    this.play(opts[(i + 1) % opts.length])
  }

  open() {
    sound("soft", s => s.plink(0))
    this.render()
    this.dialogTarget.showModal()
  }

  close() {
    this.dialogTarget.close()
  }

  // However it closed (Done, Escape, the backdrop): a whisper of a press
  closed() {
    sound("whisper", s => s.press(), { key: "dismiss", gap: 200 })
  }

  // A click on the dialog's backdrop (outside its box) closes it too: pressed there as well as let go there, so a
  // slider dragged past the box's edge doesn't
  pressed(e) {
    this.downOutside = e.target === this.dialogTarget
  }

  closeOutside(e) {
    if (e.target === this.dialogTarget && this.downOutside) this.close()
    this.downOutside = false
  }

  // All sound, on or off. On again, the music comes back in.
  toggleAll() {
    const on = !audio.on
    audio.setOn(on)
    if (on) {
      this.start()
      sound("soft", s => s.chime([0, 2, 4], .06))
    }
  }

  // A channel's slider moved: its volume, at once. The UI's says how loud it is now, a tick at its new level, a moment
  // after the slider stops (not one for each step of a drag).
  volume({ target, params: { channel } }) {
    audio.setLevel(channel, { volume: Number(target.value) / 100, muted: false })
    if (channel !== "ui") return
    clearTimeout(this.previewTimer)
    this.previewTimer = setTimeout(() => sound("soft", s => s.tick(2)), 120)
  }

  mute({ params: { channel } }) {
    const muted = !audio.levels[channel].muted
    audio.setLevel(channel, { muted })
    // (unmuting the UI: heard at once, so you know it's back; muting it, nothing, as it's gone)
    if (channel === "ui" && !muted) sound("soft", s => s.tick(2))
  }

  render() {
    const on = audio.on
    if (this.hasButtonTarget) {
      const quiet = !on || CHANNELS.every(c => audio.levels[c].muted || audio.levels[c].volume === 0)
      this.buttonTarget.classList.toggle("app__sound--off", quiet)
      this.buttonTarget.setAttribute("aria-label", quiet ? "Sound (off)" : "Sound")
    }
    if (this.hasAllTarget) {
      this.allTarget.setAttribute("aria-checked", String(on))
      this.allTarget.textContent = on ? "On" : "Off"
    }
    for (const row of this.rowTargets) {
      const c = row.dataset.channel, { volume, muted } = audio.levels[c]
      row.classList.toggle("sound__row--off", !on || muted)
      const slider = row.querySelector("[data-sound-options-target~=volume]")
      const mute = row.querySelector("[data-sound-options-target~=mute]")
      slider.value = String(Math.round(volume * 100))
      slider.disabled = !on
      slider.setAttribute("aria-valuetext", muted ? "muted" : `${Math.round(volume * 100)}%`)
      mute.disabled = !on
      mute.removeAttribute("aria-pressed") // (its words say which it does)
      mute.textContent = muted ? "Unmute" : "Mute"
      mute.setAttribute("aria-label", `${muted ? "Unmute" : "Mute"} ${row.querySelector(".sound__name")?.firstChild?.textContent.trim().toLowerCase() ?? c}`)
    }
    if (this.hasTrackTarget) {
      const quiet = !on || audio.levels.music.muted
      this.trackTarget.closest(".sound__row")?.classList.toggle("sound__row--off", quiet)
      this.trackTarget.disabled = !on
    }
  }
}
