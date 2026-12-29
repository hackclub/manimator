// spread() orders the idea-step's proof questions: a shuffle, but spread so a crowded area doesn't clump at the front.
import { test } from "node:test"
import assert from "node:assert/strict"
import { spread } from "onboarding/question_order"

const make = (area, n) => Array.from({ length: n }, (_, i) => ({ area, slug: `${area}${i}` }))
const multiset = qs => qs.map(q => q.slug).sort()

test("spread returns a permutation of its input (every question, once)", () => {
  const input = [...make("algebra", 3), ...make("geometry", 4), ...make("calculus", 2), ...make("stats", 5), ...make("number", 1)]
  const out = spread(input)
  assert.equal(out.length, input.length)
  assert.deepEqual(multiset(out), multiset(input))
})

test("spread takes from the four largest area-piles first, so the first four are four distinct areas", () => {
  // Five areas, each with several questions: the opening round pulls one from each of the four biggest piles.
  const input = [...make("a", 5), ...make("b", 5), ...make("c", 5), ...make("d", 5), ...make("e", 5)]
  const first4 = spread(input).slice(0, 4).map(q => q.area)
  assert.equal(new Set(first4).size, 4, "first four come from four different areas")
})

test("spread handles a single area (nothing to spread) without dropping or duplicating", () => {
  const input = make("only", 6)
  assert.deepEqual(multiset(spread(input)), multiset(input))
})

test("spread handles an empty list", () => {
  assert.deepEqual(spread([]), [])
})

test("with more than four areas, the opening four still span four distinct areas over many shuffles", () => {
  const input = [...make("a", 2), ...make("b", 2), ...make("c", 2), ...make("d", 2), ...make("e", 2), ...make("f", 2)]
  for (let i = 0; i < 50; i++) {
    const first4 = spread(input).slice(0, 4).map(q => q.area)
    assert.equal(new Set(first4).size, 4)
  }
})
