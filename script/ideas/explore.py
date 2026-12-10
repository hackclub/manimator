"""Builds an explorer page for every question card: the shipped ones, the library's and the candidates.

    python3 script/ideas/explore.py          # writes script/ideas/.cache/explorer.html and opens it

Shipped cards come from QUESTIONS in app/javascript/onboarding/sketches.js (read with node), library cards from
script/ideas/library/*/card.json with their scenes, candidates from script/ideas/candidates/*.json. Each card lists
its nearest neighbours (TF-IDF over title, mysteries and bets, as in build.py), so repeated math shows up.
Picks and skips are kept in the browser's localStorage.
"""
import collections, json, math, pathlib, re, subprocess, sys, webbrowser

ROOT = pathlib.Path(__file__).resolve().parents[2]
HERE = ROOT / "script/ideas"
OUT = HERE / ".cache/explorer.html"
STOP = set("a an the of and or to in on is it its as by for with that this into from at be are you your one two each "
           "then them they their how why what when which do does if i my me it's you're don't".split())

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
  return { slug: q.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""), title: q.title, name: q.name,
           area: null, number, facts: [],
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


def words(text):
    return [w for w in re.findall(r"[a-z0-9]+", text.lower()) if w not in STOP and len(w) > 1]


def neighbours(cards, top=4):
    docs = []
    for c in cards:
        parts = [c["title"], c["title"]] + [f"{w['whatif']} {w['mystery']} {w['search']}" for w in c["whatifs"]]
        parts += [f["claim"] for f in c.get("facts", [])]
        docs.append(words(" ".join(parts)))
    df = collections.Counter(w for d in docs for w in set(d))
    n = len(docs)
    vecs = []
    for d in docs:
        v = {w: c * math.log(n / df[w]) for w, c in collections.Counter(d).items()}
        norm = math.sqrt(sum(x * x for x in v.values())) or 1
        vecs.append({w: x / norm for w, x in v.items()})
    for i, c in enumerate(cards):
        sims = sorted(((sum(x * vecs[j].get(w, 0) for w, x in vecs[i].items()), j) for j in range(n) if j != i),
                      reverse=True)[:top]
        c["like"] = [{"id": cards[j]["id"], "score": round(s, 2)} for s, j in sims if s > 0.08]


def main():
    cards = shipped() + library() + candidates()
    seen = collections.Counter()
    for c in cards:
        base = f"{c['from']}:{c['slug']}"
        seen[base] += 1
        c["id"] = base if seen[base] == 1 else f"{base}-{seen[base]}"
    neighbours(cards)
    html = (HERE / "explorer.html").read_text().replace("/*CARDS*/[]", json.dumps(cards, ensure_ascii=False)
                                                         .replace("</", "<\\/"))
    OUT.write_text(html)
    print(f"{len(cards)} cards → {OUT.relative_to(ROOT)}")
    print(collections.Counter(c["from"] for c in cards))
    if "--no-open" not in sys.argv:
        webbrowser.open(OUT.as_uri())


if __name__ == "__main__":
    main()
