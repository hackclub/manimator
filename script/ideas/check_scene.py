"""Runs a scene through manimator's own manim (app/assets/python/manim.py) the way the editor does, checks it, and
draws a contact sheet of its frames so you can see it without a browser.

    python3 script/ideas/check_scene.py path/to/scene.py [--sheet out.png] [--frames 12]

Prints one JSON object: ok, seconds, frames, bake_seconds, problems, sheet. Exits 1 if there are problems.
Problems: the scene raises, is shorter than 10 s or longer than 60 s (the shipped ones run 11-24 s: scene one is a
start, not the finished video), takes over 5 s to bake here (it re-bakes on every edit in the browser, and Pyodide is
slower), or puts text off the 14.2 × 8 frame. Shapes past the edge are only a warning: rain falling in from outside is fine. Text sizes are the shim's own guesses at the font,
so a sheet is close to the editor but not exact.
"""
import argparse
import json
import math
import os
import sys
import time

import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "app", "assets", "python"))
import manim  # noqa: E402
sys.path.insert(0, os.path.join(ROOT, "script", "tex"))
import node_tex  # noqa: E402

node_tex.install(manim)  # real LaTeX, as in the browser, when node is here to lay it out

W, H = 14.2, 8.0
HEADER = 15  # see the layout notes at the top of manim.py


def parse(data, lengths):
    """Frames as lists of items: (kind, stroke rgba, width, fill rgba, string index, reveal, points)."""
    frames, at = [], 0
    for n in lengths:
        f, items, i = data[at:at + n], [], 0
        while i < len(f):
            kind, _, count = int(f[i]), f[i + 1], int(f[i + 2])
            stroke, width, fill = f[i + 3:i + 7], f[i + 7], f[i + 8:i + 12]
            sidx, reveal = int(f[i + 12]), f[i + 13]
            pts = f[i + HEADER:i + HEADER + count * 2].reshape(-1, 2)
            items.append((kind, stroke, width, fill, sidx, reveal, pts))
            i += HEADER + count * 2
        frames.append(items)
        at += n
    return frames


def bake(source):
    chunks, strings = [], []

    def emit(data, lengths, meta):
        chunks.append((np.array(data, dtype=np.float32), np.array(lengths, dtype=np.int32)))
        strings.extend(json.loads(meta)["strings"])

    start = time.time()
    manim._run_user_scene(source, emit)
    took = time.time() - start
    frames = []
    for data, lengths in chunks:
        frames.extend(parse(data, lengths))
    return frames, strings, took


def overflow(frames, text):
    """How far text (or, with text=False, a shape) pokes past the frame's edge, at worst, and in which frame."""
    worst, when = 0.0, 0
    for k, items in enumerate(frames):
        for kind, stroke, width, fill, _, _, pts in items:
            if (kind == 1) != text or len(pts) == 0 or (stroke[3] <= 0.01 and fill[3] <= 0.01):
                continue
            out = max(np.abs(pts[:, 0]).max() - W / 2, np.abs(pts[:, 1]).max() - H / 2)
            if out > worst:
                worst, when = out, k
    return worst, when


def bezier(p, steps=12):
    out = []
    for c in range(0, len(p) - 3, 4):
        a, b, cc, d = p[c:c + 4]
        for s in range(steps + 1):
            t = s / steps
            out.append(tuple((1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t ** 2 * cc + t ** 3 * d))
    return out


def draw(items, strings, size=(568, 320)):
    from PIL import Image, ImageDraw, ImageFont

    img = Image.new("RGB", size, (0, 0, 0))
    d = ImageDraw.Draw(img, "RGBA")
    s = size[0] / W

    def xy(p):
        return (size[0] / 2 + p[0] * s, size[1] / 2 - p[1] * s)

    def rgba(c, a=None):
        return tuple(int(255 * max(0, min(1, v))) for v in c[:3]) + (int(255 * max(0, min(1, c[3] if a is None else a))),)

    for kind, stroke, width, fill, sidx, reveal, pts in items:
        if kind == 1:
            if fill[3] <= 0 or sidx >= len(strings):
                continue
            text = strings[sidx]
            text = text[:max(0, round(len(text) * reveal))]
            ul, dl = xy(pts[0]), xy(pts[3])
            h = max(6, abs(dl[1] - ul[1]))
            lines = max(1, text.count("\n") + 1)
            try:
                font = ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial.ttf", int(h / lines / 1.1))
            except OSError:
                font = ImageFont.load_default()
            d.multiline_text(ul, text, fill=rgba(fill), font=font)
            continue
        path = [xy(p) for p in bezier(pts)]
        if len(path) < 2:
            continue
        if fill[3] > 0.01 and len(path) > 2:
            d.polygon(path, fill=rgba(fill))
        if stroke[3] > 0.01 and width > 0:
            d.line(path, fill=rgba(stroke), width=max(1, int(width * s / 56)))
    return img


def sheet(frames, strings, path, count, fps=30):
    from PIL import Image, ImageDraw

    picks = [round(i * (len(frames) - 1) / max(1, count - 1)) for i in range(count)]
    cols = 4
    rows = math.ceil(len(picks) / cols)
    cell = (568, 320)
    out = Image.new("RGB", (cols * cell[0] + (cols + 1) * 6, rows * (cell[1] + 22) + 6), (40, 40, 40))
    d = ImageDraw.Draw(out)
    for n, k in enumerate(picks):
        x, y = 6 + (n % cols) * (cell[0] + 6), 6 + (n // cols) * (cell[1] + 22)
        out.paste(draw(frames[k], strings, cell), (x, y + 18))
        d.text((x, y + 2), f"{k / fps:.1f}s", fill=(200, 200, 200))
    out.save(path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("scene")
    ap.add_argument("--sheet")
    ap.add_argument("--frames", type=int, default=12)
    args = ap.parse_args()

    source = open(args.scene).read()
    report = {"ok": False, "problems": []}
    try:
        frames, strings, took = bake(source)
    except Exception as e:  # the scene's own error, as the editor would show it
        import traceback
        report["problems"].append("raised: " + "".join(traceback.format_exception_only(type(e), e)).strip())
        tb = [l for l in traceback.format_exc().splitlines() if "<scene>" in l]
        if tb:
            report["problems"].append("at " + tb[-1].strip())
        print(json.dumps(report))
        sys.exit(1)

    seconds = len(frames) / 30
    report.update(seconds=round(seconds, 1), frames=len(frames), bake_seconds=round(took, 1))
    report["warnings"] = []
    if seconds < 10:
        report["problems"].append(f"only {seconds:.1f} s long; aim for 15-40")
    if seconds > 60:
        report["problems"].append(f"{seconds:.0f} s long; scene one is a start, keep it under a minute")
    if took > 5:
        report["problems"].append(f"takes {took:.1f} s to bake; it re-bakes on every edit in the browser, keep it under 5")
    worst, when = overflow(frames, text=True)
    if worst > 0.3:
        report["problems"].append(f"text runs {worst:.2f} units off the frame at {when / 30:.1f} s")
    elif worst > 0.1:
        report["warnings"].append(f"text is {worst:.2f} units past the edge at {when / 30:.1f} s; the box is an estimate, check it")
    worst, when = overflow(frames, text=False)
    if worst > 0.15:
        report["warnings"].append(f"a shape pokes {worst:.2f} units off the frame at {when / 30:.1f} s")
    if args.sheet:
        sheet(frames, strings, args.sheet, args.frames)
        report["sheet"] = args.sheet
    report["ok"] = not report["problems"]
    print(json.dumps(report))
    sys.exit(0 if report["ok"] else 1)


if __name__ == "__main__":
    main()
