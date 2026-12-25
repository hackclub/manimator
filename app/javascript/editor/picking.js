import { el } from "editor/el"
import { Pan } from "editor/pan"
import { AxisReveal, DRAWER_EASE_OPEN, DRAWER_EASE_CLOSE, REVEAL_OPEN_MS, REVEAL_CLOSE_MS } from "editor/axis_reveal"
import { SLIDE_MS, SLIDE_EASE, isPillAnchor, PILL_CATSEL_PAD } from "editor/inspector_band"
import { play as sound } from "editor/sounds"
import { BRING_IN, CATALOGUE, entryValues, entryCode, animCatalog as buildAnimCatalog, animMatch as matchAnim } from "editor/timeline_ops"

// Category, type, and animation picking plus portalled inspector AxisReveal drawers (extracted from editor_controller).
// Owns picking, menuDrawer, pan, placement listeners, and a tracked timer Set cleared by dispose().
export class TimelinePicker {
  constructor(ctl, deps) {
    this.ctl = ctl
    this.deps = deps
    this.picking = null
    this.menuDrawer = null
    this.closingDrawers = new Set()
    this.drawerOpenTimer = null
    this.drawerOpenBtn = null
    this.drawerOpenFocus = false
    this.pan = null
    this.pickingOutside = null
    this.pickingCloseFlush = null
    this.placePickingFn = null
    this.typeselCloseRestore = null
    this.typeselCloseTimer = null
    this.stilled = null
    this._timers = new Set()
    this._cleanups = new Set()
  }

  later(fn, ms) {
    const id = setTimeout(() => {
      this._timers.delete(id)
      fn()
    }, ms)
    this._timers.add(id)
    return id
  }

  clearLater(id) {
    if (id != null) {
      clearTimeout(id)
      this._timers.delete(id)
    }
  }

  dispose() {
    for (const id of this._timers) clearTimeout(id)
    this._timers.clear()
    for (const fn of [...this._cleanups]) fn()
    this._cleanups.clear()
    this.flushPickingClose()
    this.dropPicking()
    this.closeMenuDrawer(true)
    this.pan?.stop()
    this.pan = null
    this.stilled = null
  }

  openCategorySelector(at, anchorEl) {
    if (this.picking?.committing) return // a new-row commit is playing — don't tear it down
    const same = this.picking?.anchor === anchorEl
    this.closeCategorySelector(true)
    // one interface at a time, and creating a new row deselects everything else
    this.ctl.closeAddMenu(false)
    this.ctl.closeEditMenu(false)
    this.ctl.closeMakeMenu(false)
    this.ctl.clearPick()
    this.ctl.focusOn(null)
    this.ctl.cursorUnlit = true
    this.ctl.dirty = true
    if (same) return // its + again: just closes

    // The row goes in both columns where the + was. The +s step aside (placePluses, held off while picking, puts them back on close).
    this.ctl.laneNamesTarget.querySelectorAll(":scope > .tl__gap").forEach(g => g.remove())
    const nameRow = el("div", "tl__newrow-name")
    const laneRow = el("div", "tl__lane tl__lane--newrow")
    this.ctl.laneNamesTarget.insertBefore(nameRow, this.ctl.laneNamesTarget.children[at] ?? null)
    this.ctl.lanesTarget.insertBefore(laneRow, this.ctl.lanesTarget.children[at] ?? null)

    // The categories, laid across from the new row's left edge in the object-selector column. Portalled to .app and fixed
    // (startPickingPlacement keeps it glued to the row as the timeline scrolls) so it clears the names/body scroll clips
    // and the code pane's stacking context.
    const catsel = this.buildCatsel()
    this.ctl.bandHost.append(catsel)

    this.picking = { mode: "new", at, anchor: anchorEl, nameRow, laneRow, rowEl: nameRow, catsel, cats: catsel._cats, catselW0: catsel.offsetWidth }
    this.startPickingPlacement()
    const bodyRect = this.ctl.tlBodyTarget.getBoundingClientRect()
    const rowBottom = Math.max(laneRow.getBoundingClientRect().bottom, laneRow.getBoundingClientRect().top + 26)
    if (rowBottom > bodyRect.bottom - 16) {
      this.ctl.tlBodyTarget.scrollTop += Math.ceil(rowBottom - (bodyRect.bottom - 16))
      this.placePicking()
    }
    const cats = catsel._cats
    anchorEl.classList.add("tl__gap--open")
    this.ctl.element.classList.add("app--picking")

    // The row grows in; the categories float in from the left, a touch staggered
    this.deps.growIn(nameRow, laneRow)
    if (!this.deps.still()) cats.forEach((cat, i) => cat.animate(
      [{ opacity: 0, transform: "translateX(-10px)" }, { opacity: 1, transform: "none" }],
      { duration: 260, delay: 60 + i * 45, easing: "cubic-bezier(.2, .7, .3, 1)", fill: "backwards" }))
    sound("soft", s => s.arrive())

    this.armCatselKeys(catsel, cats)
    this.armPickingOutside()
    cats[0]?.focus({ preventScroll: true })
  }

  // Each category's button: a pill behind its text (revealed on hover/focus). Built detached so it can be portalled.
  // Returns the catsel with its buttons on `._cats`. `order` lets the edit flow put an element's own category first.
  buildCatsel(order = this.deps.INSERTABLE, { pill = false } = {}) {
    const catsel = el("div", pill ? "tl__catsel tl__catsel--pill" : "tl__catsel")
    catsel._openedAt = performance.now()
    const cats = order.filter(Boolean).map(([category]) => {
      // A div (role=button), not a <button>, because when its drawer opens its type rows (role=menuitem buttons) become
      // descendants of it — and a <button> may not contain interactive descendants. activateCatKey handles Enter/Space.
      const cat = el("div", "tl__catsel-cat")
      cat.setAttribute("role", "button")
      cat.tabIndex = 0
      cat.dataset.category = category
      cat.setAttribute("aria-label", `${category}: choose a type to add`)
      cat.setAttribute("aria-haspopup", "menu")
      const pill = el("span", "tl__pill")
      pill.append(el("span", "tl__category-label", category))
      cat.append(pill)
      cat.addEventListener("click", e => {
        e.stopPropagation()
        if (e.detail !== 0) {
          const coarse = matchMedia("(pointer: coarse)").matches
          const guardMs = coarse ? 240 : this.ctl.stacked ? 180 : 0
          if (guardMs && performance.now() - catsel._openedAt < guardMs) return
        }
        this.openTypeSelector(category, cat)
      })
      catsel.append(cat)
      return cat
    })
    catsel._cats = cats
    this.armRowScroll(catsel, () => this.picking && !this.picking.committing)
    return catsel
  }

  // Edit flow: show a category pill as the edited element's CURRENT type — its icon + type label, wearing the chosen-type look
  // (CSS .tl__catsel-cat--typed) — instead of the category name. The drawer's collapsed state is the same chip, so collapsing
  // back to it on close/switch is seamless, and the selection stays visible while another category is open.
  markCatPillTyped(catEl, fn, label, { icon = !!fn } = {}) {
    const pill = catEl?.querySelector(".tl__pill")
    if (!pill) return
    for (const n of [...pill.childNodes]) if (!n.classList?.contains("tl__typesel-body")) n.remove()
    if (icon) pill.prepend(this.deps.iconEl(fn), el("span", "tl__category-label", label))
    else pill.prepend(el("span", "tl__category-label", label))
    catEl.classList.add("tl__catsel-cat--typed")
  }

  // The selector and the inspector are laid over the page, so they aren't inside the timeline's scroll container — but they're
  // part of the timeline: a wheel or a drag ON one (the categories or the open drawer, the inspector's pills, which bubble here)
  // scrolls the timeline, which carries them along (placePicking, carryBand). A wheel goes sideways, unless `wheelRows()`: then
  // it's as anywhere on the rows. `rows`: a drag moves the rows up and down too. ready(): it's not on its way out.
  armRowScroll(node, ready, { rows = false, wheelRows = () => false } = {}) {
    node.addEventListener("wheel", e => {
      if (!ready() || e.ctrlKey || e.metaKey) return
      e.stopPropagation() // (in among the rows, theirs would scroll it again: bodyWheel)
      if (wheelRows()) return this.ctl.bodyWheel(e)
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
      if (!d) return
      e.preventDefault()
      this.ctl.scrollTimelineBy(d * (e.deltaMode === 1 ? 16 : 1), 0)
    }, { passive: false })
    node.addEventListener("pointerdown", e => {
      // (a value being scrubbed, or a field typed in, has the press to itself)
      if (e.button !== 0 || e.defaultPrevented || !ready() || e.target.closest("input")) return
      if (e.pointerType === "touch" && this.ctl.tlBodyTarget.contains(node)) return // (the browser's: app.css .tl__body > .tl__inspector)
      const x0 = e.clientX, y0 = e.clientY
      const pan = e.pointerType === "touch" ? this.startPan() : null
      let lastX = x0, lastY = y0, dragging = false
      const move = ev => {
        if (!dragging && Math.abs(ev.clientX - x0) < 5 && !(rows && Math.abs(ev.clientY - y0) >= 5)) return // a small move is still a click
        if (!dragging) { dragging = true; try { node.setPointerCapture(ev.pointerId) } catch {} }
        const dx = lastX - ev.clientX, dy = rows ? lastY - ev.clientY : 0
        lastX = ev.clientX
        lastY = ev.clientY
        if (pan) return pan.by(dx, dy, ev.timeStamp)
        if (dy) this.ctl.userScrolledRows()
        if (dx || dy) this.ctl.scrollTimelineBy(dx, dy)
      }
      const up = ev => {
        if (dragging && ev.type === "pointerup") pan?.release(ev.timeStamp)
        node.removeEventListener("pointermove", move)
        node.removeEventListener("pointerup", up)
        node.removeEventListener("pointercancel", up)
        if (dragging) { // swallow the click the drag would otherwise fire on what's under it
          const swallow = ce => { ce.stopPropagation(); ce.preventDefault(); node.removeEventListener("click", swallow, true) }
          node.addEventListener("click", swallow, true)
          this.later(() => node.removeEventListener("click", swallow, true), 0)
        }
      }
      node.addEventListener("pointermove", move)
      node.addEventListener("pointerup", up)
      node.addEventListener("pointercancel", up)
    })
  }

  // Keyboard on the (portalled) category selector: ← → walk the categories; ↓ opens the focused one and drops into its
  // types; Escape closes the open drawer first, then the whole thing. (A drawer's own keys are handled on it, and stop here.)
  armCatselKeys(catsel, cats) {
    catsel.addEventListener("keydown", e => {
      if (this.picking?.committing && !(this.picking.dismissing && e.key === "Escape")) return // the commit choreography is playing — ignore keys (except a second Escape during dismissal)
      if (e.key === "Escape") {
        e.preventDefault(); e.stopPropagation(); sound("whisper", s => s.press(), { key: "dismiss", gap: 200 })
        return this.picking?.typesel && !this.picking.parked ? this.closeTypeSelector() : this.closeCategorySelector()
      }
      const cat = cats.find(c => c === document.activeElement)
      if ((e.key === "Enter" || e.key === " ") && cat) { // the category is a div (role=button): activate it ourselves
        e.preventDefault(); e.stopPropagation()
        return this.openTypeSelector(cat.dataset.category, cat)
      }
      if (e.key === "ArrowDown" && cat) {
        e.preventDefault(); e.stopPropagation()
        if (!(this.picking?.typesel && this.picking.catEl === cat)) this.openTypeSelector(cat.dataset.category, cat)
        return this.picking?.opts?.[0]?.focus({ preventScroll: true }) // drop onto the first type
      }
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
      if (!step) return
      e.preventDefault(); e.stopPropagation()
      const i = cats.indexOf(document.activeElement)
      cats[Math.min(cats.length - 1, Math.max(0, (i < 0 ? 0 : i) + step))]?.focus({ preventScroll: true })
    })
  }

  // A press anywhere but on the row (the provisional new row), its +, the category selector or its drawer:
  // in edit mode, reverses back to the row's normal inspector (including bare light inspector bar outside the pills);
  // in new-row mode, dismisses in two steps. (Escape still steps: drawer, category selector, and then the inspector.)
  armPickingOutside() {
    this.pickingOutside = ev => {
      const p = this.picking
      if (!p || p.committing) return
      if (ev.target === p.anchor) return
      if (ev.target.closest?.(".tl__fold")) return
      // (the new row: a finger on it scrolls too, but it's no press outside)
      if (p.mode === "new" && (p.rowEl?.contains(ev.target) || p.laneRow?.contains(ev.target))) return ev.pointerType === "touch" && this.ctl.stacked ? this.unlessScrolling(ev, () => {}, true) : undefined
      if (p.catsel?.contains(ev.target)) return // (the drawer's in it)
      if (p.mode === "edit" || p.mode === "edit-anim") {
        let sync = true
        this.unlessScrolling(ev, () => {
          if (this.picking !== p) return
          if (sync) { ev.stopPropagation(); ev.preventDefault() }
          this.swallowNextClick()
          this.dismissPicking()
        }, true)
        sync = false
        return
      }
      this.unlessScrolling(ev, () => { if (this.picking === p) this.dismissPicking() }, true)
    }
    document.addEventListener("pointerdown", this.pickingOutside, true)
  }

