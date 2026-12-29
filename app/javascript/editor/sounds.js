import { audio } from "audio"
import { sfx } from "sfx"

// The editor's sounds: the same little instruments the landing page plays (sfx.js, Web Audio, all in C major
// pentatonic), only quieter, as the editor is where people sit for hours. Four levels, so most things whisper and the
// few that matter ring out: a pick or a toggle whispers, opening and closing things is soft, committing a change is
// notable, and finishing something (a render, an export, the day's goal) is big.
//
// Like the landing, nothing plays when the visitor turned sound off (remembered per browser, audio.on), and nothing
// plays until their first click, tap or keypress (browsers allow audio only after one: wake() runs in each).
const LEVEL = { whisper: .3, soft: .55, notable: .85, big: 1.1 }

let buses = null, busesOf = null
const last = new Map() // key → when it last played, so a sound held down or repeated fast doesn't machine-gun

// Each level a pair of gains in front of sfx.js's own: dry into the one-shots bus, and wet into the room.
function bus(level) {
  if (busesOf !== audio.ctx) { buses = new Map(); busesOf = audio.ctx }
  let b = buses.get(level)
  if (!b) {
    const dry = audio.ctx.createGain(), wet = audio.ctx.createGain()
    dry.gain.value = wet.gain.value = level
    dry.connect(audio.sfx)
    wet.connect(audio.room)
    buses.set(level, b = { dry, wet })
  }
  return b
}

// Called inside a gesture (the editor listens for every pointerdown and keydown): the first one makes the audio.
export function wake() { if (audio.on) audio.unlock() }

// Plays `fn(sfx)` at a level. sfx.js builds each sound's nodes as it's called and connects them to audio.sfx and
// audio.room, so for that moment those point at this level's gains instead. `key` and `gap` (ms): the same key again
// sooner than that stays quiet.
export function play(level, fn, { key = null, gap = 90 } = {}) {
  // (a hidden tab's audio is suspended: what's asked for then would wait and all play at once on coming back)
  if (!audio.on || !audio.ctx || audio.ctx.state === "closed" || document.hidden) return
  if (key) {
    const now = performance.now()
    if (now - (last.get(key) ?? -Infinity) < gap) return
    last.set(key, now)
  }
  const { dry, wet } = bus(LEVEL[level] ?? LEVEL.soft), was = [audio.sfx, audio.room]
  audio.sfx = dry
  audio.room = wet
  try { fn(sfx) } catch { /* no sound: fine */ } finally { [audio.sfx, audio.room] = was }
}

// Making it musical, the way the onboarding is: a sound's pitch says where it is or what it is, and things done one
// after another walk up the scale (as the buttons' release does, sfx.release). All in C major pentatonic, so any of
// them together is in tune.

// Across the screen, left to right: a little to the left speaker, a little to the right (-.6 to .6)
export function panAt(x) {
  return Number.isFinite(x) ? Math.max(-.6, Math.min(.6, (x / innerWidth - .5) * 1.2)) : 0
}

// Of a fraction 0 to 1 (how far along the video, say): a step of the scale, 0 to 7
export function stepAt(r) {
  return Number.isFinite(r) ? Math.round(Math.max(0, Math.min(1, r)) * 7) : 0
}

// A step of the scale as a MIDI note, for sfx.meet and friends (sfx.js's own scale: C5 and up, pentatonic)
const PENTA = [0, 2, 4, 7, 9]
export function midiOf(step) {
  return 72 + PENTA[((step % 5) + 5) % 5] + 12 * Math.floor(step / 5)
}

// A phrase: actions close together walk on up the scale, a note each; after a pause it starts again from the bottom
let phraseAt = 0, phraseTime = -Infinity
export function phrase() {
  const now = performance.now()
  if (now - phraseTime > 2500) phraseAt = 0
  phraseTime = now
  return phraseAt++ % 8
}

// Going back and forth through the history: each undo a step down the scale, each redo a step up, from the middle
let historyAt = 5, historyTime = -Infinity
export function historyStep(back) {
  const now = performance.now()
  if (now - historyTime > 3000) historyAt = back ? 6 : 4
  historyTime = now
  historyAt = Math.max(0, Math.min(9, historyAt + (back ? -1 : 1)))
  return historyAt
}

// A value stepped by a key or a click (a number, an angle, a run_time, in the bars or in the code): one shared detent,
// the faintest pluck, its note walking with the value (step `n`, whole steps from anywhere). Held keys come no faster
// than one every 55 ms. A drag says nothing on the way: it's picked up and let go (grab, release).
export function detent(n) {
  play("whisper", s => s.tick(((Math.round(n) % 7) + 7) % 7), { key: "scrub", gap: 55 })
}
