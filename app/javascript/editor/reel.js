// The Style preview's sliding transitions, as one mechanism. The source switch ("Your video" | "Feature demo") is a
// persistent two-cell strip toggled with a class (see .style__reel in app.css); a style change is a one-shot version
// of the same thing — slideSwap below. Both are a "filmstrip": two cells, each the size of the frame, slid as a single
// strip so the old cell leaves exactly as the new one arrives — never one moving without the other.
//
// slideSwap builds a transient strip inside `frame` (which must be position:relative; overflow:hidden), puts the
// `outgoing` and `incoming` elements in its two cells ordered so the new one enters from `from`, slides it, then
// removes itself — resolving when the slide ends.
//   from: the edge the incoming view comes in from — "top" | "bottom" | "left" | "right". The outgoing leaves the
//   opposite edge. `outgoing` may be null (nothing to slide out yet); `incoming` is required.
//   gap:  px of empty frame between the two cells, so the previews don't touch mid-slide (matches the source reel's
//   inset). Each cell is still exactly the frame, so at rest one fills it edge to edge; the gap only shows in transit.
export function slideSwap(frame, outgoing, incoming, { from = "bottom", ms = 400, gap = 0 } = {}) {
  const vertical = from === "top" || from === "bottom"
  const inFirst = from === "top" || from === "left"        // incoming sits before outgoing in the strip
  const rect = frame.getBoundingClientRect()
  const size = vertical ? rect.height : rect.width         // the frame's extent along the slide axis

  const strip = document.createElement("div")
  strip.className = `style__slidereel style__slidereel--${vertical ? "y" : "x"}`
  const cellOut = document.createElement("div"); cellOut.className = "style__slidecell"
  const cellIn = document.createElement("div"); cellIn.className = "style__slidecell"
  if (outgoing) cellOut.append(outgoing)
  cellIn.append(incoming)
  strip.append(...(inFirst ? [cellIn, cellOut] : [cellOut, cellIn]))

  // Size the strip to two frames plus the gap; each cell (flex: 1) is then exactly one frame.
  const span = `${2 * size + gap}px`
  if (vertical) { strip.style.height = span; strip.style.rowGap = `${gap}px` }
  else { strip.style.width = span; strip.style.columnGap = `${gap}px` }

  const axis = vertical ? "translateY" : "translateX"
  const off = size + gap                                   // distance to move to swap one cell for the other
  const start = inFirst ? -off : 0                         // start showing the OUTgoing cell
  const end = inFirst ? 0 : -off                           // slide to the INcoming cell
  strip.style.transform = `${axis}(${start}px)`
  frame.append(strip)
  void strip.offsetWidth                                   // commit the start offset before transitioning
  strip.style.transition = `transform ${ms}ms cubic-bezier(.2, .8, .2, 1)`
  strip.style.transform = `${axis}(${end}px)`

  return new Promise(resolve => {
    let done = false
    const finish = () => { if (done) return; done = true; clearTimeout(timer); strip.remove(); resolve() }
    strip.addEventListener("transitionend", finish, { once: true })
    const timer = setTimeout(finish, ms + 150)             // fallback if transitionend doesn't fire
  })
}
