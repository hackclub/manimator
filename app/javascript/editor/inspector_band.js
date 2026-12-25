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
export const SWAP_MS = 640 // sliding horizontally between two inspectors on the same visual row
const FADE_SWAP_MS = 360
const readCssMs = (prop, fallback) => {
  const v = typeof getComputedStyle === "function" && typeof document !== "undefined"
    ? parseFloat(getComputedStyle(document.documentElement).getPropertyValue(prop))
    : NaN
  return Number.isFinite(v) && v > 0 ? v : fallback
}
const UNDER_MS = readCssMs("--ed-under-ms", 300) // out from under a row (app.css :root --ed-under-ms)
const UNDER_EASE = "cubic-bezier(.3, .7, .2, 1)"
const HAND_OVER_MS = 150 // closed by something else opening: it waits this long for it, rather than leaving and coming back
const GAP = 4 // between rows (app.css .tl__lanes)
const PUSH_PAD = 6 // breathing room between the sliding rounded right cap and the rightmost pill
const SLIDE_SAMPLES = 32
const MAX_LEAVE_SCALE = 1.35

const slideX = s => ((1.6 * s - 1.8) * s + 1.2) * s
const slideY = s => (-2 * s + 3) * s * s
export function easeSlide(x) {
  if (x <= 0) return 0
  if (x >= 1) return 1
  let lo = 0, hi = 1, s = x
  for (let i = 0; i < 18; i++) {
    s = (lo + hi) / 2
    if (slideX(s) < x) lo = s; else hi = s
  }
  return slideY(s)
}
function timeForEase(u) {
  if (u <= 0) return 0
  if (u >= 1) return 1
  let lo = 0, hi = 1, s = u
  for (let i = 0; i < 18; i++) {
    s = (lo + hi) / 2
    if (slideY(s) < u) lo = s; else hi = s
  }
  return slideX(s)
}

const cubic = (p1, p2) => s => 3 * (1 - s) * (1 - s) * s * p1 + 3 * (1 - s) * s * s * p2 + s * s * s
const underXs = cubic(0.3, 0.2), underYs = cubic(0.7, 1)
export function easeUnder(x) {
  if (x <= 0) return 0
  if (x >= 1) return 1
  let lo = 0, hi = 1, s = x
  for (let i = 0; i < 18; i++) {
    s = (lo + hi) / 2
    if (underXs(s) < x) lo = s; else hi = s
  }
  return underYs(s)
}

// Keyframes for under/top band slide respecting viewport scroll-edge clipping (above/below) at every frame.
// On leave, fades opacity cleanly over the final 28% so no lingering 1px hairline sits under the row.
export function underSlideFrames({ height = 26, above = 0, below = 0, leave = false, fromU = 1, steps = 16 }) {
  const frames = []
  for (let k = 0; k <= steps; k++) {
    const offset = k / steps
    const raw = easeUnder(offset)
    const u = leave ? fromU * (1 - raw) : raw
    const dy = -(1 - u) * height
    const topCut = Math.min(height, (1 - u) * height + above)
    const botCut = Math.max(0, Math.min(height - topCut, below - (1 - u) * height))
    const opacity = leave && offset > 0.72 ? Math.max(0, +(1 - (offset - 0.72) / 0.28).toFixed(3)) : 1
    frames.push({ transform: `translateY(${px(dy)})`, clipPath: `inset(${px(topCut)} 0 ${px(botCut)} 0)`, opacity, offset })
  }
  return frames
}

export function overLeaveFrames({ vw, cap, contentRight, pad = PUSH_PAD, steps = SLIDE_SAMPLES, fromU = 1 }) {
  const catchX = Number.isFinite(contentRight) ? Math.max(0, contentRight + pad) : 0
  const restRight = vw + cap
  const startRight = Math.max(restRight, catchX)
  const clampedU = Math.max(0, Math.min(1, fromU))
  const startEdge = startRight * clampedU
  const baseDuration = SLIDE_MS * Math.min(MAX_LEAVE_SCALE, Math.max(1, startRight / restRight))
  const duration = Math.round(clampedU < 1 ? baseDuration * Math.max(0.25, clampedU) : baseDuration)
  const uCatch = startEdge > 0 ? Math.max(0, Math.min(1, (startEdge - catchX) / startEdge)) : 1
  const ts = []
  for (let k = 0; k <= steps; k++) ts.push(k / steps)
  const tCatch = uCatch > 0 && uCatch < 1 ? timeForEase(uCatch) : null
  if (tCatch != null && !ts.some(t => Math.abs(t - tCatch) < 1e-4)) {
    ts.push(tCatch)
    ts.sort((a, b) => a - b)
  }
  const frames = ts.map(t => {
    const u = t === tCatch ? uCatch : easeSlide(t)
    const edge = startEdge * (1 - u)
    const bandDx = -(startRight - edge)
    const menuWorldDx = Math.min(0, edge - catchX)
    const menuLocalDx = menuWorldDx - bandDx
    return { offset: t, edge, bandDx, menuWorldDx, menuLocalDx }
  })
  return { catchX, startRight, startEdge, duration, uCatch, frames }
}

