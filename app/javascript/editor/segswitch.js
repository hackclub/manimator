import { prefersReducedMotion } from "editor/reduced_motion"

// A segmented pill switch: one thumb slides AND resizes to hug the active option, whose label brightens/darkens.
// Shared by the Style tab's source switch ("Your video" | "Feature demo"), the editor's play | wait switch,
// openAddMenu()'s Bring-in preview/commit switch, and openEditMenu()'s collapsible Bring-in switch, so all animate
// identically — only the paint differs, via a variant class (see .segswitch--* in app.css).
//
// Dependency-free on purpose: callers pass an onChange, and an optional `sound` hook for user-initiated changes
// (so the component never has to know about the app's audio). Keyboard + radiogroup semantics are built in.
//
//   const sw = segswitch(
//     [{ value: "mine", label: "Your video" }, { value: "demo", label: "Feature demo" }],
//     { value: "mine", variant: "light", ariaLabel: "What to preview", onChange: v => ... })
//   container.append(sw.el)   // sw.set(v, { silent }) mirrors external state; sw.value() reads it
//
// options: [{ value, label, title? }], two or more. The thumb hugs each label (widths may differ), so it both
// slides and grows/shrinks between options.
// preview: when true, hovering (mouse) or focusing an option slides the thumb and calls onPreview(value) without
//   changing the committed value; leaving snaps back to the committed/default option and calls onLeave().
// allowReselect: when true, clicking the already-selected option still fires onChange(value) (and commits in preview mode).
// collapsible: when true, starts collapsed as a single clickable property chip and smoothly expands into the full
//   segmented switch when clicked (collapsing back on active-option click, Escape via collapse(), or programmatic call).
// onToggle: optional (expanded, { user }) => void fired whenever collapsible state changes.
export function segswitch(options, {
  value, onChange, ariaLabel, sound, variant,
  preview = false, onPreview, onLeave, allowReselect = false,
  collapsible = false, onToggle,
} = {}) {
  const root = document.createElement("div")
  root.className = "segswitch"
    + (variant ? ` segswitch--${variant}` : "")
    + (preview ? " segswitch--preview" : "")
    + (collapsible ? " segswitch--collapsible is-collapsed" : "")
  root.setAttribute("role", collapsible ? "group" : "radiogroup")
  if (ariaLabel) root.setAttribute("aria-label", ariaLabel)

  const track = collapsible ? document.createElement("div") : null
  if (track) {
    track.className = "segswitch-track"
    root.append(track)
  }
  const host = track ?? root

  const thumb = document.createElement("span")
  thumb.className = "segswitch-thumb"
  thumb.setAttribute("aria-hidden", "true")
  host.append(thumb)

  let current = options.some(o => o.value === value) ? value : options[0].value
  let hovered = null
  let committed = false
  let ready = false
  let expanded = !collapsible
  let toggleAnims = []
  let animatingTo = null

  function cancelToggleAnims() {
    for (const a of toggleAnims) {
      a.onfinish = null
      a.cancel?.()
    }
    toggleAnims = []
    animatingTo = null
  }

  function readWidth(node) {
    const r = node.getBoundingClientRect?.()
    return (r && Number.isFinite(r.width) && r.width > 0 ? r.width : node.offsetWidth) || 0
  }

  function readTrackTx() {
    if (!track || typeof getComputedStyle !== "function") return 0
    const m = getComputedStyle(track)?.transform?.match(/^matrix\(([^)]+)\)$/)
    return m ? (parseFloat(m[1].split(",")[4]) || 0) : 0
  }

  function readOpacity(node, fallback) {
    if (typeof getComputedStyle !== "function") return fallback
    const op = parseFloat(getComputedStyle(node)?.opacity)
    return Number.isFinite(op) ? op : fallback
  }

  const btns = options.map(opt => {
    const b = document.createElement("button")
    b.type = "button"
    b.className = "segswitch-opt"
    b.textContent = opt.label
    b.dataset.value = opt.value
    b.setAttribute("role", "radio")
    if (opt.title) b.title = opt.title
    b.addEventListener("click", e => {
      if (preview) e.stopPropagation()
      if (collapsible && !expanded) {
        expand({ user: true })
        return
      }
      if (collapsible && expanded && opt.value === current && !allowReselect) {
        collapse({ user: true })
        return
      }
      choose(opt.value)
    })
    if (preview) {
      b.addEventListener("pointerenter", e => {
        if (e.pointerType !== "mouse" || committed) return
        hovered = opt.value
        reflect()
        onPreview?.(opt.value)
      })
      b.addEventListener("focus", () => {
        if (committed) return
        hovered = opt.value
        reflect()
        onPreview?.(opt.value)
      })
    }
    host.append(b)
    return b
  })

  // Position + size the thumb over the target option. offsetLeft/offsetWidth are relative to the positioned root
  // (or inner .segswitch-track when collapsible), so this works wherever the switch is mounted and at any option width.
  function moveThumb(target = hovered ?? current) {
    const b = btns.find(x => x.dataset.value === target) || btns[0]
    if (!b.offsetWidth) return   // not laid out yet; the ResizeObserver will call us again once it is
    thumb.style.width = `${b.offsetWidth}px`
    thumb.style.transform = `translateX(${b.offsetLeft}px)`
  }

  function reflect() {
    if (collapsible && !expanded) {
      root.setAttribute("role", "group")
      for (let i = 0; i < btns.length; i++) {
        const b = btns[i]
        const opt = options[i]
        const on = b.dataset.value === current
        b.classList.toggle("is-on", on)
        b.removeAttribute?.("role")
        b.removeAttribute?.("aria-checked")
        if (on) {
          b.setAttribute("aria-expanded", "false")
          b.removeAttribute?.("aria-hidden")
          b.title = ariaLabel ? `${ariaLabel} (click to change)` : "Click to change"
        } else {
          b.removeAttribute?.("aria-expanded")
          b.setAttribute("aria-hidden", "true")
          if (opt.title) b.title = opt.title
          else b.removeAttribute?.("title")
        }
        b.tabIndex = on ? 0 : -1
      }
      return
    }
    root.setAttribute("role", "radiogroup")
    const shown = hovered ?? current
    for (let i = 0; i < btns.length; i++) {
      const b = btns[i]
      const opt = options[i]
      const on = b.dataset.value === current
      const lit = b.dataset.value === shown
      b.classList.toggle("is-on", preview ? lit : on)
      b.setAttribute("role", "radio")
      b.setAttribute("aria-checked", String(on))
      b.removeAttribute?.("aria-hidden")
      if (collapsible && on) b.setAttribute("aria-expanded", "true")
      else b.removeAttribute?.("aria-expanded")
      if (opt.title) b.title = opt.title
      else b.removeAttribute?.("title")
      b.tabIndex = (preview ? lit : on) ? 0 : -1
    }
    moveThumb(shown)
  }

  function expand({ user = false } = {}) {
    if (!collapsible || (expanded && animatingTo !== "collapse")) return
    const wasInterrupt = animatingTo === "collapse"
    const fromW = readWidth(root)
    const fromTx = wasInterrupt ? readTrackTx() : null
    const fromThumbOp = wasInterrupt ? readOpacity(thumb, 0) : 0
    const fromOptOps = wasInterrupt ? btns.map(b => readOpacity(b, 0)) : null
    cancelToggleAnims()
    expanded = true
    root.classList.remove("is-collapsed", "is-collapsing")
    root.classList.add("is-expanded")
    reflect()
    thumb.style.transition = "none"
    moveThumb(current)
    void thumb.offsetWidth
    ready = true
    root.classList.add("is-ready")
    thumb.style.transition = ""
    if (prefersReducedMotion() || typeof root.animate !== "function") {
      onToggle?.(true, { user })
      return
    }
    const expandedW = readWidth(root)
    const activeIdx = Math.max(0, btns.findIndex(x => x.dataset.value === current))
    const activeBtn = btns[activeIdx]
    const startTx = wasInterrupt ? fromTx : -activeBtn.offsetLeft
    if (Math.abs(expandedW - fromW) < 1 && Math.abs(startTx) < 0.5) {
      onToggle?.(true, { user })
      return
    }
    root.classList.add("is-animating")
    animatingTo = "expand"
    const dur = 320, easing = "cubic-bezier(.4, 0, .2, 1)"
    const wAnim = root.animate([{ width: `${fromW}px` }, { width: `${expandedW}px` }], { duration: dur, easing })
    const anims = [wAnim]
    if (track && Math.abs(startTx) >= 0.5) {
      anims.push(track.animate([{ transform: `translateX(${startTx}px)` }, { transform: "translateX(0px)" }], { duration: dur, easing }))
    }
    if (typeof thumb.animate === "function") {
      anims.push(thumb.animate(
        [{ opacity: fromThumbOp }, { opacity: 1 }],
        { duration: 180, delay: wasInterrupt ? 0 : 40, easing: "ease-out", fill: "backwards" }
      ))
    }
    btns.forEach((b, idx) => {
      if (idx === activeIdx || typeof b.animate !== "function") return
      const dist = Math.abs(idx - activeIdx)
      anims.push(b.animate(
        [{ opacity: fromOptOps ? fromOptOps[idx] : 0 }, { opacity: 1 }],
        { duration: 150, delay: wasInterrupt ? 0 : Math.min(80, (dist - 1) * 28 + 30), easing: "ease-out", fill: "backwards" }
      ))
    })
    toggleAnims = anims
    wAnim.onfinish = () => {
      cancelToggleAnims()
      root.classList.remove("is-animating")
      moveThumb()
    }
    onToggle?.(true, { user })
  }

  function collapse({ user = false } = {}) {
    if (!collapsible || (!expanded && animatingTo !== "expand")) return
    const hadFocus = typeof document !== "undefined" && root.contains(document.activeElement)
    const wasInterrupt = animatingTo === "expand"
    const fromW = readWidth(root)
    const fromTx = wasInterrupt ? readTrackTx() : 0
    const fromThumbOp = readOpacity(thumb, 1)
    const fromOptOps = btns.map(b => readOpacity(b, 1))
    cancelToggleAnims()
    expanded = false
    const activeIdx = Math.max(0, btns.findIndex(x => x.dataset.value === current))
    const activeBtn = btns[activeIdx]
    if (prefersReducedMotion() || typeof root.animate !== "function") {
      root.classList.remove("is-expanded", "is-animating", "is-collapsing")
      root.classList.add("is-collapsed")
      reflect()
      if (hadFocus) activeBtn?.focus({ preventScroll: true })
      onToggle?.(false, { user })
      return
    }
    let padX = 4
    if (typeof getComputedStyle === "function") {
      const cs = getComputedStyle(root)
      const pl = parseFloat(cs?.paddingLeft), pr = parseFloat(cs?.paddingRight)
      if (Number.isFinite(pl) && Number.isFinite(pr)) padX = pl + pr
    }
    const toW = readWidth(activeBtn) + padX
    const targetOffset = activeBtn.offsetLeft
    root.classList.remove("is-expanded")
    root.classList.add("is-animating", "is-collapsing")
    animatingTo = "collapse"
    if (hadFocus && document.activeElement !== activeBtn) activeBtn?.focus({ preventScroll: true })
    const dur = 280, easing = "cubic-bezier(.4, 0, .2, 1)"
    const wAnim = root.animate([{ width: `${fromW}px` }, { width: `${toW}px` }], { duration: dur, easing, fill: "forwards" })
    const anims = [wAnim]
    if (track && Math.abs(-targetOffset - fromTx) >= 0.5) {
      anims.push(track.animate([{ transform: `translateX(${fromTx}px)` }, { transform: `translateX(${-targetOffset}px)` }], { duration: dur, easing, fill: "forwards" }))
    }
    if (typeof thumb.animate === "function") {
      anims.push(thumb.animate([{ opacity: fromThumbOp }, { opacity: 0 }], { duration: 140, easing: "ease-in", fill: "forwards" }))
    }
    const maxDist = Math.max(activeIdx, btns.length - 1 - activeIdx)
    btns.forEach((b, idx) => {
      if (idx === activeIdx || typeof b.animate !== "function") return
      const dist = Math.abs(idx - activeIdx)
      anims.push(b.animate(
        [{ opacity: fromOptOps[idx] }, { opacity: 0 }],
        { duration: 110, delay: Math.max(0, (maxDist - dist) * 20), easing: "ease-in", fill: "forwards" }
      ))
    })
    toggleAnims = anims
    wAnim.onfinish = () => {
      const stillFocused = hadFocus || (typeof document !== "undefined" && root.contains(document.activeElement))
      root.classList.add("is-collapsed")
      root.classList.remove("is-animating", "is-collapsing")
      cancelToggleAnims()
      reflect()
      if (stillFocused) activeBtn?.focus({ preventScroll: true })
    }
    onToggle?.(false, { user })
  }

  const onPointerLeave = e => {
    if (e.pointerType !== "mouse" || committed) return
    hovered = null
    reflect()
    onLeave?.()
  }
  const onFocusOut = e => {
    if (committed || root.contains(e.relatedTarget)) return
    hovered = null
    reflect()
    onLeave?.()
  }
  if (preview) {
    root.addEventListener("pointerleave", onPointerLeave)
    root.addEventListener("focusout", onFocusOut)
  }

  // Mirror external state without firing onChange (callers use this to keep the switch in step with the model).
  function set(v, { silent = true } = {}) {
    if (collapsible && animatingTo != null) {
      root.classList.toggle("is-collapsed", !expanded)
      root.classList.toggle("is-expanded", expanded)
      root.classList.remove("is-animating", "is-collapsing")
      cancelToggleAnims()
    }
    if (!options.some(o => o.value === v) || v === current) {
      if (v === current && (!collapsible || expanded)) moveThumb()
      return
    }
    current = v
    hovered = null
    reflect()
    if (!silent) onChange?.(v)
  }

  // A user picked an option (click or key): move, play the sound, tell the caller, keep focus on the new option.
  function choose(v) {
    if (preview && committed) return
    if (v === current && !allowReselect) return
    const first = !ready
    current = v
    hovered = null
    if (preview) {
      committed = true
      root.classList.add("is-committed")
    }
    reflect()
    if (preview && !prefersReducedMotion() && typeof thumb.animate === "function") {
      const b = btns.find(x => x.dataset.value === v)
      thumb.animate([{ transform: thumb.style.transform + " scale(1)" }, { transform: thumb.style.transform + " scale(1.07, 1.18)", offset: 0.45 }, { transform: thumb.style.transform + " scale(1)" }], { duration: 340, delay: first ? 0 : 120, easing: "cubic-bezier(.3, .7, .3, 1)" })
      b?.animate?.([{ transform: "none" }, { transform: "translateY(-1px)", offset: 0.45 }, { transform: "none" }], { duration: 340, delay: first ? 0 : 120 })
    }
    sound?.(v)
    onChange?.(v)
    btns.find(b => b.dataset.value === v)?.focus({ preventScroll: true })
  }

  root.addEventListener("keydown", e => {
    if (collapsible && !expanded) return
    const active = preview ? (hovered ?? current) : current
    const i = options.findIndex(o => o.value === active)
    let j = null
    if (e.key === "ArrowLeft" || e.key === "ArrowUp") j = Math.max(0, i - 1)
    else if (e.key === "ArrowRight" || e.key === "ArrowDown") j = Math.min(options.length - 1, i + 1)
    else if (e.key === "Home") j = 0
    else if (e.key === "End") j = options.length - 1
    if (j == null || j === i) return
    e.preventDefault()
    if (collapsible && expanded) e.stopPropagation()
    if (preview) {
      e.stopPropagation()
      btns[j]?.focus({ preventScroll: true })
      return
    }
    choose(options[j].value)
  })

  // The switch may be mounted after it's built (the editor inserts it into a menu). Lay out the thumb once it has a
  // size, and keep it right as labels reflow (font loads) or the row resizes. `is-ready` gates the slide transition
  // and fades the thumb in, so the very first placement doesn't animate from the top-left corner.
  reflect()
  const ro = new ResizeObserver(() => {
    if (collapsible && (!expanded || animatingTo != null)) return
    if (!ready) {
      thumb.style.transition = "none"
      moveThumb()
      if (thumb.style.width && thumb.style.width !== "0px") {
        void thumb.offsetWidth
        ready = true
        root.classList.add("is-ready")
      }
      thumb.style.transition = ""
      return
    }
    moveThumb()
  })
  ro.observe(root)

  function dispose() {
    cancelToggleAnims()
    ro.disconnect()
    if (preview) {
      root.removeEventListener("pointerleave", onPointerLeave)
      root.removeEventListener("focusout", onFocusOut)
    }
  }

  return { el: root, set, value: () => current, expand, collapse, isExpanded: () => expanded, dispose }
}
