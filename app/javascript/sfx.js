import { audio } from "audio"

// Small sounds made on the spot with Web Audio, so they play the instant they're asked for (nothing to fetch). Bells
// and plucks stay in C major pentatonic to sit inside the piano bed. Each one is a no-op until audio is unlocked.
const hz = midi => 440 * 2 ** ((midi - 69) / 12)
const C5 = 72
const PENTA = [0, 2, 4, 7, 9] // C D E G A
const scale = step => C5 + PENTA[((step % 5) + 5) % 5] + 12 * Math.floor(step / 5)

function ready() { return audio.on && audio.ctx && audio.ctx.state !== "closed" }

// A glassy bell: a sine with two slightly inharmonic overtones that die faster than it does.
function bell(t, midi, { gain = .12, decay = 1.6, wet = .6, pan = 0 } = {}) {
  const ctx = audio.ctx, out = ctx.createGain(), p = ctx.createStereoPanner()
  p.pan.value = pan
  out.connect(p)
  p.connect(audio.sfx)
  const send = ctx.createGain()
  send.gain.value = wet
  p.connect(send).connect(audio.room)
  ;[[1, 1, decay], [2.01, .35, decay * .45], [3.98, .12, decay * .2]].forEach(([ratio, level, d]) => {
    const o = ctx.createOscillator(), g = ctx.createGain()
    o.frequency.value = hz(midi) * ratio
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(gain * level, t + .005)
    g.gain.exponentialRampToValueAtTime(.0001, t + d)
    o.connect(g).connect(out)
    o.start(t)
    o.stop(t + d + .05)
  })
}

// A soft pluck, a little like a harp: a triangle through a closing low-pass.
function pluck(t, midi, { gain = .09, decay = .7, wet = .5, pan = 0 } = {}) {
  const ctx = audio.ctx, o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain(), p = ctx.createStereoPanner()
  o.type = "triangle"
  o.frequency.value = hz(midi)
  f.type = "lowpass"
  f.frequency.setValueAtTime(hz(midi) * 6, t)
  f.frequency.exponentialRampToValueAtTime(hz(midi) * 1.2, t + decay)
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(gain, t + .004)
  g.gain.exponentialRampToValueAtTime(.0001, t + decay)
  p.pan.value = pan
  o.connect(f).connect(g).connect(p)
  p.connect(audio.sfx)
  const send = ctx.createGain()
  send.gain.value = wet
  p.connect(send).connect(audio.room)
  o.start(t)
  o.stop(t + decay + .05)
}

