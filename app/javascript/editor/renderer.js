import { HEADER, F, walkItems } from "editor/frames"
// Header field indices as locals (zero-cost in the per-item draw loops); see F's layout in editor/frames.
const { STROKE_R, STROKE_G, STROKE_B, STROKE_A, STROKE_W, FILL_R, FILL_G, FILL_B, FILL_A, TEXT, REVEAL, FONT } = F

const FRAME_HEIGHT = 8
const FRAME_WIDTH = (FRAME_HEIGHT * 16) / 9
const FONTS = [
  `"Computer Modern Serif", "Latin Modern Roman", "Times New Roman", serif`,
  `"Computer Modern Serif", "Latin Modern Math", "STIX Two Math", "Times New Roman", serif`,
  `ui-monospace, "SF Mono", Menlo, Consolas, monospace`,
]
const FONT_STYLE = ["", "italic ", ""]

function rgba(r, g, b, a) {
  return `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${a})`
}

// Draws baked frames to a 2D canvas, in Manim's coordinate system.
export class Renderer {
  scale = 1 // device px per Manim unit
  dpr = 1
  widthCache = new Map()
  fonts = [...FONTS] // per instance, so a style can swap the body font (index 0) without touching another canvas

  constructor(canvas) {
    this.canvas = canvas
    this.ctx = canvas.getContext("2d", { alpha: false })
  }

  // The body font (plain Text, index 0) for a styled render: a CSS family string, or empty for the serif default.
  // Math (index 1) and code (index 2) keep their fixed families. Clears the width cache, since widths change with it.
  setBodyFont(cssFamily) {
    const next = cssFamily || FONTS[0]
    if (this.fonts[0] === next) return
    this.fonts[0] = next
    this.widthCache.clear()
  }

