import { el } from "editor/el"

// The inspector: one light band in the timeline, a row tall, holding whatever's being edited (docs/decisions/0070).
// Where it sits says what it's about, its anchor:
//   { at: "over", name }   a row itself (its label pressed): it slides in from the left, over the row
//   { at: "under", name }  something in a row (a clip, a spot, a group): it comes out from under the row, the rows
//                          below making room, so what it's about stays in sight
//   { at: "top" }          a play or wait, or a new one: out from under the plays bar, all the rows making room
// It's one line, never wrapped, and part of the timeline: up and down it goes with its row, out of view past an edge as
// the row does; sideways what's in it goes with the timeline's scroll (carry), which is how more than fits is reached.
// This owns the band's element, its place, and how it comes, goes and changes hands. What's in it is the caller's (a
// menu: editor_controller menuShell), and so is the timeline's geometry (rect, slot).

export const SLIDE_MS = 560 // across, over its row: a deliberate, unhurried sweep
export const SLIDE_EASE = "cubic-bezier(.4, 0, .2, 1)"
const UNDER_MS = 300 // out from under a row (app.css .tl__row--under: the rows make room in the same time)
const UNDER_EASE = "cubic-bezier(.3, .7, .2, 1)"
const SWAP_MS = 300
const HAND_OVER_MS = 150 // closed by something else opening: it waits this long for it, rather than leaving and coming back
const GAP = 4 // between rows (app.css .tl__lanes)

export const sameAnchor = (a, b) => !!a && !!b && a.at === b.at && (a.name ?? null) === (b.name ?? null)

// Where the band's top goes, on screen, and how much of it is past the top and bottom of the view, so not seen. row: its
// row's { top, bottom } now; view: the part of the page the rows show in; bar: the plays bar's bottom.
export function bandPlace(anchor, { row, view, bar, height }) {
  if (anchor.at === "top" || !row) return { top: bar, above: 0, below: 0 } // (the plays bar doesn't scroll)
  const top = anchor.at === "under" ? row.bottom + GAP : row.top
  const past = by => Math.round(Math.max(0, Math.min(height, by)))
  return { top, above: past(view.top - top), below: past(top + height - view.bottom) }
}

export class InspectorBand {
  // host: what it's put in (over the timeline's scrolling and the panes' stacking); calm(): no motion;
  // rect(anchor) → { row, view, bar, left } on screen, and how far the timeline's scrolled along (scrolled);
  // slot(anchor or null, height): the room made for it
  constructor({ host, calm, rect, slot }) {
    Object.assign(this, { host, calm, rect, slot })
    this.now = null // { el, menu, anchor, waiting, shift: how far along what's in it has been carried }
    this.leaving = new Set()
  }

  get open() { return !!this.now && !this.now.waiting }
  get el() { return this.now?.el ?? null }
  get anchor() { return this.now?.anchor ?? null }
  holds(menu) { return this.now?.menu === menu }

  // enter: how it comes. "slide", as its anchor says; "none", simply there (the caller moves what's in it).
  // toward: which way the new thing is from the last, in the same place (-1, 0, 1): one gives way to the other sideways
  show(menu, anchor, { enter = "slide", toward = 0 } = {}) {
    const was = this.now
    if (was) clearTimeout(was.waiting)
    const back = was && sameAnchor(was.anchor, anchor) ? was : [...this.leaving].find(b => sameAnchor(b.anchor, anchor))
    if (was && was !== back) this.leave(was)
    if (back) {
      const old = back.menu
      this.leaving.delete(back)
      // (the same thing's again, made afresh: as far along as it was; another's: from its start)
      this.now = { el: back.el, menu, anchor, waiting: null, shift: enter === "none" || old === menu ? back.shift : 0 }
      back.el.inert = false
      back.el.append(menu)
      // (on its way out: back from where it had got to)
      const moving = back.el.getAnimations()
      if (moving.length) {
        const { transform, clipPath } = getComputedStyle(back.el)
        moving.forEach(a => { a.onfinish = null; a.cancel() })
        if (!this.calm()) back.el.animate([{ transform, clipPath }, { transform: "none", clipPath: "inset(0)" }], { duration: UNDER_MS, easing: UNDER_EASE })
      }
      if (old !== menu) enter === "none" ? old.remove() : this.swap(old, menu, toward)
      this.place()
      return
    }
    const band = el("div", "tl__inspector")
    band.append(menu)
    this.host.append(band)
    this.now = { el: band, menu, anchor, waiting: null, shift: 0 }
    this.place()
    if (enter !== "none" && !this.calm()) band.animate(this.away(anchor).reverse(), this.timing(anchor))
  }