// Band-passed noise that swells and sweeps: air moving.
function air(t, dur, { from = 400, to = 2400, gain = .05, q = 1.2 } = {}) {
  const ctx = audio.ctx, len = Math.ceil(ctx.sampleRate * dur), buf = ctx.createBuffer(1, len, ctx.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1
  const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain()
  src.buffer = buf
  f.type = "bandpass"
  f.Q.value = q
  f.frequency.setValueAtTime(from, t)
  f.frequency.exponentialRampToValueAtTime(to, t + dur)
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(gain, t + dur * .85)
  g.gain.linearRampToValueAtTime(0, t + dur)
  src.connect(f).connect(g).connect(audio.sfx)
  src.start(t)
}

// A sine whose pitch slides: a droplet's bloop, a thump, a pop.
function sweep(t, from, to, dur, { gain = .2, type = "sine" } = {}) {
  const ctx = audio.ctx, o = ctx.createOscillator(), g = ctx.createGain()
  o.type = type
  o.frequency.setValueAtTime(from, t)
  o.frequency.exponentialRampToValueAtTime(to, t + dur * .6)
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(gain, t + .006)
  g.gain.exponentialRampToValueAtTime(.0001, t + dur)
  o.connect(g).connect(audio.sfx)
  o.start(t)
  o.stop(t + dur + .05)
}

let presses = 0
let hum = null

export const sfx = {
  // A button going down: a soft wooden tock.
  press() {
    if (!ready()) return
    sweep(audio.ctx.currentTime + .002, 190, 70, .09, { gain: .14 })
  },

  // Picking something up to drag it (a value, a play's length): the press's tock, an octave lower.
  grab() {
    if (!ready()) return
    sweep(audio.ctx.currentTime + .002, 95, 35, .09, { gain: .14 })
  },

  // The button coming back up: a pluck one note higher each press, walking up two octaves and starting over.
  release() {
    if (!ready()) return
    pluck(audio.ctx.currentTime + .005, scale(presses), { gain: .11, decay: .6, wet: .3 })
    presses = (presses + 1) % 10
  },

  // Pressing Start animating: a quick sparkle up, and a breath of air under it.
  launch() {
    if (!ready()) return
    const t = audio.ctx.currentTime + .01
    ;[0, 2, 4, 5, 7].forEach((s, i) => bell(t + i * .045, scale(s + 5), { gain: .07, decay: .9, pan: -.3 + i * .15 }))
    air(t, .35, { from: 600, to: 3200, gain: .035 })
  },

  // π falling for `dur` seconds: twinkles stepping down the scale as the air rushes louder.
  fall(dur) {
    if (!ready()) return
    const t = audio.ctx.currentTime + .01, steps = 6
    for (let i = 0; i < steps; i++) {
      const k = i / steps
      bell(t + dur * k ** .8, scale(11 - i), { gain: .045 + k * .025, decay: .7, wet: .8, pan: (i % 2 ? .2 : -.2) })
    }
    air(t, dur, { from: 300, to: 1600, gain: .045, q: .8 })
  },

  // Landing in the pond: a droplet's bloop, a soft thump, and a C chord that rings out.
  land() {
    if (!ready()) return
    const t = audio.ctx.currentTime + .005
    sweep(t, 320, 1050, .16, { gain: .16 })
    sweep(t, 130, 52, .45, { gain: .28 })
    bell(t + .01, 60, { gain: .1, decay: 2.8, wet: .9 })
    bell(t + .03, 67, { gain: .08, decay: 2.6, wet: .9, pan: -.25 })
    bell(t + .05, 76, { gain: .07, decay: 2.4, wet: 1, pan: .25 })
    bell(t + .09, 84, { gain: .035, decay: 2, wet: 1.2 })
  },

  // Each ring after the first: a quieter, higher bell.
  ring(n) {
    if (!ready()) return
    bell(audio.ctx.currentTime + .005, scale(8 + n * 2), { gain: .04, decay: 1.4, wet: 1.2, pan: n % 2 ? .35 : -.35 })
  },

  // The field washing away: a harp running up.
  reveal(dur = .9) {
    if (!ready()) return
    const t = audio.ctx.currentTime + .01, n = 9
    for (let i = 0; i < n; i++) pluck(t + dur * .55 * (i / n) ** 1.2, scale(i + 2), { gain: .07, pan: -.4 + i * .1 })
    air(t, dur * .7, { from: 800, to: 4000, gain: .025 })
  },

  // A card catching the light: a high glassy plink, climbing for each card after the first.
  plink(n = 0, pan = [-.3, 0, .3][n % 3]) {
    if (!ready()) return
    bell(audio.ctx.currentTime + .005, scale(12 + n * 2), { gain: .045, decay: .9, wet: .9, pan })
  },

  // A choice made: a short pluck, higher for later options (and from where it is, left to right, if `pan` says).
  tick(step, pan = 0) {
    if (!ready()) return
    pluck(audio.ctx.currentTime + .005, scale(step + 3), { gain: .06, decay: .35, wet: .25, pan })
  },

  // Text writing itself on for `dur` seconds: soft bells climbing under a breath of air.
  write(dur) {
    if (!ready()) return
    const t = audio.ctx.currentTime + .01, n = 5
    for (let i = 0; i < n; i++) bell(t + dur * .8 * i / n, scale(5 + i), { gain: .035, decay: 1, wet: .9, pan: -.3 + i * .15 })
    air(t, dur, { from: 500, to: 2000, gain: .02 })
  },

  // A character's voice, a letter at a time, the way games do dialogue: a tiny blip around their own note.
  blip(note) {
    if (!ready()) return
    const ctx = audio.ctx, t = ctx.currentTime + .002, o = ctx.createOscillator(), g = ctx.createGain()
    o.type = "triangle"
    o.frequency.value = hz(note + [0, 2, 4, 7][Math.floor(Math.random() * 4)])
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(.025, t + .004)
    g.gain.exponentialRampToValueAtTime(.0001, t + .05)
    o.connect(g).connect(audio.sfx)
    o.start(t)
    o.stop(t + .06)
  },

  // Meeting a new friend: a little rising jingle that ends on their note.
  meet(note) {
    if (!ready()) return
    const t = audio.ctx.currentTime + .01
    ;[-12, -5, 0].forEach((d, i) => bell(t + i * .09, note + d, { gain: .06, decay: 1.4, wet: .8, pan: -.2 + i * .2 }))
    air(t, .4, { from: 900, to: 3600, gain: .025 })
  },

  // A note on the scale, plucked: the landing's toys (question cards, the radius, prizes, photos, answers) each play one.
  note(step, pan = 0) {
    if (!ready()) return
    pluck(audio.ctx.currentTime + .005, scale(step), { gain: .08, decay: .4, wet: .3, pan })
  },

  // Play pressed: a soft upward flick, a quick short pluck a step or two apart (quieter and drier than a chime's bells,
  // and gone almost at once: it's pressed again and again).
  flick(steps, gap = .045) {
    if (!ready()) return
    const t = audio.ctx.currentTime + .005
    steps.forEach((s, i) => pluck(t + i * gap, scale(s + 3), { gain: .045 - i * .008, decay: .3, wet: .2, pan: -.1 + i * .1 }))
  },

  // Something put in: two quick dry plucks stepping up, a little lower than the play flick's.
  place(steps, gap = .055) {
    if (!ready()) return
    const t = audio.ctx.currentTime + .005
    steps.forEach((s, i) => pluck(t + i * gap, scale(s + 2), { gain: .05 - i * .008, decay: .35, wet: .25, pan: -.1 + i * .1 }))
  },

  // Something taken out: soft plucks stepping down, quick and dry, like the play flick turned over.
  drop(steps, gap = .06) {
    if (!ready()) return
    const t = audio.ctx.currentTime + .005
    steps.forEach((s, i) => pluck(t + i * gap, scale(s + 2), { gain: .05 - i * .008, decay: .35, wet: .25, pan: .1 - i * .1 }))
  },

  // A few bells in a row, a little apart.
  chime(steps, gap = .09) {
    if (!ready()) return
    const t = audio.ctx.currentTime + .01
    steps.forEach((s, i) => bell(t + i * gap, scale(s), { gain: .06, decay: 1.4, pan: -.3 + i * .15 }))
  },

  // One bell, for π singing in the footer or arriving at a step.
  bell(step, { gain = .07, decay = 1.6, pan = 0 } = {}) {
    if (!ready()) return
    bell(audio.ctx.currentTime + .01, scale(step), { gain, decay, pan })
  },

  // The plushie: a squeeze up and a squeak back down.
  squeak() {
    if (!ready()) return
    const t = audio.ctx.currentTime + .005
    sweep(t, hz(84), hz(91), .16, { gain: .08 })
    sweep(t + .14, hz(88), hz(79), .2, { gain: .06 })
  },

  // π's footsteps along the path in How it works, low and alternating.
  footstep(alt, pan = 0) {
    if (!ready()) return
    pluck(audio.ctx.currentTime + .002, scale(alt ? 2 : 0) - 24, { gain: .03, decay: .08, wet: .15, pan })
  },

  // Photos dropping onto the table: soft paper thuds.
  thuds(n = 3) {
    if (!ready()) return
    const t = audio.ctx.currentTime + .38
    for (let i = 0; i < n; i++) sweep(t + i * .14, 150 + i * 12, 60, .14, { gain: .12 })
  },

  // Prizes rising in one after another, a note each, climbing.
  rise(n) {
    if (!ready()) return
    const t = audio.ctx.currentTime + .08
    for (let i = 0; i < n; i++) bell(t + i * .07, scale(3 + i), { gain: .03, decay: .8, pan: -.5 + i * .12 })
  },

  // The footer's field waking up: a low bell under a breath of air.
  wake() {
    if (!ready()) return
    const t = audio.ctx.currentTime + .01
    bell(t, scale(0) - 12, { gain: .09, decay: 2.4, wet: .9 })
    air(t, .6, { gain: .025 })
  },

  // Holding the hero down: two voices a fifth apart rise and brighten with the charge (0 to 1). Held on past full,
  // `over` (0 to 1) makes them wail like a siren. Call every frame while held; hush() lets go.
  hum(amt, over = 0) {
    if (!ready()) return
    const ctx = audio.ctx, t = ctx.currentTime
    if (!hum) {
      const f = ctx.createBiquadFilter(), g = ctx.createGain(), a = ctx.createOscillator(), b = ctx.createOscillator()
      f.type = "lowpass"; f.Q.value = 4; a.type = "sine"; b.type = "triangle"; g.gain.value = 0
      a.connect(f); b.connect(f); f.connect(g); g.connect(audio.sfx)
      const send = ctx.createGain(); send.gain.value = .4; g.connect(send).connect(audio.room)
      a.start(); b.start()
      hum = { f, g, a, b }
    }
    const wail = 1 + over * (.35 + .3 * Math.sin(performance.now() / 1000 * 2.4 * Math.PI))
    const base = hz(scale(0) - 24) * 2 ** (amt * 19 / 12) * wail
    hum.a.frequency.setTargetAtTime(base, t, .05)
    hum.b.frequency.setTargetAtTime(base * 1.5, t, .05)
    hum.f.frequency.setTargetAtTime(300 + 3200 * amt * amt, t, .05)
    hum.g.gain.setTargetAtTime(.012 + .05 * amt + .03 * over, t, .08)
  },

  hush() {
    if (!hum || !audio.ctx) return
    const h = hum, t = audio.ctx.currentTime
    hum = null
    h.g.gain.cancelScheduledValues(t)
    h.g.gain.setTargetAtTime(0, t, .03)
    setTimeout(() => { h.a.stop(); h.b.stop() }, 300)
  },

  // Letting go of a charge: a rush of air and a chord, fuller the longer it was held.
  burst(power) {
    if (!ready()) return
    const t = audio.ctx.currentTime + .01
    air(t, .45 + power * .5, { from: 500, to: 3200, gain: .03 + power * .04 })
    ;[0, 2, 4, 5, 7, 9].slice(0, 2 + Math.round(Math.min(1, power) * 4)).forEach((s, i) => bell(t + .02 + i * .035, scale(s + 2), { gain: .06, decay: 2, pan: -.5 + i * .2 }))
  },

  // Held far too long: a deep boom, a rumble that sinks, and a faint ringing in your ears after.
  boom() {
    if (!ready()) return
    const ctx = audio.ctx, t = ctx.currentTime + .01, dur = 3.2, len = Math.ceil(ctx.sampleRate * dur), buf = ctx.createBuffer(2, len, ctx.sampleRate)
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c)
      let last = 0
      for (let i = 0; i < len; i++) { last = last * .97 + (Math.random() * 2 - 1) * .03; d[i] = last * 6 * (1 - i / len) ** 2 }
    }
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain()
    src.buffer = buf; f.type = "lowpass"
    f.frequency.setValueAtTime(1400, t); f.frequency.exponentialRampToValueAtTime(70, t + 2.4)
    g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.6, t + .02); g.gain.exponentialRampToValueAtTime(.0001, t + dur)
    src.connect(f).connect(g); g.connect(audio.sfx); g.connect(audio.room)
    src.start(t); src.stop(t + dur)
    sweep(t, 70, 24, 1.8, { gain: .35 })
    const r = ctx.createOscillator(), rg = ctx.createGain()
    r.frequency.value = 3950
    rg.gain.setValueAtTime(.0001, t + .3); rg.gain.exponentialRampToValueAtTime(.012, t + .6); rg.gain.exponentialRampToValueAtTime(.0001, t + 4.5)
    r.connect(rg).connect(audio.sfx); r.start(t + .3); r.stop(t + 4.6)
  },

  // The pointer running across the wordmark: each letter it crosses, a softer pluck of its note.
  strum(i, pan = 0) {
    if (!ready()) return
    pluck(audio.ctx.currentTime + .003, scale(i + 5), { gain: .06, decay: .9, wet: .55, pan })
  },

  // A letter of the hero's wordmark let go like a string: its own note, the letters beside it answering softly.
  letter(i, pan = 0) {
    if (!ready()) return
    const t = audio.ctx.currentTime + .01
    pluck(t, scale(i + 3), { gain: .1, decay: 1.2, wet: .55, pan })
    ;[i - 1, i + 1].forEach((n, k) => { if (n >= 0 && n < 9) pluck(t + .09 + k * .06, scale(n + 3), { gain: .035, decay: .8, wet: .6, pan }) })
  },

  // Something that held giving way (a play's run_time, broken by one of its animations'): a pop, falling, and a
  // small dry click after it.
  pop() {
    if (!ready()) return
    const t = audio.ctx.currentTime + .005
    sweep(t, 760, 240, .09, { gain: .16, type: "triangle" })
    sweep(t + .07, 1400, 900, .03, { gain: .05 })
  },

  // π arriving at its spot on the page: a little pop.
  arrive() {
    if (!ready()) return
    const t = audio.ctx.currentTime + .005
    sweep(t, 520, 980, .12, { gain: .12, type: "triangle" })
    bell(t + .02, scale(10), { gain: .05, decay: 1.1, wet: .7 })
  },
}
