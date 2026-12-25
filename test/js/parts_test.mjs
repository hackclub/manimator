import { test } from "node:test"
import assert from "node:assert/strict"
import { PART, partsOf } from "editor/parts"

test("PART matches section heading comments", () => {
  assert.equal("    # ── The setup  ".match(PART)?.[1], "The setup")
  assert.equal("# plain comment".match(PART), null)
})

test("partsOf splits a scene into named parts and trims trailing blanks", () => {
  const lines = [
    "class S(Scene):",
    "  # ── First",
    "  a = Circle()",
    "",
    "  # ── Second",
    "  self.play(Create(a))",
    "  self.wait()",
    "",
  ]
  assert.deepEqual(partsOf(lines), [
    { name: "First", heading: 1, start: 2, end: 2, lines: 1 },
    { name: "Second", heading: 4, start: 5, end: 6, lines: 2 },
  ])
})

test("partsOf returns empty list when there are no headings", () => {
  assert.deepEqual(partsOf(["a = 1", "b = 2"]), [])
})
