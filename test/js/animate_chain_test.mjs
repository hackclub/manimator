import test from "node:test"
import assert from "node:assert/strict"
import { parser as pythonParser } from "@lezer/python"
import {
  CHAIN_METHODS,
  chainMethodsFor,
  chainMethodByName,
  chainMethodLabel,
  chainMethodCall,
  chainSigOf,
  formatClipChainLabel,
  parsePlayCall,
  kwargChange,
  appendChainMethod,
  replaceChainMethod,
  removeChainMethod,
  animateRunTimeChange,
  methodArgSpecs,
  methodArgChange,
  applyTextChange,
} from "editor/animate_chain"

const METHOD_ARG = {
  shift: "vector",
  move_to: "point_or_mobject",
  scale: "scale_factor",
  set_color: "color",
  rotate: "angle",
  set_opacity: "opacity",
  set_fill: "color",
  set_stroke: "color",
}

function parsePlay(src, stmtIndex = 0) {
  const tree = pythonParser.parse(src)
  const stmts = []
  tree.iterate({
    enter(node) {
      if (node.name === "ExpressionStatement") stmts.push(node.node)
    },
  })
  const stmt = stmts[stmtIndex]
  assert.ok(stmt, `expected ExpressionStatement at index ${stmtIndex} in:\n${src}`)
  const parsed = parsePlayCall(stmt, (from, to) => src.slice(from, to))
  assert.ok(parsed, `expected self.play(...) at index ${stmtIndex} in:\n${src}`)
  return parsed
}

test("chainMethodsFor filters camera-valid methods and label helpers format cleanly", () => {
  assert.equal(CHAIN_METHODS.length, 6)
  assert.deepEqual(
    chainMethodsFor("circle").map(m => m.method),
    ["shift", "move_to", "rotate", "scale", "set_color", "set_opacity"],
  )
  assert.deepEqual(
    chainMethodsFor("self.camera.frame").map(m => m.method),
    ["shift", "move_to", "rotate", "scale"],
  )
  assert.equal(chainMethodByName("set_opacity")?.label, "Opacity")
  assert.equal(chainMethodLabel("set_color"), "Color")
  assert.equal(chainMethodLabel("set_value"), "set_value")
  assert.equal(chainMethodCall(chainMethodByName("scale")), ".scale(1.5)")
  assert.equal(chainMethodCall(chainMethodByName("scale"), "0.5"), ".scale(0.5)")
})

test("formatClipChainLabel splits dots for .animate clips only", () => {
  assert.equal(formatClipChainLabel("shift.set_color", true), "shift + set_color")
  assert.equal(formatClipChainLabel("scale.move_to.rotate", true), "scale + move_to + rotate")
  assert.equal(formatClipChainLabel("shift", true), "shift")
  assert.equal(formatClipChainLabel("foo.bar", false), "foo.bar")
  assert.equal(formatClipChainLabel("Create", false), "Create")
})

test("parsePlayCall parses single, chained, camera, animate(run_time=...), and sibling animations", () => {
  const src1 = `self.play(circle.animate.shift(DOWN * 1.5).set_color(TEAL), Transform(square, target), run_time=2)`
  const p1 = parsePlay(src1)
  assert.equal(p1.anims.length, 2)
  assert.equal(p1.anims[0].kind, "animate")
  assert.equal(p1.anims[0].target, "circle")
  assert.deepEqual(p1.anims[0].methods.map(m => m.name), ["shift", "set_color"])
  assert.equal(src1.slice(p1.anims[0].methods[0].dotFrom, p1.anims[0].methods[0].to), ".shift(DOWN * 1.5)")
  assert.equal(src1.slice(p1.anims[0].methods[1].dotFrom, p1.anims[0].methods[1].to), ".set_color(TEAL)")
  assert.equal(p1.anims[1].kind, "call")
  assert.equal(p1.anims[1].fn, "Transform")
  assert.equal(p1.play.items.find(i => i.name === "run_time")?.text, "2")

  const src2 = `self.play(self.camera.frame.animate.scale(0.5).move_to(dot), run_time=1.5)`
  const p2 = parsePlay(src2)
  assert.equal(p2.anims[0].kind, "animate")
  assert.equal(p2.anims[0].target, "self.camera.frame")
  assert.deepEqual(p2.anims[0].methods.map(m => m.name), ["scale", "move_to"])

  const src3 = `self.play(sq.animate(run_time=2).shift(UP).rotate(PI / 2).set_opacity(0.5))`
  const p3 = parsePlay(src3)
  assert.equal(p3.anims[0].animateArgs?.items.find(i => i.name === "run_time")?.text, "2")
  assert.deepEqual(p3.anims[0].methods.map(m => m.name), ["shift", "rotate", "set_opacity"])
})