  // instant: something else is opening. If it opens in the same place, the two change over; else this leaves as it comes
  hide(menu, instant = false) {
    const b = this.now
    if (b?.menu !== menu) { if (![...this.leaving].some(x => x.menu === menu)) menu.remove(); return }
    if (!instant) return this.leave(b)
    b.waiting = setTimeout(() => { if (this.now === b) this.leave(b) }, HAND_OVER_MS)
  }

  leave(b) {
    clearTimeout(b.waiting)
    if (this.now === b) this.now = null
    b.el.inert = true
    if (!this.now) this.slot(null, 0)
    if (this.calm()) return b.el.remove()
    this.leaving.add(b)
    const out = b.el.animate(this.away(b.anchor), { ...this.timing(b.anchor), fill: "forwards" })
    out.onfinish = () => { this.leaving.delete(b); b.el.remove() }
  }

  // There → gone: over a row, off to the left; under one (or the plays bar), up behind it
  away(anchor) {
    return anchor.at === "over"
      ? [{ transform: "none" }, { transform: `translateX(${-innerWidth}px)` }]
      : [{ transform: "none", clipPath: "inset(0)" }, { transform: "translateY(-100%)", clipPath: "inset(100% 0 0 0)" }]
  }

  timing(anchor) {
    return anchor.at === "over" ? { duration: SLIDE_MS, easing: SLIDE_EASE } : { duration: UNDER_MS, easing: UNDER_EASE }
  }

  // One thing giving way to another in the same place: past each other, the way the new one is from the old
  swap(old, menu, toward) {
    if (this.calm()) return old.remove()
    old.classList.add("tl__menu--leaving")
    old.inert = true
    const dx = toward * 56, time = { duration: SWAP_MS, easing: UNDER_EASE }
    old.animate([{ transform: "none", opacity: 1 }, { transform: `translateX(${-dx}px)`, opacity: 0 }], { ...time, fill: "forwards" }).onfinish = () => old.remove()
    menu.animate([{ transform: `translateX(${dx}px)`, opacity: 0 }, { transform: "none", opacity: 1 }], time)
  }

  // Each frame: at its row wherever that's got to (scrolled, folded, pushed along), the room for it as tall as it is
  place() {
    for (const b of [this.now, ...this.leaving]) {
      if (!b) continue
      const r = this.rect(b.anchor)
      const height = b.el.offsetHeight
      if (b === this.now) this.slot(b.anchor, height)
      if (!r) continue // (its row's gone, taken out: it stays where it was, till it's closed)
      const at = bandPlace(b.anchor, { ...r, height })
      const top = `${Math.round(at.top)}px`, left = `${Math.round(r.left)}px`
      const clip = at.above || at.below ? `inset(${at.above}px 0 ${at.below}px 0)` : ""
      if (b.el.style.top !== top) b.el.style.top = top
      if (b.clip !== clip) b.el.style.clipPath = b.clip = clip
      if (b.left !== left) b.el.style.setProperty("--ins-left", b.left = left)
      if (b !== this.now) continue
      // (never further back than the timeline can be scrolled to bring: its start is always there to go back to)
      b.shift = Math.max(b.shift, -r.scrolled)
      const along = b.shift ? `${Math.round(b.shift)}px` : ""
      if (b.menu.style.left !== along) b.menu.style.left = along
    }
  }

  // The timeline gone sideways: what's in it goes with it
  carry(dx) {
    if (this.now && dx) this.now.shift += dx
  }

  // What's in it from its start again
  rewind() {
    if (this.now) this.now.shift = 0
  }

  destroy() {
    for (const b of [this.now, ...this.leaving]) if (b) { clearTimeout(b.waiting); b.el.remove() }
    this.now = null
    this.leaving.clear()
  }
}
