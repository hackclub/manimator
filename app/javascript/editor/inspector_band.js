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
export const SWITCH_CASCADE = 0.5 // cross-anchor switches open the next inspector halfway through the old one's close
const FADE_SWAP_MS = 360

// Floating pill inspector constants (element & play inspectors: anchor.at === "under" | "top")
export const PILL_HEIGHT = 28 // 4px concentric rim around 20px inner pills (cap radius 14px)
export const PILL_PIP_H = 5 // visible height above pill body; SVG is 10x6 at top:-5px for a 1px overlap seam
export const PILL_PIP_HALF_W = 5
export const PILL_GAP = 2 // gap between row bottom and pip tip for "under"
export const PILL_PIP_INSET = PILL_HEIGHT / 2 + PILL_PIP_HALF_W // 19px: keeps pip base clear of semicircular pill caps
export const PILL_EDGE_WIDE = 16
export const PILL_EDGE_NARROW = 10
export const PILL_OPEN_MS = 320
export const PILL_CLOSE_MS = 240
export const PILL_MORPH_MS = 260
export const PILL_SWAP_MS = 380
export const PILL_CATSEL_PAD = 8 // 4px left + 4px right padding when wrapping .tl__catsel--pill
export const MAX_SHADOW_X = 7
export const BASE_SHADOW_Y = 3.5
export const RANGE_SHADOW_Y = 4

export const isPillAnchor = anchor => !!anchor && (anchor.at === "under" || anchor.at === "top")
export const pillEdge = frameWidth => (frameWidth < 520 ? PILL_EDGE_NARROW : PILL_EDGE_WIDE)

export const PROPERTY_ITEM_SELECTOR = ".tl__ins-type, .tl__ins-name, .tl__name-input, .tl__menu-chip, .tl__chain-sep, .tl__chain-add, .tl__drawer-btn, .tl__arg, .tl__menu-item, .tl__menu-head, .tl__menu-words, .tl__menu-delete, .tl__menu-ungroup, .tl__menu-confirm, .segswitch"

// Pure stagger timing calculator (zero DOM deps): returns integer ms delays for `count` items.
// Supports "ltr", "rtl", "from-origin" (radiate outward from `origin`), and "to-origin" (collapse inward toward `origin`).
export function staggerDelays(count, { order = "ltr", maxSpread = 80, maxStep = 28, delayOffset = 0, positions = null, origin = null } = {}) {
  if (count <= 0) return []
  if (count === 1) return [Math.max(0, Math.round(delayOffset))]
  const step = Math.min(maxStep, maxSpread / (count - 1))
  let ranks
  if ((order === "from-origin" || order === "to-origin") && Array.isArray(positions) && positions.length === count && Number.isFinite(origin)) {
    const idxs = Array.from({ length: count }, (_, i) => i)
    idxs.sort((a, b) => {
      const da = Math.abs((positions[a] ?? origin) - origin)
      const db = Math.abs((positions[b] ?? origin) - origin)
      if (Math.abs(da - db) > 0.01) return order === "from-origin" ? da - db : db - da
      return a - b
    })
    ranks = new Array(count)
    idxs.forEach((origIdx, r) => { ranks[origIdx] = r })
  } else if (order === "rtl") {
    ranks = Array.from({ length: count }, (_, i) => count - 1 - i)
  } else {
    ranks = Array.from({ length: count }, (_, i) => i)
  }
  return ranks.map(r => Math.max(0, Math.round(delayOffset + r * step)))
}

// Return visible, non-nested inspector property items within `root` so composite controls aren't animated twice.
export function menuPropertyItems(root) {
  if (!root?.querySelectorAll) return []
  const raw = [...root.querySelectorAll(PROPERTY_ITEM_SELECTOR)].filter(n =>
    !n.hidden && !n.closest?.("[hidden]") && (n.getClientRects ? n.getClientRects().length > 0 : true)
  )
  const set = new Set(raw)
  return raw.filter(n => {
    let p = n.parentElement
    while (p && p !== root) {
      if (set.has(p)) return false
      p = p.parentElement
    }
    return true
  })
}

