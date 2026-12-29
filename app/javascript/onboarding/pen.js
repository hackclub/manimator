// What a clip draws itself with, on the story's stage or on a question card. A clip is { dur, draw(pen, t) }: it draws
// one frame at t seconds, in manim's units (14.2 by 8, origin in the middle, y up), so it plays the same at any size.
const INK = "#ece9e2"
const SERIF = `"Computer Modern Serif", "Latin Modern Roman", Georgia, serif`

export class Pen {
  constructor(ctx, w, h) { this.c = ctx; this.w = w; this.h = h; this.s = Math.min(w / 14.2, h / 8) }
  X(x) { return this.w / 2 + x * this.s }
  Y(y) { return this.h / 2 - y * this.s }

  text(str, p, { size = .5, color = INK, align = "center", alpha = 1 } = {}) {
    if (alpha <= 0) return
    const c = this.c
    c.globalAlpha = alpha; c.fillStyle = color; c.font = `${size * this.s}px ${SERIF}`; c.textAlign = align; c.textBaseline = "middle"
    c.fillText(str, this.X(p[0]), this.Y(p[1]))
    c.globalAlpha = 1
  }
}