  // Swallow the click that follows an outside press that only reversed the type selector back to the row's inspector.
  swallowNextClick() {
    let timer = null
    const done = () => {
      this._cleanups.delete(done)
      this.clearLater(timer)
      window.removeEventListener("click", stop, true)
      window.removeEventListener("pointerup", armEnd, true)
      window.removeEventListener("pointercancel", armEnd, true)
      window.removeEventListener("pointerdown", done, true)
    }
    const stop = e => { e.stopPropagation(); e.preventDefault(); done() }
    const armEnd = () => { this.clearLater(timer); timer = this.later(done, 400) }
    this._cleanups.add(done)
    window.addEventListener("click", stop, true)
    window.addEventListener("pointerup", armEnd, true)
    window.addEventListener("pointercancel", armEnd, true)
    this.later(() => { if (this._cleanups.has(done)) window.addEventListener("pointerdown", done, true) }, 0)
  }

  // A press that puts something away, unless it's how you scroll the timeline: on a scrollbar, or a finger on the rows, which
  // is a press only once it's let go where it landed. pans: the browser isn't scrolling them itself, so this does (the
  // category selector's open: app.css .app--picking).
  unlessScrolling(ev, away, pans = false) {
    if (ev.target.closest?.(".tl__scroll")) return
    if (this.stilled === ev.pointerId && !this.ctl.tlBodyTarget.contains(ev.target)) return // (stopCoast)
    if (ev.pointerType !== "touch" || !this.ctl.tlBodyTarget.contains(ev.target)) return away()
    // (not stacked, a finger on the track scrubs, as the mouse does; on a clip's handle it retimes)
    if (ev.target.closest(this.ctl.stacked ? ".clip__handle" : ".tl__track")) return away()
    const pan = pans && this.ctl.stacked ? this.startPan() : null
    let { clientX: x, clientY: y } = ev, moved = this.stilled === ev.pointerId // (stopCoast)
    const on = e => {
      if (e.pointerId !== ev.pointerId) return
      if (e.type === "pointermove") {
        if (!moved && Math.hypot(e.clientX - ev.clientX, e.clientY - ev.clientY) < this.deps.TAP_PX) return
        moved = true
        pan?.by(x - e.clientX, y - e.clientY, e.timeStamp)
        x = e.clientX
        y = e.clientY
        return
      }
      for (const t of types) window.removeEventListener(t, on, true)
      if (e.type === "pointerup" && moved) pan?.release(e.timeStamp)
      else if (e.type === "pointerup") away() // (cancelled: the browser took it to scroll with)
    }
    const types = ["pointermove", "pointerup", "pointercancel"]
    for (const t of types) window.addEventListener(t, on, true)
  }

  // A press while the timeline's coasting (editor/pan) stops it. On the timeline that's all it does: it's no press on what
  // it landed on (stilled), nor is the click that comes of it, a moment after it's let go.
  stopCoast(ev) {
    this.stilled = null
    if (!this.pan?.coasting) return
    this.pan.stop()
    if (!ev.target.closest?.(".app__timeline, .tl__inspector, .tl__catsel")) return
    this.stilled = ev.pointerId
    const done = () => {
      this._cleanups.delete(done)
      window.removeEventListener("click", click, true)
      window.removeEventListener("pointerdown", done, true)
    }
    const click = e => { e.stopPropagation(); e.preventDefault(); done() }
    this._cleanups.add(done)
    window.addEventListener("click", click, true)
    this.later(() => { if (this._cleanups.has(done)) window.addEventListener("pointerdown", done, true) }, 0) // (the next press's click is its own)
  }

  // A finger about to scroll the timeline by the editor's hand (editor/pan)
  startPan() {
    this.pan?.stop()
    const body = this.ctl.tlBodyTarget
    return this.pan = new Pan((dx, dy) => {
      const { scrollLeft: x, scrollTop: y } = body
      if (dy) this.ctl.userScrolledRows()
      this.ctl.scrollTimelineBy(dx, dy)
      this.ctl.placeBand()
      return [body.scrollLeft - x, body.scrollTop - y]
    }, this.deps.still)
  }

  // Click-out dismissal. Changing a thing's type: reverses back to the row's normal inspector (closing an open drawer
  // first, then collapsing the type selectors and fading properties back in halfway through). A new row: two steps
  // (matching Escape): the drawer open, just that closes, back to the category row; a second click-out closes the whole
  // category selector.
  dismissPicking() {
    const p = this.picking
    if (!p) return
    if (p.dismissing) return this.backToInspector(p, { instant: true })
    if (p.committing) return
    if (p.mode === "add-anim") return this.closeCategorySelector()
    if (p.mode !== "edit" && p.mode !== "edit-anim") return p.typesel && !p.parked ? this.closeTypeSelector() : this.closeCategorySelector()
    if (!p.typesel || p.parked || this.deps.still()) return this.backToInspector(p)
    p.dismissing = true
    this.beginCommit(p)
    const own = p.catEl === p.originCatEl
    const targetRow = own ? (p.current ?? p.headRow) : p.headRow
    const items = [p.headRow, ...(p.opts || [])]
    p.reveal?.setSelected(items.indexOf(targetRow))
    const originEl = p.originEl ?? p.menu.lead?.type
    const targetW = own
      ? (Math.round(originEl?.getBoundingClientRect().width) || this.optPillWidth(targetRow))
      : p.pillW0
    p.drawerEndW = targetW
    this.animatePillWidth(p.catPill, targetW, REVEAL_CLOSE_MS, DRAWER_EASE_CLOSE)
    p.reveal?.close()
    this.later(() => { if (this.picking === p) this.backToInspector(p, { keepDrawer: true }) }, Math.round(REVEAL_CLOSE_MS * this.deps.CASCADE))
  }

  // Keep the portalled category selector (and the open drawer) glued to the row's live position as the timeline scrolls
  // or resizes.
  startPickingPlacement() {
    const p = this.picking
    if (!p) return
    const place = () => this.placePicking()
    this.placePickingFn = place
    place()
    this.ctl.tlBodyTarget.addEventListener("scroll", place, { passive: true })
    window.addEventListener("resize", place)
    const ro = new ResizeObserver(place)
    ro.observe(this.ctl.tlBodyTarget)
    p.placeRO = ro
    // Constrain (don't forbid) the timeline's vertical scroll while the selector is open, so it can't be scrolled out of
    // view: overflowY:hidden stops native/trackpad scroll from bypassing us, and the custom wheel handlers route their dy
    // through clampPickingDy, which limits a scroll to the range that keeps the selector's row within the band. So the user
    // can still scroll vertically, just not past where the selector would leave view. Horizontal scroll works and the
    // selector rides it (placePicking). closeCategorySelector restores overflowY.
    this.ctl.tlBodyTarget.style.overflowY = "hidden"
  }

  // The row the selector hangs off: the provisional new row, or the inspector, changing what a thing is.
  pickingRowRect() {
    const r = this.picking?.rowEl?.getBoundingClientRect()
    return r && r.width ? r : null
  }

  // Keep .tl__band-clip aligned with .tl__frame's left edge even when no InspectorBand is open (e.g. a new-row selector).
  syncBandHostLeft() {
    const left = Math.round(this.ctl.tlFrameTarget.getBoundingClientRect().left)
    const pxLeft = `${left}px`
    if (this.ctl.bandHost && this.ctl.band.hostLeft !== pxLeft) {
      this.ctl.bandHost.style.setProperty("--ins-left", pxLeft)
      this.ctl.band.hostLeft = pxLeft
    }
    return left
  }

  // Position the category selector horizontally and vertically at the object element's row. The open drawer needs no separate
  // placement — it's a child of the category button (its pill is the drawer's header), so it rides with the selector for free.
  // The base-left is from the natural category-row width (catselW0, captured before any pill widened) so opening a drawer
  // doesn't shove the whole row sideways. When that row FITS the screen it is centred; when it's too WIDE it starts at the
  // screen's left edge instead (so the leftmost categories are visible, not split off both sides by centring).
  placePicking() {
    const p = this.picking
    if (!p) return
    const r = this.pickingRowRect()
    if (!r) return
    const hostLeft = this.syncBandHostLeft()
    if (p.catsel.classList.contains("tl__catsel--pill") && this.ctl.band.now && isPillAnchor(this.ctl.band.now.anchor)) {
      const b = this.ctl.band.now
      const pillLeft = b.lastPillLeft ?? ((parseFloat(b.el.style.left) || 0) + hostLeft)
      p.catsel.style.left = `${Math.round(pillLeft + PILL_CATSEL_PAD / 2 - hostLeft)}px`
      p.catsel.style.top = `${Math.round(r.top + (r.height - p.catsel.offsetHeight) / 2)}px`
      if (p.catsel.style.clipPath) p.catsel.style.clipPath = ""
      return
    }
    const fl = this.ctl.tlFrameTarget.getBoundingClientRect()
    const vw = fl.width
    const w0 = p.catselW0 || p.catsel.offsetWidth
    const overflow = w0 > vw - this.deps.PICK_EDGE
    // Fits: centre it. Too wide, with a drawer open: left-align at the margin so the open type-selector clears the screen edge
    // (scroll-to-fit then refines a right-side drawer). Too wide, resting row (no drawer): tuck the leftmost pill's rounded cap
    // just off screen so no rounded end floats on screen — the cap shows only as the row animates in/out. (cap = the pill's
    // corner radius, half its 20px height; opening a category switches base to the margin, so the row nudges over by cap+edge.)
    const cap = Math.round((p.cats?.[0]?.querySelector(".tl__pill")?.offsetHeight || 20) / 2)
    let base = !overflow ? fl.left + Math.round((vw - w0) / 2) : (p.typesel ? fl.left + this.deps.PICK_EDGE : fl.left - cap)
    if (p.kind === "anim" && !overflow && p.centerTarget?.isConnected) {
      if (p.anchorCenterX == null) {
        const tr = p.centerTarget.getBoundingClientRect()
        p.anchorCenterX = tr.left + tr.width / 2 - fl.left
      }
      base = Math.max(fl.left + this.deps.PICK_EDGE, Math.min(fl.right - this.deps.PICK_EDGE - w0, Math.round(fl.left + p.anchorCenterX - w0 / 2)))
    }
    // The selector is portalled into .tl__band-clip (it has to clear the timeline's overflow clips and the code pane's
    // stacking context while staying clipped past the tab column), so it isn't carried by the timeline on its own — we re-glue
    // it here. It and the timeline move as ONE object: it opens at `base`, then rides (a) the timeline's HORIZONTAL scroll and
    // (b) the timeline body's viewport-left, which shifts right when the label column widens on hover. Only the open-time scroll
    // and body-left are frozen (anchors); `base` is recomputed live so a window resize re-aligns it while both offsets keep
    // riding. Keeping a drawer that opens off-screen in view is done by scrolling the timeline (scrollPickingDrawerIntoView),
    // not by shifting the selector off the timeline.
    const bodyLeft = this.ctl.viewLeft
    if (p.anchorScroll == null) p.anchorScroll = this.ctl.tlBodyTarget.scrollLeft
    if (p.anchorBodyLeft == null) p.anchorBodyLeft = bodyLeft
    const left = base - (this.ctl.tlBodyTarget.scrollLeft - p.anchorScroll) + (bodyLeft - p.anchorBodyLeft)
    p.catsel.style.left = `${Math.round(left - hostLeft)}px`
    p.catsel.style.top = `${Math.round(r.top + (r.height - p.catsel.offsetHeight) / 2)}px` // centred in the row
  }