test("parsePlayCall parses multiline, backslash-continued, and LaggedStart-grouped .animate chains", () => {
  const multi = [
    "self.play(",
    "    circle.animate",
    "        .shift(UP)",
    "        .set_color(TEAL),",
    "    run_time=2,",
    ")",
  ].join("\n")
  const pm = parsePlay(multi)
  assert.equal(pm.anims[0].kind, "animate")
  assert.deepEqual(pm.anims[0].methods.map(m => m.name), ["shift", "set_color"])
  assert.equal(multi.slice(pm.anims[0].methods[1].dotFrom, pm.anims[0].methods[1].to), ".set_color(TEAL)")
  assert.equal(multi.slice(pm.anims[0].methods[1].from, pm.anims[0].methods[1].to), "\n        .set_color(TEAL)")

  const bs = "self.play(circle.animate \\\n    .shift(UP) \\\n    .set_color(TEAL))"
  const pbs = parsePlay(bs)
  assert.equal(pbs.anims[0].kind, "animate")
  assert.deepEqual(pbs.anims[0].methods.map(m => m.name), ["shift", "set_color"])
  assert.equal(bs.slice(pbs.anims[0].methods[1].dotFrom, pbs.anims[0].methods[1].to), ".set_color(TEAL)")

  const grp = "self.play(LaggedStart(circle.animate.shift(UP).set_color(RED), square.animate.scale(2), lag_ratio=0.25))"
  const pg = parsePlay(grp)
  assert.equal(pg.groups.length, 1)
  assert.equal(pg.groups[0].fn, "LaggedStart")
  assert.equal(pg.anims.length, 2)
  assert.equal(pg.anims[0].group?.fn, "LaggedStart")
  assert.deepEqual(pg.anims[0].methods.map(m => m.name), ["shift", "set_color"])
})

test("appendChainMethod adds a link cleanly and round-trips through parsePlayCall", () => {
  const src = `self.play(circle.animate.shift(UP * 1.5), Rotate(square, angle=PI / 2), run_time=1.5)`
  const anim = parsePlay(src).anims[0]
  const change = appendChainMethod(anim, "set_color", "YELLOW")
  const out = applyTextChange(src, change)
  assert.equal(out, `self.play(circle.animate.shift(UP * 1.5).set_color(YELLOW), Rotate(square, angle=PI / 2), run_time=1.5)`)
  const reparsed = parsePlay(out)
  assert.deepEqual(reparsed.anims[0].methods.map(m => m.name), ["shift", "set_color"])
  assert.equal(reparsed.anims[1].fn, "Rotate")
  assert.equal(reparsed.play.items.find(i => i.name === "run_time")?.text, "1.5")

  assert.equal(appendChainMethod(reparsed.anims[1], "set_color", "RED"), null)
})

test("replaceChainMethod replaces first, middle, or last link, skips no-ops, and preserves multiline indent", () => {
  const src = `self.play(circle.animate.shift(UP).set_color(TEAL).scale(1.2), run_time=2)`
  const anim = parsePlay(src).anims[0]
  assert.equal(replaceChainMethod(anim, 1, "set_color", "RED"), null)

  const outFirst = applyTextChange(src, replaceChainMethod(anim, 0, "move_to", "ORIGIN"))
  assert.equal(outFirst, `self.play(circle.animate.move_to(ORIGIN).set_color(TEAL).scale(1.2), run_time=2)`)

  const outMid = applyTextChange(src, replaceChainMethod(anim, 1, "set_opacity", "0.5"))
  assert.equal(outMid, `self.play(circle.animate.shift(UP).set_opacity(0.5).scale(1.2), run_time=2)`)
  assert.deepEqual(parsePlay(outMid).anims[0].methods.map(m => m.name), ["shift", "set_opacity", "scale"])

  const outLast = applyTextChange(src, replaceChainMethod(anim, 2, "rotate", "PI / 2"))
  assert.equal(outLast, `self.play(circle.animate.shift(UP).set_color(TEAL).rotate(PI / 2), run_time=2)`)

  const multi = [
    "self.play(",
    "    circle.animate",
    "        .shift(UP)",
    "        .set_color(TEAL)",
    ")",
  ].join("\n")
  const mAnim = parsePlay(multi).anims[0]
  const mOut = applyTextChange(multi, replaceChainMethod(mAnim, 1, "set_opacity", "0.5"))
  assert.equal(mOut, [
    "self.play(",
    "    circle.animate",
    "        .shift(UP)",
    "        .set_opacity(0.5)",
    ")",
  ].join("\n"))
})

