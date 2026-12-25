// One audio engine for the whole visit. It lives at module level, so it survives Turbo swapping the page: the piano
// bed that started on the landing page keeps playing into onboarding instead of stopping and loading again, and a
// sound triggered by a click plays at once. Browsers only allow audio after a gesture, so nothing is made until
// unlock() runs inside one (a click, tap or keypress).
//
// The bed is the landing page's music (generated with ElevenLabs, see script/generate_audio.rb). It sits in C major,
// which is what sfx.js tunes its chimes to.
const KEY = "manimator:sound"
// Three channels, each its own volume (0 to 1) and mute, kept per browser: the UI's sounds (sfx.js, and the room they
// ring in), the music (the bed), and the video's own sounds. "sound" (on/off, above) is all of them at once.
const LEVELS_KEY = "manimator:levels"
const CHANNELS = ["ui", "music", "video"]
const BED_LEVEL = .35
const FADE = 3   // seconds to fade the bed in
const XFADE = 4  // seconds of overlap where the bed loops back to its start
const GRACE = 400 // ms a page change has to bring in a new sound controller before the music fades

const store = {
  get() { try { return localStorage.getItem(KEY) } catch { return null } },
  set(v) { try { localStorage.setItem(KEY, v) } catch {} }
}

// What's kept, read safely: a channel missing or garbled is full volume, not muted
// (`fallback`: what to keep if what's stored can't be read, as when the browser blocks storage)
function readLevels(fallback = null) {
  let kept = {}
  try { kept = JSON.parse(localStorage.getItem(LEVELS_KEY)) ?? fallback ?? {} } catch { if (fallback) return fallback }
  return Object.fromEntries(CHANNELS.map(c => {
    const v = Number(kept?.[c]?.volume)
    return [c, { volume: Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1, muted: kept?.[c]?.muted === true }]
  }))
}

const buffers = new Map() // url → Promise<AudioBuffer>
let users = 0, leaveTimer = null

