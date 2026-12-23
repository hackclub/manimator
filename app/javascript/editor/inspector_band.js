import { el } from "editor/el"

// The inspector: one light band in the timeline, a row tall, holding whatever's being edited (docs/decisions/0070).
// Where it sits says what it's about, its anchor:
//   { at: "over", name }   a row itself (its label pressed): it slides in from the left, over the row
//   { at: "under", name }  something in a row (a clip, a spot, a group): it comes out from under the row, the rows
//                          below making room, so what it's about stays in sight
//   { at: "top" }          a play or wait, or a new one: out from under the plays bar, all the rows making room
// It's one line, never wrapped, and part of the timeline: up and down it goes with its row, out of view past an edge as
// the row does; sideways what's in it goes with the timeline's scroll (carry), which is how more than fits is reached.
// On a phone the browser scrolls the rows itself, and a band placed over them by a script would come trailing after. There
// it's in among them instead (inside), as long as they are, and what's in it is placed along it: the browser moves the lot.
// This owns the band's element, its place, and how it comes, goes and changes hands. What's in it is the caller's (a
// menu: editor_controller menuShell), and so is the timeline's geometry (rect, slot).

export const SLIDE_MS = 560 // across, over its row: a deliberate, unhurried sweep
export const SLIDE_EASE = "cubic-bezier(.4, 0, .2, 1)"
const UNDER_MS = 300 // out from under a row (app.css .tl__row--under: the rows make room in the same time)
const UNDER_EASE = "cubic-bezier(.3, .7, .2, 1)"
const SWAP_MS = 300
const HAND_OVER_MS = 150 // closed by something else opening: it waits this long for it, rather than leaving and coming back
const GAP = 4 // between rows (app.css .tl__lanes)

const px = n => { const d = globalThis.devicePixelRatio || 1, at = Math.round(n * d) / d; return `${Object.is(at, -0) ? 0 : +at.toFixed(3)}px` } // (to a dot of the screen: whole pixels would step as it's scrolled)

export const sameAnchor = (a, b) => !!a && !!b && a.at === b.at && (a.name ?? null) === (b.name ?? null)

// Where the band's top goes, on screen, and how much of it is past the top and bottom of the view, so not seen. row: its
// row's { top, bottom } now; view: the part of the page the rows show in; bar: the plays bar's bottom.
export function bandPlace(anchor, { row, view, bar, height }) {
  if (anchor.at === "top" || !row) return { top: bar, above: 0, below: 0 } // (the plays bar doesn't scroll)
  const top = anchor.at === "under" ? row.bottom + GAP : row.top
  const past = by => Math.max(0, Math.min(height, by))
  return { top, above: past(view.top - top), below: past(top + height - view.bottom) }
}

