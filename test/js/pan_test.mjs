import { test } from "node:test"
import assert from "node:assert/strict"
import { Pan } from "editor/pan"

// Frames run by hand, 16ms apart
const frames = () => { let q = [], now = 0; globalThis.requestAnimationFrame = f => { q.push(f); return q.length }; globalThis.cancelAnimationFrame = () => { q = [] }; return () => { let n = 0; while (q.length && n < 1000) { const f = q.shift(); f(now += 16); n++ } return n } }
const scroller = (max = 1e6, whole = false) => { const at = { x: 0, y: 0 }; const to = (k, d) => { const was = at[k]; at[k] = Math.max(0, Math.min(max, whole ? Math.trunc(was + d) : was + d)); return at[k] - was }; return { at, scroll: (dx, dy) => [to("x", dx), to("y", dy)] } }

test("it goes the one way it set off in", () => {
  const s = scroller(), p = new Pan(s.scroll)
  p.by(12, 3, 0); p.by(5, 40, 16)
  assert.deepEqual(s.at, { x: 17, y: 0 })
  const t = scroller(), q = new Pan(t.scroll)
  q.by(3, 12, 0); q.by(40, 5, 16)
  assert.deepEqual(t.at, { x: 0, y: 17 })
})

test("let go moving, it goes on and slows to a stop; held still first, it stays", () => {
  const run = frames(), s = scroller(), p = new Pan(s.scroll)
  for (let i = 0; i < 6; i++) p.by(16, 0, i * 16) // 1px a ms
  p.release(80); const n = run()
  assert.ok(s.at.x > 96 + 280 && s.at.x < 96 + 330, `${s.at.x}`)
  assert.ok(n > 20 && !p.coasting)
  const t = scroller(), q = new Pan(t.scroll)
  for (let i = 0; i < 6; i++) q.by(16, 0, i * 16)
  q.release(400); run()
  assert.equal(t.at.x, 96)
})

test("an end stops it, and so do stop and reduced motion", () => {
  const run = frames(), s = scroller(120), p = new Pan(s.scroll)
  for (let i = 0; i < 6; i++) p.by(16, 0, i * 16)
  p.release(80); assert.ok(run() < 6); assert.equal(s.at.x, 120)
  const t = scroller(), q = new Pan(t.scroll)
  for (let i = 0; i < 6; i++) q.by(16, 0, i * 16)
  q.release(80); q.stop(); run(); assert.equal(t.at.x, 96)
  const u = scroller(), r = new Pan(u.scroll, () => true)
  for (let i = 0; i < 6; i++) r.by(16, 0, i * 16)
  r.release(80); run(); assert.equal(u.at.x, 96)
})

test("stopped, it's done with: the finger it was for moves nothing more", () => {
  const run = frames(), s = scroller(), p = new Pan(s.scroll)
  p.by(16, 0, 0); p.by(16, 0, 16); p.stop()
  p.by(16, 0, 32); p.release(40); run()
  assert.equal(s.at.x, 32)
})

test("a scroller that goes only by whole pixels loses none of a slow finger", () => {
  const s = scroller(1e6, true), p = new Pan(s.scroll)
  for (let i = 0; i < 20; i++) p.by(0.4, 0, i * 16)
  assert.ok(s.at.x >= 7, `${s.at.x}`)
})
