// AxisReveal — a reusable selection-reveal drawer motion. A clip grows from showing one SELECTED item to the full list
// at ONE shared eased velocity (emerge-above-first, then lift), with zero item inversion, zero pass-through, and zero
// clip-height stall:
//   Phase 1 (u ∈ [0, uSplit]): `selected` and `near` items stay parked on the base pill while `far` items emerge cleanly
//     from `selected`'s far seam at velocity `dFar = full - cs` (masked strictly to that seam via `clip-path: inset(...)`,
//     with the outer item pinned flush to the growing clip edge).
//   Phase 2 (u ∈ [uSplit, 1]): the exact instant the last `far` item clears `selected`, `selected` and `near` latch on
//     and rise at that SAME velocity `dFar`, so the entire list finishes opening as one rigid slab.
// Close (and commit-close via `setSelected()`) runs the exact reverse: the full list drops as one rigid slab until
// `selected` lands on the base pill, then `far` items telescope cleanly behind `selected`'s far seam.
// Works along either axis in any of the four growth directions. No opacity — pure size + transform + clip-path.
//   clip:     the overflow-hidden element, anchored at its BASE edge (opposite `grow`), sized along the main axis.
//   items:    the item elements, in their visual DOM order along the axis, laid out in their EXPANDED slots and anchored
//             at the base edge (so measuring is valid and their rest positions are stable as the clip grows).
//   selected: index of the item shown while collapsed (rides on top via z-index while moving).
//   grow:     "up" | "down" | "left" | "right" — the direction the drawer expands.

export const DRAWER_EASE_OPEN = "cubic-bezier(.22, .61, .36, 1)"
export const DRAWER_EASE_CLOSE = "cubic-bezier(.64, 0, .78, .39)"
// The drawer reveal's own timing (see AxisReveal). One single motion now, not two beats.
export const REVEAL_OPEN_MS = 400
export const REVEAL_CLOSE_MS = 340

