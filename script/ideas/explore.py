"""Builds an explorer page for every question card: the shipped ones, the library's and the candidates.

    python3 script/ideas/explore.py          # writes script/ideas/.cache/explorer.html and opens it

It shows every card cards.py finds: shipped, library and candidates. Each card lists its nearest neighbours (TF-IDF
over its title, what-ifs and facts), so repeated math shows up.
Picks and skips are kept in the browser's localStorage.
"""
import collections, json, math, re, sys, webbrowser

from cards import ROOT, HERE, every

OUT = HERE / ".cache/explorer.html"
STOP = set("a an the of and or to in on is it its as by for with that this into from at be are you your one two each "
           "then them they their how why what when which do does if i my me it's you're don't".split())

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
    cards = every()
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
