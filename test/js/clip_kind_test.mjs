import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { CLIP_KINDS, APPEAR_LABELS, DEPART_LABELS, clipKind, timelineLineKinds } from "editor/clip_kind"

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const MANIM_PY = readFileSync(resolve(ROOT, "app/assets/python/manim.py"), "utf8")

test("CLIP_KINDS exposes the three semantic lifecycle roles", () => {
  assert.deepEqual(CLIP_KINDS, ["appear", "animate", "depart"])
  assert.ok(APPEAR_LABELS instanceof Set)
  assert.ok(DEPART_LABELS instanceof Set)
})

test("all appearance animations classify as appear, including Write and FadeIn", () => {
  const appearances = [
    "Create",
    "ShowCreation",
    "ShowPartial",
    "Write",
    "DrawBorderThenFill",
    "AddTextLetterByLetter",
    "AddTextWordByWord",
    "FadeIn",
    "GrowFromCenter",
    "GrowFromPoint",
    "GrowFromEdge",
    "GrowArrow",
    "SpinInFromNothing",
    "SpinIn",
    "SpiralIn",
    "ShowIncreasingSubsets",
    "ShowSubmobjectsOneByOne",
    "TypeWithCursor",
    "add",
  ]
  for (const label of appearances) {
    assert.equal(clipKind(label), "appear", `expected ${label} -> appear`)
  }
  assert.equal(clipKind("Write"), clipKind("FadeIn"))
  assert.equal(clipKind({ label: "add", add: true }), "appear")
})

test("all departure animations classify as depart", () => {
  const departures = [
    "FadeOut",
    "Uncreate",
    "Unwrite",
    "ShrinkToCenter",
    "RemoveTextLetterByLetter",
    "remove",
  ]
  for (const label of departures) {
    assert.equal(clipKind(label), "depart", `expected ${label} -> depart`)
  }
})

test("in-place animations, transforms, .animate.*, updaters, and highlights classify as animate", () => {
  const animations = [
    "Transform",
    "ReplacementTransform",
    "TransformFromCopy",
    "FadeTransform",
    "TransformMatchingShapes",
    "TransformMatchingTex",
    "ClockwiseTransform",
    "CounterclockwiseTransform",
    "MoveToTarget",
    "ApplyMethod",
    "Rotate",
    "Rotating",
    "ScaleInPlace",
    "FadeToColor",
    "ApplyMatrix",
    "ApplyFunction",
    "ApplyPointwiseFunction",
    "CyclicReplace",
    "Swap",
    "Indicate",
    "Wiggle",
    "Circumscribe",
    "Flash",
    "ShowPassingFlash",
    "FocusOn",
    "ApplyWave",
    "Broadcast",
    "Restore",
    "MoveAlongPath",
    "UpdateFromFunc",
    "UpdateFromAlphaFunc",
    ".animate.shift",
    ".animate.scale.move_to",
    ".animate.set_value",
    "shift",
    "scale.move_to",
    "set_value",
  ]
  for (const label of animations) {
    assert.equal(clipKind(label), "animate", `expected ${label} -> animate`)
  }
})

test("edge cases: .animate method names, engine kind override, fallbacks, and FeatureDemo first clips", () => {
  assert.equal(clipKind(".animate.add"), "animate")
  assert.equal(clipKind(".animate.remove"), "animate")
  assert.equal(clipKind(".animate.write"), "animate")
  assert.equal(clipKind(".animate.create"), "animate")

  // Authoritative bake metadata overrides label heuristics
  assert.equal(clipKind({ label: "CustomPopIn", kind: "appear" }), "appear")
  assert.equal(clipKind({ label: "CustomVanish", kind: "depart" }), "depart")
  assert.equal(clipKind({ label: "add", kind: "animate" }), "animate")
  assert.equal(clipKind({ label: "FadeOut", kind: "animate" }), "animate")

  // Invalid or missing kind falls back cleanly
  assert.equal(clipKind({ label: "FadeOut", kind: "bogus" }), "depart")
  assert.equal(clipKind({ label: "Write", kind: null }), "appear")
  assert.equal(clipKind({ label: "anything", add: true }), "appear")
  assert.equal(clipKind({ label: "add", animate: true }), "animate")
  assert.equal(clipKind({ label: "remove", animate: true }), "animate")
  assert.equal(clipKind(null), "animate")
  assert.equal(clipKind(undefined), "animate")
  assert.equal(clipKind(""), "animate")
  assert.equal(clipKind("   "), "animate")

  // FeatureDemo tricky first-clip-on-lane cases are NOT forced to appear
  assert.equal(clipKind({ label: ".animate.scale.move_to" }), "animate")
  assert.equal(clipKind({ label: ".animate.set_value" }), "animate")
  assert.equal(clipKind({ label: "FadeOut" }), "depart")
})