export class AxisReveal {
  constructor({ clip, items, selected, grow, collapsedSize = null, openMs = REVEAL_OPEN_MS, closeMs = REVEAL_CLOSE_MS,
                openEase = DRAWER_EASE_OPEN, closeEase = DRAWER_EASE_CLOSE }) {
    Object.assign(this, { clip, items, si: selected, grow, collapsedSize, openMs, closeMs, openEase, closeEase })
    this.vert = grow === "up" || grow === "down"
    this.axis = this.vert ? "Y" : "X"
    this.sizeProp = this.vert ? "height" : "width"
    this.sign = grow === "up" || grow === "left" ? -1 : 1         // CSS translate sign toward the base edge
    this.baseAtEnd = grow === "up" || grow === "left"             // is the base-near subset the higher indices?
    this.measure()
  }
  sizeOf(el) { return this.vert ? el.offsetHeight : el.offsetWidth }
  measure() { this.sizes = this.items.map(el => this.sizeOf(el)); this.full = this.sizes.reduce((a, b) => a + b, 0); this.partition() }
  setSelected(i) { this.si = i; this.partition() }               // same sizes, new base/far split (used at commit)
  _isFar(i) { return this.baseAtEnd ? i < this.si : i > this.si }
  _clipInset(px) {
    if (this.grow === "up") return `inset(0px 0px ${px}px 0px)`
    if (this.grow === "down") return `inset(${px}px 0px 0px 0px)`
    if (this.grow === "left") return `inset(0px ${px}px 0px 0px)`
    return `inset(0px 0px 0px ${px}px)`
  }
  partition() {
    const s = this.sizes, si = this.si
    const near = this.baseAtEnd ? s.slice(si + 1) : s.slice(0, si)  // items between selected and the base edge
    const far = this.baseAtEnd ? s.slice(0, si) : s.slice(si + 1)   // items between selected and the growth edge
    this.nearExt = near.reduce((a, b) => a + b, 0)
    this.farExt = far.reduce((a, b) => a + b, 0)
    this.selSize = s[si] ?? 0
    // collapsed clip size: when the drawer rests as a pill shorter than a row (e.g. 20px pill vs 26px rows),
    // the selected is centred in it and overflows by `pad` on each side (clipped away in the resting pill).
    this.cs = Math.min(this.collapsedSize ?? this.selSize, this.selSize)
    this.pad = Math.max(0, (this.selSize - this.cs) / 2)
    // `dFar = full - cs === (farExt + pad) + (nearExt + pad) === span + dLow` always holds because `selSize - cs === 2 * pad`.
    this.dLow = this.nearExt + this.pad
    this.dFar = this.full - this.cs
    this.span = this.farExt + this.pad
    this.uSplit = this.dFar > 0 ? this.span / this.dFar : 0
    this.travel = this.items.map((_, i) => this._isFar(i) ? this.dFar : this.dLow)
    this.C = this.dFar || 1                                         // shared velocity coeff across both phases
  }
  _farClipMeta(i) {
    const s = this.sizes, si = this.si
    let between = 0
    if (this.baseAtEnd) for (let k = i + 1; k < si; k++) between += s[k]
    else for (let k = si + 1; k < i; k++) between += s[k]
    const sz = s[i] ?? 0
    const D = this.dFar || 1
    const cut0 = Math.min(sz, Math.max(0, this.span - between))
    const uEnter = (this.span - between - sz) / D
    const uFull = (this.span - between) / D
    return { sz, cut0, uEnter, uFull }
  }
  // the clip's main-axis size at eased progress t∈[0,1]: strictly linear from collapsed pill `cs` to `full` (zero stall).
  clipSizeAt(t) { return this.cs + this.dFar * t }
  _xf(px) { return `translate${this.axis}(${px}px)` }
  _raiseSelected() { this.items.forEach(el => { el.style.zIndex = "" }); if (this.items[this.si]) this.items[this.si].style.zIndex = "5" }
  setCollapsed() {
    this._raiseSelected()
    this.items.forEach((el, i) => {
      el.style.transform = this._xf(-this.sign * this.travel[i])
      el.style.clipPath = this._isFar(i) ? this._clipInset(this._farClipMeta(i).cut0) : ""
    })
    this.clip.style[this.sizeProp] = `${this.clipSizeAt(0)}px`
  }
  setExpanded() {
    this.items.forEach(el => { el.style.transform = ""; el.style.zIndex = ""; el.style.clipPath = "" })
    this.clip.style[this.sizeProp] = `${this.full}px`
  }
  clear() {
    this.items.forEach(el => { el.style.transform = ""; el.style.zIndex = ""; el.style.clipPath = "" })
    this.clip.style[this.sizeProp] = ""
  }
  _run(reverse, done) {
    this.cancel()
    const ms = reverse ? this.closeMs : this.openMs, ease = reverse ? this.closeEase : this.openEase
    this._raiseSelected()
    const all = []
    this.items.forEach((el, i) => {
      const from = this._xf(-this.sign * this.travel[i]), to = this._xf(0)
      if (this._isFar(i)) {
        all.push(el.animate(reverse ? [{ transform: to }, { transform: from }] : [{ transform: from }, { transform: to }],
          { duration: ms, easing: ease, fill: "both" }))
        const { sz, cut0, uEnter, uFull } = this._farClipMeta(i)
        const fwd = [{ clipPath: this._clipInset(cut0), offset: 0 }]
        if (uEnter > 1e-4 && uEnter < 1 - 1e-4) fwd.push({ clipPath: this._clipInset(sz), offset: uEnter })
        if (uFull > 1e-4 && uFull < 1 - 1e-4 && uFull > uEnter + 1e-4) fwd.push({ clipPath: this._clipInset(0), offset: uFull })
        fwd.push({ clipPath: this._clipInset(0), offset: 1 })
        const ckf = reverse ? fwd.slice().reverse().map(k => ({ clipPath: k.clipPath, offset: 1 - k.offset })) : fwd
        all.push(el.animate(ckf, { duration: ms, easing: ease, fill: "both" }))
      } else {
        el.style.clipPath = ""
        const kf = this.uSplit > 1e-4 && this.uSplit < 1 - 1e-4
          ? (reverse
            ? [{ transform: to, offset: 0 }, { transform: from, offset: 1 - this.uSplit }, { transform: from, offset: 1 }]
            : [{ transform: from, offset: 0 }, { transform: from, offset: this.uSplit }, { transform: to, offset: 1 }])
          : (reverse ? [{ transform: to }, { transform: from }] : [{ transform: from }, { transform: to }])
        all.push(el.animate(kf, { duration: ms, easing: ease, fill: "both" }))
      }
    })
    const clipAnim = this.clip.animate(
      reverse ? [{ [this.sizeProp]: `${this.full}px` }, { [this.sizeProp]: `${this.cs}px` }]
              : [{ [this.sizeProp]: `${this.cs}px` }, { [this.sizeProp]: `${this.full}px` }],
      { duration: ms, easing: ease, fill: "both" }
    )
    all.push(clipAnim)
    clipAnim.onfinish = () => { all.forEach(a => a.cancel()); this.anims = null; reverse ? this.setCollapsed() : this.setExpanded(); done && done() }
    this.anims = all
    return all
  }
  open(done) { return this._run(false, done) }
  close(done) { return this._run(true, done) }
  cancel() { this.anims?.forEach(a => { a.onfinish = null; a.cancel() }); this.anims = null }
}
