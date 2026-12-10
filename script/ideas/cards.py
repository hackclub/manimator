"""Every question card, from wherever it lives:

- shipped: QUESTIONS in app/javascript/onboarding/sketches.js, the ones the story deals (read with node);
- library: script/ideas/library/<slug>/card.json, each with its three scenes;
- candidates: script/ideas/candidates/*.json, cards with no scenes yet.

Each card is in the card.json shape (scenes_brief.md), plus "from", which says where it came from.
"""
import json, pathlib, subprocess

ROOT = pathlib.Path(__file__).resolve().parents[2]
HERE = ROOT / "script/ideas"

SHIPPED_JS = r"""
const m = await import("file://" + process.argv[2])
const call = (f, ...a) => { try { return typeof f === "function" ? f(...a) : f } catch { return null } }
// "{v}" stands for the slider's value; a function that can't take it (feet and inches) gets a table of every value
const text = (f, range) => {
  const t = call(f, "{v}")
  if (typeof f !== "function" || (t && t.includes("{v}") && !t.includes("NaN"))) return t
  const table = {}
  for (let v = range[0]; v <= range[1] + 1e-9; v = +(v + range[2]).toFixed(6)) table[v] = call(f, v)
  return table
}
const out = m.QUESTIONS.map(q => {
  const guess = call(q.code[1], "")
  const number = { var: q.code[0].replace(/\s*=.*$/, ""), guess, note: q.code[3] || "", range: q.range,
                   ask: text(q.ask, q.range), go: q.go, unit: text(q.unit, q.range) }
  return { slug: q.slug, title: q.title, name: q.name, area: q.area, concepts: q.concepts, explain: q.explain,
           number, facts: [],
           whatifs: q.whatifs.map(([mode, whatif, mystery, search, bet, next, own]) => ({
             mode, whatif, mystery, search, next,
             bet: { q: bet[0], sides: [bet[1], bet[2]], answer: null },
             own: own ? { var: own.code ? own.code[0].replace(/\s*=.*$/, "") : number.var,
                          guess: own.code ? call(own.code[1]) : call(q.code[1], mode),
                          range: own.range || q.range, ask: text(own.ask, own.range || q.range) } : null })) }
})
console.log(JSON.stringify(out))
"""


def shipped():
    js = HERE / ".cache/shipped.mjs"
    js.parent.mkdir(exist_ok=True)
    js.write_text(SHIPPED_JS)
    run = subprocess.run(["node", str(js), str(ROOT / "app/javascript/onboarding/sketches.js")],
                         capture_output=True, text=True, check=True)
    cards = json.loads(run.stdout)
    for c in cards:
        c["from"] = "shipped"
    return cards


def library():
    cards = []
    for path in sorted(HERE.glob("library/*/card.json")):
        c = json.load(open(path))
        c["from"] = "library"
        c["scenes"] = {p.stem: p.read_text() for p in sorted(path.parent.glob("*.py"))}
        cards.append(c)
    return cards


def candidates():
    cards = []
    for path in sorted(HERE.glob("candidates/*.json")):
        for c in json.load(open(path)):
            c["from"] = f"candidates/{path.stem}"
            cards.append(c)
    return cards


def every():
    return shipped() + library() + candidates()
