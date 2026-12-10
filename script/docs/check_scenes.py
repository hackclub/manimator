"""Bakes every scene on the docs pages (config/docs.yml) in manimator's own manim, the way the page does, with every
draggable number at its start, its least and its most, and every clickable word at each of its choices.

    python3 script/docs/check_scenes.py [--sheets dir] [file.yml]

The file is config/docs.yml unless you name another: a demo (config/demos/*.yml) is checked the same way, its
problem and each of its tools.

Prints one line a scene: how long it runs, how long it took to bake, and anything wrong (it raises, text runs off the
frame, or it bakes too slowly to feel live). Exits 1 if any scene has a problem. --sheets draws a contact sheet of
each scene at its starting numbers.
"""
import argparse
import os
import re
import sys

import yaml

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "script", "ideas"))
from check_scene import bake, overflow, sheet  # noqa: E402

KNOB = re.compile(r"\[\[([^\[\]]+)\]\]")
SLOW = 4.0  # seconds to bake here; Pyodide is a few times slower, and the page re-bakes as you drag


def scenes(doc):
    for group in doc["groups"]:
        for recipe in group["recipes"]:
            name = "".join(w.capitalize() for w in recipe["id"].split("-")) + "Scene"
            name = (name, recipe.get("scene", "Scene"))
            yield recipe["id"], name, recipe["code"]
            for i, t in enumerate(recipe.get("tries", [])):
                yield f"{recipe['id']}/try{i + 1}", name, t["code"]


def choices(knob):
    """What a knob can be: [start, least, most] for a number, every word for a word."""
    return knob.split(":")[:3] if ":" in knob else knob.split("|")


def versions(code):
    """The scene at its start, then with each knob in turn at each of its other values."""
    knobs = KNOB.findall(code)
    start = [choices(k)[0] for k in knobs]
    yield "start", start
    for i, k in enumerate(knobs):
        for value in choices(k)[1:]:
            yield f"{k} = {value}", start[:i] + [value] + start[i + 1:]


def source(name, code, values):
    values = iter(values)
    body = KNOB.sub(lambda m: next(values), code)
    body = "\n".join(re.sub(r"\s+#!$", "", line) for line in body.rstrip().split("\n"))
    indented = "\n".join("        " + line if line else "" for line in body.split("\n"))
    name, base = name
    return f"from manim import *\n\n\nclass {name}({base}):\n    def construct(self):\n{indented}\n"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--sheets")
    ap.add_argument("file", nargs="?", default=os.path.join(ROOT, "config", "docs.yml"))
    args = ap.parse_args()
    doc = yaml.safe_load(open(args.file))
    if "groups" not in doc:
        doc = {"groups": [{"recipes": [doc["problem"], *doc["tools"]]}]}
    bad = 0
    for path, name, code in scenes(doc):
        problems, seconds, slowest = [], 0, 0
        for label, values in versions(code):
            try:
                frames, strings, took = bake(source(name, code, values))
            except Exception as e:
                problems.append(f"[{label}] raised {type(e).__name__}: {e}")
                continue
            slowest = max(slowest, took)
            if label == "start":
                seconds = len(frames) / 30
                if args.sheets:
                    os.makedirs(args.sheets, exist_ok=True)
                    sheet(frames, strings, os.path.join(args.sheets, path.replace("/", "-") + ".png"), 8)
            worst, when = overflow(frames, text=True)
            if worst > 0.3:
                problems.append(f"[{label}] text runs {worst:.2f} off the frame at {when / 30:.1f} s")
            worst, when = overflow(frames, text=False)
            if worst > 0.5 and not path.startswith(("field-dots", "camera")):
                problems.append(f"[{label}] a shape runs {worst:.2f} off the frame at {when / 30:.1f} s")
        if slowest > SLOW:
            problems.append(f"takes {slowest:.1f} s to bake")
        bad += bool(problems)
        print(f"{'ok ' if not problems else 'BAD'} {path:28} {seconds:5.1f} s long, bakes in {slowest:.2f} s")
        for p in problems:
            print("      " + p)
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