  resize(cssWidth, cssHeight) {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2)
    this.canvas.style.width = `${cssWidth}px`
    this.canvas.style.height = `${cssHeight}px`
    this.canvas.width = Math.round(cssWidth * this.dpr)
    this.canvas.height = Math.round(cssHeight * this.dpr)
    this.scale = this.canvas.width / FRAME_WIDTH
  }

  // An exact size in pixels, for a canvas that's never on screen (an export)
  resizePixels(width, height) {
    this.dpr = 1
    this.canvas.width = width
    this.canvas.height = height
    this.scale = width / FRAME_WIDTH
  }

  toUnits() {
    const s = this.scale
    this.ctx.setTransform(s, 0, 0, -s, this.canvas.width / 2, this.canvas.height / 2)
  }

  // Canvas-pixel coords of a Manim point.
  px(x, y) {
    return [x * this.scale + this.canvas.width / 2, -y * this.scale + this.canvas.height / 2]
  }

  *items(frame) {
    yield* walkItems(frame) // the stride lives in editor/frames (walkItems), golden-tested there
  }

  // A copy of a frame with everything made on a line moved, turned or scaled (a value being scrubbed, shown before the
  // scene has baked again): { dx, dy } units, { turn } radians anticlockwise, or { scale }, about its middle
  adjusted(frame, line, { dx = 0, dy = 0, turn = 0, scale = 1 }) {
    const f = frame.slice()
    const mine = [...this.items(f)].filter(it => it.line === line)
    if (!mine.length) return f
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const it of mine) for (let i = 0; i < it.n; i++) {
      const x = f[it.offset + i * 2], y = f[it.offset + i * 2 + 1]
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y)
    }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cos = Math.cos(turn), sin = Math.sin(turn)
    for (const it of mine) for (let i = 0; i < it.n; i++) {
      const o = it.offset + i * 2
      const x = (f[o] - cx) * scale, y = (f[o + 1] - cy) * scale
      f[o] = cx + x * cos - y * sin + dx
      f[o + 1] = cy + x * sin + y * cos + dy
    }
    return f
  }

  tracePath(target, f, off, n) {
    let sx = 0, sy = 0, px = 0, py = 0
    for (let i = 0; i + 3 < n; i += 4) {
      const o = off + i * 2
      const x0 = f[o], y0 = f[o + 1]
      if (i === 0 || Math.abs(x0 - px) > 1e-4 || Math.abs(y0 - py) > 1e-4) {
        if (i > 0 && Math.abs(px - sx) < 1e-4 && Math.abs(py - sy) < 1e-4) target.closePath()
        target.moveTo(x0, y0)
        sx = x0
        sy = y0
      }
      target.bezierCurveTo(f[o + 2], f[o + 3], f[o + 4], f[o + 5], f[o + 6], f[o + 7])
      px = f[o + 6]
      py = f[o + 7]
    }
    if (n >= 4 && Math.abs(px - sx) < 1e-4 && Math.abs(py - sy) < 1e-4) target.closePath()
  }

  draw(frame, strings, background, hl) {
    const { ctx } = this
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = background
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height)
    if (!frame) return
    ctx.lineJoin = "round"
    ctx.lineCap = "round"
    const overlays = []
    for (const it of this.items(frame)) {
      const h = it.offset - HEADER
      if (it.kind === 1) this.drawText(frame, h, it, strings)
      else {
        this.toUnits()
        ctx.beginPath()
        this.tracePath(ctx, frame, it.offset, it.n)
        if (frame[h + FILL_A] > 0) {
          ctx.fillStyle = rgba(frame[h + FILL_R], frame[h + FILL_G], frame[h + FILL_B], frame[h + FILL_A])
          ctx.fill("evenodd")
        }
        if (frame[h + STROKE_A] > 0 && frame[h + STROKE_W] > 0) {
          ctx.strokeStyle = rgba(frame[h + STROKE_R], frame[h + STROKE_G], frame[h + STROKE_B], frame[h + STROKE_A])
          ctx.lineWidth = frame[h + STROKE_W] * 0.01
          ctx.stroke()
        }
      }
      if (it.line && it.line === hl.hoverLine) overlays.push(it) // only what the pointer is resting on
    }
    for (const it of overlays) this.drawOverlay(frame, it, true)
    if (hl.focus?.line && hl.focus.line === hl.overLine) this.drawFocus(frame, hl.focus) // a menu's thing, while its clip is under the pointer
  }

  // The thing a timeline menu is changing: a box around everything made on its line, and a tag naming what changes
  drawFocus(frame, { line, label }) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    const take = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y) }
    for (const it of this.items(frame)) {
      if (it.line !== line) continue
      if (it.kind === 1) {
        const m = this.textMetrics(frame, it)
        const r = Math.hypot(m.w, m.h) / 2
        take(m.cx - r * Math.abs(Math.cos(m.angle)) - m.h / 2 * Math.abs(Math.sin(m.angle)), m.cy - m.h / 2)
        take(m.cx + m.w / 2, m.cy + m.h / 2)
        take(m.cx - m.w / 2, m.cy - m.h / 2)
      } else {
        for (let i = 0; i < it.n; i++) {
          const [x, y] = this.px(frame[it.offset + i * 2], frame[it.offset + i * 2 + 1])
          take(x, y)
        }
      }
    }
    if (x0 === Infinity) return // not on screen at this moment
    const { ctx } = this
    const d = this.dpr, pad = 7 * d
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.strokeStyle = "rgba(88, 196, 221, 0.95)"
    ctx.lineWidth = 1.5 * d
    ctx.setLineDash([5 * d, 4 * d])
    ctx.beginPath()
    ctx.roundRect(x0 - pad, y0 - pad, x1 - x0 + pad * 2, y1 - y0 + pad * 2, 6 * d)
    ctx.stroke()
    if (label) {
      ctx.setLineDash([])
      ctx.font = `${12 * d}px ui-monospace, "SF Mono", Menlo, Consolas, monospace`
      const tw = ctx.measureText(label).width, th = 20 * d, tp = 7 * d
      const w = tw + tp * 2
      // Above the box, or under it if there's no room above; kept inside the frame sideways
      let ty = y0 - pad - th - 4 * d
      if (ty < 2 * d) ty = Math.min(this.canvas.height - th - 2 * d, y1 + pad + 4 * d)
      const tx = Math.max(2 * d, Math.min(this.canvas.width - w - 2 * d, x0 - pad))
      ctx.fillStyle = "rgba(88, 196, 221, 0.95)"
      ctx.beginPath()
      ctx.roundRect(tx, ty, w, th, 5 * d)
      ctx.fill()
      ctx.fillStyle = "#0e0f11"
      ctx.textBaseline = "middle"
      ctx.fillText(label, tx + tp, ty + th / 2 + d)
    }
    ctx.restore()
  }

  textMetrics(frame, it) {
    const o = it.offset
    const [ulx, uly] = this.px(frame[o], frame[o + 1])
    const [urx, ury] = this.px(frame[o + 2], frame[o + 3])
    const [dlx, dly] = this.px(frame[o + 6], frame[o + 7])
    const w = Math.hypot(urx - ulx, ury - uly)
    const h = Math.hypot(dlx - ulx, dly - uly)
    const angle = Math.atan2(ury - uly, urx - ulx)
    const cx = (urx + dlx) / 2
    const cy = (ury + dly) / 2
    return { w, h, angle, cx, cy }
  }

  measure(text, font) {
    const key = font + "|" + text
    let w = this.widthCache.get(key)
    if (w === undefined) {
      this.ctx.font = `${FONT_STYLE[font]}100px ${this.fonts[font]}`
      w = this.ctx.measureText(text).width / 100
      if (this.widthCache.size > 5000) this.widthCache.clear()
      this.widthCache.set(key, w)
    }
    return w
  }

  drawText(frame, h, it, strings) {
    const { ctx } = this
    const text = strings[frame[h + TEXT]] ?? ""
    const reveal = frame[h + REVEAL]
    const font = frame[h + FONT] | 0
    const m = this.textMetrics(frame, it)
    if (m.w < 0.5 || m.h < 0.5) return
    const lines = text.split("\n")
    const em = m.h / (1 + 1.25 * (lines.length - 1))
    const natural = Math.max(...lines.map((l) => this.measure(l, font))) * em || 1
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.save()
    ctx.translate(m.cx, m.cy)
    ctx.rotate(m.angle)
    if (reveal < 1) {
      ctx.beginPath()
      ctx.rect(-m.w / 2, -m.h / 2 - em, m.w * reveal, m.h + 2 * em)
      ctx.clip()
    }
    ctx.scale(m.w / natural, 1)
    ctx.font = `${FONT_STYLE[font]}${em}px ${this.fonts[font]}`
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.fillStyle = rgba(frame[h + FILL_R], frame[h + FILL_G], frame[h + FILL_B], frame[h + FILL_A])
    lines.forEach((l, i) => ctx.fillText(l, 0, -m.h / 2 + em / 2 + i * em * 1.25))
    ctx.restore()
  }

  drawOverlay(frame, it, strong) {
    const { ctx } = this
    ctx.save()
    ctx.setLineDash(strong ? [] : [6 * this.dpr, 5 * this.dpr])
    ctx.strokeStyle = strong ? "rgba(244, 211, 69, 0.95)" : "rgba(244, 211, 69, 0.55)"
    if (it.kind === 1) {
      const m = this.textMetrics(frame, it)
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.translate(m.cx, m.cy)
      ctx.rotate(m.angle)
      ctx.lineWidth = 1.5 * this.dpr
      ctx.strokeRect(-m.w / 2 - 4, -m.h / 2 - 4, m.w + 8, m.h + 8)
    } else {
      this.toUnits()
      ctx.beginPath()
      this.tracePath(ctx, frame, it.offset, it.n)
      ctx.lineWidth = ((strong ? 2.5 : 1.5) * this.dpr) / this.scale
      ctx.setLineDash(strong ? [] : [(6 * this.dpr) / this.scale, (5 * this.dpr) / this.scale])
      ctx.stroke()
    }
    ctx.restore()
  }

  // Source line of the topmost item under a CSS-pixel position, or null.
  hitTest(frame, cssX, cssY) {
    if (!frame) return null
    const x = cssX * this.dpr
    const y = cssY * this.dpr
    const { ctx } = this
    const all = [...this.items(frame)]
    for (let i = all.length - 1; i >= 0; i--) {
      const it = all[i]
      if (!it.line) continue
      const h = it.offset - HEADER
      if (it.kind === 1) {
        const m = this.textMetrics(frame, it)
        const dx = x - m.cx, dy = y - m.cy
        const lx = dx * Math.cos(-m.angle) - dy * Math.sin(-m.angle)
        const ly = dx * Math.sin(-m.angle) + dy * Math.cos(-m.angle)
        if (Math.abs(lx) <= m.w / 2 + 4 && Math.abs(ly) <= m.h / 2 + 4) return it.line
        continue
      }
      const path = new Path2D()
      this.tracePath(path, frame, it.offset, it.n)
      this.toUnits()
      if (frame[h + FILL_A] > 0.05 && ctx.isPointInPath(path, x, y, "evenodd")) return it.line
      ctx.lineWidth = Math.max(frame[h + STROKE_W] * 0.01, (10 * this.dpr) / this.scale)
      if (frame[h + STROKE_A] > 0.05 && ctx.isPointInStroke(path, x, y)) return it.line
    }
    return null
  }
}