test("removeChainMethod removes first, middle, or last link, refuses 1-link chains, and preserves args and siblings", () => {
  const single = `self.play(circle.animate.shift(UP))`
  assert.equal(removeChainMethod(parsePlay(single).anims[0], 0), null)

  const src = `self.play(circle.animate(run_time=2).shift(UP).set_color(TEAL).scale(1.2), FadeIn(dot))`
  const anim = parsePlay(src).anims[0]

  const out0 = applyTextChange(src, removeChainMethod(anim, 0))
  assert.equal(out0, `self.play(circle.animate(run_time=2).set_color(TEAL).scale(1.2), FadeIn(dot))`)
  assert.deepEqual(parsePlay(out0).anims[0].methods.map(m => m.name), ["set_color", "scale"])

  const out1 = applyTextChange(src, removeChainMethod(anim, 1))
  assert.equal(out1, `self.play(circle.animate(run_time=2).shift(UP).scale(1.2), FadeIn(dot))`)

  const out2 = applyTextChange(src, removeChainMethod(anim, 2))
  assert.equal(out2, `self.play(circle.animate(run_time=2).shift(UP).set_color(TEAL), FadeIn(dot))`)

  const multi = [
    "self.play(",
    "    circle.animate",
    "        .shift(UP)",
    "        .set_color(TEAL),",
    ")",
  ].join("\n")
  const mOut = applyTextChange(multi, removeChainMethod(parsePlay(multi).anims[0], 1))
  assert.equal(mOut, [
    "self.play(",
    "    circle.animate",
    "        .shift(UP),",
    ")",
  ].join("\n"))
  assert.deepEqual(parsePlay(mOut).anims[0].methods.map(m => m.name), ["shift"])

  const bs = "self.play(circle.animate \\\n    .shift(UP) \\\n    .set_color(TEAL))"
  const bsOut = applyTextChange(bs, removeChainMethod(parsePlay(bs).anims[0], 1))
  assert.equal(bsOut, "self.play(circle.animate \\\n    .shift(UP))")
  assert.deepEqual(parsePlay(bsOut).anims[0].methods.map(m => m.name), ["shift"])
})

test("animateRunTimeChange inserts, updates, drops empty parens, and keeps sibling animate kwargs", () => {
  const bare = `self.play(circle.animate.shift(UP))`
  const bAnim = parsePlay(bare).anims[0]
  assert.equal(animateRunTimeChange(bAnim, null), null)
  const inserted = applyTextChange(bare, animateRunTimeChange(bAnim, "2"))
  assert.equal(inserted, `self.play(circle.animate(run_time=2).shift(UP))`)

  const iAnim = parsePlay(inserted).anims[0]
  const updated = applyTextChange(inserted, animateRunTimeChange(iAnim, "3.5"))
  assert.equal(updated, `self.play(circle.animate(run_time=3.5).shift(UP))`)

  const uAnim = parsePlay(updated).anims[0]
  const cleared = applyTextChange(updated, animateRunTimeChange(uAnim, null))
  assert.equal(cleared, `self.play(circle.animate.shift(UP))`)

  const multiKw = `self.play(circle.animate(rate_func=linear, run_time=2).shift(UP))`
  const mkAnim = parsePlay(multiKw).anims[0]
  const mkCleared = applyTextChange(multiKw, animateRunTimeChange(mkAnim, null))
  assert.equal(mkCleared, `self.play(circle.animate(rate_func=linear).shift(UP))`)
})

test("methodArgSpecs and methodArgChange handle positional, mixed kwargs, duplicate names, zero-arg, and custom methods", () => {
  const src = `self.play(a.animate.set_fill(RED, opacity=0.5).set_color(BLUE).set_color(GREEN).center().set_value(2 * PI))`
  const methods = parsePlay(src).anims[0].methods

  const fillSpecs = methodArgSpecs(methods[0], METHOD_ARG)
  assert.equal(fillSpecs.length, 2)
  assert.equal(fillSpecs[0].argName, "color")
  assert.equal(fillSpecs[0].positional, true)
  assert.equal(fillSpecs[0].clearable, false)
  assert.equal(fillSpecs[1].argName, "opacity")
  assert.equal(fillSpecs[1].positional, false)
  assert.equal(fillSpecs[1].clearable, true)
  assert.equal(
    applyTextChange(src, methodArgChange(methods[0], fillSpecs[0], "YELLOW")),
    `self.play(a.animate.set_fill(YELLOW, opacity=0.5).set_color(BLUE).set_color(GREEN).center().set_value(2 * PI))`,
  )
  assert.equal(
    applyTextChange(src, methodArgChange(methods[0], fillSpecs[1], null)),
    `self.play(a.animate.set_fill(RED).set_color(BLUE).set_color(GREEN).center().set_value(2 * PI))`,
  )

  const color2Spec = methodArgSpecs(methods[2], METHOD_ARG)[0]
  assert.equal(
    applyTextChange(src, methodArgChange(methods[2], color2Spec, "TEAL")),
    `self.play(a.animate.set_fill(RED, opacity=0.5).set_color(BLUE).set_color(TEAL).center().set_value(2 * PI))`,
  )

  assert.deepEqual(methodArgSpecs(methods[3], METHOD_ARG), [])

  const customSpecs = methodArgSpecs(methods[4], METHOD_ARG)
  assert.equal(customSpecs.length, 1)
  assert.equal(customSpecs[0].argName, "set_value")
  assert.equal(customSpecs[0].positional, true)
  assert.equal(customSpecs[0].clearable, false)
  assert.equal(
    applyTextChange(src, methodArgChange(methods[4], customSpecs[0], "PI")),
    `self.play(a.animate.set_fill(RED, opacity=0.5).set_color(BLUE).set_color(GREEN).center().set_value(PI))`,
  )
})

