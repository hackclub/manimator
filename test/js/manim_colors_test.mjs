import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { resolve, dirname } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const MANIM_PY = readFileSync(resolve(ROOT, "app/assets/python/manim.py"), "utf8")

test("manim.py defines Manim GREY_A..E, GRAY_A..E, and GREY_BROWN/GRAY_BROWN constants", () => {
  const expected = {
    GREY_A: "#DDDDDD", GRAY_A: "#DDDDDD",
    GREY_B: "#BBBBBB", GRAY_B: "#BBBBBB",
    GREY_C: "#888888", GRAY_C: "#888888",
    GREY_D: "#444444", GRAY_D: "#444444",
    GREY_E: "#222222", GRAY_E: "#222222",
    GREY_BROWN: "#736357", GRAY_BROWN: "#736357",
  }
  const found = {}
  for (const line of MANIM_PY.split("\n")) {
    const m = /^([A-Z0-9_]+(?:\s*=\s*[A-Z0-9_]+)*)\s*=\s*"(#[0-9A-Fa-f]{6})"/.exec(line.trim())
    if (!m) continue
    for (const name of m[1].split("=").map(s => s.trim())) found[name] = m[2].toUpperCase()
  }
  for (const [name, hex] of Object.entries(expected)) {
    assert.equal(found[name], hex, `expected ${name} = ${hex} in app/assets/python/manim.py`)
  }
})