  // Clicking a category opens its type-selector drawer at the category's own spot in the row — which may be off-screen when the
  // row is wider than the viewport. Since the selector and timeline move as one object, we bring the drawer on screen by SCROLLING
  // THE TIMELINE (not by sliding the selector off it): the scroll listener re-runs placePicking each frame, carrying the whole
  // selector along. We scroll the minimum that lands the drawer's EXPANDED form inside [PICK_EDGE, vw - PICK_EDGE]; one-shot on
  // open, so the user can still scroll the drawer back out afterwards. (catEl.offsetLeft is relative to the catsel; pillW
  // is the open width. Scrolling the timeline right — scrollLeft+ — slides the selector, and so the drawer, left.)
  scrollPickingDrawerIntoView() {
    const p = this.picking
    if (!p || !p.typesel || !p.catEl || !p.pillW) return
    const vw = window.innerWidth
    const hostLeft = Math.round(this.ctl.tlFrameTarget.getBoundingClientRect().left)
    const minLeft = hostLeft + this.deps.PICK_EDGE
    // Measure from the SETTLED position (style.left), not getBoundingClientRect — the latter includes the open-time glide
    // transform still in flight, which would make us compute the scroll from the wrong place and under-shoot the alignment.
    const drawerLeft = hostLeft + (parseFloat(p.catsel.style.left) || 0) + p.catEl.offsetLeft
    const drawerRight = drawerLeft + p.pillW
    let ds = 0
    if (p.pillW > vw - minLeft - this.deps.PICK_EDGE) ds = drawerLeft - minLeft       // too wide to fully fit: show its left edge
    else if (drawerRight > vw - this.deps.PICK_EDGE) ds = drawerRight - (vw - this.deps.PICK_EDGE) // off the right: scroll right, drawer slides left
    else if (drawerLeft < minLeft) ds = drawerLeft - minLeft        // off the left: scroll left, drawer slides right
    if (!ds) return
    this.ctl.sizeTrack()
    const bodyEl = this.ctl.tlBodyTarget
    const max = bodyEl.scrollWidth - bodyEl.clientWidth
    const target = Math.max(0, Math.min(max, bodyEl.scrollLeft + ds))
    if (Math.round(target) === Math.round(bodyEl.scrollLeft)) return
    bodyEl.scrollTo({ left: target, behavior: this.deps.still() ? "auto" : "smooth" })
  }