test("kwargChange inserts, updates, and removes keyword args cleanly", () => {
  const src = `self.play(Create(c), run_time=2)`
  const p = parsePlay(src)
  assert.equal(applyTextChange(src, kwargChange(p.play, "run_time", "4")), `self.play(Create(c), run_time=4)`)
  assert.equal(applyTextChange(src, kwargChange(p.play, "lag_ratio", "0.5")), `self.play(Create(c), run_time=2, lag_ratio=0.5)`)
  assert.equal(applyTextChange(src, kwargChange(p.play, "run_time", null)), `self.play(Create(c))`)
})

test("methodArgChange refuses to clear required primary kwargs", () => {
  const src = `self.play(a.animate.shift(vector=RIGHT).set_color(color=RED))`
  const anim = parsePlay(src).anims[0]
  const shiftSpec = methodArgSpecs(anim.methods[0], METHOD_ARG)[0]
  const colorSpec = methodArgSpecs(anim.methods[1], METHOD_ARG)[0]
  assert.equal(shiftSpec.positional, false)
  assert.equal(shiftSpec.clearable, false)
  assert.equal(colorSpec.positional, false)
  assert.equal(colorSpec.clearable, false)
  assert.equal(methodArgChange(anim.methods[0], shiftSpec, null), null)
  assert.equal(methodArgChange(anim.methods[1], colorSpec, null), null)
  assert.equal(
    applyTextChange(src, methodArgChange(anim.methods[0], shiftSpec, "LEFT")),
    `self.play(a.animate.shift(vector=LEFT).set_color(color=RED))`,
  )
})

test("parsePlayCall tolerates incomplete or malformed Lezer parse trees", () => {
  const parseRaw = src => {
    const tree = pythonParser.parse(src)
    let stmt = null
    tree.iterate({ enter(n) { if (!stmt && n.name === "ExpressionStatement") stmt = n.node } })
    return parsePlayCall(stmt, (from, to) => src.slice(from, to))
  }
  assert.equal(parseRaw("self.play"), null)
  const missingArgs = parseRaw("self.play(circle.animate.shift)")
  assert.ok(missingArgs)
  assert.equal(missingArgs.anims[0].kind, "other")
  const missingInner = parseRaw("self.play(circle.animate.shift.set_color(RED))")
  assert.ok(missingInner)
  assert.equal(missingInner.anims[0].kind, "other")
})

test("removeChainMethod removes index 0 cleanly on multiline backslash chains", () => {
  const src = "self.play(circle.animate \\\n    .shift(UP) \\\n    .set_color(RED))"
  const anim = parsePlay(src).anims[0]
  assert.equal(
    applyTextChange(src, removeChainMethod(anim, 0)),
    "self.play(circle.animate \\\n    .set_color(RED))",
  )
})

test("methodArgSpecs handles secondary-only kwargs and chainSigOf tracks shape", () => {
  const src = `self.play(a.animate.set_fill(opacity=0.5))`
  const anim = parsePlay(src).anims[0]
  const specs = methodArgSpecs(anim.methods[0], METHOD_ARG)
  assert.equal(specs.length, 2)
  assert.equal(specs[0].argName, "color")
  assert.equal(specs[0].item, null)
  assert.equal(specs[0].clearable, false)
  assert.equal(specs[1].argName, "opacity")
  assert.equal(specs[1].clearable, true)
  assert.equal(chainSigOf(anim, METHOD_ARG), "a|set_fill:colorp,opacityk")
  assert.equal(chainSigOf(null, METHOD_ARG), "")
})