export function staggerFadeItems(items, {
  out = false,
  order = out ? "rtl" : "ltr",
  duration = out ? 120 : 170,
  maxSpread = out ? 60 : 80,
  maxStep = 26,
  delayOffset = 0,
  offsetY = 0,
  origin = null,
  fill = out ? "forwards" : "backwards",
  easing = out ? "ease-in" : "ease-out",
  id = undefined,
} = {}) {
  if (!items?.length) return { anims: [], totalMs: 0 }
  const useOrigin = origin != null && Number.isFinite(origin)
  const positions = useOrigin
    ? items.map(el => {
        const r = el.getBoundingClientRect?.()
        return r && Number.isFinite(r.left) ? r.left + (r.width || 0) / 2 : origin
      })
    : null
  const delays = staggerDelays(items.length, { order, maxSpread, maxStep, delayOffset, positions, origin })
  const anims = []
  let maxDelay = 0
  items.forEach((item, i) => {
    const delay = delays[i] ?? 0
    if (delay > maxDelay) maxDelay = delay
    let startOp = 1
    if (out && typeof getComputedStyle === "function") {
      const parsed = parseFloat(getComputedStyle(item)?.opacity)
      if (Number.isFinite(parsed)) startOp = parsed
    }
    const frames = out
      ? [
          { opacity: startOp, ...(offsetY ? { transform: "translateY(0px)" } : {}) },
          { opacity: 0, ...(offsetY ? { transform: `translateY(${px(offsetY)})` } : {}) },
        ]
      : [
          { opacity: 0, ...(offsetY ? { transform: `translateY(${px(offsetY)})` } : {}) },
          { opacity: 1, ...(offsetY ? { transform: "translateY(0px)" } : {}) },
        ]
    const opts = { ...(id ? { id } : {}), duration, delay, easing, fill }
    const a = item.animate?.(frames, opts)
    if (a) anims.push(a)
  })
  return { anims, totalMs: duration + maxDelay }
}

const clearMenuGhosts = root => {
  if (!root?.querySelectorAll) return
  for (const g of root.querySelectorAll(".tl__menu-ghosts")) g.remove()
}

const WIDTH_ANIM_PROPS = new Set([
  "width", "min-width", "max-width",
  "padding-left", "padding-right", "gap",
  "grid-template-columns", "margin-left", "margin-right",
  "minWidth", "maxWidth", "paddingLeft", "paddingRight",
  "gridTemplateColumns", "marginLeft", "marginRight",
])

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