export class InspectorBand {
  // host: what it's put in (over the timeline's scrolling and the panes' stacking); calm(): no motion;
  // rect(anchor) → { row, view, bar, left } on screen, and how far the timeline's scrolled along (scrolled);
  // slot(anchor or null, height): the room made for it; inside(anchor): the scroller it goes in, or null: it's on the host,
  // placed over the rows. (rect's row then has the row's own place in there too: { at, height })
  constructor({ host, calm, rect, slot, inside = () => null }) {
    Object.assign(this, { host, calm, rect, slot, inside })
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
        const { transform, clipPath } = getComputedStyle(back.el), along = old.style.visibility !== "hidden" && getComputedStyle(old).transform
        moving.forEach(a => { a.onfinish = null; a.cancel() })
        const time = { duration: UNDER_MS, easing: UNDER_EASE }, [there] = this.slides(back.el, anchor)
        if (!this.calm()) {
          back.el.animate([{ transform, clipPath }, there], time)
          // (what's in it too, from there: as one, not one giving way to the other)
          if (back.el.inside && anchor.at === "over" && along) { menu.animate([{ transform: along }, { transform: "none" }], time); if (old !== menu) old.remove() }
        }
        if (old === menu) old.leaving?.cancel()
      }
      if (old !== menu && old.isConnected) enter === "none" ? old.remove() : this.swap(old, menu, toward)
      this.place()
      return
    }
    const band = el("div", "tl__inspector")
    band.append(menu)
    this.put(band, anchor)
    this.now = { el: band, menu, anchor, waiting: null, shift: 0 }
    this.place()
    if (enter === "none" || this.calm()) return
    const time = this.timing(anchor)
    band.animate(this.slides(band, anchor).reverse(), time)
    if (band.inside && anchor.at === "over") menu.animate(this.away(anchor).reverse(), time)
  }

  // Where it's kept, which can change while it's open (the window made narrow, or wide again). What's focused in it stays
  // so; but a field being typed in would be finished by the move, so that waits till it's done (place asks each frame).
  put(band, anchor) {
    const to = this.inside(anchor)
    if (band.parentElement === (to ?? this.host)) return
    const at = band.isConnected && band.contains(document.activeElement) ? document.activeElement : null
    if (at?.matches("input")) return
    band.inside = !!to
    ;(to ?? this.host).append(band)
    at?.focus({ preventScroll: true })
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
    const time = { ...this.timing(b.anchor), fill: "forwards" }
    if (b.el.inside && b.anchor.at === "over") b.menu.leaving = b.menu.animate(this.away(b.anchor), time)
    const out = b.el.animate(this.slides(b.el, b.anchor), time)
    out.onfinish = () => { this.leaving.delete(b); b.el.remove() }
  }

  // There → gone: over a row, off to the left; under one (or the plays bar), up behind it
  away(anchor) {
    return anchor.at === "over"
      ? [{ transform: "none" }, { transform: `translateX(${-innerWidth}px)` }]
      : [{ transform: "none", clipPath: "inset(0)" }, { transform: "translateY(-100%)", clipPath: "inset(100% 0 0 0)" }]
  }

  // The band's own part of that. In among the rows it's as long as they are, so it can't be slid off whole: its end goes
  // across the view instead, and what's in it slides with that (show, leave).
  slides(band, anchor) {
    if (!band.inside || anchor.at !== "over") return this.away(anchor)
    const past = band.offsetWidth - band.parentElement.scrollLeft // (how much of it there is from the view's left on)
    return [{ transform: "none", clipPath: `inset(0 ${past - innerWidth}px 0 0)` }, { transform: "none", clipPath: `inset(0 ${past}px 0 0)` }]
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
      this.put(b.el, b.anchor)
      const r = this.rect(b.anchor)
      const height = b.el.offsetHeight
      if (b === this.now) this.slot(b.anchor, height)
      if (!r) continue // (its row's gone, taken out: it stays where it was, till it's closed)
      const { inside } = b.el
      const at = inside ? { top: b.anchor.at === "under" ? r.within.bottom + GAP : r.within.top } : bandPlace(b.anchor, { ...r, height })
      const top = px(at.top), left = `${inside ? 0 : Math.round(r.left)}px`
      const clip = at.above || at.below ? `inset(${px(at.above)} 0 ${px(at.below)} 0)` : ""
      if (b.el.style.top !== top) b.el.style.top = top
      if (b.clip !== clip) b.el.style.clipPath = b.clip = clip
      if (b.left !== left) b.el.style.setProperty("--ins-left", b.left = left)
      if (b !== this.now) continue
      // (never further back than the timeline can be scrolled to bring: its start is always there to go back to)
      b.shift = Math.max(b.shift, -r.scrolled)
      // (in among them, the scroll takes it along by itself: this comes out the same, and changes only when it isn't to go)
      const along = b.shift + (inside ? r.scrolled : 0), to = Math.abs(along) < 0.01 ? "" : inside ? `${+along.toFixed(2)}px` : px(along)
      if (b.menu.style.left !== to) b.menu.style.left = to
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
