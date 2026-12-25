// A segmented pill switch: one thumb slides AND resizes to hug the active option, whose label brightens/darkens.
// Shared by the Style tab's source switch ("Your video" | "Feature demo") and the editor's play | wait switch, so
// both animate identically — only the paint differs, via a variant class (see .segswitch--* in app.css).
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
export function segswitch(options, { value, onChange, ariaLabel, sound, variant } = {}) {
  const root = document.createElement("div")
  root.className = "segswitch" + (variant ? ` segswitch--${variant}` : "")
  root.setAttribute("role", "radiogroup")
  if (ariaLabel) root.setAttribute("aria-label", ariaLabel)

  const thumb = document.createElement("span")
  thumb.className = "segswitch-thumb"
  thumb.setAttribute("aria-hidden", "true")
  root.append(thumb)

  let current = options.some(o => o.value === value) ? value : options[0].value

  const btns = options.map(opt => {
    const b = document.createElement("button")
    b.type = "button"
    b.className = "segswitch-opt"
    b.textContent = opt.label
    b.dataset.value = opt.value
    b.setAttribute("role", "radio")
    if (opt.title) b.title = opt.title
    b.addEventListener("click", () => choose(opt.value))
    root.append(b)
    return b
  })

  // Position + size the thumb over the active option. offsetLeft/offsetWidth are relative to the positioned root,
  // so this works wherever the switch is mounted and at any option width.
  function moveThumb() {
    const b = btns.find(x => x.dataset.value === current) || btns[0]
    if (!b.offsetWidth) return   // not laid out yet; the ResizeObserver will call us again once it is
    thumb.style.width = `${b.offsetWidth}px`
    thumb.style.transform = `translateX(${b.offsetLeft}px)`
  }

  function reflect() {
    for (const b of btns) {
      const on = b.dataset.value === current
      b.classList.toggle("is-on", on)
      b.setAttribute("aria-checked", String(on))
      b.tabIndex = on ? 0 : -1
    }
    moveThumb()
  }

  // Mirror external state without firing onChange (callers use this to keep the switch in step with the model).
  function set(v, { silent = true } = {}) {
    if (!options.some(o => o.value === v) || v === current) { if (v === current) moveThumb(); return }
    current = v
    reflect()
    if (!silent) onChange?.(v)
  }

  // A user picked an option (click or key): move, play the sound, tell the caller, keep focus on the new option.
  function choose(v) {
    if (v === current) return
    current = v
    reflect()
    sound?.(v)
    onChange?.(v)
    btns.find(b => b.dataset.value === v)?.focus({ preventScroll: true })
  }

  root.addEventListener("keydown", e => {
    const i = options.findIndex(o => o.value === current)
    let j = null
    if (e.key === "ArrowLeft" || e.key === "ArrowUp") j = Math.max(0, i - 1)
    else if (e.key === "ArrowRight" || e.key === "ArrowDown") j = Math.min(options.length - 1, i + 1)
    else if (e.key === "Home") j = 0
    else if (e.key === "End") j = options.length - 1
    if (j == null || j === i) return
    e.preventDefault()
    choose(options[j].value)
  })

  // The switch may be mounted after it's built (the editor inserts it into a menu). Lay out the thumb once it has a
  // size, and keep it right as labels reflow (font loads) or the row resizes. `is-ready` gates the slide transition
  // and fades the thumb in, so the very first placement doesn't animate from the top-left corner.
  reflect()
  let ready = false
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

  return { el: root, set, value: () => current, dispose: () => ro.disconnect() }
}