// cubic-bezier(.22, .61, .36, 1) — smooth ease-out matching drawer/pill morphing
const pillEaseX = s => ((0.58 * s - 0.24) * s + 0.66) * s
const pillEaseY = s => ((-0.17 * s - 0.66) * s + 1.83) * s
export function easeOutPill(x) {
  if (x <= 0) return 0
  if (x >= 1) return 1
  let lo = 0, hi = 1, s = x
  for (let i = 0; i < 18; i++) {
    s = (lo + hi) / 2
    if (pillEaseX(s) < x) lo = s; else hi = s
  }
  return pillEaseY(s)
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

// Pure geometry for the floating pill inspector: hugs its full natural contentWidth (never capped to the viewport)
// and rides 1:1 with the timeline as it scrolls horizontally. Clamps only against the physical timeline start wall
// (scrollLeft = 0) so pills near 0s remain reachable while scrolled pills travel freely past the left/right edges.
export function pillLayout({ contentWidth, targetCenter, targetSpan = null, scrolled = 0, frameLeft = 0, frameWidth = 1000, edge = pillEdge(frameWidth) }) {
  const width = Math.max(PILL_HEIGHT, Math.ceil(contentWidth || PILL_HEIGHT))
  const cx = Number.isFinite(targetCenter)
    ? targetCenter
    : (targetSpan ? (targetSpan.left + targetSpan.right) / 2 : frameLeft + frameWidth / 2)
  const inset = Math.min(PILL_PIP_INSET, width / 2)
  const targetTrackX = (cx - frameLeft) + scrolled
  const maxAnchorDx = Math.max(inset, frameWidth / 2 - edge)
  const anchorDx = Math.min(width / 2, maxAnchorDx)
  const pillTrackLeft = Math.max(edge, targetTrackX - anchorDx)
  const relLeft = pillTrackLeft - scrolled
  const left = frameLeft + relLeft
  const pipX = Math.max(inset, Math.min(width - inset, cx - left))
  const pipHidden = !Number.isFinite(targetCenter) && !targetSpan
  return { width, left, relLeft, pipX, pipHidden, cx }
}

// Subtle 3D parallax shadow offset relative to a soft overhead light at (viewportWidth / 2, viewportHeight * 0.25).
export function pillShadow({ pillCenterX, pillCenterY, viewportWidth, viewportHeight }) {
  const nx = viewportWidth > 0 ? Math.max(-1, Math.min(1, (pillCenterX - viewportWidth / 2) / (viewportWidth / 2))) : 0
  const ny = viewportHeight > 0 ? Math.max(0, Math.min(1, (pillCenterY - viewportHeight * 0.25) / (viewportHeight * 0.75))) : 0.6
  const dx = +(nx * MAX_SHADOW_X).toFixed(2)
  const dy = +(BASE_SHADOW_Y + ny * RANGE_SHADOW_Y).toFixed(2)
  return { dx: Object.is(dx, -0) ? 0 : dx, dy: Object.is(dy, -0) ? 0 : dy }
}

function measureNaturalWidth(node) {
  if (!node) return PILL_HEIGHT
  if (typeof getComputedStyle === "function") {
    const w = parseFloat(getComputedStyle(node)?.width)
    if (Number.isFinite(w) && w > 0) return Math.ceil(w)
  }
  return Math.ceil(node.offsetWidth || 0) || PILL_HEIGHT
}

function hasChildWidthAnim(node) {
  if (!node?.getAnimations) return false
  let anims
  try { anims = node.getAnimations({ subtree: true }) } catch { return false }
  for (const a of anims) {
    if (a.playState !== "running") continue
    if (a.effect?.target?.classList?.contains?.("segswitch-thumb")) continue
    if (a.transitionProperty && WIDTH_ANIM_PROPS.has(a.transitionProperty)) return true
    const kfs = a.effect?.getKeyframes?.()
    if (kfs) {
      for (const kf of kfs) {
        for (const k of Object.keys(kf)) if (WIDTH_ANIM_PROPS.has(k)) return true
      }
    }
  }
  return false
}

function createPipEl() {
  if (typeof document !== "undefined" && typeof document.createElementNS === "function") {
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg")
    s.setAttribute("class", "tl__pill-pip")
    s.setAttribute("viewBox", "0 0 10 6")
    s.setAttribute("width", "10")
    s.setAttribute("height", "6")
    s.setAttribute("aria-hidden", "true")
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path")
    path.setAttribute("d", "M0 6 L4.15 1.15 Q5 0.15 5.85 1.15 L10 6 Z")
    path.setAttribute("fill", "currentColor")
    s.append(path)
    return s
  }
  return el("div", "tl__pill-pip")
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
export function bandPlace(anchor, { row, view, bar, height, bodyBottom = view?.bottom }) {
  if (anchor.at === "top") return { top: bar + 1 + PILL_PIP_H, above: 0, below: 0 }
  if (!row) return { top: bar, above: 0, below: 0 }
  if (anchor.at === "under") {
    const top = row.bottom + PILL_GAP + PILL_PIP_H
    const clipBottom = bodyBottom ?? view.bottom
    const above = Math.max(0, Math.min(height + PILL_PIP_H, view.top - (top - PILL_PIP_H)))
    const below = Math.max(0, Math.min(height + PILL_PIP_H, top + height - clipBottom))
    return { top, above, below }
  }
  const top = row.top
  const past = by => Math.max(0, Math.min(height, by))
  return { top, above: past(view.top - top), below: past(top + height - view.bottom) }
}

export class InspectorBand {
  // host: what it's put in (over the timeline's scrolling and the panes' stacking); calm(): no motion;
  // rect(anchor, targetFn) → { row, view, bar, left, scrolled, target?, frozen?, bodyBottom?, frameWidth?, vw?, vh? };
  // slot(anchor or null, height): the room made for it; inside(anchor): the scroller it goes in, or null: it's on the host,
  // placed over the rows. (rect's row then has the row's own place in there too: { at, height })
  constructor({ host, calm, rect, slot, inside = () => null, clock = () => (typeof performance !== "undefined" ? performance.now() : Date.now()), schedule = (fn, ms) => setTimeout(fn, ms), clearSchedule = id => clearTimeout(id) }) {
    Object.assign(this, { host, calm, rect, slot, inside, clock, schedule, clearSchedule })
    this.now = null // { el, menu, anchor, waiting, shift: how far along what's in it has been carried, origin: initial alignment }
    this.queued = null // { menu, anchor, enter, pos, target, onOpen }: opens halfway through the leaving inspector's close
    this.queuedTimer = null
    this.leaving = new Set()
    this.hostLeft = null
  }

  get open() { return (!!this.now && !this.now.waiting) || !!this.queued }
  get el() { return this.now?.el ?? null }
  get anchor() { return this.now?.anchor ?? null }
  holds(menu) { return this.now?.menu === menu || this.queued?.menu === menu }

  clearQueued() {
    if (this.queuedTimer != null) {
      this.clearSchedule(this.queuedTimer)
      this.queuedTimer = null
    }
    this.queued = null
  }

  staggerDelay() {
    const now = this.clock()
    let wait = 0
    for (const b of this.leaving) {
      if (b.leaveStart != null && b.leaveDuration > 0) {
        const rem = Math.round(b.leaveStart + b.leaveDuration * SWITCH_CASCADE - now)
        if (rem > wait) wait = rem
      }
    }
    return Math.max(0, wait)
  }

  flushQueued() {
    if (!this.queued) return
    const next = this.queued
    this.clearQueued()
    this.openNow(next)
  }

  scheduleQueued(next) {
    this.clearQueued()
    this.queued = next
    const delay = this.staggerDelay()
    if (delay <= 0) return this.flushQueued()
    this.queuedTimer = this.schedule(() => this.flushQueued(), delay)
  }

  // enter: how it comes. "slide", as its anchor says; "none", simply there (the caller moves what's in it).
  // pos: horizontal timeline coordinate for same-anchor swap direction (higher pos slides left; lower slides right).
  // target: optional () => Element returning the live DOM element being inspected (for floating pill tracking).
  // onOpen: runs once the band is actually mounted (halfway through any leaving inspector's close for cross-anchor switches).
  show(menu, anchor, { enter = "slide", pos = null, target = null, onOpen = null } = {}) {
    if (this.now && sameAnchor(this.now.anchor, anchor)) {
      this.clearQueued()
      clearTimeout(this.now.waiting)
      this.now.waiting = null
      if (enter === "none" || this.calm() || this.now.menu === menu) {
        this.flushExiting(this.now)
        const old = this.now.menu
        this.now.menu = menu
        this.now.pos = pos
        this.now.target = target
        this.now.el.inert = false
        if (old !== menu) {
          old.remove()
          this.now.contentEl = null
          this.now.contentPad = 0
        }
        (this.now.body ?? this.now.el).append(menu)
        onOpen?.()
        this.place()
        return
      }
      this.swapInBand({ menu, anchor, pos, target, onOpen })
      return
    }
    if (enter === "none") {
      this.clearQueued()
      this.clearAll()
      this.openNow({ menu, anchor, enter: "none", pos, target, onOpen })
      return
    }
    if (this.calm()) {
      this.clearQueued()
      this.clearAll()
      this.openNow({ menu, anchor, enter, pos, target, onOpen })
      return
    }
    if (this.now) this.leave(this.now)
    if (this.leaving.size > 0) {
      this.scheduleQueued({ menu, anchor, enter, pos, target, onOpen })
      return
    }
    this.openNow({ menu, anchor, enter, pos, target, onOpen })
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

  swapInBand({ menu, anchor, pos = null, target = null, onOpen = null }) {
    const b = this.now
    const band = b.el
    const pill = isPillAnchor(anchor)
    if (b.enterAnims) {
      b.enterAnims.forEach(a => a.cancel?.())
      b.enterAnims = null
    }
    b.enterStart = null
    b.enterDuration = null
    if (!pill) band.style.width = ""
    this.flushExiting(b)
    clearMenuGhosts(band)
    const old = b.menu
    let startTx = 0, startOp = 1
    if (typeof getComputedStyle === "function") {
      const cs = getComputedStyle(old)
      const m = cs?.transform?.match(/^matrix\(([^)]+)\)$/)
      if (m) startTx = parseFloat(m[1].split(",")[4]) || 0
      const op = parseFloat(cs?.opacity)
      if (Number.isFinite(op)) startOp = op
    }
    ;(old.getAnimations?.({ subtree: true }) ?? old.getAnimations?.() ?? []).forEach(a => a.cancel?.())
    const oldItems = menuPropertyItems(old)
    const newItems = menuPropertyItems(menu)
    const oldW = pill ? (b.displayW ?? measureNaturalWidth(old)) : this.contentWidth(old)
    const oldPos = b.pos ?? null
    const oldTargetX = pill ? (b.effectiveTargetX ?? b.lastTarget?.center ?? null) : null
    const oldShift = b.shift
    old.inert = true
    old.style.position = "absolute"
    old.style.top = "0"
    old.style.left = old.style.left || "0px"
    old.style.pointerEvents = "none"

    b.menu = menu
    b.anchor = anchor
    b.target = target
    b.pos = pos
    b.waiting = null
    b.shift = 0
    b.origin = 0
    b.contentEl = null
    b.contentPad = 0
    b.frozenLeft = null
    b.widthTween = null
    b.swapTween = null
    if (pill) b.lastTarget = null
    b.exiting ??= new Set()
    band.inert = false
    ;(b.body ?? band).append(menu)
    const dir = pos != null && oldPos != null && pos !== oldPos ? (pos > oldPos ? 1 : -1) : 0
    const runSwap = (swapDur, dist) => {
      if (dir === 0) {
        if (oldItems.length) {
          const { totalMs } = staggerFadeItems(oldItems, { out: true, order: "rtl", duration: 150, maxSpread: 70, maxStep: 24, fill: "forwards" })
          out = old.animate([{ opacity: 1 }, { opacity: 1, offset: 0.99 }, { opacity: 0 }], { duration: Math.max(150, totalMs), easing: "linear", fill: "forwards" })
        } else {
          out = old.animate([{ opacity: startOp }, { opacity: 0 }], { duration: FADE_SWAP_MS, easing: "ease-out", fill: "forwards" })
        }
        if (newItems.length) {
          staggerFadeItems(newItems, { out: false, order: "ltr", duration: 170, maxSpread: 80, maxStep: 26, delayOffset: 85, offsetY: -2, fill: "backwards" })
        } else {
          menu.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_SWAP_MS, easing: "ease-out" })
        }
        return
      }
      const waveOrder = dir > 0 ? "ltr" : "rtl"
      const opts = { duration: swapDur, easing: "cubic-bezier(.22, .68, .28, 1)" }
      if (oldItems.length) {
        out = old.animate([
          { transform: `translateX(${px(startTx)})`, opacity: 1 },
          { opacity: 1, offset: 0.48 },
          { transform: `translateX(${px(-dir * dist)})`, opacity: 0 },
        ], { ...opts, fill: "forwards" })
        staggerFadeItems(oldItems, { out: true, order: waveOrder, duration: Math.round(swapDur * 0.28), maxSpread: Math.round(swapDur * 0.16), maxStep: 22, fill: "forwards" })
      } else {
        out = old.animate([
          { transform: `translateX(${px(startTx)})`, opacity: startOp },
          { opacity: 0, offset: 0.42 },
          { transform: `translateX(${px(-dir * dist)})`, opacity: 0 },
        ], { ...opts, fill: "forwards" })
      }
      if (newItems.length) {
        menu.animate([
          { transform: `translateX(${px(dir * dist)})` },
          { transform: "translateX(0px)" },
        ], opts)
        staggerFadeItems(newItems, { out: false, order: waveOrder, duration: Math.round(swapDur * 0.34), maxSpread: Math.round(swapDur * 0.2), maxStep: 24, delayOffset: Math.round(swapDur * 0.22), fill: "backwards" })
      } else {
        menu.animate([
          { transform: `translateX(${px(dir * dist)})`, opacity: 0 },
          { opacity: 0, offset: 0.22 },
          { opacity: 1, offset: 0.58 },
          { transform: "translateX(0px)", opacity: 1 },
        ], opts)
      }
    }
    let out
    if (pill) {
      onOpen?.()
      const now = this.clock()
      const r = this.rect(anchor, target)
      const newTarget = r?.target ?? null
      const newTargetX = newTarget?.center ?? null
      const frameLeft = r?.left ?? 0
      const frameWidth = r?.frameWidth ?? Math.max(0, (r?.vw ?? globalThis.innerWidth ?? 1000) - frameLeft)
      const src = b.contentEl?.isConnected ? b.contentEl : menu
      const pad = b.contentEl?.isConnected ? b.contentPad : 0
      const newLayout = pillLayout({ contentWidth: measureNaturalWidth(src) + pad, targetCenter: newTargetX, targetSpan: newTarget, scrolled: r?.scrolled ?? 0, frameLeft, frameWidth })
      b.displayW = oldW
      if (Math.abs(newLayout.width - oldW) >= 1) b.widthTween = { from: oldW, to: newLayout.width, t0: now, dur: PILL_SWAP_MS }
      else b.displayW = newLayout.width
      if (oldTargetX != null && newTargetX != null && Math.abs(oldTargetX - newTargetX) >= 1) {
        b.swapTween = { dx0: oldTargetX - newTargetX, t0: now, dur: PILL_SWAP_MS }
      }
      this.place(now)
      const dist = Math.round(Math.max(90, Math.min(220, Math.max(oldW, newLayout.width) * 0.55 + 24)))
      runSwap(PILL_SWAP_MS, dist)
    } else {
      this.place()
      onOpen?.()
      const newW = this.contentWidth(menu)
      const hostLeft = band.inside ? 0 : Math.round(this.rect(anchor)?.left ?? 0)
      const hostW = Math.max(0, innerWidth - hostLeft)
      const dist = Math.round(Math.max(160, Math.min(hostW * 0.65, (oldW + newW) / 2 + 40)))
      runSwap(SWAP_MS, dist)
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

  openNow({ menu, anchor, enter = "slide", pos = null, target = null, onOpen = null }) {
    if (isPillAnchor(anchor)) {
      const band = el("div", "tl__inspector tl__inspector--pill")
      const shell = el("div", "tl__pill-shell")
      const pip = createPipEl()
      const body = el("div", "tl__pill-body")
      body.append(menu)
      shell.append(pip, body)
      band.append(shell)
      this.put(band, anchor)
      this.now = {
        el: band, shell, pip, body, menu, anchor, target, waiting: null,
        shift: 0, origin: 0, pos, exiting: new Set(), enterAnims: null,
        enterStart: null, enterDuration: null,
        displayW: null, widthTween: null, swapTween: null,
        contentEl: null, contentPad: 0, lastTarget: null, frozenLeft: null,
        settledLayout: null, pipX: null, effectiveTargetX: null, lastPillLeft: null,
      }
      onOpen?.()
      this.place()
      if (enter !== "none" && !this.calm()) this.playPillEnter(this.now)
      return
    }
    const band = el("div", "tl__inspector")
    band.className = anchor.at === "over" ? "tl__inspector tl__inspector--over" : "tl__inspector"
    band.append(menu)
    this.put(band, anchor)
    this.now = { el: band, menu, anchor, target, waiting: null, shift: 0, origin: 0, pos, exiting: new Set(), enterAnims: null }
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
        this.now.enterStart = this.clock()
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
        this.now.enterStart = this.clock()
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

  playPillEnter(b) {
    const W = b.displayW || PILL_HEIGHT
    const H = b.el.offsetHeight || PILL_HEIGHT
    const r = Math.ceil(H / 2)
    const px0 = b.pipX ?? W / 2
    const l0 = Math.max(0, px0 - 5)
    const r0 = Math.max(0, W - px0 - 5)
    const ease = "cubic-bezier(.22, .68, .24, 1)"
    const bodyAnim = b.body.animate([
      { clipPath: `inset(0px ${px(r0)} ${px(H - 4)} ${px(l0)} round ${r}px)`, offset: 0 },
      { clipPath: `inset(0px ${px(r0 * 0.28)} 2px ${px(l0 * 0.28)} round ${r}px)`, offset: 0.5 },
      { clipPath: `inset(0px 0px 0px 0px round ${r}px)`, offset: 1 },
    ], { duration: PILL_OPEN_MS, easing: ease })
    const shellAnim = b.shell.animate([
      { transform: "translateY(-5px)", opacity: 0 },
      { opacity: 1, offset: 0.25 },
      { transform: "translateY(0px)", opacity: 1 },
    ], { duration: PILL_OPEN_MS, easing: ease })
    const pipAnim = b.pip.animate([
      { transform: "translateX(-50%) translateY(4px) scaleY(.2)", opacity: 0 },
      { transform: "translateX(-50%) translateY(0px) scaleY(1)", opacity: 1 },
    ], { duration: Math.round(PILL_OPEN_MS * 0.55), easing: "ease-out" })
    const items = menuPropertyItems(b.menu)
    const contentAnims = items.length
      ? staggerFadeItems(items, {
          out: false,
          order: "from-origin",
          origin: (b.lastPillLeft ?? 0) + px0,
          duration: 180,
          maxSpread: 85,
          maxStep: 26,
          delayOffset: 25,
          offsetY: -3,
          fill: "backwards",
          easing: "ease-out",
        }).anims
      : [b.menu.animate([
          { opacity: 0, transform: "translateY(-3px)" },
          { opacity: 1, transform: "translateY(0px)" },
        ], { duration: Math.round(PILL_OPEN_MS * 0.75), easing: "ease-out" })]
    b.enterAnims = [bodyAnim, shellAnim, pipAnim, ...contentAnims]
    b.enterStart = this.clock()
    b.enterDuration = PILL_OPEN_MS
    bodyAnim.onfinish = () => {
      if (this.now === b) {
        b.enterAnims = null
        b.enterStart = null
        b.enterDuration = null
      }
    }
  }

  clearAll() {
    this.clearQueued()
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
    if (this.queued?.menu === menu) { this.clearQueued(); return }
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
        const now = this.clock()
        enterP = Math.max(0.05, Math.min(1, (now - b.enterStart) / b.enterDuration))
      }
      b.enterAnims.forEach(a => a.cancel?.())
      b.enterAnims = null
    }
    b.enterStart = null
    b.enterDuration = null
    b.widthTween = null
    b.swapTween = null
    if (!isPillAnchor(b.anchor)) b.el.style.width = ""
    this.flushExiting(b)
    if (this.now === b) this.now = null
    if (typeof document !== "undefined" && b.el.contains?.(document.activeElement)) document.activeElement?.blur?.()
    b.el.inert = true
    if (!this.now) this.slot(null, 0)
    if (this.calm()) return b.el.remove()
    this.leaving.add(b)
    const interrupted = enterP != null && enterP < 0.98
    let out, leaveDur = 0
    if (b.anchor.at === "over") {
      const cap = Math.ceil(b.el.offsetHeight / 2) || 13
      const hostLeft = b.el.inside ? 0 : Math.round(this.rect(b.anchor)?.left ?? 0)
      const hostW = Math.max(0, innerWidth - hostLeft)
      const fromU = interrupted ? easeSlide(enterP) : 1
      const plan = overLeaveFrames({ vw: hostW, cap, contentRight: this.contentRight(b.menu) - hostLeft, fromU })
      leaveDur = plan.duration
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
    } else if (isPillAnchor(b.anchor)) {
      clearMenuGhosts(b.el)
      const W = b.displayW || b.el.offsetWidth || PILL_HEIGHT
      const H = b.el.offsetHeight || PILL_HEIGHT
      const r = Math.ceil(H / 2)
      const px0 = b.pipX ?? W / 2
      const l0 = Math.max(0, px0 - 5)
      const r0 = Math.max(0, W - px0 - 5)
      const fromP = interrupted ? easeOutPill(enterP) : 1
      const dur = interrupted ? Math.max(80, Math.round(PILL_CLOSE_MS * Math.max(0.3, enterP))) : PILL_CLOSE_MS
      leaveDur = dur
      const opts = { duration: dur, easing: "cubic-bezier(.4, 0, .7, .2)", fill: "forwards" }
      const startClip = fromP < 1
        ? `inset(0px ${px(r0 * (1 - fromP))} ${px((H - 4) * (1 - fromP))} ${px(l0 * (1 - fromP))} round ${r}px)`
        : `inset(0px 0px 0px 0px round ${r}px)`
      const midClip = `inset(0px ${px(r0 * (1 - fromP * 0.65))} ${px((H - 4) * (1 - fromP) + 3 * fromP)} ${px(l0 * (1 - fromP * 0.65))} round ${r}px)`
      out = b.body.animate([
        { clipPath: startClip, offset: 0 },
        { clipPath: midClip, offset: 0.45 },
        { clipPath: `inset(0px ${px(r0)} ${px(H - 4)} ${px(l0)} round ${r}px)`, offset: 1 },
      ], opts)
      b.shell.animate([
        { transform: "translateY(0px)", opacity: 1, offset: 0 },
        { opacity: 1, offset: 0.78 },
        { transform: "translateY(-5px)", opacity: 0, offset: 1 },
      ], opts)
      const items = menuPropertyItems(b.menu)
      if (items.length) {
        staggerFadeItems(items, {
          out: true,
          order: "to-origin",
          origin: (b.lastPillLeft ?? 0) + px0,
          duration: Math.round(dur * 0.45),
          maxSpread: Math.round(dur * 0.25),
          maxStep: 22,
          delayOffset: 0,
          fill: "forwards",
          easing: "ease-in",
        })
      } else {
        b.menu.animate([
          { opacity: 1, offset: 0 },
          { opacity: 0, offset: 0.65 },
          { opacity: 0, offset: 1 },
        ], opts)
      }
      b.pip.animate([
        { transform: "translateX(-50%) translateY(0px) scaleY(1)", opacity: 1, offset: 0 },
        { transform: "translateX(-50%) translateY(0px) scaleY(1)", opacity: 1, offset: 0.55 },
        { transform: "translateX(-50%) translateY(4px) scaleY(.2)", opacity: 0, offset: 1 },
      ], opts)
    } else {
      const curU = interrupted ? easeUnder(enterP) : 1
      const dur = interrupted ? Math.max(90, Math.round(UNDER_MS * Math.max(0.3, enterP))) : UNDER_MS
      leaveDur = dur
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
    b.leaveStart = this.clock()
    b.leaveDuration = leaveDur
    b.out = out
    out.onfinish = () => {
      this.leaving.delete(b)
      b.el.remove()
      if (this.leaving.size === 0 && this.queued) this.flushQueued()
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
  place(now = null) {
    const t = now ?? this.clock()
    for (const b of [this.now, ...this.leaving]) {
      if (!b) continue
      const isNow = b === this.now
      if (isNow) this.put(b.el, b.anchor)
      const r = this.rect(b.anchor, b.target)
      const height = b.el.offsetHeight
      if (isPillAnchor(b.anchor)) {
        if (isNow) this.slot(null, 0)
        if (!r) continue
        this.placePill(b, r, height, isNow, t)
        continue
      }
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

  placePill(b, r, height, isNow, t) {
    if (r.target) b.lastTarget = r.target
    const liveTarget = r.target ?? b.lastTarget
    const frameLeft = r.left ?? 0
    const vw = r.vw ?? globalThis.innerWidth ?? 1000
    const vh = r.vh ?? globalThis.innerHeight ?? 800
    const frameWidth = r.frameWidth ?? Math.max(0, vw - frameLeft)
    const scrolled = r.scrolled ?? 0
    const edge = pillEdge(frameWidth)
    const src = b.contentEl?.isConnected ? b.contentEl : b.menu
    const pad = b.contentEl?.isConnected ? b.contentPad : 0
    const naturalW = measureNaturalWidth(src) + pad
    const settled = pillLayout({ contentWidth: naturalW, targetCenter: liveTarget?.center, targetSpan: liveTarget, scrolled, frameLeft, frameWidth, edge })
    b.settledLayout = settled

    if (isNow) {
      if (b.displayW == null || this.calm()) {
        b.displayW = settled.width
        b.widthTween = null
      } else {
        const childAnim = hasChildWidthAnim(src)
        if (b.widthTween) {
          b.widthTween.to = settled.width
          const u = Math.min(1, Math.max(0, (t - b.widthTween.t0) / b.widthTween.dur))
          b.displayW = b.widthTween.from + (b.widthTween.to - b.widthTween.from) * easeOutPill(u)
          if (u >= 1) {
            b.displayW = settled.width
            b.widthTween = null
          }
        } else if (Math.abs(settled.width - b.displayW) >= 1.5) {
          if (childAnim || r.frozen) {
            b.displayW = settled.width
          } else {
            b.widthTween = { from: b.displayW, to: settled.width, t0: t, dur: PILL_MORPH_MS }
          }
        } else {
          b.displayW = settled.width
        }
      }
    }

    const displayW = b.displayW ?? settled.width
    const liveCenter = liveTarget?.center ?? settled.cx
    let effectiveTargetX = liveCenter
    if (isNow && b.swapTween) {
      const u = Math.min(1, Math.max(0, (t - b.swapTween.t0) / b.swapTween.dur))
      effectiveTargetX = liveCenter + b.swapTween.dx0 * (1 - easeOutPill(u))
      if (u >= 1) b.swapTween = null
    }
    b.effectiveTargetX = effectiveTargetX

    const layout = pillLayout({ contentWidth: displayW, targetCenter: effectiveTargetX, targetSpan: liveTarget, scrolled, frameLeft, frameWidth, edge })
    let pillLeft = layout.left
    let pipX = layout.pipX

    if (isNow && r.frozen) {
      if (b.frozenLeft == null) b.frozenLeft = b.lastPillLeft ?? settled.left
      pillLeft = b.frozenLeft
      const inset = Math.min(PILL_PIP_INSET, displayW / 2)
      pipX = Math.max(inset, Math.min(displayW - inset, liveCenter - pillLeft))
    } else if (isNow && b.frozenLeft != null) {
      if (!this.calm() && Math.abs(b.frozenLeft - layout.left) >= 1.5) {
        b.swapTween = { dx0: b.frozenLeft - layout.left, t0: t, dur: 240 }
        pillLeft = b.frozenLeft
        const inset = Math.min(PILL_PIP_INSET, displayW / 2)
        pipX = Math.max(inset, Math.min(displayW - inset, liveCenter - pillLeft))
      }
      b.frozenLeft = null
    }

    const relLeft = pillLeft - frameLeft
    b.lastPillLeft = pillLeft
    b.pipX = pipX

    const at = bandPlace(b.anchor, { ...r, height })
    const topStr = px(at.top)
    const leftStr = px(relLeft)
    const wStr = px(displayW)
    const pipStr = px(pipX)
    const hostLeftStr = `${Math.round(frameLeft)}px`
    const clip = at.above > 0 || at.below > 0
      ? `inset(${px(at.above > 0 ? r.view.top - at.top : -PILL_PIP_H - 16)} -48px ${px(at.below > 0 ? at.below : -24)} -48px)`
      : ""

    if (b.el.style.top !== topStr) b.el.style.top = topStr
    if (b.el.style.left !== leftStr) b.el.style.left = leftStr
    if (b.el.style.width !== wStr) b.el.style.width = wStr
    if (b.pipXStr !== pipStr) b.el.style.setProperty("--pip-x", b.pipXStr = pipStr)
    if (b.clip !== clip) b.el.style.clipPath = b.clip = clip
    if (b.left !== hostLeftStr) b.el.style.setProperty("--ins-left", b.left = hostLeftStr)
    if (isNow && this.host && this.hostLeft !== hostLeftStr) this.host.style.setProperty("--ins-left", this.hostLeft = hostLeftStr)
    b.pip?.classList?.toggle("tl__pill-pip--hidden", !!layout.pipHidden)

    const sh = pillShadow({
      pillCenterX: pillLeft + displayW / 2,
      pillCenterY: at.top + height / 2,
      viewportWidth: vw,
      viewportHeight: vh,
    })
    const sx = `${sh.dx}px`, sy = `${sh.dy}px`
    if (b.sx !== sx) b.el.style.setProperty("--pill-shadow-x", b.sx = sx)
    if (b.sy !== sy) b.el.style.setProperty("--pill-shadow-y", b.sy = sy)

    if (!isNow) return
    if (b.menu.style.left !== "") b.menu.style.left = ""
  }

  setContentSource(el, { pad = PILL_CATSEL_PAD, dur = PILL_MORPH_MS } = {}) {
    const b = this.now
    if (!b || !isPillAnchor(b.anchor)) return
    const prevW = b.displayW
    b.contentEl = el
    b.contentPad = el ? pad : 0
    const t = this.clock()
    if (dur > 0 && !this.calm() && prevW != null) {
      const r = this.rect(b.anchor, b.target)
      if (r) {
        const frameLeft = r.left ?? 0
        const frameWidth = r.frameWidth ?? Math.max(0, (r.vw ?? globalThis.innerWidth ?? 1000) - frameLeft)
        const src = el?.isConnected ? el : b.menu
        const p = el?.isConnected ? b.contentPad : 0
        const settled = pillLayout({ contentWidth: measureNaturalWidth(src) + p, targetCenter: (r.target ?? b.lastTarget)?.center, targetSpan: r.target ?? b.lastTarget, scrolled: r.scrolled ?? 0, frameLeft, frameWidth })
        if (Math.abs(settled.width - prevW) >= 1) b.widthTween = { from: prevW, to: settled.width, t0: t, dur }
      }
    }
    this.place(t)
  }

  settledMenuLeft() {
    const b = this.now
    if (!b || !isPillAnchor(b.anchor)) return null
    if (b.settledLayout) return b.settledLayout.left
    return b.menu.getBoundingClientRect?.().left ?? null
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
    this.clearQueued()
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
