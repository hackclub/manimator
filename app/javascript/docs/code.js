// The docs' scene code (config/docs.yml): the inside of construct(), with marks for what you can change on the page.
//   [[1.5:0.5:3.5]]  a number to drag: start, least, most
//   [[BLUE|RED]]     a word to click through
//   ...  #!          the line the recipe is about
const KNOB = /\[\[(.+?)\]\]/g
const KEY = /\s+#!$/
const HEAD = name => ["from manim import *", "", "", `class ${name}(Scene):`, "    def construct(self):"]
const INDENT = "        "

function knob(text) {
  if (!text.includes(":")) {
    const words = text.split("|")
    return { kind: "word", words, value: words[0] }
  }
  const [start, min, max] = text.split(":")
  const decimals = start.includes(".") ? start.split(".")[1].length : 0
  return { kind: "number", value: Number(start), min: Number(min), max: Number(max), decimals, step: 10 ** -decimals }
}

export const shown = k => (k.kind === "number" ? k.value.toFixed(k.decimals) : k.value)

// Marked code as lines of pieces: { key, pieces: [string | knob] }.
export function parse(marked) {
  return marked.replace(/\s+$/, "").split("\n").map(raw => {
    const key = KEY.test(raw)
    const text = raw.replace(KEY, "")
    const pieces = []
    let at = 0
    for (const m of text.matchAll(KNOB)) {
      if (m.index > at) pieces.push(text.slice(at, m.index))
      pieces.push(knob(m[1]))
      at = m.index + m[0].length
    }
    if (at < text.length) pieces.push(text.slice(at))
    return { key, pieces }
  })
}

export const lineText = line => line.pieces.map(p => (typeof p === "string" ? p : shown(p))).join("")

// The whole file the engine runs and the editor opens. A body line n (from 0) is line n + headLines + 1 of it.
export const headLines = 5
export function source(name, lines) {
  const body = lines.map(l => { const t = lineText(l); return t ? INDENT + t : "" })
  return [...HEAD(name), ...body].join("\n") + "\n"
}
export const head = name => HEAD(name)