test("every concrete Animation class and alias in manim.py matches clipKind()", () => {
  // Parse class definitions, class-level introducer/remover/clip_kind, and top-level aliases from app/assets/python/manim.py
  const classes = new Map()
  const aliases = new Map()
  const lines = MANIM_PY.split(/\r?\n/)
  let curClass = null
  for (const line of lines) {
    const cm = line.match(/^class\s+([A-Za-z_]\w*)(?:\(([^)]*)\))?:/)
    if (cm) {
      const bases = (cm[2] ?? "").split(",").map(s => s.trim()).filter(Boolean)
      curClass = { name: cm[1], bases, introducer: undefined, remover: undefined, overrideKind: undefined }
      classes.set(cm[1], curClass)
      continue
    }
    if (curClass) {
      if (/^\S/.test(line) && !line.startsWith("#")) {
        curClass = null
      } else {
        const im = line.match(/^    introducer\s*=\s*(True|False)\b/)
        if (im) curClass.introducer = im[1] === "True"
        const rm = line.match(/^    remover\s*=\s*(True|False)\b/)
        if (rm) curClass.remover = rm[1] === "True"
        const km = line.match(/^    def clip_kind\(self\):\s*$/)
        if (km) curClass.sawClipKind = true
        else if (curClass.sawClipKind) {
          const rmKind = line.match(/^        return\s+"(appear|animate|depart)"\s*$/)
          if (rmKind) curClass.overrideKind = rmKind[1]
          curClass.sawClipKind = false
        }
        continue
      }
    }
    const am = line.match(/^([A-Za-z_]\w*)\s*=\s*([A-Za-z_]\w*)\s*(?:#.*)?$/)
    if (am) aliases.set(am[1], am[2])
  }

  const isAnim = (name, seen = new Set()) => {
    if (seen.has(name)) return false
    seen.add(name)
    if (name === "Animation") return true
    const info = classes.get(name)
    return !!info && info.bases.some(b => isAnim(b, seen))
  }

  const resolveAttr = (name, attr, seen = new Set()) => {
    if (seen.has(name)) return undefined
    seen.add(name)
    const info = classes.get(name)
    if (!info) return undefined
    if (info[attr] !== undefined) return info[attr]
    for (const b of info.bases) {
      const v = resolveAttr(b, attr, seen)
      if (v !== undefined) return v
    }
    return undefined
  }

  const pyClipKind = name => {
    const target = aliases.get(name) ?? name
    const override = resolveAttr(target, "overrideKind")
    if (override) return override
    const intro = !!resolveAttr(target, "introducer")
    const rem = !!resolveAttr(target, "remover")
    if (intro && !rem) return "appear"
    if (rem && !intro) return "depart"
    return "animate"
  }

  const nonClip = new Set(["Animation", "Wait", "_FadeBase", "AnimationGroup", "LaggedStart", "Succession"])
  const concrete = new Set()
  for (const name of classes.keys()) {
    if (isAnim(name) && !nonClip.has(name)) concrete.add(name)
  }
  for (const [alias, target] of aliases) {
    if (concrete.has(target)) concrete.add(alias)
  }

  const expected = {
    // appear (introducer=True, remover=False)
    ShowPartial: "appear",
    Create: "appear",
    ShowCreation: "appear",
    Write: "appear",
    DrawBorderThenFill: "appear",
    AddTextLetterByLetter: "appear",
    FadeIn: "appear",
    GrowFromCenter: "appear",
    GrowFromPoint: "appear",
    GrowFromEdge: "appear",
    GrowArrow: "appear",
    SpinInFromNothing: "appear",
    // depart (remover=True, introducer=False)
    Uncreate: "depart",
    Unwrite: "depart",
    FadeOut: "depart",
    ShrinkToCenter: "depart",
    // animate (transforms, motions, updaters, and temporary effects with introducer=True & remover=True)
    Transform: "animate",
    ReplacementTransform: "animate",
    TransformFromCopy: "animate",
    FadeTransform: "animate",
    TransformMatchingShapes: "animate",
    TransformMatchingTex: "animate",
    ClockwiseTransform: "animate",
    CounterclockwiseTransform: "animate",
    MoveToTarget: "animate",
    ApplyMethod: "animate",
    Rotate: "animate",
    Rotating: "animate",
    Indicate: "animate",
    Wiggle: "animate",
    Circumscribe: "animate",
    Flash: "animate",
    ScaleInPlace: "animate",
    FadeToColor: "animate",
    ApplyMatrix: "animate",
    ApplyFunction: "animate",
    ApplyPointwiseFunction: "animate",
    CyclicReplace: "animate",
    Swap: "animate",
    ShowPassingFlash: "animate",
    FocusOn: "animate",
    ApplyWave: "animate",
    Broadcast: "animate",
    Restore: "animate",
    MoveAlongPath: "animate",
    UpdateFromFunc: "animate",
    UpdateFromAlphaFunc: "animate",
  }

  assert.deepEqual([...concrete].sort(), Object.keys(expected).sort(),
    "expected map must cover every concrete Animation class and alias in manim.py")
  for (const [name, kind] of Object.entries(expected)) {
    assert.equal(clipKind(name), kind, `JS clipKind(${name}) should be ${kind}`)
    assert.equal(pyClipKind(name), kind, `Python ${name}.clip_kind() (via inheritance) should be ${kind}`)
  }

  // Verify Animation.__init__ accepts introducer/remover kwargs, temp effects declare class-level remover=True,
  // ShrinkToCenter resets scale on clean_up, and Scene.add + Scene.play emit kind.
  assert.match(MANIM_PY, /if "introducer" in kwargs:\s*\n\s*self\.introducer = bool\(kwargs\["introducer"\]\)/)
  assert.match(MANIM_PY, /if "remover" in kwargs:\s*\n\s*self\.remover = bool\(kwargs\["remover"\]\)/)
  for (const cls of ["Circumscribe", "Flash", "ShowPassingFlash", "FocusOn"]) {
    assert.equal(classes.get(cls)?.remover, true, `${cls} should declare class-level remover = True`)
  }
  assert.match(MANIM_PY, /class Animation:[\s\S]*?def clip_kind\(self\):/)
  assert.match(MANIM_PY, /class ShrinkToCenter\(Transform\):[\s\S]*?def clean_up\(self, scene\):/)
  assert.match(MANIM_PY, /class Broadcast\(Animation\):[\s\S]*?def clip_kind\(self\):\s*\n\s*return "animate"/)
  assert.match(MANIM_PY, /self\._adds\.append\(\{\*\*self\._lane_info\(m, name_frame\), "kind": "appear"/)
  assert.match(MANIM_PY, /clips\.append\(\{\*\*info, "label": a\.label\(\), "kind": a\.clip_kind\(\)/)
})

test("timelineLineKinds colors plays, waits, adds, definitions, and edge cases consistently", () => {
  const sections = [
    { line: 9, clips: [{ label: "Write", kind: "appear" }] },
    { line: 10, clips: [{ label: "FadeIn", kind: "appear" }] },
    { line: 11, clips: [] }, // self.wait(1)
    { line: 12, clips: [{ label: "FadeOut", kind: "depart" }] },
    { line: 13, clips: [] }, // empty self.play()
    // Mixed multi-clip play uses s.clips[0], independent of lane order
    { line: 36, clips: [{ label: "Indicate", kind: "animate" }, { label: "FadeOut", kind: "depart" }] },
    { line: 75, clips: [{ label: ".animate.set_value", kind: "animate" }] },
    { line: 80, clips: [{ label: ".animate.scale.move_to", kind: "animate" }] },
    // Inline mobject created directly inside self.play(Create(Circle())) on line 90
    { line: 90, clips: [{ label: "Create", kind: "appear" }] },
  ]
  const lanes = [
    { line: 7, clips: [{ line: 9, label: "Write", kind: "appear" }] },
    // Reverse order in lanes: FadeOut appears before Indicate, but section[0] must win for line 36
    { line: 25, clips: [{ line: 36, label: "FadeOut", kind: "depart" }] },
    { line: 26, clips: [{ line: 36, label: "Indicate", kind: "animate" }] },
    // self.add(dot, readout) on line 74
    { line: 72, clips: [{ line: 74, label: "add", kind: "appear", add: true }] },
    { line: 71, clips: [{ line: 75, label: "set_value", kind: "animate" }] },
    { line: 79, clips: [{ line: 80, label: "scale.move_to", kind: "animate" }] },
    { line: 90, clips: [{ line: 90, label: "Create", kind: "appear" }] },
  ]

  const kinds = timelineLineKinds(lanes, sections)
  assert.equal(kinds.get(7), "ink")
  assert.equal(kinds.get(9), "appear")
  assert.equal(kinds.get(10), "appear")
  assert.equal(kinds.get(11), "muted")
  assert.equal(kinds.get(12), "depart")
  assert.equal(kinds.get(13), "muted")
  assert.equal(kinds.get(25), "ink")
  assert.equal(kinds.get(26), "ink")
  assert.equal(kinds.get(36), "animate")
  assert.equal(kinds.get(71), "ink")
  assert.equal(kinds.get(72), "ink")
  assert.equal(kinds.get(74), "appear")
  assert.equal(kinds.get(75), "animate")
  assert.equal(kinds.get(80), "animate")
  assert.equal(kinds.get(90), "appear")

  // Handles empty/null inputs cleanly
  assert.equal(timelineLineKinds().size, 0)
  assert.equal(timelineLineKinds(null, null).size, 0)
})

test("timeline clip CSS and code-editor gutter pips map appear to yellow, animate to blue, depart to red", () => {
  const appCss = readFileSync(resolve(ROOT, "app/assets/stylesheets/app.css"), "utf8")
  const codeEditorJs = readFileSync(resolve(ROOT, "app/javascript/editor/code_editor.js"), "utf8")

  assert.match(appCss, /\.clip--appear\s*\{\s*--c:\s*var\(--yellow\);\s*\}/)
  assert.match(appCss, /\.clip--animate\s*\{\s*--c:\s*var\(--blue\);\s*\}/)
  assert.match(appCss, /\.clip--depart\s*\{\s*--c:\s*var\(--red\);\s*\}/)

  assert.match(codeEditorJs, /\.cm-tl-line--appear::after":\s*\{\s*backgroundColor:\s*"color-mix\(in srgb, var\(--yellow\) 60%, transparent\)"\s*\}/)
  assert.match(codeEditorJs, /\.cm-tl-line--animate::after":\s*\{\s*backgroundColor:\s*"color-mix\(in srgb, var\(--blue\) 60%, transparent\)"\s*\}/)
  assert.match(codeEditorJs, /\.cm-tl-line--depart::after":\s*\{\s*backgroundColor:\s*"color-mix\(in srgb, var\(--red\) 60%, transparent\)"\s*\}/)

  assert.match(codeEditorJs, /\.cm-activeLineGutter\.cm-tl-line--appear::after, \.cm-lineNumbers \.cm-gutterElement\.cm-tl-line--appear\.cm-tl-line--hot::after":\s*\{\s*backgroundColor:\s*"var\(--yellow\)"\s*\}/)
  assert.match(codeEditorJs, /\.cm-activeLineGutter\.cm-tl-line--animate::after, \.cm-lineNumbers \.cm-gutterElement\.cm-tl-line--animate\.cm-tl-line--hot::after":\s*\{\s*backgroundColor:\s*"var\(--blue\)"\s*\}/)
  assert.match(codeEditorJs, /\.cm-activeLineGutter\.cm-tl-line--depart::after, \.cm-lineNumbers \.cm-gutterElement\.cm-tl-line--depart\.cm-tl-line--hot::after":\s*\{\s*backgroundColor:\s*"var\(--red\)"\s*\}/)
})
