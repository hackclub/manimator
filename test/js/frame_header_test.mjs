import { test } from "node:test"
import assert from "node:assert/strict"
import { HEADER, F, walkItems } from "editor/frames"

// The float32 frame-buffer contract (manim.py emits it, frames.js/renderer.js read it). If HEADER, F, and manim.py's
// layout+emission ever disagree, every frame mis-strides and renders garbage with no error — so pin them here, and
// pin that walkItems (the stride) stays in step with the header length.

test("HEADER is the field count and F is a contiguous 0..HEADER-1 layout", () => {
  const idx = Object.values(F)
  assert.equal(idx.length, HEADER, "F must have exactly HEADER fields")
  assert.deepEqual([...idx].sort((a, b) => a - b), Array.from({ length: HEADER }, (_, i) => i),
    "F's indices must be 0..HEADER-1 with no gaps or repeats")
})

test("F names the fields at the positions manim.py's layout documents", () => {
  // Mirrors the layout comment at the top of manim.py: kind, src_line, n, stroke rgba, stroke_width, fill rgba,
  // string_index, reveal, font. A reorder on either side breaks this.
  assert.deepEqual(F, {
    KIND: 0, LINE: 1, N: 2,
    STROKE_R: 3, STROKE_G: 4, STROKE_B: 5, STROKE_A: 6, STROKE_W: 7,
    FILL_R: 8, FILL_G: 9, FILL_B: 10, FILL_A: 11,
    TEXT: 12, REVEAL: 13, FONT: 14,
  })
})

// Build one item's floats: HEADER header fields (point count derived from `points`) followed by its point pairs.
function item({ kind = 0, line = 0, points = [], fill = [0, 0, 0, 0], stroke = [0, 0, 0, 0], strokeW = 0, text = 0, reveal = 1, font = 0 }) {
  const n = points.length / 2
  const hdr = [kind, line, n, ...stroke, strokeW, ...fill, text, reveal, font]
  assert.equal(hdr.length, HEADER, "test item header must be HEADER long")
  return [...hdr, ...points]
}

test("walkItems strides by HEADER + n*2 and reads each item's kind/line/offset/n", () => {
  const a = item({ kind: 0, line: 5, points: [1, 2, 3, 4] })       // n=2 → 15 + 4 = 19 floats
  const b = item({ kind: 1, line: 9, points: [0, 0, 1, 0, 1, 1, 0, 1] }) // n=4 → 15 + 8 = 23 floats
  const frame = new Float32Array([...a, ...b])

  const got = [...walkItems(frame)]
  assert.equal(got.length, 2)
  assert.deepEqual(got[0], { kind: 0, line: 5, offset: HEADER, n: 2 })
  assert.deepEqual(got[1], { kind: 1, line: 9, offset: a.length + HEADER, n: 4 })
  // offset points at the first point pair, not the header:
  assert.equal(frame[got[0].offset], 1)
  assert.equal(frame[got[0].offset + 1], 2)
  assert.equal(frame[got[1].offset], 0)
})

test("walkItems consumes the buffer exactly, leaving nothing and over-reading nothing", () => {
  const a = item({ line: 1, points: [1, 1] })        // n=1 → 17
  const b = item({ line: 2, points: [2, 2, 3, 3] })  // n=2 → 19
  const frame = new Float32Array([...a, ...b])
  let consumed = 0
  for (const it of walkItems(frame)) consumed = it.offset + it.n * 2 // end of this item's points
  assert.equal(consumed, frame.length, "the last item's end must be exactly the buffer length")
})

test("an empty frame yields no items", () => {
  assert.deepEqual([...walkItems(new Float32Array(0))], [])
})
