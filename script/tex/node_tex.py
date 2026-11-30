"""Gives manim.py real LaTeX outside the browser, for the checkers: runs script/tex/serve.mjs in node and hands
manim its answer. Without node, manim keeps its plain-text fallback.

    import node_tex; node_tex.install(manim)
"""
import atexit
import json
import os
import shutil
import subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
_proc = None


def _ask(tex):
    global _proc
    if _proc is None or _proc.poll() is not None:
        _proc = subprocess.Popen(["node", os.path.join(HERE, "serve.mjs")], stdin=subprocess.PIPE,
                                 stdout=subprocess.PIPE, text=True)
        atexit.register(_proc.kill)
    _proc.stdin.write(json.dumps(tex) + "\n")
    _proc.stdin.flush()
    return _proc.stdout.readline()


def install(manim):
    if shutil.which("node"):
        manim._set_tex_renderer(_ask)
