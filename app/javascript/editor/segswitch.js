import { prefersReducedMotion } from "editor/reduced_motion"

// A segmented pill switch: one thumb slides AND resizes to hug the active option, whose label brightens/darkens.
// Shared by the Style tab's source switch ("Your video" | "Feature demo"), the editor's play | wait switch, and
// openAddMenu()'s Bring-in preview/commit switch, so all animate identically — only the paint differs, via a variant
// class (see .segswitch--* in app.css).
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
export function segswitch(options, {
  value, onChange, ariaLabel, sound, variant,
  preview = false, onPreview, onLeave, allowReselect = false,
} = {}) {
  const root = document.createElement("div")
  root.className = "segswitch" + (variant ? ` segswitch--${variant}` : "") + (preview ? " segswitch--preview" : "")
  root.setAttribute("role", "radiogroup")
  if (ariaLabel) root.setAttribute("aria-label", ariaLabel)

  const thumb = document.createElement("span")
  thumb.className = "segswitch-thumb"
  thumb.setAttribute("aria-hidden", "true")
  root.append(thumb)

  let current = options.some(o => o.value === value) ? value : options[0].value
  let hovered = null
  let committed = false
  let ready = false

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
    root.append(b)
    return b
  })

  // Position + size the thumb over the target option. offsetLeft/offsetWidth are relative to the positioned root,
  // so this works wherever the switch is mounted and at any option width.
  function moveThumb(target = hovered ?? current) {
    const b = btns.find(x => x.dataset.value === target) || btns[0]
    if (!b.offsetWidth) return   // not laid out yet; the ResizeObserver will call us again once it is
    thumb.style.width = `${b.offsetWidth}px`
    thumb.style.transform = `translateX(${b.offsetLeft}px)`
  }

  function reflect() {
    const shown = hovered ?? current
    for (const b of btns) {
      const on = b.dataset.value === current
      const lit = b.dataset.value === shown
      b.classList.toggle("is-on", preview ? lit : on)
      b.setAttribute("aria-checked", String(on))
      b.tabIndex = (preview ? lit : on) ? 0 : -1
    }
    moveThumb(shown)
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
    if (!options.some(o => o.value === v) || v === current) { if (v === current) moveThumb(); return }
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
    const active = preview ? (hovered ?? current) : current
    const i = options.findIndex(o => o.value === active)
    let j = null
    if (e.key === "ArrowLeft" || e.key === "ArrowUp") j = Math.max(0, i - 1)
    else if (e.key === "ArrowRight" || e.key === "ArrowDown") j = Math.min(options.length - 1, i + 1)
    else if (e.key === "Home") j = 0
    else if (e.key === "End") j = options.length - 1
    if (j == null || j === i) return
    e.preventDefault()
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
    ro.disconnect()
    if (preview) {
      root.removeEventListener("pointerleave", onPointerLeave)
      root.removeEventListener("focusout", onFocusOut)
    }
  }

  return { el: root, set, value: () => current, dispose }
}
