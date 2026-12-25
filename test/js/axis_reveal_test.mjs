import test from "node:test"
import assert from "node:assert/strict"
import { AxisReveal } from "editor/axis_reveal"

function makeItems(sizes, vert) {
  return sizes.map(s => ({
    offsetHeight: vert ? s : 20,
    offsetWidth: vert ? 100 : s,
    style: {},
  }))
}

test("AxisReveal partitions base-near, selected, and base-far across all four directions", () => {
  const sizes = [26, 30, 24, 20] // total 100
  const cases = [
    { grow: "up", vert: true, axis: "Y", sign: -1, baseAtEnd: true, si: 1, nearExt: 44, farExt: 26, selSize: 30, travel: [100, 44, 70, 70] },
    { grow: "down", vert: true, axis: "Y", sign: 1, baseAtEnd: false, si: 1, nearExt: 26, farExt: 44, selSize: 30, travel: [70, 26, 100, 100] },
    { grow: "left", vert: false, axis: "X", sign: -1, baseAtEnd: true, si: 2, nearExt: 20, farExt: 56, selSize: 24, travel: [100, 100, 20, 76] },
    { grow: "right", vert: false, axis: "X", sign: 1, baseAtEnd: false, si: 2, nearExt: 56, farExt: 20, selSize: 24, travel: [76, 76, 56, 100] },
  ]
  for (const c of cases) {
    const clip = { style: {} }
    const r = new AxisReveal({ clip, items: makeItems(sizes, c.vert), selected: c.si, grow: c.grow })
    assert.equal(r.axis, c.axis)
    assert.equal(r.sign, c.sign)
    assert.equal(r.baseAtEnd, c.baseAtEnd)
    assert.equal(r.full, 100)
    assert.equal(r.nearExt, c.nearExt)
    assert.equal(r.farExt, c.farExt)
    assert.equal(r.selSize, c.selSize)
    assert.equal(r.cs, c.selSize)
    assert.equal(r.pad, 0)
    assert.deepEqual(r.travel, c.travel)
    assert.equal(r.clipSizeAt(0), c.selSize)
    assert.equal(r.clipSizeAt(1), 100)
    assert.ok(r.clipSizeAt(0.25) >= c.selSize && r.clipSizeAt(0.25) <= 100)
    assert.ok(r.clipSizeAt(0.5) >= r.clipSizeAt(0.25) && r.clipSizeAt(0.5) <= 100)
  }
})

test("AxisReveal honors collapsedSize padding and fades it out by t=0.25", () => {
  const clip = { style: {} }
  const r = new AxisReveal({ clip, items: makeItems([26, 26, 26], true), selected: 2, grow: "up", collapsedSize: 20 })
  assert.equal(r.cs, 20)
  assert.equal(r.pad, 3)
  assert.equal(r.travel[2], 3) // selected centred in 20px pill
  assert.equal(r.clipSizeAt(0), 20)
  assert.ok(r.clipSizeAt(0.25) >= 26)
  assert.equal(r.clipSizeAt(1), 78)
  r.setCollapsed()
  assert.equal(clip.style.height, "20px")
  assert.equal(r.items[2].style.zIndex, "5")
  r.setExpanded()
  assert.equal(clip.style.height, "78px")
  assert.equal(r.items[2].style.zIndex, "")
})

test("AxisReveal setSelected recomputes partition and travel for commit collapse", () => {
  const clip = { style: {} }
  const r = new AxisReveal({ clip, items: makeItems([20, 30, 50], true), selected: 0, grow: "down" })
  assert.equal(r.selSize, 20)
  assert.equal(r.clipSizeAt(0), 20)
  r.setSelected(2)
  assert.equal(r.selSize, 50)
  assert.equal(r.nearExt, 50)
  assert.equal(r.farExt, 0)
  assert.deepEqual(r.travel, [50, 50, 50])
  assert.equal(r.clipSizeAt(0), 50)
  assert.equal(r.clipSizeAt(1), 100)
})
