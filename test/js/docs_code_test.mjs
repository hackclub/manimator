import { test } from "node:test"
import assert from "node:assert/strict"
import { parse, shown, lineText, source, headLines } from "docs/code"

test("parse extracts number knobs, word knobs, and key lines", () => {
  const lines = parse("c = Circle(radius=[[1.5:0.5:3.5]], color=[[BLUE|RED]])  #!\nself.play(Create(c))\n")
  assert.equal(lines.length, 2)
  assert.equal(lines[0].key, true)
  assert.equal(lines[1].key, false)
  assert.equal(lines[0].pieces[1].kind, "number")
  assert.equal(shown(lines[0].pieces[1]), "1.5")
  assert.equal(lines[0].pieces[3].kind, "word")
  assert.deepEqual(lines[0].pieces[3].words, ["BLUE", "RED"])
  assert.equal(lineText(lines[0]), "c = Circle(radius=1.5, color=BLUE)")
})

test("source wraps body lines in a Scene class with headLines offset", () => {
  const lines = parse("self.wait()\n")
  const out = source("Demo", lines)
  const split = out.split("\n")
  assert.equal(headLines, 5)
  assert.equal(split[headLines], "        self.wait()")
  assert.match(out, /class Demo\(Scene\):/)
})
