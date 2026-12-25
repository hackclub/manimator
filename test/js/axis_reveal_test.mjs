import test from "node:test"
import assert from "node:assert/strict"
import { AxisReveal } from "editor/axis_reveal"

function makeAnimatedEl(extra = {}) {
  const calls = []
  return {
    ...extra,
    style: {},
    _calls: calls,
    animate(keyframes, options) {
      const anim = {
        keyframes,
        options,
        canceled: false,
        onfinish: null,
        cancel() { this.canceled = true },
      }
      calls.push(anim)
      return anim
    },
  }
}

function makeItems(sizes, vert) {
  return sizes.map(s => makeAnimatedEl({
    offsetHeight: vert ? s : 20,
    offsetWidth: vert ? 100 : s,
  }))
}

function assertStrictlyIncreasingOffsets(keyframes, label) {
  const offsets = keyframes.map(k => k.offset).filter(o => o != null)
  for (let i = 1; i < offsets.length; i++) {
    assert.ok(offsets[i] > offsets[i - 1], `${label}: offsets not strictly increasing (${offsets})`)
  }
  for (const o of offsets) {
    assert.ok(Number.isFinite(o) && o >= 0 && o <= 1, `${label}: invalid offset ${o}`)
  }
}

test("AxisReveal partitions near/far, single-velocity split, clipSizeAt, and clip-path insets across all four directions", () => {
  const sizes = [26, 30, 24, 20] // total 100
  const cases = [
    { grow: "up", vert: true, axis: "Y", sign: -1, baseAtEnd: true, si: 1, nearExt: 44, farExt: 26, selSize: 30, dLow: 44, dFar: 70, span: 26, travel: [70, 44, 44, 44], inset: "inset(0px 0px 10px 0px)" },
    { grow: "down", vert: true, axis: "Y", sign: 1, baseAtEnd: false, si: 1, nearExt: 26, farExt: 44, selSize: 30, dLow: 26, dFar: 70, span: 44, travel: [26, 26, 70, 70], inset: "inset(10px 0px 0px 0px)" },
    { grow: "left", vert: false, axis: "X", sign: -1, baseAtEnd: true, si: 2, nearExt: 20, farExt: 56, selSize: 24, dLow: 20, dFar: 76, span: 56, travel: [76, 76, 20, 20], inset: "inset(0px 10px 0px 0px)" },
    { grow: "right", vert: false, axis: "X", sign: 1, baseAtEnd: false, si: 2, nearExt: 56, farExt: 20, selSize: 24, dLow: 56, dFar: 76, span: 20, travel: [56, 56, 56, 76], inset: "inset(0px 0px 0px 10px)" },
  ]
  for (const c of cases) {
    const clip = makeAnimatedEl()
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
    assert.equal(r.dLow, c.dLow)
    assert.equal(r.dFar, c.dFar)
    assert.equal(r.span, c.span)
    assert.equal(r.dFar, r.span + r.dLow)
    assert.ok(Math.abs(r.uSplit - c.span / c.dFar) < 1e-12)
    assert.deepEqual(r.travel, c.travel)
    assert.equal(r._clipInset(10), c.inset)
    // clipSizeAt is strictly linear with zero stall plateau
    assert.equal(r.clipSizeAt(0), c.selSize)
    assert.equal(r.clipSizeAt(0.25), c.selSize + c.dFar * 0.25)
    assert.equal(r.clipSizeAt(0.5), c.selSize + c.dFar * 0.5)
    assert.equal(r.clipSizeAt(0.75), c.selSize + c.dFar * 0.75)
    assert.equal(r.clipSizeAt(1), 100)
  }
})

test("AxisReveal honors collapsedSize padding and cleans up styles on setExpanded and clear", () => {
  const clip = makeAnimatedEl()
  const r = new AxisReveal({ clip, items: makeItems([26, 26, 26], true), selected: 2, grow: "up", collapsedSize: 20 })
  assert.equal(r.cs, 20)
  assert.equal(r.pad, 3)
  assert.equal(r.dLow, 3)
  assert.equal(r.dFar, 58)
  assert.equal(r.span, 55)
  assert.equal(r.travel[2], 3)
  assert.equal(r.clipSizeAt(0), 20)
  assert.equal(r.clipSizeAt(1), 78)

  r.setCollapsed()
  assert.equal(clip.style.height, "20px")
  assert.equal(r.items[2].style.zIndex, "5")
  assert.equal(r.items[2].style.clipPath, "")
  assert.equal(r.items[2].style.transform, "translateY(3px)")
  assert.equal(r.items[0].style.clipPath, "inset(0px 0px 26px 0px)")
  assert.equal(r.items[1].style.clipPath, "inset(0px 0px 26px 0px)")
  assert.equal(r.items[0].style.transform, "translateY(58px)")

  r.setExpanded()
  assert.equal(clip.style.height, "78px")
  for (const el of r.items) {
    assert.equal(el.style.transform, "")
    assert.equal(el.style.zIndex, "")
    assert.equal(el.style.clipPath, "")
  }

  r.setCollapsed()
  r.clear()
  assert.equal(clip.style.height, "")
  for (const el of r.items) {
    assert.equal(el.style.transform, "")
    assert.equal(el.style.zIndex, "")
    assert.equal(el.style.clipPath, "")
  }
})

