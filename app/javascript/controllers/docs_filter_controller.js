import { Controller } from "@hotwired/stimulus"

// The filter at the top of the docs pane: shows the recipes whose title or description has every word typed. When none
// has, and a word typed is a slip from one the recipes use (circel, squre, arow), it offers the search spelled right.
// Words are what's between punctuation, so a bit of code pasted in (Circle(, self.play() finds what it names, and an
// everyday word for something the recipes call otherwise (bigger, spin, disappear) finds theirs.
const SAME = {
  bigger: ["scale", "resize"], larger: ["scale", "resize"], smaller: ["scale", "resize"], shrink: ["scale", "resize"],
  enlarge: ["scale", "resize"], spin: ["rotate"], turn: ["rotate"], twist: ["rotate"],
  grey: ["colour"], gray: ["colour"], paint: ["colour"],
  disappear: ["remove", "hide"], vanish: ["remove", "hide"], delete: ["remove", "hide"], erase: ["remove", "hide"],
  appear: ["show"], slide: ["move"], pause: ["wait"], faster: ["speed"], slower: ["speed", "slow"], type: ["write"],
}
const IGNORED = new Set(["self", "the", "a", "an", "to", "how", "do", "i", "make"])

// A word typed matches the start of a word in the recipe (circ finds Circle; graph doesn't find Paragraph), where a
// name's parts count as words too (the page adds "grow from center" for GrowFromCenter, so center and tex still work)
function hasWord(item, w) {
  const words = item.starts ??= " " + item.dataset.words.replace(/[^a-z0-9]+/g, " ")
  return [w, ...(SAME[w] ?? [])].some(s => words.includes(" " + s))
}

export default class extends Controller {
  static targets = ["input", "item", "group", "none"]

  filter() {
    const typed = this.inputTarget.value.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
    const words = typed.filter(w => !IGNORED.has(w)).length ? typed.filter(w => !IGNORED.has(w)) : typed
    let shown = 0
    for (const item of this.itemTargets) {
      item.hidden = !words.every(w => hasWord(item, w))
      if (!item.hidden) shown++
    }
    for (const group of this.groupTargets) group.hidden = !group.querySelector("[data-docs-filter-target=item]:not([hidden])")
    if (this.hasNoneTarget) {
      this.noneTarget.hidden = shown > 0
      if (!shown) this.sayNone(words)
    }
  }

  sayNone(words) {
    const none = this.noneTarget
    none.replaceChildren("No recipe matches.")
    const vocab = this.vocab ??= new Set(this.itemTargets.flatMap(i => i.dataset.words.split(/[^a-z0-9]+/)).filter(w => w.length > 2))
    // Each word in turn: as typed if some recipe has it, else the nearest that still leaves a recipe with all so far
    let changed = false
    const fixed = []
    const fits = ws => this.itemTargets.some(i => ws.every(w => hasWord(i, w)))
    for (const w of words) {
      if (fits([...fixed, w])) { fixed.push(w); continue }
      const near = nearest(w, vocab).find(v => fits([...fixed, v]))
      if (near) changed = true
      fixed.push(near ?? w)
    }
    const query = fixed.join(" ")
    if (!changed || !fits(fixed)) return
    const b = document.createElement("button")
    b.type = "button"
    b.className = "docs__suggest"
    b.textContent = query
    b.addEventListener("click", () => {
      this.inputTarget.value = query
      this.filter()
      this.inputTarget.focus()
    })
    none.replaceChildren("No recipe matches. Did you mean ", b, "?")
  }
}

// The words in vocab one slip away (two for longer words: a letter added, dropped, changed, or two swapped), nearest
// first, and of those the longer (a letter left out is the likelier slip: arow is arrow before it's row)
function nearest(word, vocab) {
  if (word.length < 3) return []
  const most = word.length > 4 ? 2 : 1
  const found = []
  for (const v of vocab) {
    if (Math.abs(v.length - word.length) > most) continue
    const d = distance(word, v)
    if (d <= most) found.push([d, v])
  }
  return found.sort((a, b) => a[0] - b[0] || b[1].length - a[1].length).map(([, v]) => v)
}

function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
    }
  }
  return d[a.length][b.length]
}
