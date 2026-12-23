import { el } from "editor/el"

// The inspector: one light band in the timeline, a row tall, holding whatever's being edited (docs/decisions/0070).
// Where it sits says what it's about, its anchor:
//   { at: "over", name }   a row itself (its label pressed): it slides in from the left, over the row
//   { at: "under", name }  something in a row (a clip, a spot, a group): it comes out from under the row, the rows
//                          below making room, so what it's about stays in sight
//   { at: "top" }          a play or wait, or a new one: out from under the plays bar, all the rows making room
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

// Where the band's top goes, on screen. row: its row's { top, bottom } now; view: the part of the page the rows show in;
// bar: the plays bar's bottom. A row scrolled out of view leaves the band at the edge it went past, still in reach.
export function bandTop(anchor, { row, view, bar, height }) {
  if (anchor.at === "top" || !row) return bar
  const y = anchor.at === "under" ? row.bottom + GAP : row.top
  return Math.max(view.top, Math.min(y, view.bottom - height))
}

export class InspectorBand {
  // host: what it's put in (over the timeline's scrolling and the panes' stacking); calm(): no motion;
  // rect(anchor) → { row, view, bar, left } on screen; slot(anchor or null, height): the room made for it
  constructor({ host, calm, rect, slot }) {
    Object.assign(this, { host, calm, rect, slot })
    this.now = null // { el, menu, anchor, waiting }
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
      this.now = { el: back.el, menu, anchor, waiting: null }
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
    this.now = { el: band, menu, anchor, waiting: null }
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
      const top = `${Math.round(bandTop(b.anchor, { ...r, height }))}px`, left = `${Math.round(r.left)}px`
      if (b.el.style.top !== top) b.el.style.top = top
      if (b.left !== left) b.el.style.setProperty("--ins-left", b.left = left)
    }
    this.showMore()
  }

  // What's in it runs past its room: it scrolls sideways, fading where there's more (app.css [data-more])
  showMore() {
    const row = this.now?.menu.querySelector(":scope > .tl__menu-body")
    if (!row) return
    const past = row.scrollWidth - row.clientWidth
    const more = past <= 1 ? "" : row.scrollLeft <= 1 ? "right" : row.scrollLeft >= past - 1 ? "left" : "both"
    if ((row.dataset.more ?? "") !== more) more ? (row.dataset.more = more) : delete row.dataset.more
  }

  destroy() {
    for (const b of [this.now, ...this.leaving]) if (b) { clearTimeout(b.waiting); b.el.remove() }
    this.now = null
    this.leaving.clear()
  }
}