test("AxisReveal open() holds selected/near until far clears, then lifts at constant velocity (Color 5/8 and Star 6/12)", () => {
  for (const spec of [
    { count: 8, si: 5, label: "Color 5/8" },
    { count: 12, si: 6, label: "Star 6/12" },
  ]) {
    const sizes = Array(spec.count).fill(26)
    const full = spec.count * 26
    const clip = makeAnimatedEl()
    const items = makeItems(sizes, true)
    const r = new AxisReveal({ clip, items, selected: spec.si, grow: "up", collapsedSize: 20 })
    const all = r.open()

    // Expected counts: 2 anims per far item (transform + clipPath), 1 per selected/near, 1 for clip
    assert.equal(all.length, spec.si * 2 + (spec.count - spec.si) + 1, spec.label)

    // Selected and near hold stationary across [0, uSplit], then lift to 0 across [uSplit, 1]
    for (let i = spec.si; i < spec.count; i++) {
      assert.equal(items[i]._calls.length, 1, `${spec.label} item ${i}`)
      const kf = items[i]._calls[0].keyframes
      assertStrictlyIncreasingOffsets(kf, `${spec.label} item ${i}`)
      assert.deepEqual(kf, [
        { transform: `translateY(${r.dLow}px)`, offset: 0 },
        { transform: `translateY(${r.dLow}px)`, offset: r.uSplit },
        { transform: "translateY(0px)", offset: 1 },
      ])
    }

    // Far items travel full dFar linearly across [0, 1] with ordered clipPath keyframes
    for (let i = 0; i < spec.si; i++) {
      assert.equal(items[i]._calls.length, 2, `${spec.label} far item ${i}`)
      const [tAnim, cAnim] = items[i]._calls
      assert.deepEqual(tAnim.keyframes, [
        { transform: `translateY(${r.dFar}px)` },
        { transform: "translateY(0px)" },
      ])
      assertStrictlyIncreasingOffsets(cAnim.keyframes, `${spec.label} far clip ${i}`)
      assert.equal(cAnim.keyframes[0].clipPath, "inset(0px 0px 26px 0px)")
      assert.equal(cAnim.keyframes.at(-1).clipPath, "inset(0px 0px 0px 0px)")
    }

    // Header (item 0) starts emerging right at uEnter === pad / dFar
    const headClipKf = items[0]._calls[1].keyframes
    assert.ok(Math.abs(headClipKf[1].offset - r.pad / r.dFar) < 1e-12, `${spec.label} head uEnter`)
    assert.equal(headClipKf[1].clipPath, "inset(0px 0px 26px 0px)")

    // Adjacent far item (si - 1) finishes unclipping right at uFull === uSplit
    const adjClipKf = items[spec.si - 1]._calls[1].keyframes
    const adjZero = adjClipKf.find(k => k.clipPath === "inset(0px 0px 0px 0px)")
    assert.ok(Math.abs(adjZero.offset - r.uSplit) < 1e-12, `${spec.label} adjacent uFull === uSplit`)

    // Clip grows linearly in 2 keyframes cs -> full
    assert.equal(clip._calls.length, 1)
    assert.deepEqual(clip._calls[0].keyframes, [{ height: "20px" }, { height: `${full}px` }])

    // Finishing cancels all animations, expands cleanly, and fires done()
    let finished = false
    const doneAnim = clip._calls[0]
    r.cancel()
    const all2 = r.open(() => { finished = true })
    assert.ok(all.every(a => a.canceled))
    all2.at(-1).onfinish()
    assert.equal(finished, true)
    assert.ok(all2.every(a => a.canceled))
    assert.equal(r.anims, null)
    assert.equal(clip.style.height, `${full}px`)
    assert.equal(items[spec.si].style.zIndex, "")
    assert.equal(doneAnim.canceled, true)
  }
})