export const audio = {
  ctx: null,
  master: null, // everything
  sfx: null,    // one-shots, dry and through the room
  room: null,   // a soft reverb the one-shots can send into
  bed: null,    // { url, gain, timer }
  channels: null, // { ui, music, video }: a gain each, into master
  levels: readLevels(),
  bedLevel: BED_LEVEL, // how loud this page wants the music (the editor wants it quieter), before the music channel
  on: store.get() !== "off",

  get playing() { return !!(this.on && this.ctx && this.bed) },
  // …and can be heard: the music channel isn't muted or turned right down
  get audible() { return this.playing && this.gainOf("music") > 0 },

  // A channel's gain: its volume squared (so the slider's middle sounds like the middle), 0 muted
  gainOf(channel) {
    const { volume, muted } = this.levels[channel]
    return muted ? 0 : volume * volume
  },

  // Changes a channel's volume and/or mute, at once if the audio's made (a short glide, no click), and keeps it
  // (merged into what's kept now, not this page's copy, so another tab's change to another channel isn't undone)
  setLevel(channel, change) {
    if (!CHANNELS.includes(channel)) return
    const now = readLevels(this.levels)
    this.levels = { ...now, [channel]: { ...now[channel], ...change } }
    try { localStorage.setItem(LEVELS_KEY, JSON.stringify(this.levels)) } catch {}
    this.applyLevels()
  },

  // Every channel's gain to its level (a short glide, no click), and everyone told
  applyLevels() {
    for (const c of CHANNELS) {
      const g = this.channels?.[c]?.gain
      if (g) { g.cancelScheduledValues(this.ctx.currentTime); g.setTargetAtTime(this.gainOf(c), this.ctx.currentTime, .03) }
    }
    this.changed()
  },

  setOn(on) {
    this.on = on
    store.set(on ? "on" : "off")
    on ? this.ctx?.resume() : this.stopBed()
    this.changed()
  },

  // Call from inside a gesture. Returns false when sound is off or Web Audio is missing.
  unlock() {
    if (!this.on) return false
    if (this.ctx) { if (this.ctx.state === "suspended" && !document.hidden) this.ctx.resume(); return true }
    const AC = window.AudioContext || window.webkitAudioContext
    if (!AC) return false
    const ctx = this.ctx = new AC()
    this.master = ctx.createGain()
    this.master.connect(ctx.destination)
    this.channels = Object.fromEntries(CHANNELS.map(c => {
      const g = ctx.createGain()
      g.gain.value = this.gainOf(c)
      g.connect(this.master)
      return [c, g]
    }))
    this.sfx = ctx.createGain()
    this.sfx.connect(this.channels.ui)
    this.room = ctx.createConvolver()
    this.room.buffer = impulse(ctx, 2.6)
    const wet = ctx.createGain()
    wet.gain.value = .5
    this.room.connect(wet).connect(this.channels.ui)
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) ctx.suspend()
      else if (this.on) ctx.resume()
    })
    return true
  },

  load(url) {
    if (!url || !this.ctx) return Promise.reject()
    if (!buffers.has(url)) {
      const p = fetch(url).then(r => r.arrayBuffer()).then(b => this.ctx.decodeAudioData(b))
      p.catch(() => buffers.delete(url))
      buffers.set(url, p)
    }
    return buffers.get(url)
  },

  play(buf, { gain = .5, rate = 1 } = {}) {
    if (!this.on || !this.ctx || !buf) return
    const src = this.ctx.createBufferSource(), g = this.ctx.createGain()
    src.buffer = buf
    src.playbackRate.value = rate
    g.gain.value = gain
    src.connect(g).connect(this.sfx)
    src.start()
  },

  // Starts the bed, or carries on with the one already playing, at `level` (this page's: the editor's is quieter).
  // `stream`: play through a media element (progressive, no full decode) rather than decoding the whole file — for the
  // editor's long soundtrack tracks, which would be hundreds of MB of RAM decoded whole.
  async startBed(url, level = BED_LEVEL, { stream = false, onEnd = null } = {}) {
    if (!this.unlock() || !url) return
    this.bedLevel = level
    if (this.bed) return this.fadeBed(level, FADE)
    await this.beginBed(url, { stream, onEnd, fade: FADE })
  },

  // Switches the bed to a different track (the editor's music picker, or one track rolling into the next), overlapping
  // the old and new for XFADE seconds so one dissolves into the other. Nothing playing yet: just starts it. Same track
  // already on: only eases to `level`. `onEnd`: a streamed track calls it XFADE from its end, so the next can cross in.
  async changeBed(url, level = this.bedLevel, { stream = false, onEnd = null } = {}) {
    if (!this.unlock() || !url) return
    if (!this.bed) return this.startBed(url, level, { stream, onEnd })
    if (this.bed.url === url) return this.fadeBed(level, FADE)
    this.bedLevel = level
    await this.beginBed(url, { stream, onEnd, fade: XFADE, replacing: this.bed })
  },

  // Brings a fresh bed in from silence over `fade` seconds — decoding and looping a buffer, or wiring up a streaming
  // element — and, if it's taking over from another, fades that one out over the same stretch and lets it go. If the
  // source won't load, or another bed takes over while this one is still loading, nothing is left playing or leaking.
  async beginBed(url, { stream, onEnd = null, fade, replacing = null }) {
    const gain = this.ctx.createGain()
    gain.gain.value = 0
    gain.connect(this.channels.music)
    const bed = this.bed = { url, gain, timer: null, el: null, released: false, ending: false }
    this.changed()
    try {
      if (stream) {
        const el = bed.el = new Audio(url)
        el.preload = "auto"
        this.ctx.createMediaElementSource(el).connect(gain)
        // With an onEnd, run through to the next track: fire the handover XFADE seconds before the end so they cross
        // over (and once at the very end, as a backstop). Without one, just loop this track.
        if (onEnd) {
          const roll = () => { if (!bed.ending && !bed.released) { bed.ending = true; onEnd() } }
          // Within XFADE of a known end: hand over so the next track crosses in. The `ended` event is the backstop if
          // the duration never resolves (it won't fire the handover early, since duration must be finite above).
          el.addEventListener("timeupdate", () => {
            const left = el.duration - el.currentTime
            if (Number.isFinite(left) && left <= XFADE) roll()
          })
          el.addEventListener("ended", roll)
        } else {
          el.loop = true
        }
        await el.play()
      } else {
        const buf = await this.load(url)
        if (this.bed === bed) this.loopBed(buf, this.ctx.currentTime + .05)
      }
    } catch {
      if (this.bed === bed) this.bed = replacing
      this.releaseBed(bed)
      this.changed() // (the player showed it playing from the start)
      return
    }
    // Taken over while loading: drop what we built (and the bed we meant to replace, so it doesn't linger)
    if (this.bed !== bed) { if (replacing) this.dropBed(replacing, fade); return this.releaseBed(bed) }
    if (replacing) this.dropBed(replacing, fade)
    this.fadeBed(this.bedLevel, fade)
  },

  // Plays the bed from `t` and schedules the next copy to start XFADE seconds before this one ends, crossfading the
  // two so the loop point can't be heard.
  loopBed(buf, t) {
    const bed = this.bed, ctx = this.ctx
    if (!bed) return
    const src = ctx.createBufferSource(), g = ctx.createGain(), len = buf.duration
    src.buffer = buf
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(1, t + XFADE)
    g.gain.setValueAtTime(1, t + len - XFADE)
    g.gain.linearRampToValueAtTime(0, t + len)
    src.connect(g).connect(bed.gain)
    src.start(t)
    src.stop(t + len)
    const next = t + len - XFADE
    bed.timer = setTimeout(() => this.bed === bed && this.loopBed(buf, next), (next - ctx.currentTime - 1) * 1000)
  },

  fadeBed(to, secs) {
    const g = this.bed?.gain.gain, now = this.ctx?.currentTime
    if (!g) return
    g.cancelScheduledValues(now)
    g.setValueAtTime(g.value, now)
    g.linearRampToValueAtTime(to, now + secs)
  },

  stopBed(secs = 1) {
    const bed = this.bed
    if (!bed) return
    this.bed = null
    this.dropBed(bed, secs)
    this.changed()
  },

  // Fades a bed out over `secs` and lets it go once it's silent.
  dropBed(bed, secs) {
    if (!bed || bed.released) return
    const g = bed.gain.gain, t = this.ctx.currentTime
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0, t + secs)
    clearTimeout(bed.timer)
    setTimeout(() => this.releaseBed(bed), secs * 1000 + 100)
  },

  // Everything a bed holds, released and idempotent: its loop timer stopped, a streaming element paused and dropped
  // (so it stops fetching), its gain unhooked.
  releaseBed(bed) {
    if (!bed || bed.released) return
    bed.released = true
    clearTimeout(bed.timer)
    if (bed.el) { bed.el.pause(); bed.el.removeAttribute("src"); bed.el.load() }
    try { bed.gain.disconnect() } catch {}
  },

  // Sound controllers check in and out. When a page change leaves none behind (the docs, say), the music fades.
  join() { users++; clearTimeout(leaveTimer) },
  leave() {
    users--
    clearTimeout(leaveTimer)
    leaveTimer = setTimeout(() => { if (users <= 0) this.stopBed(1.5) }, GRACE)
  },

  changed() { window.dispatchEvent(new CustomEvent("audio:change")) },
}

// A soft room: stereo noise that dies away, a little darker as it goes.
function impulse(ctx, secs) {
  const len = Math.round(ctx.sampleRate * secs), buf = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c)
    let lp = 0
    for (let i = 0; i < len; i++) {
      const k = i / len
      lp += (Math.random() * 2 - 1 - lp) * (.5 - k * .4)
      d[i] = lp * (1 - k) ** 3
    }
  }
  return buf
}

// Levels changed in another tab: this one follows (its sound, and an open Sound dialog)
addEventListener("storage", e => {
  if (e.key !== LEVELS_KEY) return
  audio.levels = readLevels()
  audio.applyLevels()
})
