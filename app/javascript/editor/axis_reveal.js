// AxisReveal — a reusable selection-reveal drawer motion. A clip grows from showing one SELECTED item to the full list;
// every item moves at ONE shared (eased) velocity and PARKS when it reaches its slot — the selected item first, then the
// base-near items, then the base-far items last (so the far items never change speed → the motion reads as seamless).
// Close runs it in reverse. Works along either axis in any of the four growth directions. No opacity — pure size +
// transform. Used by the timeline's type-selector drawer (grows up/down) and reusable for the category selector (left/
// right). The caller owns the DOM + cross-axis (e.g. pill width); this owns the main-axis size (clip) + item transforms.
//   clip:     the overflow-hidden element, anchored at its BASE edge (opposite `grow`), sized along the main axis.
//   items:    the item elements, in their visual DOM order along the axis, laid out in their EXPANDED slots and anchored
//             at the base edge (so measuring is valid and their rest positions are stable as the clip grows).
//   selected: index of the item shown while collapsed (rides to its slot; composited on top via z-index).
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
  partition() {
    const s = this.sizes, si = this.si
    const near = this.baseAtEnd ? s.slice(si + 1) : s.slice(0, si)  // items between selected and the base edge
    const far = this.baseAtEnd ? s.slice(0, si) : s.slice(si + 1)   // items between selected and the growth edge
    this.nearExt = near.reduce((a, b) => a + b, 0)
    this.farExt = far.reduce((a, b) => a + b, 0)
    this.selSize = s[si]
    // collapsed clip size: when the drawer rests as a pill shorter than a row (e.g. 20px pill vs 26px rows),
    // the selected is centred in it and overflows by `pad` on each side (clipped away in the resting pill).
    this.cs = Math.min(this.collapsedSize ?? this.selSize, this.selSize)
    this.pad = Math.max(0, (this.selSize - this.cs) / 2)
    // Unified slab travel: every item rides together by the exact same distance so rows never separate or cross over
    // each other, and clip + items share matching 2-keyframe WAAPI easing with zero phase drift.
    this.slabTravel = this.nearExt + this.pad
    this.travel = this.items.map(() => this.slabTravel)
    this.C = Math.max(1, this.slabTravel)
  }
  // the clip's main-axis size at master progress t∈[0,1]: interpolates linearly between collapsed and full size.
  clipSizeAt(t) { return this.cs + (this.full - this.cs) * t }
  _xf(px) { return `translate${this.axis}(${px}px)` }
  _raiseSelected() { this.items.forEach(el => { el.style.zIndex = "" }); this.items[this.si].style.zIndex = "5" }
  setCollapsed() {
    const shift = this._xf(-this.sign * this.slabTravel)
    this.items.forEach(el => { el.style.transform = shift })
    this._raiseSelected()
    this.clip.style[this.sizeProp] = `${this.cs}px`
  }
  setExpanded() {
    this.items.forEach(el => { el.style.transform = this._xf(0); el.style.zIndex = "" })
    this.clip.style[this.sizeProp] = `${this.full}px`
  }
  clear() { this.items.forEach(el => { el.style.transform = ""; el.style.zIndex = "" }); this.clip.style[this.sizeProp] = "" }
  _run(reverse, done) {
    this.cancel()
    const ms = reverse ? this.closeMs : this.openMs, ease = reverse ? this.closeEase : this.openEase
    this._raiseSelected()
    const collapsed = this._xf(-this.sign * this.slabTravel), expanded = this._xf(0)
    const from = reverse ? expanded : collapsed, to = reverse ? collapsed : expanded
    const anims = this.items.map(el => el.animate([{ transform: from }, { transform: to }], { duration: ms, easing: ease, fill: "both" }))
    const cFrom = `${reverse ? this.full : this.cs}px`, cTo = `${reverse ? this.cs : this.full}px`
    const clipAnim = this.clip.animate([{ [this.sizeProp]: cFrom }, { [this.sizeProp]: cTo }], { duration: ms, easing: ease, fill: "both" })
    const all = [...anims, clipAnim]
    clipAnim.onfinish = () => { all.forEach(a => a.cancel()); reverse ? this.setCollapsed() : this.setExpanded(); done && done() }
    this.anims = all
    return all
  }
  open(done) { return this._run(false, done) }
  close(done) { return this._run(true, done) }
  cancel() { this.anims?.forEach(a => { a.onfinish = null; a.cancel() }); this.anims = null }
}