test("AxisReveal close() and setSelected() commit-close reverse transform and clipPath cleanly", () => {
  const sizes = Array(8).fill(26)
  const clip = makeAnimatedEl()
  const items = makeItems(sizes, true)
  const r = new AxisReveal({ clip, items, selected: 5, grow: "up", collapsedSize: 20 })
  r.setSelected(1) // commit Color (5) -> Move (1)

  assert.equal(r.selSize, 26)
  assert.equal(r.nearExt, 156)
  assert.equal(r.farExt, 26)
  assert.equal(r.dLow, 159)
  assert.equal(r.dFar, 188)
  assert.equal(r.span, 29)
  assert.ok(Math.abs(r.uSplit - 29 / 188) < 1e-12)

  let closed = false
  const all = r.close(() => { closed = true })

  // Move (selected=1) and near rows drop immediately across [0, 1 - uSplit], then park
  assert.deepEqual(items[1]._calls[0].keyframes, [
    { transform: "translateY(0px)", offset: 0 },
    { transform: "translateY(159px)", offset: 1 - r.uSplit },
    { transform: "translateY(159px)", offset: 1 },
  ])

  // Header (item 0) reverses both transform and clipPath offsets (1 - off)
  const [tAnim, cAnim] = items[0]._calls
  assert.deepEqual(tAnim.keyframes, [
    { transform: "translateY(0px)" },
    { transform: "translateY(188px)" },
  ])
  assertStrictlyIncreasingOffsets(cAnim.keyframes, "commit-close head clip")
  assert.equal(cAnim.keyframes[0].clipPath, "inset(0px 0px 0px 0px)")
  assert.equal(cAnim.keyframes.at(-1).clipPath, "inset(0px 0px 26px 0px)")
  assert.ok(Math.abs(cAnim.keyframes[1].offset - (1 - r.uSplit)) < 1e-12)
  assert.ok(Math.abs(cAnim.keyframes[2].offset - (1 - r.pad / r.dFar)) < 1e-12)

  // Finishing collapses cleanly to Move pill
  assert.deepEqual(clip._calls[0].keyframes, [{ height: "208px" }, { height: "20px" }])
  all.at(-1).onfinish()
  assert.equal(closed, true)
  assert.ok(all.every(a => a.canceled))
  assert.equal(clip.style.height, "20px")
  assert.equal(items[1].style.zIndex, "5")
  assert.equal(items[1].style.transform, "translateY(159px)")
  assert.equal(items[0].style.clipPath, "inset(0px 0px 26px 0px)")
})

test("AxisReveal handles edge cases: si=0, si=last (pad=0 and pad>0), and 1-item drawer", () => {
  // si = 0, pad = 0 (uSplit === 0 for up -> 2-keyframe transform, zero far items; uSplit === 1 for down)
  {
    const clip = makeAnimatedEl()
    const items = makeItems([20, 30, 50], true)
    const r = new AxisReveal({ clip, items, selected: 0, grow: "down" })
    assert.equal(r.farExt, 80) // down: items 1 and 2 are far
    assert.equal(r.uSplit, 1)
    // Use up so farExt === 0
    const clipUp = makeAnimatedEl()
    const itemsUp = makeItems([20, 30, 50], true)
    const rUp = new AxisReveal({ clip: clipUp, items: itemsUp, selected: 0, grow: "up" })
    assert.equal(rUp.farExt, 0)
    assert.equal(rUp.uSplit, 0)
    rUp.open()
    for (const el of itemsUp) {
      assert.equal(el._calls.length, 1)
      assert.deepEqual(el._calls[0].keyframes, [{ transform: "translateY(80px)" }, { transform: "translateY(0px)" }])
    }
  }

  // si = last, pad = 0 (uSplit === 1 -> 2-keyframe transform, zero near items)
  {
    const clip = makeAnimatedEl()
    const items = makeItems([26, 26, 26], true)
    const r = new AxisReveal({ clip, items, selected: 2, grow: "up" })
    assert.equal(r.nearExt, 0)
    assert.equal(r.pad, 0)
    assert.equal(r.uSplit, 1)
    r.open()
    assert.deepEqual(items[2]._calls[0].keyframes, [{ transform: "translateY(0px)" }, { transform: "translateY(0px)" }])
    for (let i = 0; i < 2; i++) {
      assertStrictlyIncreasingOffsets(items[i]._calls[1].keyframes, `last pad=0 item ${i}`)
    }
  }

  // si = last, pad > 0 (Annulus 11/12: uSplit = 289 / 292)
  {
    const clip = makeAnimatedEl()
    const items = makeItems(Array(12).fill(26), true)
    const r = new AxisReveal({ clip, items, selected: 11, grow: "up", collapsedSize: 20 })
    assert.equal(r.nearExt, 0)
    assert.equal(r.pad, 3)
    assert.equal(r.dLow, 3)
    assert.equal(r.dFar, 292)
    assert.ok(Math.abs(r.uSplit - 289 / 292) < 1e-12)
    r.open()
    assertStrictlyIncreasingOffsets(items[11]._calls[0].keyframes, "Annulus selected")
    assertStrictlyIncreasingOffsets(items[10]._calls[1].keyframes, "Annulus adjacent far")
    assert.equal(r.clipSizeAt(0), 20)
    assert.equal(r.clipSizeAt(1), 312)
  }

  // 1-item drawer (with and without collapsedSize)
  for (const collapsedSize of [null, 20]) {
    const clip = makeAnimatedEl()
    const items = makeItems([26], true)
    const r = new AxisReveal({ clip, items, selected: 0, grow: "up", collapsedSize })
    assert.equal(r.full, 26)
    assert.ok(Number.isFinite(r.uSplit))
    const all = r.open()
    for (const a of all) assertStrictlyIncreasingOffsets(a.keyframes, `1-item cs=${collapsedSize}`)
    assert.equal(r.clipSizeAt(0), collapsedSize ?? 26)
    assert.equal(r.clipSizeAt(1), 26)
  }
})