  // The type drawer IS the category button, opened: the clicked pill rises up out of the row and the category's label ends
  // up at the TOP of a drawer, its types listed below it down to the row — one continuous surface that slides up as a rigid
  // slab. The slab (its first row the category label, then the types) lives behind an overflow clip appended INSIDE the pill
  // — so it's a child of the already-placed, portalled category selector and rides with it for free (no separate panel, no
  // separate placement). While open the pill is an invisible, widened spacer: it keeps the categories to its right pushed
  // aside, and the risen slab covers it. Hovering a type lights it blue and, for a new row, ghosts the code that would be
  // written. (The commit — reverse, slide, write — is handled in commitNewType and commitEditType.)
  openTypeSelector(category, catEl, { park = null, defer = false } = {}) {
    const p = this.picking
    if (!p || p.committing) return
    // Edit flow: (re)opening the edited element's OWN category re-parks to its current type, so switching away and back shows
    // the selection again (its pill keeps showing the type too — see markCatPillTyped) instead of the bare category label.
    const isEdit = p.mode === "edit" || p.mode === "edit-anim"
    if (park == null && isEdit && category === p.editCategory) park = p.editBase
    if (p.catEl === catEl && p.typesel) return this.closeTypeSelector() // its pill again: close the drawer
    // Opening a category while another drawer is already open: animate that one shut (it rides its own deferred restore) so
    // the close transition actually plays as the new drawer opens, instead of the old instant teardown. With nothing open,
    // just settle any still-pending deferred close before reusing a pill.
    if (!defer) {
      if (p.drawerTimer) { this.clearLater(p.drawerTimer); p.drawerTimer = null }
      for (const c of p.cats) for (const a of c.getAnimations()) if (a.id === "fan") { a.onfinish = null; a.cancel() }
    }
    if (p.typesel) this.closeTypeSelector(false)
    else this.flushTypeselClose()
    p.category = category
    p.catEl = catEl
    p.cats.forEach(c => c.classList.toggle("tl__catsel-cat--open", c === catEl))
    const catPill = catEl.querySelector(".tl__pill")
    p.catPill = catPill
    catEl.setAttribute("aria-expanded", "true")

    const items = (p.catalog ?? this.deps.INSERTABLE).find(([c]) => c === category)?.[1] ?? []
    const body = el("div", "tl__typesel-body")   // the overflow clip, anchored with its bottom at the row
    const inner = el("div", "tl__typesel-inner") // the rigid slab (label on top, then types) that slides up
    inner.setAttribute("role", "menu")
    inner.setAttribute("aria-label", p.kind === "anim" ? `${category}: pick an animation` : `${category}: pick a type`)
    // The category label is the drawer's top row — a non-selectable presentation header risen to the top.
    const head = el("div", "tl__typesel-opt tl__typesel-head")
    head.setAttribute("role", "presentation")
    head.append(el("span", "tl__typesel-label", category))
    head.addEventListener("click", e => e.stopPropagation())
    head.addEventListener("pointerenter", e => {
      if (!e.pointerType || e.pointerType === "mouse") {
        if (this.picking === p && p.typesel && !p.calm && !p.committing) this.restoreCategories()
      }
    })
    const opts = items.map((item) => {
      const b = el("button", "tl__typesel-opt")
      b.type = "button"
      b.setAttribute("role", "menuitem")
      if (p.kind === "anim") {
        const w = this.animWrite(p, item)
        b.title = w.code ?? w.statement ?? item.label
        b.dataset.base = item.label
        if (category === "Transform It") b.append(this.deps.iconEl(this.ctl.laneFn(item.label)))
        b.append(el("span", "tl__typesel-label", item.label))
      } else {
        const [label, base, code, what] = item
        const fn = code.match(/^\s*([A-Za-z_]\w*)/)?.[1] ?? label
        b.title = what // (what it is, in plain words)
        b.dataset.base = base
        b.append(this.deps.iconEl(fn), el("span", "tl__typesel-label", label))
      }
      b._item = item // so the first-move handler (below) can re-run hover for whatever row the cursor woke over
      b.addEventListener("pointerenter", e => { if (e.pointerType === "mouse") this.hoverType(item, b) })
      b.addEventListener("focus", () => { this.wakeDrawer(); this.hoverType(item, b) }) // keyboard focus is intentional: wake
      b.addEventListener("click", e => { e.stopPropagation(); this.chooseType(item, b) })
      return b
    })
    inner.append(head, ...opts)
    body.append(inner)
    catPill.append(body) // the drawer is part of the pill: the button opened
    p.typesel = body
    p.typeselBody = inner
    p.opts = opts
    p.head = catEl
    p.headRow = head
    // The drawer's resting selection is the category label itself — i.e. no type picked yet — UNLESS the edit flow is parking
    // an element's current type here (park=its base): then that type is the selection, shown in the pill, and the label is not.
    const chosenOpt = park != null ? opts.find(o => o.dataset.base === park) : null
    if (chosenOpt) { chosenOpt.classList.add("tl__typesel-opt--chosen"); p.current = chosenOpt }

    // Calm until the user moves: a type must not light up (or preview) just because the drawer opened under a still cursor.
    // The hover highlight is gated in CSS on --calm, and hoverType bails while calm; the first pointer move AFTER the drawer
    // is fully open (openSettled) clears it and highlights whatever the cursor is now over. Keyboard focus wakes it directly.
    p.calm = true
    p.openSettled = false
    body.classList.add("tl__typesel-body--calm")
    if (this.deps.still()) p.openSettled = true
    else if (!defer) p.calmTimer = this.later(() => { if (this.picking === p) p.openSettled = true }, REVEAL_OPEN_MS)
    body.addEventListener("pointermove", e => {
      if (e.pointerType && e.pointerType !== "mouse") return
      if (!p.openSettled || !p.calm) return
      this.wakeDrawer()
      const opt = e.target.closest?.(".tl__typesel-opt")
      if (opt && opt._item) this.hoverType(opt._item, opt)
    })

    // Pointer off the drawer back onto the timeline: the selection slides back to its resting state (the current type in
    // edit mode, else nothing).
    body.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") this.restoreCategories() })
    // Keyboard inside the type list: ↑/↓ walk the rows (↑ off the top returns to the category handle, which toggles the
    // drawer shut); ←/→ are swallowed (so they don't leak to the shortcut that steps the video frame). Escape bubbles to
    // the category selector's handler; Enter on a type is its native button click.
    body.addEventListener("keydown", e => {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); return }
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
      if (!step) return
      e.preventDefault(); e.stopPropagation()
      const i = opts.indexOf(document.activeElement)
      const next = (i < 0 ? -1 : i) + step
      if (next < 0) return catEl.focus({ preventScroll: true }) // back up onto the category handle
      opts[Math.min(opts.length - 1, next)]?.focus({ preventScroll: true })
    })

    // Widen the pill (the spacer) to the natural width of the widest row so the rows fit, pushing the categories to its
    // right aside; the body is left:0/right:0 so it follows. Measure the rows' natural width with the slab free first.
    const w0 = catPill.offsetWidth
    p.pillW0 = w0
    inner.style.width = "max-content"
    const W = Math.max(w0, p.kind === "anim" ? 148 : 184, Math.ceil(inner.offsetWidth)) // 184 keeps a slim category from looking cramped
    inner.style.width = ""
    p.pillW = W // the expanded width, so playCommitOpen can grow the pill out to it as part of the opening motion
    const H = inner.offsetHeight
    const headH = head.offsetHeight
    p.headH = headH

    // Which way does the drawer pull? It should rise UP so the label ends at the top — and the timeline sits in a fixed
    // bottom band (vertical scroll locked, .app fixed, no window scroll) so there's room above (the drawer floats over the
    // code pane). Only when there's genuinely more room below (a top row in a tall timeline) does it open downward instead,
    // so it can't clip off-screen unreachable. Either way the label is the top row.
    const pr = catPill.getBoundingClientRect()
    const roomUp = pr.top, roomDown = window.innerHeight - pr.bottom
    const down = roomUp < H + 12 && roomDown > roomUp
    p.drawerUp = !down
    body.classList.toggle("tl__typesel-body--down", down)

    // Base-anchor the slab inside the clip (so each row's rest position is stable as the clip grows), then drive the open as
    // ONE AxisReveal motion: the collapsed drawer shows just the SELECTED row — the element's current type in the edit flow,
    // else the category label (head) — and every row rides up at a single speed, parking when it reaches its slot (selected
    // first, then the rows below it, then the rows above it last). No opacity. The pill's WIDTH is the cross-axis beat,
    // animated alongside. (playCommitClose runs the reveal in reverse to the chosen type; playCommitOpen reverses the close.)
    inner.style.position = "absolute"
    inner.style.left = inner.style.right = "0"
    inner.style.top = down ? "0" : ""
    inner.style.bottom = down ? "" : "0"
    const selRow = chosenOpt ?? head
    // collapse to the pill height (20px) so the resting drawer matches the sibling category pills exactly, not the 26px rows
    p.reveal = new AxisReveal({ clip: body, items: [head, ...opts], selected: [head, ...opts].indexOf(selRow), grow: down ? "down" : "up", collapsedSize: catPill.offsetHeight })
    if (this.deps.still()) {
      catPill.style.width = `${W}px`
      p.reveal.setExpanded()
    } else if (defer) {
      // Initial edit open (openTypeChooser only): leave the drawer COLLAPSED to the element's current type AND the pill at its
      // collapsed (selection) width — the slide-in's playCommitOpen then grows the width w0→W alongside the reveal, so the
      // horizontal expansion is part of the opening motion.
      catPill.style.width = `${w0}px`
      p.parked = chosenOpt ?? head
      p.reveal.setCollapsed()
    } else {
      // Any direct open — a new row, or clicking a category (including re-opening the edited element's own, its type chosen):
      // grow the pill to width and reveal the list in one motion.
      catPill.style.width = `${W}px`
      catPill.animate([{ width: `${w0}px` }, { width: `${W}px` }], { duration: Math.round(REVEAL_OPEN_MS * 0.45), easing: DRAWER_EASE_OPEN })
      p.reveal.setCollapsed()
      p.reveal.open()
    }
    const prevLeft = parseFloat(p.catsel.style.left) || 0
    if (p.catsel.classList.contains("tl__catsel--pill")) this.ctl.band.place()
    this.placePicking() // re-glue now the drawer is open — base shifts from the tucked rest position to the margin
    // New-row flow: opening a category moves the row from its tucked-off-screen rest to the margin. Glide that shift over the
    // open so it doesn't jump. (The edit flow slides the whole selector in instead, and keeps the drawer at the margin throughout.)
    if (!this.deps.still() && p.mode !== "edit" && p.mode !== "edit-anim") {
      const jump = (parseFloat(p.catsel.style.left) || 0) - prevLeft
      if (Math.abs(jump) > 0.5) p.catsel.animate([{ transform: `translateX(${-jump}px)` }, { transform: "translateX(0)" }], { duration: REVEAL_OPEN_MS, easing: DRAWER_EASE_OPEN })
    }
    this.scrollPickingDrawerIntoView() // then scroll the timeline so the drawer's expanded form is fully on screen
    sound("soft", s => s.arrive())
  }

  // Clear the drawer's just-opened "calm" state: from here on a type lights up on hover and previews. Called on the first
  // pointer move after the drawer is fully open, and on keyboard focus of a type.
  wakeDrawer() {
    const p = this.picking
    if (!p || !p.calm || p.committing) return
    p.calm = false
    p.typesel?.classList.remove("tl__typesel-body--calm")
    if (p.calmTimer) { this.clearLater(p.calmTimer); p.calmTimer = null }
  }

  hoverType(item, b) {
    const p = this.picking
    if (!p || !p.typesel || p.calm || p.committing) return // calm/committing: no highlight/preview yet
    p.hovered = item
    // (the blue highlight on the hovered/focused type is CSS — :hover / :focus-visible; a chosen type keeps its --chosen look)
    this.previewType()
  }

  // No type active: nothing previewed (the pointer left the drawer for the row). The highlight is CSS, and the chosen or
  // current type keeps its --chosen look.
  restoreCategories() {
    const p = this.picking
    if (!p || p.committing) return
    p.hovered = null
    this.ctl.endPreview()
    this.ctl.editor?.showRange(null)
  }

  // Where the new row's statement goes in the code: after the row above the +, or first in construct() for the top.
  // (The provisional rows aren't in nameEls, so the index still points at the real row above.)
  pickAnchor() {
    const at = this.picking?.at ?? 0
    return at > 0 && this.ctl.nameEls[at - 1] ? { line: this.ctl.nameEls[at - 1].line, where: "after" } : { line: -1, where: "before" }
  }

  // The code a type writes, with any arguments kept from what the thing was ({ color: "BLUE" })
  typeCode(item, kept = {}) {
    return this.deps.withArgs(item[2], Object.entries(kept).map(([name, code]) => `${name}=${code}`))
  }

  // Demonstrate the hovered type in the preview pane (and ghost it in the code). A made-but-unadded object draws
  // nothing, so to actually show it we add it to the scene in the preview — it's only a preview; the commit writes the
  // construction alone.
  previewType() {
    const p = this.picking
    if (!p?.hovered || !this.ctl.editor) return
    if (p.kind === "anim") {
      const w = this.animWrite(p, p.hovered), plan = this.ctl.planAnimation(p.spot, w)
      if (plan) this.ctl.previewChange(plan, p.spot.mode === "join" && w.code ? { section: p.spot.section } : { line: plan.line })
      else this.ctl.endPreview()
      return
    }
    // Edit mode has no insertion point — previewing here would wrongly ADD a new default object at the scene's top rather
    // than show the in-place type change the commit makes. Skip it (a true in-place preview would need a rewrite-preview API).
    if (p.mode === "edit") return
    const anchor = this.pickAnchor()
    const name = this.ctl.uniqueName(p.hovered[1])
    const plan = this.ctl.editor.planStatement(`${name} = ${this.typeCode(p.hovered)}\nself.add(${name})`, anchor.line, anchor.where)
    if (plan) this.ctl.previewChange(plan)
    else this.ctl.endPreview()
  }

  // A type picked: mark it chosen (the darker "this is it" look) and write it to the code. For a new row, insert a fresh
  // statement where the + was and drop into renaming the name; for an existing element, rewrite its constructor in place.
  chooseType(item, b) {
    const p = this.picking
    if (!p || !p.opts || p.committing) return // a commit is already underway: ignore a double-click
    p.headRow?.classList.remove("tl__typesel-opt--chosen") // the selection moves off the category label onto the picked type
    p.opts.forEach(o => o.classList.toggle("tl__typesel-opt--chosen", o === b))
    if (p.mode === "edit") this.commitEditType(item)
    else if (p.mode === "edit-anim") this.commitEditAnim(item)
    else if (p.mode === "add-anim") this.commitAddAnim(item)
    else this.commitNewType(item)
  }

  // New row, with its commit choreography:
  //   1. the drawer collapses, the chosen type riding DOWN to the category-selector row and held there (so it stays
  //      visible once the drawer is fully closed);
  //   2. from midway through that (CASCADE), the category selector goes off to the left the way it came, and what the
  //      inspector has about the new thing comes in after it, on the same light row: written to the code, its name a
  //      field already, for an immediate rename.
  commitNewType(item) {
    const p = this.picking
    if (!p || p.committing) return
    const at = p.at, anchor = this.pickAnchor(), code = this.typeCode(item), base = item[1]
    const chosen = p.opts?.find(o => o.classList.contains("tl__typesel-opt--chosen")) // the clicked type row
    this.ctl.endPreview(false) // the insert itself runs the scene
    const reveal = () => this.revealNewRow(p, { base, code }, at, anchor)
    if (!p.typesel || !chosen || this.deps.still()) { this.closeTypeSelector(true); reveal(); return } // reduced motion / no drawer
    this.beginCommit(p) // lock out further interaction for the commit's duration
    this.playCommitClose(p, chosen, reveal)
  }

  // Shared start-of-commit: freeze interaction (p.committing is checked by every path that could tear the picking down or
  // mutate the drawer). Used by commitNewType, commitEditType and dismissPicking.
  beginCommit(p) {
    p.committing = true
    p.parked = null // so a still-pending edit-open expand() can't reverse-expand the drawer mid-commit
    this.clearLater(p.drawerTimer); p.drawerTimer = null
    document.removeEventListener("pointerdown", this.pickingOutside, true)
  }

  // A drawer row's natural width as a standalone pill (icon + label + padding) — it's normally stretched to the full list
  // width inside the drawer, so measure it free. .tl__typesel-opt and .tl__pill share the same 0 13px padding, so this is
  // the width the pill should take when collapsed to that selection.
  optPillWidth(opt) {
    if (!opt) return null
    const prev = opt.style.width
    opt.style.width = "max-content"
    const w = Math.ceil(opt.getBoundingClientRect().width)
    opt.style.width = prev
    return w
  }

  // Animate the pill's width to a target over the reveal's duration (the cross-axis beat shared by open and close). Clears any
  // in-flight width animation first and pins the end state inline so the pill holds its new width.
  animatePillWidth(catPill, targetW, ms, ease) {
    if (!catPill || targetW == null || this.deps.still()) return
    const curW = catPill.offsetWidth
    catPill.getAnimations().forEach(a => a.cancel())
    catPill.style.width = `${targetW}px`
    if (curW === targetW) return
    catPill.animate([{ width: `${curW}px` }, { width: `${targetW}px` }], { duration: ms, easing: ease, fill: "both" })
  }

  // The shared closing choreography for a commit (new row OR existing element): run the drawer's AxisReveal in REVERSE to the
  // CHOSEN type (collapse to one row, the chosen type riding down to the category-selector row and held there — selected-first,
  // base-near, base-far parking in reverse). Calls done() at that point through it (CASCADE: midway), when the caller
  // sends the whole selector off, the drawer still closing on it as it goes.
  playCommitClose(p, chosen, done, at = this.deps.CASCADE) {
    const items = [p.headRow, ...(p.opts || [])]
    p.reveal?.setSelected(items.indexOf(chosen)) // collapse toward the clicked type, whatever the drawer opened on
    // Contract the pill's WIDTH to fit the chosen selection, alongside the vertical collapse — the cross-axis beat of the
    // close (mirrors the open's width beat), so the drawer shrinks to a snug pill around the picked type, not the full list.
    const w = this.optPillWidth(chosen)
    p.drawerEndW = w
    this.animatePillWidth(p.catPill, w, REVEAL_CLOSE_MS, DRAWER_EASE_CLOSE)
    p.reveal?.close()
    this.later(() => { if (this.picking === p) done() }, Math.round(REVEAL_CLOSE_MS * at))
  }

  // The REVERSE of playCommitClose: expand a drawer that openTypeSelector left parked (collapsed to the element's current type —
  // see the edit branch, which built the AxisReveal with that type as the selection and left it collapsed). Run the reveal
  // forward (the chosen type rides up to its slot, the rest of the list assembling around it). Used by the edit-open choreography.
  playCommitOpen(p) {
    if (!p.reveal || !p.parked) return
    p.reveal.open()
    // Grow the pill's WIDTH (its collapsed selection width → the full list width) alongside the reveal — the cross-axis beat
    // of the open (mirrors the close). The edit flow parks the pill narrow; this widens it as the list assembles.
    this.animatePillWidth(p.catPill, p.pillW, REVEAL_OPEN_MS, DRAWER_EASE_OPEN)
    p.parked = null
  }

  // The new-row commit's second half: write the code and build the real row where the provisional one was, the inspector
  // on it (same place, same light), then the category selector off and its contents in.
  revealNewRow(p, { base, code }, at, anchor) {
    if (this.picking !== p) return
    this.endPicking(p)
    p.nameRow.remove(); p.laneRow.remove() // (synchronous with the real row's going in: no paint between)
    if (!this.ctl.insertThing({ base, code }, at, anchor)) { p.catsel.remove(); this.ctl.placePluses(); return } // insert failed: still bring the +s back around the real rows
    this.trade(p, this.ctl.makeMenu, false, { fresh: true })
  }

  // The category selector and what the inspector has, trading places: one train, going left as the selector leaves and
  // right as it comes, so the one always pushes the other. As the selector comes in, the inspector's values fade out in a
  // right-to-left stagger (and fade back in left-to-right on return), then hide so sideways scroll never reveals them.
  trade(p, menu, inward = false, { fresh = false } = {}) {
    const { catsel } = p, dist = Math.max(innerWidth, Math.ceil(catsel.offsetWidth + Math.max(0, parseFloat(catsel.style.left) || 0) + 16))
    if (this.deps.still()) {
      this.clearMenuFade(menu)
      if (!inward) catsel.remove()
      return
    }
    if (inward) {
      this.ride(catsel, 0, -dist)
      this.fadeMenu(menu, true)
      this.ride(menu, dist).onfinish = () => { if (this.picking?.menu === menu) menu.style.visibility = "hidden" }
      return
    }
    this.pickingCloseFlush = () => { this.pickingCloseFlush = null; catsel.remove() }
    const flush = this.pickingCloseFlush
    this.ride(catsel, -dist).onfinish = () => { if (this.pickingCloseFlush === flush) flush(); else catsel.remove() }
    this.ride(menu, 0, dist)
    this.fadeMenu(menu, false, { fromZero: fresh })
  }

  // Every visible pill/item in an inspector menu, in left-to-right DOM order
  menuFadeItems(menu) {
    return [...menu.querySelectorAll(
      ".tl__ins-type, .tl__ins-name, .tl__name-input, .tl__menu-chip, .tl__chain-sep, .tl__chain-add, .tl__drawer-btn, .tl__arg, .tl__menu-item, .tl__menu-head, .tl__menu-words, .tl__menu-delete, .tl__menu-ungroup, .tl__menu-confirm, .segswitch"
    )].filter(n => !n.hidden && !n.closest("[hidden]") && n.getClientRects().length)
  }

  // Staggered opacity transition for inspector values when trading with or expanding into the category selector:
  // out=true fades right-to-left (far right first, ending on the far left); out=false mirrors it left-to-right.
  // skipType leaves .tl__ins-type out of the fade (the in-place expansion hides and replaces it with the category pill).
  fadeMenu(menu, out, { fromZero = false, skipType = false, skip = null, duration = 180, maxSpan = 45, delayOffset = 0 } = {}) {
    const items = this.menuFadeItems(menu).filter(n => skip ? n !== skip : (!skipType || !n.classList.contains("tl__ins-type")))
    if (!items.length) return 0
    const mRect = menu.getBoundingClientRect()
    const base = (parseFloat(menu.style.left) || 0) - (this.ctl.band.el?.inside ? this.ctl.tlBodyTarget.scrollLeft : 0)
    const resting = items.map(el => {
      const r = el.getBoundingClientRect()
      const left = r.left - mRect.left + base
      return { el, left, right: left + r.width }
    })
    // Compute stagger rank over items actually in the viewport so off-screen pills to the right don't delay visible ones
    const inView = resting.filter(x => x.left < innerWidth && x.right > 0)
    const ordered = (inView.length ? inView : resting)
    const span = ordered.length > 1 ? Math.min(maxSpan, Math.floor(200 / (ordered.length - 1))) : 0
    let maxDelay = 0
    resting.forEach(({ el, left, right }) => {
      const prev = el.getAnimations().filter(a => a.id === "trade-fade")
      const cur = fromZero ? 0 : prev.length ? parseFloat(getComputedStyle(el).opacity) : (out ? 1 : 0)
      prev.forEach(a => { a.onfinish = null; a.cancel() })
      const idx = ordered.findIndex(x => x.el === el)
      let delay
      if (out) {
        // Right-to-left: off-screen right starts at 0, rightmost visible starts at 0, leftmost ends last
        delay = idx >= 0 ? (ordered.length - 1 - idx) * span : left >= innerWidth ? 0 : Math.max(0, ordered.length - 1) * span
      } else {
        // Left-to-right mirror on return
        delay = idx >= 0 ? idx * span : right <= 0 ? 0 : Math.max(0, ordered.length - 1) * span
      }
      delay += delayOffset
      maxDelay = Math.max(maxDelay, delay)
      const a = el.animate([{ opacity: cur }, { opacity: out ? 0 : 1 }], { id: "trade-fade", duration, delay, easing: "ease", fill: "both" })
      if (!out) a.onfinish = () => a.cancel()
    })
    return duration + maxDelay
  }

  // In-place type expansion: sibling category pills slide out from underneath the clicked type pill (left and right)
  // while the other inspector properties fade out right-to-left; halfway through (CASCADE), the category's drawer
  // starts opening upward in usual INSERTABLE order.
  expandChooser(p, menu, origin) {
    const trigger = p.originEl ?? menu.lead?.type
    if (trigger) trigger.style.visibility = "hidden"
    for (const c of p.cats) for (const a of c.getAnimations()) if (a.id === "fan") { a.onfinish = null; a.cancel() }
    const startW = Math.round(origin.width)
    p.catPill.style.width = `${startW}px`
    // Measure at startW so right-side siblings compensate accurately as catPill widens linearly alongside their translateX
    const catRect = p.originCatEl.getBoundingClientRect()
    const siblingRects = new Map(p.cats.filter(c => c !== p.originCatEl).map(c => [c, c.getBoundingClientRect()]))
    const originCenter = origin.left + origin.width / 2

    const selfAnim = p.originCatEl.animate(
      [{ transform: `translateX(${origin.left - catRect.left}px)` }, { transform: "translateX(0)" }],
      { id: "fan", duration: REVEAL_OPEN_MS, easing: DRAWER_EASE_OPEN, fill: "both" }
    )
    selfAnim.onfinish = () => selfAnim.cancel()

    const sibDelay = 55
    for (const [c, cRect] of siblingRects) {
      const startDx = originCenter - (cRect.left + cRect.width / 2)
      const a = c.animate([
        { transform: `translateX(${startDx}px) scale(.86)`, opacity: 0 },
        { opacity: 0.15, offset: 0.30 },
        { opacity: 1, offset: 0.54 },
        { transform: "translateX(0) scale(1)", opacity: 1 },
      ], { id: "fan", duration: REVEAL_OPEN_MS - sibDelay, delay: sibDelay, easing: DRAWER_EASE_OPEN, fill: "both" })
      a.onfinish = () => a.cancel()
    }

    p.drawerTimer = this.later(() => {
      p.drawerTimer = null
      if (this.picking !== p || p.committing || !p.reveal || !p.parked) return
      p.reveal.open()
      this.animatePillWidth(p.catPill, p.pillW, REVEAL_OPEN_MS, DRAWER_EASE_OPEN)
      p.parked = null
      this.clearLater(p.calmTimer)
      p.calmTimer = this.later(() => { if (this.picking === p) p.openSettled = true }, REVEAL_OPEN_MS)
    }, Math.round(REVEAL_OPEN_MS * this.deps.CASCADE))

    const fadeEnd = this.fadeMenu(menu, true, { skip: trigger, duration: 75, maxSpan: 8 })
    this.later(() => { if (this.picking === p) menu.style.visibility = "hidden" }, Math.max(fadeEnd, REVEAL_OPEN_MS))
  }

  // Reverse of expandChooser: the active category pill shrinks back onto menu.lead.type while the sibling pills slide
  // back underneath it and fade out, and the other inspector properties fade back in left-to-right at the same time.
  // When drawer is passed, its in-flight close animation finishes alongside this collapse without clipping.
  collapseChooser(p, menu, { fresh = false, activeCat = null, liveRects = null, drawer = null, onDone = null } = {}) {
    const startOpacity = new Map(p.cats.map(c => {
      const v = parseFloat(getComputedStyle(c).opacity)
      return [c, Number.isFinite(v) ? v : 1]
    }))
    for (const c of p.cats) for (const a of c.getAnimations()) if (a.id === "fan") { a.onfinish = null; a.cancel() }
    const trigger = p.kind === "anim" ? menu?.querySelector(".tl__menu-chip") : menu.lead?.type
    const target = trigger?.getBoundingClientRect()
    if (!target || !activeCat) {
      drawer?.reveal?.cancel()
      this.fadeMenu(menu, false, { fromZero: fresh, skipType: false })
      if (trigger) trigger.style.visibility = ""
      p.catsel.remove()
      onDone?.()
      return
    }
    activeCat.style.zIndex = "3"
    trigger.style.visibility = "hidden"
    let done = false
    const flush = () => {
      if (done) return
      done = true
      const current = this.pickingCloseFlush === flush
      if (current) this.pickingCloseFlush = null
      drawer?.reveal?.cancel()
      if (trigger) trigger.style.visibility = ""
      p.catsel.remove()
      if (current) onDone?.()
    }
    this.pickingCloseFlush = flush

    const startRest = new Map(p.cats.map(c => [c, c.getBoundingClientRect()]))
    const drawerIdx = drawer ? p.cats.indexOf(drawer.cat) : -1
    const deltaW = drawerIdx >= 0 ? drawer.endW - drawer.pill.getBoundingClientRect().width : 0
    const endOf = (c, i) => {
      const r = startRest.get(c)
      const endLeft = i > drawerIdx && drawerIdx >= 0 ? r.left + deltaW : r.left
      const endWidth = i === drawerIdx ? drawer.endW : r.width
      return { r, endLeft, endCenter: endLeft + endWidth / 2 }
    }

    const activeIdx = p.cats.indexOf(activeCat)
    const { r: restRect, endLeft: activeEndLeft } = endOf(activeCat, activeIdx)
    const liveRect = liveRects?.get(activeCat) ?? restRect
    const startDx = liveRect.left - restRect.left
    let targetLeft = target.left
    let targetCenter = target.left + target.width / 2
    if (p.kind === "anim" && this.ctl.band.now && isPillAnchor(this.ctl.band.now.anchor)) {
      const settledLeft = this.ctl.band.settledMenuLeft()
      const menuRect = menu.getBoundingClientRect()
      if (settledLeft != null && menuRect.width > 0) {
        targetLeft = settledLeft + (target.left - menuRect.left)
        targetCenter = targetLeft + target.width / 2
      }
    }
    const endDx = targetLeft - activeEndLeft

    const selfAnim = activeCat.animate(
      [{ transform: `translateX(${startDx}px)` }, { transform: `translateX(${endDx}px)` }],
      { id: "fan", duration: REVEAL_CLOSE_MS, easing: DRAWER_EASE_CLOSE, fill: "both" }
    )
    selfAnim.onfinish = flush

    const pill = activeCat.querySelector(".tl__pill")
    if (pill && !(drawer && activeCat === drawer.cat)) {
      const startW = Math.round(liveRect.width), endW = Math.round(target.width)
      pill.style.transition = "none" // (snap straight from open-drawer transparent spacer to solid pill)
      pill.style.overflow = "hidden"
      if (startW !== endW) {
        pill.animate([{ width: `${startW}px` }, { width: `${endW}px` }], { duration: REVEAL_CLOSE_MS, easing: DRAWER_EASE_CLOSE, fill: "both" })
      }
      pill.animate([{ padding: "0 13px" }, { padding: p.kind === "anim" ? "0 11px" : "0 11px 0 8px" }], { duration: REVEAL_CLOSE_MS, easing: DRAWER_EASE_CLOSE, fill: "both" })
    }

    p.cats.forEach((c, i) => {
      if (c === activeCat) return
      const { r: cRest, endCenter: cEndCenter } = endOf(c, i)
      const cLive = liveRects?.get(c) ?? cRest
      const cStartDx = (cLive.left + cLive.width / 2) - (cRest.left + cRest.width / 2)
      const cEndDx = targetCenter - cEndCenter
      const curOp = startOpacity.get(c) ?? 1
      c.animate([
        { transform: `translateX(${cStartDx}px) scale(1)`, opacity: curOp },
        { opacity: curOp, offset: 0.18 },
        { opacity: 0, offset: 0.56 },
        { transform: `translateX(${cEndDx}px) scale(.86)`, opacity: 0 },
      ], { id: "fan", duration: REVEAL_CLOSE_MS, easing: DRAWER_EASE_CLOSE, fill: "both" })
    })

    menu.style.visibility = ""
    this.fadeMenu(menu, false, { fromZero: fresh, skip: trigger, delayOffset: 210, duration: 150, maxSpan: 22 })
  }

  clearMenuFade(menu) {
    if (!menu) return
    for (const a of menu.getAnimations({ subtree: true })) if (a.id === "trade-fade") { a.onfinish = null; a.cancel() }
  }

  // Slides something sideways to x, from where it is (turned back midway) or from an x given
  ride(node, x, from = null) {
    const was = node.getAnimations().filter(a => a.id === "ride")
    const at = was.length ? getComputedStyle(node).transform : `translateX(${from ?? 0}px)`
    was.forEach(a => { a.onfinish = null; a.cancel() })
    const a = node.animate([{ transform: at }, { transform: `translateX(${x}px)` }], { id: "ride", duration: SLIDE_MS, easing: SLIDE_EASE, fill: "both" })
    if (!x) a.onfinish = () => a.cancel() // (there: nothing left holding it)
    return a
  }

  // The category selector done with, whatever took it away: nothing listening, nothing held, nothing previewed. (Its
  // elements are the caller's to send off.)
  endPicking(p) {
    this.pan?.stop()
    this.flushTypeselClose() // settle any deferred restore now, so it can't steal focus from what opens next
    this.clearLater(p.calmTimer)
    this.clearLater(p.drawerTimer); p.drawerTimer = null
    document.removeEventListener("pointerdown", this.pickingOutside, true)
    this.stopPickingPlacement(p)
    this.ctl.tlBodyTarget.style.overflowY = "" // unlock the vertical scroll the selector held
    this.ctl.element.classList.remove("app--picking")
    p.anchor?.classList.remove("tl__gap--open")
    this.picking = null
    this.ctl.editor?.showPreview(null)
    this.ctl.editor?.showRange(null)
  }

  // Drop the placement listeners (scroll / resize / ResizeObserver) that keep the portalled selector glued to its row.
  stopPickingPlacement(p = this.picking) {
    if (this.placePickingFn) {
      this.ctl.tlBodyTarget.removeEventListener("scroll", this.placePickingFn)
      window.removeEventListener("resize", this.placePickingFn)
      this.placePickingFn = null
    }
    if (p?.placeRO) { p.placeRO.disconnect(); p.placeRO = null }
  }

  // Editing an element: rewrite just its constructor call — keeping the variable name and any chained .move_to(...) etc. —
  // to the chosen type, in one undoable edit. Re-picking the element's current type is a no-op (its args are left intact);
  // switching type carries over the styling args the new type also understands (color, fill) so they aren't silently lost
  // (type-specific args like a Circle's radius are dropped, since the new type may not accept them).
  commitEditType(item) {
    const p = this.picking
    if (!p || p.committing) return
    const keep = this.deps.INSERT_ARGS[p.category] ?? [] // (read now: closing the drawer forgets its category)
    const edit = () => {
      const { lead } = p.menu, made = this.ctl.editor?.madeAt(lead.line, lead.name), kept = {}
      if (!made?.base || made.fn === item[2].match(/^\s*([A-Za-z_]\w*)/)?.[1]) return false
      for (const a of made.args.items) if (a.name && keep.includes(a.name)) kept[a.name] = a.text
      this.ctl.editor.change({ from: made.base.from, to: made.base.to, insert: this.typeCode(item, kept) }, { isolate: true })
      this.ctl.timelineDirty = true
      return true
    }
    const chosen = p.opts?.find(o => o.classList.contains("tl__typesel-opt--chosen"))
    if (!p.typesel || !chosen || this.deps.still()) return this.backToInspector(p, { edit })
    this.beginCommit(p)
    this.playCommitClose(p, chosen, () => this.backToInspector(p, { edit, keepDrawer: true }))
  }

  // From the category selector back to what the inspector had, collapsing the active category pill back onto the type
  // button while siblings slide underneath it and the rest of the inspector fades back in. edit: the change of type, if
  // there was one: then it's what the new type has. instant: something else is opening. keepDrawer: the drawer's close
  // animation is already in flight and finishes alongside collapseChooser.
  backToInspector(p, { edit = null, instant = false, keepDrawer = false } = {}) {
    if (this.picking !== p) return
    const triggerOf = m => p.kind === "anim" ? m?.querySelector(".tl__menu-chip") : m?.lead?.type
    const liveRects = new Map(p.cats.map(c => [c, c.getBoundingClientRect()]))
    const drawer = keepDrawer && !instant && !this.deps.still() && p.typesel
      ? { cat: p.catEl, pill: p.catPill, reveal: p.reveal, endW: p.drawerEndW ?? p.pillW0 }
      : null
    p.committing = false // (this teardown owns closing the drawer now)
    if (!drawer) this.closeTypeSelector(true)
    else {
      this.clearLater(p.calmTimer); p.calmTimer = null
      this.clearLater(p.drawerTimer); p.drawerTimer = null
      this.restoreCategories()
    }
    const keys = p.catsel.contains(document.activeElement) || document.activeElement === document.body
    this.endPicking(p)
    let { menu } = p, replaced = false
    menu.inert = false
    menu.style.visibility = ""
    if (triggerOf(menu)) triggerOf(menu).style.visibility = ""
    const reopen = edit && (p.mode === "edit-anim"
      ? () => this.ctl.openEditMenu(p.clip, { again: true, enter: "none", forceIndex: p.spot.replace.index })
      : menu.retyped?.())
    const didEdit = !!edit?.()
    const activeCat = didEdit && (drawer?.cat ?? p.catEl) ? (drawer?.cat ?? p.catEl) : p.originCatEl
    if (didEdit) {
      sound("soft", s => s.arrive())
      const fresh = reopen?.()
      if (fresh) { menu = fresh; replaced = true }
      else if (p.mode === "edit") this.ctl.refreshLead(menu)
    }
    if (p.mode === "edit-anim" && this.ctl.band.now && isPillAnchor(this.ctl.band.now.anchor)) {
      this.ctl.band.setContentSource(null, { dur: instant || this.deps.still() ? 0 : REVEAL_CLOSE_MS })
    }
    this.ctl.placePluses()
    if (!this.ctl.band.holds(menu)) {
      drawer?.reveal?.cancel()
      if (triggerOf(p.menu)) triggerOf(p.menu).style.visibility = ""
      return p.catsel.remove() // (nothing of it left to open on again: closed)
    }
    if (p.mode === "edit") this.ctl.band.rewind() // (the timeline may have been scrolled along to the drawer: back to the type and name)
    if (instant || this.deps.still()) {
      drawer?.reveal?.cancel()
      p.catsel.remove()
      menu.getAnimations().forEach(a => a.cancel())
      this.clearMenuFade(menu)
      if (triggerOf(p.menu)) triggerOf(p.menu).style.visibility = ""
      if (triggerOf(menu)) triggerOf(menu).style.visibility = ""
      if (keys) triggerOf(menu)?.focus({ preventScroll: true })
      return
    }
    menu.restore() // (what it was previewing, put away as the category selector came in: back)
    if (activeCat && !(drawer && activeCat === drawer.cat)) {
      if (p.kind === "anim" && didEdit) {
        if (activeCat.dataset.category === "Transform It") {
          const t = triggerOf(menu)?.dataset.transformTarget
          if (t) this.markCatPillTyped(activeCat, this.ctl.laneFn(t), t, { icon: true })
        } else {
          this.markCatPillTyped(activeCat, null, triggerOf(menu)?.querySelector(".tl__menu-chip-label")?.textContent ?? "")
        }
      } else if (menu.lead?.fn && (didEdit || activeCat !== p.originCatEl)) {
        const info = this.deps.typeInfo(menu.lead.fn)
        if (info && didEdit) this.markCatPillTyped(activeCat, menu.lead.fn, info.label)
      }
    }
    this.collapseChooser(p, menu, {
      fresh: replaced,
      activeCat,
      liveRects,
      drawer,
      onDone: keys ? () => triggerOf(menu)?.focus({ preventScroll: true }) : null,
    })
  }

  // Run (and clear) a deferred close's pending restore right now, if one is in flight. Called before reusing the pill
  // (openTypeSelector) or tearing the whole selector down, so a stale 180ms timer can't later collapse a reopened drawer.
  flushTypeselClose() {
    if (this.typeselCloseTimer == null) return
    this.clearLater(this.typeselCloseTimer)
    this.typeselCloseTimer = null
    const r = this.typeselCloseRestore; this.typeselCloseRestore = null
    r?.()
  }

  closeTypeSelector(instant = false) {
    const p = this.picking
    if (!p || !p.typesel || p.committing) return // a commit owns the drawer's teardown; don't interrupt it
    // Settle any EARLIER deferred close before this one runs. The deferred restore lives in single slots
    // (typeselCloseTimer/typeselCloseRestore); without this, closing a second drawer (e.g. switching categories, then
    // committing or switching again) would overwrite the slots and orphan the first timer, which later fires on a
    // since-reopened pill — cancelling its open animation and clearing its width, collapsing a visibly-open drawer.
    this.flushTypeselClose()
    const body = p.typesel, catPill = p.catPill, catEl = p.head, w0 = p.pillW0, reveal = p.reveal, parked = !!p.parked
    const hadFocus = body.contains(document.activeElement) // the focused type row is about to be removed
    this.restoreCategories()
    p.cats.forEach(c => c.classList.remove("tl__catsel-cat--open"))
    catEl?.removeAttribute("aria-expanded")
    if (p.calmTimer) { this.clearLater(p.calmTimer); p.calmTimer = null } // the "wait for the open to settle" timer, if still pending
    if (p.drawerTimer) { this.clearLater(p.drawerTimer); p.drawerTimer = null }
    p.calm = p.openSettled = false
    p.typesel = p.typeselBody = p.opts = p.head = p.headRow = p.catEl = p.category = p.hovered = p.catPill = p.pillW0 = p.pillW = p.current = p.drawerUp = p.headH = p.parked = p.fullH = p.reveal = null
    if (!instant && !this.deps.still() && p.catsel?.isConnected) {
      const prevLeft = parseFloat(p.catsel.style.left) || 0
      this.placePicking()
      const jump = (parseFloat(p.catsel.style.left) || 0) - prevLeft
      if (Math.abs(jump) > 0.5) p.catsel.animate([{ transform: `translateX(${-jump}px)` }, { transform: "translateX(0)" }], { duration: REVEAL_CLOSE_MS, easing: DRAWER_EASE_CLOSE })
    }
    // (the placement listeners belong to the whole picking session — startPickingPlacement — not the drawer; they stay)
    const restore = () => {
      body.remove()
      if (catPill) { catPill.getAnimations().forEach(a => a.cancel()); catPill.style.width = "" }
      // The drawer closed but the category selector remains (two-step close / Escape): return focus to the header so the
      // next arrow/escape keeps working, instead of letting it fall to document.body (where arrows step the video frame).
      if (hadFocus && catEl?.isConnected) catEl.focus({ preventScroll: true })
    }
    if (instant || this.deps.still()) { reveal?.cancel(); return restore() }
    // Run the drawer's AxisReveal in reverse — collapse back to the current selection (the element's current type in the edit
    // flow, else the category label) — and narrow the pill back to its resting width alongside. The reveal holds the collapsed
    // state on finish; the deferred restore then removes the body and clears the pill width.
    if (parked) reveal?.cancel()
    else reveal?.close()
    if (catPill) {
      const curW = catPill.offsetWidth
      catPill.getAnimations().forEach(a => a.cancel())
      catPill.animate([{ width: `${curW}px` }, { width: `${w0}px` }], { duration: REVEAL_CLOSE_MS, easing: DRAWER_EASE_CLOSE, fill: "both" })
    }
    this.typeselCloseRestore = restore
    this.typeselCloseTimer = this.later(() => { this.typeselCloseTimer = null; this.typeselCloseRestore = null; restore() }, REVEAL_CLOSE_MS)
  }

  closeCategorySelector(instant = false) {
    this.flushPickingClose() // finish any still-animating PREVIOUS close NOW, so it can't linger behind this open/close
    const p = this.picking
    if (!p) return
    if (p.mode === "edit" || p.mode === "edit-anim") return this.backToInspector(p, { instant })
    this.flushTypeselClose() // settle any deferred drawer close first, so its timer can't fire on the removed catsel
    // The open drawer, if any, plays its reverse-reveal collapse as part of the closing motion (not an instant drop); it's
    // torn out when the catsel is removed below. (Instant/reduced-motion still drops it at once.)
    const animated = !instant && !this.deps.still() && !!p.typesel && !!p.reveal
    this.closeTypeSelector(!animated)
    const settle = this.typeselCloseRestore // (endPicking would settle it at once: the drawer goes with the selector instead)
    if (animated) { this.clearLater(this.typeselCloseTimer); this.typeselCloseTimer = this.typeselCloseRestore = null }
    this.endPicking(p)

    let pillAddClosed = false
    if (p.mode === "add-anim" && !p.committed && this.ctl.addMenu === p.menu && this.ctl.band.now && isPillAnchor(this.ctl.band.now.anchor)) {
      pillAddClosed = true
      p.catsel.style.pointerEvents = "none"
      this.ctl.clearPick()
    }
    // The removal is held in a single flushable slot so a rapid re-open (openCategorySelector/openTypeChooser, which call
    // flushPickingClose) tears the row down synchronously BEFORE it measures its own — else the next selector is placed
    // against a still-collapsing provisional row and sits a row off for the session.
    let timer = null
    const finish = () => {
      if (this.pickingCloseFlush !== finish) return // already run or superseded
      this.pickingCloseFlush = null
      this.clearLater(timer)
      settle?.()
      p.catsel.remove()
      if (p.mode === "new") {
        p.nameRow.remove(); p.laneRow.remove() // the provisional row
        this.ctl.placePluses() // the +s come back around the real rows
      } else if (!pillAddClosed && !p.committed && this.ctl.addMenu === p.menu) {
        this.ctl.clearPick()
      }
    }
    this.pickingCloseFlush = finish
    if (instant || this.deps.still()) return finish()

    // The closing animation: the category pills fade out as a staggered group, the provisional row collapsing in step
    const CAT_FADE_MS = pillAddClosed ? 120 : 150, CAT_STAGGER = pillAddClosed ? 20 : 45
    const fadeEnd = CAT_FADE_MS + Math.max(0, p.cats.length - 1) * CAT_STAGGER
    p.cats.forEach((c, i) => c.animate([{ opacity: 1 }, { opacity: 0 }], { duration: CAT_FADE_MS, delay: i * CAT_STAGGER, easing: "ease", fill: "forwards" }))
    if (p.mode === "new") {
      this.deps.smoothHeight(p.nameRow, null, { hold: true })
      this.deps.smoothHeight(p.laneRow, null, { hold: true })
    }
    timer = this.later(finish, Math.max(fadeEnd, animated ? REVEAL_CLOSE_MS : 0)) // (not before the drawer's shut)
  }

  // Run a pending animated category-selector close teardown immediately (before a new open measures layout, so a
  // still-collapsing provisional row can't skew the next selector's placement).
  flushPickingClose() {
    this.pickingCloseFlush?.()
  }

  // The category selector gone at once, even midway through a commit: what it was for is closing, or something else opens
  dropPicking() {
    if (this.picking) this.picking.committing = false
    this.closeCategorySelector(true)
  }

  // The inspector's type pressed: the type pill expands in place to become its category's drawer in the usual INSERTABLE
  // order, the other category pills slide out from underneath it (left and right), and the rest of the inspector fades
  // out right-to-left at the same time. The way back is backToInspector.
  openTypeChooser(menu) {
    const { lead } = menu, info = this.deps.typeInfo(lead?.fn)
    if (!info || this.picking?.committing || !this.ctl.band.holds(menu)) return // an unknown constructor: nothing to turn into
    this.flushPickingClose()
    if (this.picking) return
    const origin = lead.type.getBoundingClientRect()
    menu.unlook?.()
    menu.unshowArgs?.()
    this.ctl.endPreview()
    const catsel = this.buildCatsel()
    this.ctl.bandHost.append(catsel)
    // The thing's own category pill shows its CURRENT type (icon + type label) in its usual INSERTABLE slot, so switching
    // to another category leaves the current type visible there, and switching back re-parks to it (openTypeSelector).
    // Done before catselW0 is measured so the natural width that placePicking centres on accounts for the type pill.
    const ownIndex = this.deps.INSERTABLE.findIndex(([c]) => c === info.category)
    const catEl = catsel._cats[ownIndex]
    this.markCatPillTyped(catEl, lead.fn, info.label)
    const p = this.picking = { mode: "edit", menu, rowEl: this.ctl.band.el, editCategory: info.category, editBase: info.base, ownIndex, originCatEl: catEl, catsel, cats: catsel._cats, catselW0: catsel.offsetWidth }
    this.ctl.element.classList.add("app--picking")
    menu.inert = true
    this.startPickingPlacement()
    this.armCatselKeys(catsel, catsel._cats)
    this.armPickingOutside()
    // Its own category's drawer, built PARKED to its current type (collapsed to that type sitting in the pill), then expanded
    // in place alongside the sibling fan-out and inspector fade.
    this.openTypeSelector(info.category, catEl, { park: info.base, defer: true })
    if (this.deps.still()) { menu.style.visibility = "hidden"; catEl.focus({ preventScroll: true }); return } // (the drawer's open already)
    catEl.focus({ preventScroll: true }) // so the keyboard (↑/↓ types, ←/→ categories, Esc) works at once
    this.expandChooser(p, menu, origin)
  }

  animCatalog(spot, n, { allowAppear = false } = {}) {
    return buildAnimCatalog(spot, n, {
      sections: this.ctl.store?.sections ?? [],
      lanes: this.ctl.laneData ?? [],
      values: this.ctl.store?.values ?? {},
      nameUsableAt: (l, at) => this.ctl.nameUsableAt(l, at),
      allowAppear,
    })
  }

  animMatch(catalog, a) {
    return matchAnim(catalog, a)
  }

  animWrite(p, entry) {
    const target = p.target ?? p.spot.name, v = entryValues(entry)
    return { code: entryCode(entry, target, v), statement: entry.statement?.(target) }
  }

  openAnimChooser(menu, clip) {
    this.cancelPendingMenuDrawer()
    if (this.menuDrawer || this.closingDrawers.size) this.closeMenuDrawer(true)
    const index = this.ctl.editing?.index
    const r = this.ctl.laneData?.findIndex(l => l.name === clip.lane) ?? -1
    const s = this.ctl.store?.sections[clip.section]
    if (index == null || r < 0 || !s || this.picking?.committing || !this.ctl.band.holds(menu)) return
    const a = this.ctl.editor?.animationsAt(clip.line)?.anims[index]
    if (!a?.target) return
    this.flushPickingClose()
    if (this.picking) return
    const trigger = menu?.querySelector(".tl__menu-chip")
    if (!trigger) return
    const turns = this.ctl.store.sections.filter(x => x.line === s.line)
    const spot = this.ctl.spotFor(r, this.ctl.laneData[r], clip.section) ?? { row: r, name: clip.lane, section: clip.section, join: null, why: null, after: null }
    const isBringIn = a.kind === "call" && BRING_IN.some(e => e.fn === a.fn)
    const onScreen = isBringIn ? false : (a.kind === "animate" || CATALOGUE.some(e => e.fn === a.fn) ? true : !!s.on_start?.includes(clip.lane))
    spot.join = {
      line: s.line, start: s.start, end: s.end, label: s.label, onScreen, shown: s.on_start ?? null,
      repeats: turns.length, blocks: turns.map(x => [x.start, x.end]),
    }
    spot.mode = "join"
    spot.replace = { line: clip.line, index, target: a.target }
    spot.at = this.ctl.frame
    const catalog = this.animCatalog(spot, clip.lane)
    const match = this.animMatch(catalog, a)
    const currentLabel = trigger.querySelector(".tl__menu-chip-label")?.textContent ?? match.entry?.label ?? match.category
    const origin = trigger.getBoundingClientRect()
    menu.unlook?.()
    menu.unshowArgs?.()
    this.ctl.endPreview()
    const pill = !!(this.ctl.band.now && isPillAnchor(this.ctl.band.now.anchor))
    const catsel = this.buildCatsel(catalog, { pill })
    this.ctl.bandHost.append(catsel)
    const ownIndex = catalog.findIndex(([c]) => c === match.category)
    const catEl = catsel._cats[ownIndex]
    if (match.category === "Transform It" && match.entry) {
      this.markCatPillTyped(catEl, this.ctl.laneFn(match.entry.label), match.entry.label, { icon: true })
    } else {
      this.markCatPillTyped(catEl, null, currentLabel)
    }
    const p = this.picking = {
      mode: "edit-anim", kind: "anim", menu, clip, spot, target: a.target, catalog,
      rowEl: this.ctl.band.el, originEl: trigger, centerTarget: trigger,
      editCategory: match.category, editBase: match.entry?.label ?? null, ownIndex, originCatEl: catEl,
      catsel, cats: catsel._cats, catselW0: catsel.offsetWidth,
    }
    if (pill) this.ctl.band.setContentSource(catsel, { pad: PILL_CATSEL_PAD, dur: REVEAL_OPEN_MS })
    this.ctl.element.classList.add("app--picking")
    menu.inert = true
    this.startPickingPlacement()
    this.armCatselKeys(catsel, catsel._cats)
    this.armPickingOutside()
    this.openTypeSelector(match.category, catEl, { park: match.entry?.label ?? null, defer: true })
    if (this.deps.still()) { menu.style.visibility = "hidden"; catEl.focus({ preventScroll: true }); return }
    catEl.focus({ preventScroll: true })
    this.expandChooser(p, menu, origin)
  }

  commitEditAnim(item) {
    const p = this.picking
    if (!p || p.committing) return
    const cur = this.ctl.editor?.animationsAt(p.spot.replace.line)?.anims[p.spot.replace.index]
    const w = this.animWrite(p, item)
    const rt = this.ctl.ownTime(cur)?.text
    if (rt != null && w.code && !/\brun_time\s*=/.test(w.code)) {
      if (/\.animate\./.test(w.code)) w.code = w.code.replace(/\.animate\./, `.animate(run_time=${rt}).`)
      else if (/\)\s*$/.test(w.code)) w.code = w.code.replace(/\)\s*$/, `, run_time=${rt})`)
    }
    const sel = this.ctl.captureSelection()
    const edit = () => {
      const plan = this.ctl.planAnimation(p.spot, w)
      if (!plan || item.label === p.editBase) return false
      this.ctl.editor.change({ from: plan.from, to: plan.to, insert: w.code }, { isolate: true, historySel: { before: sel, after: sel } })
      this.ctl.timelineDirty = true
      return true
    }
    const chosen = p.opts?.find(o => o.classList.contains("tl__typesel-opt--chosen"))
    if (!p.typesel || !chosen || this.deps.still()) return this.backToInspector(p, { edit })
    this.beginCommit(p)
    this.playCommitClose(p, chosen, () => this.backToInspector(p, { edit, keepDrawer: true }))
  }

  openAnimAdder(menu, spot, n) {
    if (this.ctl.addMenu !== menu || this.ctl.picked !== spot || !this.ctl.band.holds(menu)) return
    this.flushPickingClose()
    if (this.picking) return
    const catalog = this.animCatalog(spot, n, { allowAppear: true })
    const pill = !!(this.ctl.band.now && isPillAnchor(this.ctl.band.now.anchor))
    const catsel = this.buildCatsel(catalog, { pill })
    this.ctl.bandHost.append(catsel)
    const centerTarget = this.ctl.lanesTarget.querySelector(".tl__ghost--picked") ?? this.ctl.waitsTarget.querySelector(".tl__band--picked")
    const p = this.picking = {
      mode: "add-anim", kind: "anim", menu, spot, target: spot.replace?.target ?? n, catalog,
      rowEl: this.ctl.band.el, centerTarget, catsel, cats: catsel._cats, catselW0: catsel.offsetWidth,
    }
    if (pill) this.ctl.band.setContentSource(catsel, { pad: PILL_CATSEL_PAD, dur: 0 })
    this.ctl.element.classList.add("app--picking")
    this.startPickingPlacement()
    this.armCatselKeys(catsel, catsel._cats)
    this.armPickingOutside()
    if (!this.deps.still()) catsel._cats.forEach((cat, i) => cat.animate(
      pill ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: "translateX(-10px)" }, { opacity: 1, transform: "none" }],
      pill ? { duration: 200, delay: 60 + i * 25, easing: "ease-out", fill: "backwards" } : { duration: 260, delay: 60 + i * 45, easing: "cubic-bezier(.2, .7, .3, 1)", fill: "backwards" }))
    sound("soft", s => s.arrive())
    if (catalog.length === 1) this.openTypeSelector(catalog[0][0], catsel._cats[0])
    catsel._cats[0]?.focus({ preventScroll: true })
  }

  commitAddAnim(item) {
    const p = this.picking
    if (!p || p.committing) return
    if (this.ctl.renaming && p.menu?.contains(this.ctl.renaming.input)) this.ctl.renaming.finish(true)
    const w = this.animWrite(p, item)
    const root = this.ctl.laneStep(p.spot.name)
    sound("soft", s => s.place([root, root + 2]))
    this.ctl.pickedLabel = item.label
    this.ctl.drawGhost()
    this.ctl.endPreview(false)
    const finish = () => {
      if (this.picking !== p) return
      p.committed = true
      this.endPicking(p)
      p.catsel.remove()
      if (w.code) this.ctl.editNewClip = { lane: p.spot.name }
      this.ctl.addAnimation(p.spot, w)
    }
    const chosen = p.opts?.find(o => o.classList.contains("tl__typesel-opt--chosen"))
    if (!p.typesel || !chosen || this.deps.still()) { this.closeTypeSelector(true); finish(); return }
    this.beginCommit(p)
    this.playCommitClose(p, chosen, finish)
  }

  // A name not yet used in the code: the base itself, or base2, base3…

  menuDrawerButton(menu, { label, headLabel = label, title, ariaLabel = null, className = "tl__drawer-btn", content = null, selected = 0, options, onRestore = null }) {
    const btn = el("button", className)
    btn.type = "button"
    btn.dataset.menuDrawer = "1"
    if (content) btn.append(...content)
    else btn.append(el("span", "tl__menu-chip-label", label))
    btn.title = title
    if (ariaLabel) btn.setAttribute("aria-label", ariaLabel)
    btn.setAttribute("aria-haspopup", "menu")
    btn.setAttribute("aria-expanded", "false")
    const openNow = ({ focusMenu = false } = {}) => {
      const optsList = typeof options === "function" ? options() : options
      if (!optsList?.length) return
      const curIdx = optsList.findIndex(o => o.current)
      const selIdx = curIdx >= 0 ? curIdx + 1 : selected
      const w0 = btn.offsetWidth
      const portal = el("div", "tl__drawer-portal")
      const body = el("div", "tl__typesel-body")
      const inner = el("div", "tl__typesel-inner")
      inner.setAttribute("role", "menu")
      inner.setAttribute("aria-label", label)
      const head = el("div", "tl__typesel-opt tl__typesel-head")
      head.setAttribute("role", "presentation")
      head.append(el("span", "tl__typesel-label", headLabel))
      head.addEventListener("click", e => e.stopPropagation())
      head.addEventListener("pointerenter", e => {
        if (!e.pointerType || e.pointerType === "mouse") {
          if (this.menuDrawer === d && !d.calm && !d.committing && !d.closing) d.onRestore?.()
        }
      })
      const optEls = optsList.map((opt, idx) => {
        const b = el("button", `tl__typesel-opt${opt.current ? " tl__typesel-opt--chosen" : ""}${opt.danger ? " tl__typesel-opt--danger" : ""}`)
        b.type = "button"
        b.title = opt.title
        b.setAttribute("role", "menuitem")
        if (opt.icon) b.append(opt.icon)
        b.append(el("span", "tl__typesel-label", opt.label))
        b._optIndex = idx
        return b
      })
      inner.append(head, ...optEls)
      body.append(inner)
      portal.append(body)
      const hostLeft = this.syncBandHostLeft()
      this.ctl.bandHost.append(portal)
      inner.style.width = "max-content"
      const W = Math.max(w0, 148, Math.ceil(inner.offsetWidth))
      inner.style.width = ""
      const H = inner.offsetHeight
      let pr = btn.getBoundingClientRect()
      if (this.ctl.band.now) {
        if (isPillAnchor(this.ctl.band.now.anchor)) {
          const minLeft = hostLeft + this.deps.PICK_EDGE
          let ds = 0
          if (W > innerWidth - minLeft - this.deps.PICK_EDGE) ds = pr.left - minLeft
          else if (pr.left + W > innerWidth - this.deps.PICK_EDGE) ds = pr.left + W - (innerWidth - this.deps.PICK_EDGE)
          else if (pr.left < minLeft) ds = pr.left - minLeft
          if (ds) {
            this.ctl.sizeTrack()
            const bodyEl = this.ctl.tlBodyTarget
            const max = Math.max(0, bodyEl.scrollWidth - bodyEl.clientWidth)
            const target = Math.max(0, Math.min(max, bodyEl.scrollLeft + ds))
            if (Math.round(target) !== Math.round(bodyEl.scrollLeft)) {
              bodyEl.scrollTo({ left: target, behavior: this.deps.still() ? "auto" : "smooth" })
            }
          }
        } else if (pr.left + W > innerWidth - this.deps.PICK_EDGE) {
          this.ctl.band.align((this.ctl.band.now.shift ?? 0) - (pr.left + W - (innerWidth - this.deps.PICK_EDGE)))
          pr = btn.getBoundingClientRect()
          this.placeMenuDrawer()
        } else if (pr.left < hostLeft + this.deps.PICK_EDGE) {
          this.ctl.band.align((this.ctl.band.now.shift ?? 0) + (hostLeft + this.deps.PICK_EDGE - pr.left))
          pr = btn.getBoundingClientRect()
          this.placeMenuDrawer()
        }
      }
      portal.style.left = `${pr.left - hostLeft}px`
      portal.style.top = `${pr.top}px`
      portal.style.width = `${w0}px`
      const down = pr.top < H + 12 && (window.innerHeight - pr.bottom) > pr.top
      body.classList.toggle("tl__typesel-body--down", down)
      inner.style.position = "absolute"
      inner.style.left = inner.style.right = "0"
      inner.style.top = down ? "0" : ""
      inner.style.bottom = down ? "" : "0"
      const reveal = new AxisReveal({ clip: body, items: [head, ...optEls], selected: selIdx, grow: down ? "down" : "up", collapsedSize: btn.offsetHeight })
      btn.classList.add("tl__drawer-btn--open")
      btn.setAttribute("aria-expanded", "true")
      const d = { menu, btn, portal, body, reveal, w0, W, selIdx, onRestore, onDown: null, calmTimer: null, calm: true, openSettled: this.deps.still(), committing: false, acted: false, closing: false, done: false, closeStartedAt: null }
      body.classList.add("tl__typesel-body--calm")
      const previewOpt = optEl => {
        if (this.menuDrawer !== d || d.calm || d.committing || d.closing) return
        const opt = optEl?._optIndex != null ? optsList[optEl._optIndex] : null
        if (opt?.onPreview) opt.onPreview()
        else d.onRestore?.()
      }
      const wake = () => {
        if (!d.calm || d.committing || d.closing) return
        d.calm = false
        body.classList.remove("tl__typesel-body--calm")
        if (d.calmTimer != null) { this.clearLater(d.calmTimer); d.calmTimer = null }
      }
      if (!this.deps.still()) d.calmTimer = this.later(() => { if (this.menuDrawer === d) d.openSettled = true }, REVEAL_OPEN_MS)
      body.addEventListener("pointermove", e => {
        if (e.pointerType && e.pointerType !== "mouse") return
        if (!d.openSettled || !d.calm) return
        wake()
        previewOpt(e.target.closest?.(".tl__typesel-opt"))
      })
      body.addEventListener("pointerleave", e => {
        if (e.pointerType && e.pointerType !== "mouse") return
        if (this.menuDrawer !== d || d.committing || d.closing) return
        d.onRestore?.()
      })
      d.onDown = ev => {
        if (this.menuDrawer !== d || d.committing || d.closing) return
        if (portal.contains(ev.target) || btn.contains(ev.target) || ev.target.closest?.(".tl__fold")) return
        const otherDrawer = ev.target.closest?.("[data-menu-drawer]")
        if (otherDrawer && menu.contains(otherDrawer)) return
        if (ev.target.closest?.(".tl__inspector")) { this.closeMenuDrawer(); return }
        ev.stopPropagation()
        ev.preventDefault()
        this.swallowNextClick()
        this.closeMenuDrawer()
      }
      document.addEventListener("pointerdown", d.onDown, true)
      body.addEventListener("keydown", e => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); return }
        if (e.key === "Escape") {
          e.preventDefault(); e.stopPropagation()
          if (this.menuDrawer?.committing || d.closing) return
          sound("whisper", s => s.press(), { key: "dismiss", gap: 200 })
          this.closeMenuDrawer()
          btn.focus({ preventScroll: true })
          return
        }
        if (e.key === "Tab") {
          e.preventDefault(); e.stopPropagation()
          if (this.menuDrawer?.committing) return
          this.closeMenuDrawer()
          btn.focus({ preventScroll: true })
          return
        }
        if (e.key === "Home" || e.key === "End") {
          e.preventDefault(); e.stopPropagation()
          optEls[e.key === "Home" ? 0 : optEls.length - 1]?.focus({ preventScroll: true })
          return
        }
        const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
        if (!step) return
        e.preventDefault(); e.stopPropagation()
        const i = optEls.indexOf(document.activeElement)
        const next = (i < 0 ? -1 : i) + step
        if (next < 0) { btn.focus({ preventScroll: true }); return }
        optEls[Math.min(optEls.length - 1, next)]?.focus({ preventScroll: true })
      })
      optEls.forEach((optEl, i) => {
        const opt = optsList[i]
        optEl.addEventListener("pointerenter", e => {
          if (e.pointerType && e.pointerType !== "mouse") return
          previewOpt(optEl)
        })
        optEl.addEventListener("focus", () => { wake(); previewOpt(optEl) })
        optEl.addEventListener("click", e => {
          e.stopPropagation()
          if (this.menuDrawer !== d || d.committing || d.closing) return
          d.committing = true
          if (d.onDown) { document.removeEventListener("pointerdown", d.onDown, true); d.onDown = null }
          if (d.calmTimer != null) { this.clearLater(d.calmTimer); d.calmTimer = null }
          if (opt.onPreview) this.ctl.endPreview(false)
          optEls.forEach(o => o.classList.toggle("tl__typesel-opt--chosen", o === optEl))
          if (this.deps.still()) { d.acted = true; this.closeMenuDrawer(true); opt.act(); return }
          reveal.setSelected(i + 1)
          const w = opt.danger ? w0 : (this.optPillWidth(optEl) ?? w0)
          this.animatePillWidth(btn, w, REVEAL_CLOSE_MS, DRAWER_EASE_CLOSE)
          this.animatePillWidth(portal, w, REVEAL_CLOSE_MS, DRAWER_EASE_CLOSE)
          reveal.close(() => { if (this.menuDrawer === d) { d.acted = true; this.closeMenuDrawer(true); opt.act() } })
        })
      })
      this.menuDrawer = d
      if (this.deps.still()) {
        btn.style.width = `${W}px`
        portal.style.width = `${W}px`
        reveal.setExpanded()
      } else {
        this.animatePillWidth(btn, W, Math.round(REVEAL_OPEN_MS * 0.45), DRAWER_EASE_OPEN)
        this.animatePillWidth(portal, W, Math.round(REVEAL_OPEN_MS * 0.45), DRAWER_EASE_OPEN)
        reveal.setCollapsed()
        reveal.open()
      }
      if (focusMenu) {
        const target = portal.querySelector(".tl__typesel-opt--chosen[role='menuitem']")
          ?? portal.querySelector(".tl__typesel-opt[role='menuitem']")
        if (target) this.later(() => { if (this.menuDrawer === d) target.focus({ preventScroll: true }) }, 0)
      }
      sound("soft", s => s.arrive())
    }
    const open = ({ focusMenu = false } = {}) => {
      if (this.menuDrawer?.committing) return
      if (this.menuDrawer?.btn === btn && !this.menuDrawer.closing) { this.closeMenuDrawer(); return }
      if (this.drawerOpenBtn === btn && this.drawerOpenTimer != null) {
        if (focusMenu) this.drawerOpenFocus = true
        return
      }
      this.cancelPendingMenuDrawer()
      for (const cd of [...this.closingDrawers]) if (cd.btn === btn) this.finishMenuDrawer(cd)
      if (this.deps.still()) {
        this.closeMenuDrawer(true)
        openNow({ focusMenu })
        return
      }
      if (this.menuDrawer && this.menuDrawer.btn !== btn) this.closeMenuDrawer(false)
      let latestCloseStart = null
      for (const cd of this.closingDrawers) {
        if (cd.btn !== btn && cd.menu === menu && cd.closeStartedAt != null) {
          if (latestCloseStart == null || cd.closeStartedAt > latestCloseStart) latestCloseStart = cd.closeStartedAt
        }
      }
      const delay = latestCloseStart != null
        ? Math.max(0, Math.round(REVEAL_CLOSE_MS * this.deps.CASCADE) - Math.round(performance.now() - latestCloseStart))
        : 0
      if (delay > 0) {
        this.drawerOpenBtn = btn
        this.drawerOpenFocus = focusMenu
        this.drawerOpenTimer = this.later(() => {
          const shouldFocus = this.drawerOpenFocus
          this.drawerOpenTimer = null
          this.drawerOpenBtn = null
          this.drawerOpenFocus = false
          if (!btn.isConnected || menu.inert) return
          for (const cd of [...this.closingDrawers]) if (cd.btn === btn) this.finishMenuDrawer(cd)
          openNow({ focusMenu: shouldFocus })
        }, delay)
        return
      }
      openNow({ focusMenu })
    }
    btn.addEventListener("click", e => { e.stopPropagation(); open() })
    btn.addEventListener("keydown", e => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault(); e.stopPropagation()
        if (this.menuDrawer?.btn === btn && !this.menuDrawer.closing) {
          const target = this.menuDrawer.portal?.querySelector(".tl__typesel-opt--chosen[role='menuitem']")
            ?? this.menuDrawer.portal?.querySelector(".tl__typesel-opt[role='menuitem']")
          if (target) this.later(() => target.focus({ preventScroll: true }), 0)
        } else {
          open({ focusMenu: true })
        }
      }
    })
    return btn
  }

  hasClosingDrawersFor(menu) {
    for (const d of this.closingDrawers) if (d.menu === menu) return true
    return false
  }

  cancelPendingMenuDrawer() {
    if (this.drawerOpenTimer != null) {
      this.clearLater(this.drawerOpenTimer)
      this.drawerOpenTimer = null
    }
    this.drawerOpenBtn = null
    this.drawerOpenFocus = false
  }

  finishMenuDrawer(d) {
    if (!d || d.done) return
    d.done = true
    if (d.onDown) { document.removeEventListener("pointerdown", d.onDown, true); d.onDown = null }
    if (d.calmTimer != null) { this.clearLater(d.calmTimer); d.calmTimer = null }
    d.reveal?.cancel()
    d.btn.getAnimations().forEach(a => a.cancel())
    d.portal.getAnimations().forEach(a => a.cancel())
    d.portal.remove()
    d.btn.style.width = ""
    d.btn.classList.remove("tl__drawer-btn--open")
    d.btn.setAttribute("aria-expanded", "false")
    this.closingDrawers.delete(d)
    if (this.menuDrawer === d) this.menuDrawer = null
    if (!this.menuDrawer && !this.closingDrawers.size && this.drawerOpenTimer == null) d.menu?.refreshArgs?.()
  }

  placeMenuDrawer() {
    const active = this.menuDrawer
    const closing = [...this.closingDrawers]
    if (!active && !closing.length) return
    const hostLeft = this.syncBandHostLeft()
    const isTop = this.ctl.band.now?.anchor.at === "top"
    const br = isTop ? null : this.ctl.tlBodyTarget.getBoundingClientRect()
    for (const d of [...closing, ...(active ? [active] : [])]) {
      const pr = d.btn.getBoundingClientRect()
      const out = !d.btn.isConnected || pr.width === 0 || (br && (pr.bottom < br.top - 4 || pr.top > br.bottom + 4))
      if (out) {
        if (d === active) this.closeMenuDrawer(true)
        else this.finishMenuDrawer(d)
        continue
      }
      d.portal.style.left = `${pr.left - hostLeft}px`
      d.portal.style.top = `${pr.top}px`
    }
  }

  closeMenuDrawer(instant = false) {
    this.cancelPendingMenuDrawer()
    const d = this.menuDrawer
    if (instant || this.deps.still()) {
      if (d && !d.acted) d.onRestore?.()
      if (d) this.finishMenuDrawer(d)
      for (const cd of [...this.closingDrawers]) this.finishMenuDrawer(cd)
      return
    }
    if (!d || d.committing || d.closing) return
    if (d.onDown) { document.removeEventListener("pointerdown", d.onDown, true); d.onDown = null }
    if (d.calmTimer != null) { this.clearLater(d.calmTimer); d.calmTimer = null }
    d.onRestore?.()
    d.closing = true
    d.btn.classList.remove("tl__drawer-btn--open")
    d.btn.setAttribute("aria-expanded", "false")
    d.closeStartedAt = performance.now()
    d.portal.style.pointerEvents = "none"
    this.menuDrawer = null
    this.closingDrawers.add(d)
    d.reveal.setSelected(d.selIdx ?? 0)
    this.animatePillWidth(d.btn, d.w0, REVEAL_CLOSE_MS, DRAWER_EASE_CLOSE)
    this.animatePillWidth(d.portal, d.w0, REVEAL_CLOSE_MS, DRAWER_EASE_CLOSE)
    d.reveal.close(() => this.finishMenuDrawer(d))
  }
}