// Mirror of overLeaveFrames: pills ride in flush behind the rounded right cap until reaching catchX, then park while
// the cap sweeps off-screen right.
export function overEnterFrames({ vw, cap, contentRight, pad = PUSH_PAD, steps = SLIDE_SAMPLES }) {
  const catchX = Number.isFinite(contentRight) ? Math.max(0, contentRight + pad) : 0
  const restRight = vw + cap
  const startRight = Math.max(restRight, catchX)
  const duration = Math.round(SLIDE_MS * Math.min(MAX_LEAVE_SCALE, Math.max(1, startRight / restRight)))
  const uCatch = startRight > 0 ? Math.max(0, Math.min(1, catchX / startRight)) : 0
  const ts = []
  for (let k = 0; k <= steps; k++) ts.push(k / steps)
  const tCatch = uCatch > 0 && uCatch < 1 ? timeForEase(uCatch) : null
  if (tCatch != null && !ts.some(t => Math.abs(t - tCatch) < 1e-4)) {
    ts.push(tCatch)
    ts.sort((a, b) => a - b)
  }
  const frames = ts.map(t => {
    const u = t === tCatch ? uCatch : easeSlide(t)
    const edge = startRight * u
    const bandDx = -(startRight - edge)
    const menuWorldDx = Math.min(0, edge - catchX)
    const menuLocalDx = menuWorldDx - bandDx
    return { offset: t, edge, bandDx, menuWorldDx, menuLocalDx }
  })
  return { catchX, startRight, duration, uCatch, frames }
}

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
    this.now = null // { el, menu, anchor, waiting, shift: how far along what's in it has been carried, origin: initial alignment }
    this.queued = null // { menu, anchor, enter, onOpen }: waits for leaving animations to finish before opening
    this.leaving = new Set()
    this.hostLeft = null
  }

  get open() { return (!!this.now && !this.now.waiting) || !!this.queued }
  get el() { return this.now?.el ?? null }
  get anchor() { return this.now?.anchor ?? null }
  holds(menu) { return this.now?.menu === menu || this.queued?.menu === menu }

  // enter: how it comes. "slide", as its anchor says; "none", simply there (the caller moves what's in it).
  // pos: horizontal timeline coordinate for same-anchor swap direction (higher pos slides left; lower slides right).
  // onOpen: runs once the band is actually mounted (after any prior band finishes closing).
  show(menu, anchor, { enter = "slide", pos = null, onOpen = null } = {}) {
    if (this.now && sameAnchor(this.now.anchor, anchor)) {
      this.queued = null
      clearTimeout(this.now.waiting)
      this.now.waiting = null
      if (enter === "none" || this.calm() || this.now.menu === menu) {
        this.flushExiting(this.now)
        const old = this.now.menu
        this.now.menu = menu
        this.now.pos = pos
        this.now.el.inert = false
        if (old !== menu) old.remove()
        this.now.el.append(menu)
        this.place()
        onOpen?.()
        return
      }
      this.swapInBand({ menu, anchor, pos, onOpen })
      return
    }
    if (enter === "none") {
      this.queued = null
      this.clearAll()
      this.openNow({ menu, anchor, enter: "none", pos, onOpen })
      return
    }
    if (this.calm()) {
      this.queued = null
      this.clearAll()
      this.openNow({ menu, anchor, enter, pos, onOpen })
      return
    }
    if (this.now) this.leave(this.now)
    if (this.leaving.size > 0) {
      this.queued = { menu, anchor, enter, pos, onOpen }
      return
    }
    this.openNow({ menu, anchor, enter, pos, onOpen })
  }

  contentRight(menu) {
    let right = -Infinity
    for (const child of menu?.children ?? []) {
      if (child.hidden) continue
      const r = child.getBoundingClientRect?.()
      if (r && r.width > 0 && r.right > right) right = r.right
    }
    return right
  }

  contentWidth(menu) {
    let left = Infinity, right = -Infinity
    for (const child of menu?.children ?? []) {
      if (child.hidden) continue
      const r = child.getBoundingClientRect?.()
      if (r && r.width > 0) {
        if (r.left < left) left = r.left
        if (r.right > right) right = r.right
      }
    }
    return right > left ? right - left : 240
  }

  flushExiting(b) {
    if (!b?.exiting) return
    for (const ex of b.exiting) {
      if (ex.out) { ex.out.onfinish = null; ex.out.cancel?.() }
      ex.el.remove()
    }
    b.exiting.clear()
  }

  swapInBand({ menu, anchor, pos = null, onOpen = null }) {
    const b = this.now
    const band = b.el
    if (b.enterAnims) {
      b.enterAnims.forEach(a => a.cancel?.())
      b.enterAnims = null
    }
    b.enterStart = null
    b.enterDuration = null
    band.style.width = ""
    this.flushExiting(b)
    const old = b.menu
    let startTx = 0, startOp = 1
    if (typeof getComputedStyle === "function") {
      const cs = getComputedStyle(old)
      const m = cs?.transform?.match(/^matrix\(([^)]+)\)$/)
      if (m) startTx = parseFloat(m[1].split(",")[4]) || 0
      const op = parseFloat(cs?.opacity)
      if (Number.isFinite(op)) startOp = op
    }
    old.getAnimations?.().forEach(a => a.cancel?.())
    const oldW = this.contentWidth(old)
    const oldPos = b.pos ?? null
    const oldShift = b.shift
    old.inert = true
    old.style.position = "absolute"
    old.style.top = "0"
    old.style.left = old.style.left || "0px"
    old.style.pointerEvents = "none"

    b.menu = menu
    b.anchor = anchor
    b.pos = pos
    b.waiting = null
    b.shift = 0
    b.origin = 0
    b.exiting ??= new Set()
    band.inert = false
    band.append(menu)
    this.place()
    onOpen?.()

    const newW = this.contentWidth(menu)
    const hostLeft = band.inside ? 0 : Math.round(this.rect(anchor)?.left ?? 0)
    const hostW = Math.max(0, innerWidth - hostLeft)
    const dir = pos != null && oldPos != null && pos !== oldPos ? (pos > oldPos ? 1 : -1) : 0
    let out
    if (dir === 0) {
      const opts = { duration: FADE_SWAP_MS, easing: "ease-out" }
      out = old.animate([{ opacity: startOp }, { opacity: 0 }], { ...opts, fill: "forwards" })
      menu.animate([{ opacity: 0 }, { opacity: 1 }], opts)
    } else {
      const dist = Math.round(Math.max(160, Math.min(hostW * 0.65, (oldW + newW) / 2 + 40)))
      const opts = { duration: SWAP_MS, easing: "cubic-bezier(.22, .68, .28, 1)" }
      out = old.animate([
        { transform: `translateX(${px(startTx)})`, opacity: startOp },
        { opacity: 0, offset: 0.42 },
        { transform: `translateX(${px(-dir * dist)})`, opacity: 0 },
      ], { ...opts, fill: "forwards" })
      menu.animate([
        { transform: `translateX(${px(dir * dist)})`, opacity: 0 },
        { opacity: 0, offset: 0.22 },
        { opacity: 1, offset: 0.58 },
        { transform: "translateX(0px)", opacity: 1 },
      ], opts)
    }
    const ex = { el: old, out, shift: oldShift }
    b.exiting.add(ex)
    out.onfinish = () => {
      b.exiting?.delete(ex)
      old.remove()
    }
  }

  // Drive mobile inside over-band clipPath and inner menu transform on a single rAF clock so there is zero phase drift.
  runInsideOver(b, { plan, cap, leave = false }) {
    const dur = Math.max(1, plan.duration)
    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now()
    let rafId = 0, done = false, t = 0
    b.insideOverAnim = true
    const apply = curT => {
      const u = easeSlide(curT)
      const startEdge = leave ? (plan.startEdge ?? plan.startRight) : plan.startRight
      const edge = leave ? startEdge * (1 - u) : startEdge * u
      const past = b.el.offsetWidth - (b.el.parentElement?.scrollLeft ?? 0)
      b.el.style.clipPath = `inset(0 ${px(Math.max(0, past - edge))} 0 0 round 0 ${cap}px ${cap}px 0)`
      if (plan.catchX > 0 && b.menu) {
        const menuWorldDx = Math.min(0, edge - plan.catchX)
        b.menu.style.transform = `translateX(${px(menuWorldDx)})`
      }
    }
    const clear = () => {
      b.insideOverAnim = false
      if (!leave) {
        b.el.style.clipPath = ""
        b.clip = ""
        if (plan.catchX > 0 && b.menu) b.menu.style.transform = ""
      }
    }
    const handle = {
      onfinish: null,
      get progress() { return t },
      cancel() {
        if (done) return
        done = true
        if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafId)
        clear()
      },
      finish() {
        if (done) return
        t = 1
        apply(1)
        done = true
        if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafId)
        clear()
        handle.onfinish?.()
      },
    }
    apply(0)
    const step = now => {
      if (done) return
      const curNow = typeof now === "number" ? now : (typeof performance !== "undefined" ? performance.now() : Date.now())
      t = Math.min(1, Math.max(0, (curNow - t0) / dur))
      apply(t)
      if (t < 1) {
        rafId = requestAnimationFrame(step)
      } else {
        done = true
        clear()
        handle.onfinish?.()
      }
    }
    rafId = requestAnimationFrame(step)
    return handle
  }

  openNow({ menu, anchor, enter = "slide", pos = null, onOpen = null }) {
    const band = el("div", "tl__inspector")
    band.className = anchor.at === "over" ? "tl__inspector tl__inspector--over" : "tl__inspector"
    band.append(menu)
    this.put(band, anchor)
    this.now = { el: band, menu, anchor, waiting: null, shift: 0, origin: 0, pos, exiting: new Set(), enterAnims: null }
    this.place()
    if (enter !== "none" && !this.calm()) {
      const time = this.timing(anchor)
      if (anchor.at === "over") {
        const cap = Math.ceil(band.offsetHeight / 2) || 13
        const hostLeft = band.inside ? 0 : Math.round(this.rect(anchor)?.left ?? 0)
        const hostW = Math.max(0, innerWidth - hostLeft)
        const plan = overEnterFrames({ vw: hostW, cap, contentRight: this.contentRight(menu) - hostLeft })
        const eTime = { duration: plan.duration, easing: "linear" }
        const anims = []
        let bandAnim
        if (band.inside && typeof requestAnimationFrame === "function") {
          bandAnim = this.runInsideOver(this.now, { plan, cap, leave: false })
          anims.push(bandAnim)
        } else if (band.inside) {
          const past = band.offsetWidth - band.parentElement.scrollLeft
          bandAnim = band.animate(plan.frames.map(f => ({ clipPath: `inset(0 ${px(Math.max(0, past - f.edge))} 0 0 round 0 ${cap}px ${cap}px 0)`, offset: f.offset })), eTime)
          anims.push(bandAnim)
          if (plan.catchX > 0) anims.push(menu.animate(plan.frames.map(f => ({ transform: `translateX(${px(f.menuWorldDx)})`, offset: f.offset })), eTime))
        } else {
          if (plan.startRight > hostW + cap) band.style.width = `${Math.ceil(plan.startRight)}px`
          bandAnim = band.animate(plan.frames.map(f => ({ transform: `translateX(${px(f.bandDx)})`, offset: f.offset })), eTime)
          anims.push(bandAnim)
          if (plan.uCatch > 0) anims.push(menu.animate(plan.frames.map(f => ({ transform: `translateX(${px(f.menuLocalDx)})`, offset: f.offset })), eTime))
        }
        this.now.enterAnims = anims
        this.now.enterStart = typeof performance !== "undefined" ? performance.now() : Date.now()
        this.now.enterDuration = plan.duration
        bandAnim.onfinish = () => {
          band.style.width = ""
          if (this.now?.el === band) {
            this.now.enterAnims = null
            this.now.enterStart = null
            this.now.enterDuration = null
          }
        }
      } else {
        const r = this.rect(anchor)
        const h = band.offsetHeight || 26
        const p = !band.inside && r ? bandPlace(anchor, { ...r, height: h }) : null
        const anim = p && (p.above > 0 || p.below > 0)
          ? band.animate(underSlideFrames({ height: h, above: p.above, below: p.below, leave: false }), { duration: UNDER_MS, easing: "linear" })
          : band.animate(this.slides(band, anchor).reverse(), time)
        this.now.enterAnims = [anim]
        this.now.enterStart = typeof performance !== "undefined" ? performance.now() : Date.now()
        this.now.enterDuration = UNDER_MS
        anim.onfinish = () => {
          if (this.now?.el === band) {
            this.now.enterAnims = null
            this.now.enterStart = null
            this.now.enterDuration = null
          }
        }
      }
    }
    onOpen?.()
  }

  clearAll() {
    this.queued = null
    if (this.now) {
      clearTimeout(this.now.waiting)
      this.now.enterAnims?.forEach(a => a.cancel?.())
      this.flushExiting(this.now)
      this.now.el.remove()
      this.now = null
      this.slot(null, 0)
    } else if (this.leaving.size > 0) {
      this.slot(null, 0)
    }
    for (const b of this.leaving) {
      if (b.out) { b.out.onfinish = null; b.out.cancel?.() }
      b.el.remove()
    }
    this.leaving.clear()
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

  // instant: something else is opening. If it's only queued, drop it; else wait briefly for an enter:"none" handover
  hide(menu, instant = false) {
    if (this.queued?.menu === menu) { this.queued = null; return }
    const b = this.now
    if (b?.menu !== menu) { if (![...this.leaving].some(x => x.menu === menu)) menu.remove(); return }
    if (!instant) return this.leave(b)
    b.waiting = setTimeout(() => { if (this.now === b) this.leave(b) }, HAND_OVER_MS)
  }

  leave(b) {
    clearTimeout(b.waiting)
    let enterP = null
    if (b.enterAnims?.length) {
      const first = b.enterAnims[0]
      if (typeof first?.progress === "number") enterP = first.progress
      else if (typeof first?.currentTime === "number" && b.enterDuration > 0) {
        enterP = Math.max(0.05, Math.min(1, first.currentTime / b.enterDuration))
      } else if (b.enterStart != null && b.enterDuration > 0) {
        const now = typeof performance !== "undefined" ? performance.now() : Date.now()
        enterP = Math.max(0.05, Math.min(1, (now - b.enterStart) / b.enterDuration))
      }
      b.enterAnims.forEach(a => a.cancel?.())
      b.enterAnims = null
    }
    b.enterStart = null
    b.enterDuration = null
    b.el.style.width = ""
    this.flushExiting(b)
    if (this.now === b) this.now = null
    if (typeof document !== "undefined" && b.el.contains?.(document.activeElement)) document.activeElement?.blur?.()
    b.el.inert = true
    if (!this.now) this.slot(null, 0)
    if (this.calm()) return b.el.remove()
    this.leaving.add(b)
    const interrupted = enterP != null && enterP < 0.98
    let out
    if (b.anchor.at === "over") {
      const cap = Math.ceil(b.el.offsetHeight / 2) || 13
      const hostLeft = b.el.inside ? 0 : Math.round(this.rect(b.anchor)?.left ?? 0)
      const hostW = Math.max(0, innerWidth - hostLeft)
      const fromU = interrupted ? easeSlide(enterP) : 1
      const plan = overLeaveFrames({ vw: hostW, cap, contentRight: this.contentRight(b.menu) - hostLeft, fromU })
      const time = { duration: plan.duration, easing: "linear", fill: "forwards" }
      if (b.el.inside && typeof requestAnimationFrame === "function") {
        out = this.runInsideOver(b, { plan, cap, leave: true })
      } else if (b.el.inside) {
        const past = b.el.offsetWidth - b.el.parentElement.scrollLeft
        out = b.el.animate(plan.frames.map(f => ({ clipPath: `inset(0 ${px(Math.max(0, past - f.edge))} 0 0 round 0 ${cap}px ${cap}px 0)`, offset: f.offset })), time)
        if (plan.catchX > 0) b.menu.animate(plan.frames.map(f => ({ transform: `translateX(${px(f.menuWorldDx)})`, offset: f.offset })), time)
      } else {
        if (plan.startRight > hostW + cap) b.el.style.width = `${Math.ceil(plan.startRight)}px`
        out = b.el.animate(plan.frames.map(f => ({ transform: `translateX(${px(f.bandDx)})`, offset: f.offset })), time)
        if (plan.uCatch > 0) b.menu.animate(plan.frames.map(f => ({ transform: `translateX(${px(f.menuLocalDx)})`, offset: f.offset })), time)
      }
    } else {
      const curU = interrupted ? easeUnder(enterP) : 1
      const dur = interrupted ? Math.max(90, Math.round(UNDER_MS * Math.max(0.3, enterP))) : UNDER_MS
      const time = { ...this.timing(b.anchor), duration: dur, fill: "forwards" }
      if (b.el.inside && b.anchor.at === "under") {
        b.leavingUnder = true
        this.place()
        out = b.el.animate([
          { transform: `translateY(${+(curU * 100).toFixed(2)}%)`, clipPath: `inset(${+((1 - curU) * 100).toFixed(2)}% 0 0 0)`, opacity: 1 },
          { opacity: 1, offset: 0.72 },
          { transform: "translateY(0%)", clipPath: "inset(100% 0 0 0)", opacity: 0 },
        ], time)
      } else {
        const r = this.rect(b.anchor)
        const h = b.el.offsetHeight || 26
        const p = !b.el.inside && r ? bandPlace(b.anchor, { ...r, height: h }) : null
        out = b.el.animate(underSlideFrames({ height: h, above: p?.above ?? 0, below: p?.below ?? 0, leave: true, fromU: curU }), { duration: dur, easing: "linear", fill: "forwards" })
      }
    }
    b.out = out
    out.onfinish = () => {
      this.leaving.delete(b)
      b.el.remove()
      if (this.leaving.size === 0 && this.queued) {
        const next = this.queued
        this.queued = null
        this.openNow(next)
      }
    }
  }

  // There → gone: over a row, off to the left; under one (or the plays bar), up behind it
  away(anchor) {
    const hostW = Math.max(0, innerWidth - Math.round(this.rect(anchor)?.left ?? 0))
    return anchor.at === "over"
      ? [{ transform: "none" }, { transform: `translateX(${-(hostW + 13)}px)` }]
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

  // Each frame: at its row wherever that's got to (scrolled, folded, pushed along), the room for it as tall as it is
  place() {
    for (const b of [this.now, ...this.leaving]) {
      if (!b) continue
      const isNow = b === this.now
      if (isNow) this.put(b.el, b.anchor)
      const r = this.rect(b.anchor)
      const height = b.el.offsetHeight
      if (isNow) this.slot(b.anchor, height)
      if (!r) continue // (its row's gone, taken out: it stays where it was, till it's closed)
      const { inside } = b.el
      const at = inside ? { top: b.anchor.at === "under" ? r.within.bottom + GAP - (b.leavingUnder ? height : 0) : r.within.top } : bandPlace(b.anchor, { ...r, height })
      const top = px(at.top), left = `${inside ? 0 : Math.round(r.left)}px`
      const clip = at.above || at.below ? `inset(${px(at.above)} 0 ${px(at.below)} 0)` : ""
      if (!b.freezeTop) {
        if (b.el.style.top !== top) b.el.style.top = top
        if (!b.insideOverAnim && b.clip !== clip) b.el.style.clipPath = b.clip = clip
      }
      if (b.left !== left) b.el.style.setProperty("--ins-left", b.left = left)
      if (isNow && this.host && this.hostLeft !== left) this.host.style.setProperty("--ins-left", this.hostLeft = left)
      if (!isNow) continue
      // (never further back than the timeline can be scrolled to bring: its start is always there to go back to)
      b.shift = Math.max(b.shift, Math.min(0, b.origin ?? 0) - r.scrolled)
      // (in among them, the scroll takes it along by itself: this comes out the same, and changes only when it isn't to go)
      const along = b.shift + (inside ? r.scrolled : 0), to = Math.abs(along) < 0.01 ? "" : inside ? `${+along.toFixed(2)}px` : px(along)
      if (b.menu.style.left !== to) b.menu.style.left = to
      if (inside && b.exiting?.size) {
        for (const ex of b.exiting) {
          const exAlong = ex.shift + r.scrolled
          const exTo = Math.abs(exAlong) < 0.01 ? "" : `${+exAlong.toFixed(2)}px`
          if (ex.el.style.left !== exTo) ex.el.style.left = exTo
        }
      }
    }
  }

  // The timeline gone sideways: what's in it goes with it
  carry(dx) {
    if (this.now && dx) this.now.shift += dx
  }

  // Align what's in the band to a horizontal offset (e.g. centered under a play or clip)
  align(dx) {
    if (!this.now) return
    this.now.origin = dx
    this.now.shift = dx
    this.place()
  }

  // What's in it from its start again
  rewind() {
    if (this.now) {
      this.now.origin = 0
      this.now.shift = 0
    }
  }

  destroy() {
    this.queued = null
    for (const b of [this.now, ...this.leaving]) if (b) {
      clearTimeout(b.waiting)
      b.enterAnims?.forEach(a => a.cancel?.())
      this.flushExiting(b)
      if (b.out) b.out.onfinish = null
      b.el.remove()
    }
    this.now = null
    this.leaving.clear()
  }
}
