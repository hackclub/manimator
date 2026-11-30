// TeX to outlines: MathJax's TeX input and SVG output, run without a DOM (its "lite" adaptor) so it works in a web
// worker and in node. texToPaths(tex) lays the expression out and returns its glyphs and rules as cubic béziers.
// Built into vendor/javascript/tex_paths.js by script/tex/build.sh (there is no JS build otherwise).
import { mathjax } from "mathjax-full/js/mathjax.js"
import { TeX } from "mathjax-full/js/input/tex.js"
import { SVG } from "mathjax-full/js/output/svg.js"
import { liteAdaptor } from "mathjax-full/js/adaptors/liteAdaptor.js"
import { RegisterHTMLHandler } from "mathjax-full/js/handlers/html.js"
import "mathjax-full/js/input/tex/base/BaseConfiguration.js"
import "mathjax-full/js/input/tex/ams/AmsConfiguration.js"
import "mathjax-full/js/input/tex/newcommand/NewcommandConfiguration.js"
import "mathjax-full/js/input/tex/boldsymbol/BoldsymbolConfiguration.js"
import "mathjax-full/js/input/tex/textmacros/TextMacrosConfiguration.js"

const adaptor = liteAdaptor()
RegisterHTMLHandler(adaptor)
const tex = new TeX({ packages: ["base", "ams", "newcommand", "boldsymbol", "textmacros"], formatError: (jax, err) => { throw err } })
const html = mathjax.document("", { InputJax: tex, OutputJax: new SVG({ fontCache: "none" }) })

const IDENTITY = [1, 0, 0, 1, 0, 0]
// a then b, both [a b c d e f] as in SVG's matrix()
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]]

function matrixOf(transform) {
  let m = IDENTITY
  for (const [, name, args] of (transform || "").matchAll(/(\w+)\(([^)]*)\)/g)) {
    const v = args.split(/[\s,]+/).filter(Boolean).map(Number)
    if (name === "translate") m = mul(m, [1, 0, 0, 1, v[0], v[1] ?? 0])
    else if (name === "scale") m = mul(m, [v[0], 0, 0, v[1] ?? v[0], 0, 0])
    else if (name === "matrix") m = mul(m, v)
  }
  return m
}

// An SVG path as cubic béziers: a flat list of x, y, four points a curve.
function cubics(d) {
  const out = []
  const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e-?\d+)?/g) || []
  let i = 0, x = 0, y = 0, sx = 0, sy = 0, px = 0, py = 0, last = ""
  const num = () => Number(tokens[i++])
  const line = (x1, y1) => { out.push(x, y, x + (x1 - x) / 3, y + (y1 - y) / 3, x + 2 * (x1 - x) / 3, y + 2 * (y1 - y) / 3, x1, y1); x = x1; y = y1 }
  const quad = (cx, cy, x1, y1) => { out.push(x, y, x + 2 * (cx - x) / 3, y + 2 * (cy - y) / 3, x1 + 2 * (cx - x1) / 3, y1 + 2 * (cy - y1) / 3, x1, y1); px = cx; py = cy; x = x1; y = y1 }
  let cmd = ""
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) cmd = tokens[i++]
    const rel = cmd === cmd.toLowerCase() && cmd !== "z", ox = rel ? x : 0, oy = rel ? y : 0
    switch (cmd.toUpperCase()) {
      case "M": x = ox + num(); y = oy + num(); sx = x; sy = y; cmd = rel ? "l" : "L"; break
      case "L": line(ox + num(), oy + num()); break
      case "H": line(ox + num(), y); break
      case "V": line(x, oy + num()); break
      case "C": { const a = ox + num(), b = oy + num(), c = ox + num(), e = oy + num(), f = ox + num(), g = oy + num(); out.push(x, y, a, b, c, e, f, g); px = c; py = e; x = f; y = g; break }
      case "S": { const a = last === "C" ? 2 * x - px : x, b = last === "C" ? 2 * y - py : y, c = ox + num(), e = oy + num(), f = ox + num(), g = oy + num(); out.push(x, y, a, b, c, e, f, g); px = c; py = e; x = f; y = g; break }
      case "Q": quad(ox + num(), oy + num(), ox + num(), oy + num()); break
      case "T": quad(last === "Q" ? 2 * x - px : x, last === "Q" ? 2 * y - py : y, ox + num(), oy + num()); break
      case "Z": if (x !== sx || y !== sy) line(sx, sy); break
      default: throw new Error(`path command ${cmd}`)
    }
    last = { S: "C", T: "Q" }[cmd.toUpperCase()] || cmd.toUpperCase()
  }
  return out
}

// The glyphs and rules of a TeX expression, in reading order: each a flat list of cubic béziers, in ems, y up.
// Throws TeX's own message when the expression doesn't parse.
export function texToPaths(source, display = true) {
  const svg = adaptor.firstChild(html.convert(source, { display }))
  const shapes = []
  const walk = (node, m) => {
    if (adaptor.kind(node) === "#text") return
    const kind = adaptor.kind(node)
    if (kind === "defs" || kind === "title") return
    m = mul(m, matrixOf(adaptor.getAttribute(node, "transform")))
    let flat = null
    if (kind === "path") flat = cubics(adaptor.getAttribute(node, "d"))
    else if (kind === "rect") {
      const [x, y, w, h] = ["x", "y", "width", "height"].map(k => Number(adaptor.getAttribute(node, k) || 0))
      flat = cubics(`M${x} ${y}H${x + w}V${y + h}H${x}Z`)
    } else if (kind === "text") throw new Error(`no glyph for "${adaptor.textContent(node)}"`)
    if (flat && flat.length) {
      for (let k = 0; k < flat.length; k += 2) {
        const px = flat[k], py = flat[k + 1]
        flat[k] = Math.round(m[0] * px + m[2] * py + m[4]) / 1000
        flat[k + 1] = Math.round(m[1] * px + m[3] * py + m[5]) / 1000
      }
      shapes.push(flat)
    }
    for (const child of adaptor.childNodes(node)) walk(child, m)
  }
  // The outer <svg> flips y (its <g> has scale(1,-1)); we want y up, so start from a flip that cancels it
  walk(svg, [1, 0, 0, -1, 0, 0])
  return shapes
}
