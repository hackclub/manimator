"""Writes db/seeds/ideas.json, the ideas table (Idea.import!), from every question card (cards.py).

    python3 script/ideas/build.py

Only what the platform uses goes in: the question, what part of life it's from, the math it runs on, what the video
explains and the three what-ifs. Scenes, sliders and facts stay with the cards.
"""
import json

from cards import ROOT, every

KEEP = ["slug", "title", "name", "area", "concepts", "explain", "whatifs"]
WHATIF = ["mode", "whatif", "mystery", "search", "bet", "next"]


def main():
    ideas, seen = [], set()
    for card in every():
        assert card["slug"] not in seen, f"two cards are {card['slug']}"
        assert card.get("concepts") and card.get("explain"), f"{card['slug']} has no concepts or explain"
        seen.add(card["slug"])
        idea = {k: card[k] for k in KEEP}
        idea["whatifs"] = [{k: w[k] for k in WHATIF} for w in card["whatifs"]]
        ideas.append(idea)
    out = ROOT / "db/seeds/ideas.json"
    out.write_text(json.dumps(ideas, indent=1, ensure_ascii=False) + "\n")
    print(f"{len(ideas)} ideas → {out.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
