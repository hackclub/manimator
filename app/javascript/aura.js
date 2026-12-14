// A magic aura round something on the page: the play button's (app.css .play-aura: swirling wisps of colour, a
// breathing glow, flames licking up, embers and stars rising off it), for any element. Over the page, following the
// element as it moves or resizes, hidden while it isn't shown. The story onboarding puts one on the Proof tab's slot
// as Δ is met, and the editor on the Proof tab till it's first opened.
//   const aura = auraOn(el)   ...   aura.out() (a burst of stars) or aura.remove()
// behind: the aura goes inside el, under what's in it (a friend's glyph), lit right across with no hole in the middle:
// over the page, its middle is left clear for a button to show through, and round a glyph that's a dark disk.

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches

function span(className) {
  const e = document.createElement("span")
  e.className = className
  return e
}

export function auraOn(target, { size, behind = false } = {}) {
  const a = document.createElement("div")
  a.className = behind ? "play-aura play-aura--behind" : "play-aura"
  a.setAttribute("aria-hidden", "true")
  a.append(span("play-aura__core"), span("play-aura__wisp"), span("play-aura__wisp play-aura__wisp--2"),
    span("play-aura__wisp play-aura__wisp--3"), span("play-aura__flame"), span("play-aura__flame play-aura__flame--2"),
    span("play-aura__flame play-aura__flame--3"))
  if (behind) { target.classList.add("aura-host"); target.prepend(a) } else document.body.append(a)
  let raf = 0, timer = 0, gone = false, at = ""
  const place = () => {
    if (behind) {
      // (inside it, centred by app.css: only its size to keep)
      const r = target.getBoundingClientRect(), s = size ?? Math.min(r.width, r.height)
      if (s > 0 && at !== `${s}`) { at = `${s}`; a.style.setProperty("--s", `${s}px`) }
      if (!gone) raf = requestAnimationFrame(place)
      return
    }
    const r = target.getBoundingClientRect()
    const shown = target.isConnected && r.width > 0 && r.height > 0
    a.style.display = shown ? "" : "none"
    if (shown) {
      const s = size ?? Math.min(r.width, r.height), x = r.left + r.width / 2, y = r.top + r.height / 2
      if (at !== `${x},${y},${s}`) {
        at = `${x},${y},${s}`
        a.style.setProperty("--x", `${x}px`)
        a.style.setProperty("--y", `${y}px`)
        a.style.setProperty("--s", `${s}px`)
      }
    }
    if (!gone) raf = requestAnimationFrame(place)
  }
  place()
  if (!still()) timer = setInterval(() => spark(a, false), 170)
  const stop = () => { gone = true; cancelAnimationFrame(raf); clearInterval(timer) }
  const drop = () => { a.remove(); if (behind) target.classList.remove("aura-host") }
  return {
    el: a,
    remove() { stop(); drop() },
    // Its last flourish, as the play button's: the wisps flare out, a ring of light rushes outward, stars burst
    out() {
      if (gone) return
      stop()
      if (still() || a.style.display === "none") return drop()
      a.classList.add("play-aura--out")
      a.append(span("play-aura__wave"))
      for (let i = 0; i < 22; i++) spark(a, true)
      setTimeout(drop, 1200)
    },
  }
}

// An ember or a star off it: rising and swaying (out false), or bursting every way (out true)
function spark(a, out) {
  if (a.style.display === "none" || document.hidden) return
  const size = parseFloat(a.style.getPropertyValue("--s")) || 26
  const colors = out ? ["#58C4DD", "#5CD0B3", "#9A72AC", "#F4D345", "#ffffff", "#FF862F"] : ["#6fd3ea", "#5CD0B3", "#F4D345", "#ffb86b", "#ffffff", "#c38be0"]
  const star = out || Math.random() < 0.3
  const e = span(star ? "play-aura__star" : "play-aura__ember")
  e.style.setProperty("--c", colors[Math.floor(Math.random() * colors.length)])
  a.append(e)
  const pos = (x, y) => `translate(calc(-50% + ${x}px), calc(-50% + ${y}px))`
  if (out) {
    const ang = Math.random() * Math.PI * 2, r0 = size * 0.5, r1 = r0 + size * (1.4 + Math.random() * 1.8)
    e.style.setProperty("--d", `${Math.max(6, size * (0.3 + Math.random() * 0.3))}px`)
    e.animate([
      { transform: `${pos(Math.cos(ang) * r0, Math.sin(ang) * r0)} scale(0)`, opacity: 0 },
      { transform: `${pos(Math.cos(ang) * (r0 * 2 + r1) / 3, Math.sin(ang) * (r0 * 2 + r1) / 3)} scale(1)`, opacity: 1, offset: 0.3 },
      { transform: `${pos(Math.cos(ang) * r1, Math.sin(ang) * r1)} scale(.15)`, opacity: 0 },
    ], { duration: 600 + Math.random() * 400, easing: "cubic-bezier(.1, .8, .3, 1)" }).onfinish = () => e.remove()
    return
  }
  const ang = -Math.PI / 2 + (Math.random() + Math.random() - 1) * Math.PI * 0.45
  const ux = Math.cos(ang), uy = Math.sin(ang), x0 = ux * size * 0.5, y0 = uy * size * 0.5
  const pop = size * (0.3 + Math.random() * 0.25), px = x0 + ux * pop, py = y0 + uy * pop
  const rise = size * (1.4 + Math.random() * 1.6), sway = size * (0.12 + Math.random() * 0.22) * (Math.random() < 0.5 ? -1 : 1)
  e.style.setProperty("--d", `${Math.max(star ? 6 : 3, size * (star ? 0.2 + Math.random() * 0.15 : 0.08 + Math.random() * 0.12))}px`)
  e.animate([
    { transform: `${pos(x0, y0)} scale(.3)`, opacity: 0, easing: "cubic-bezier(.05, .9, .25, 1)" },
    { transform: `${pos(px, py)} scale(1.15)`, opacity: 1, offset: 0.12 },
    { transform: `${pos(px + sway, py - rise * 0.45)} scale(.85)`, opacity: 0.85, offset: 0.55 },
    { transform: `${pos(px - sway * 0.5, py - rise)} scale(.2)`, opacity: 0 },
  ], { duration: 2000 + Math.random() * 1200, easing: "linear" }).onfinish = () => e.remove()
}
