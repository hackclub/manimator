// Semantic lifecycle roles for timeline clips and code-editor gutter pips.
// Mirrors Animation.clip_kind() in app/assets/python/manim.py:
//   appear  -> yellow (brings a mobject onto screen: Create, Write, FadeIn, Grow*, self.add, …)
//   animate -> blue  (acts on or highlights a mobject: Transform, .animate.*, Rotate, Indicate, Flash, …)
//   depart  -> red   (removes a mobject from screen: FadeOut, Uncreate, Unwrite, ShrinkToCenter, …)

export const CLIP_KINDS = Object.freeze(["appear", "animate", "depart"])

const VALID_KINDS = new Set(CLIP_KINDS)

export const APPEAR_LABELS = new Set([
  "add",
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
])

export const DEPART_LABELS = new Set([
  "remove",
  "FadeOut",
  "Uncreate",
  "Unwrite",
  "ShrinkToCenter",
  "RemoveTextLetterByLetter",
])

export function clipKind(clipOrLabel) {
  if (clipOrLabel && typeof clipOrLabel === "object") {
    if (VALID_KINDS.has(clipOrLabel.kind)) return clipOrLabel.kind
    if (clipOrLabel.add) return "appear"
    if (clipOrLabel.animate) return "animate"
    return clipKind(clipOrLabel.label)
  }
  const raw = typeof clipOrLabel === "string" ? clipOrLabel.trim() : ""
  if (!raw || raw.startsWith(".animate.")) return "animate"
  if (APPEAR_LABELS.has(raw)) return "appear"
  if (DEPART_LABELS.has(raw)) return "depart"
  return "animate"
}

// Compute the gutter pip colour class for every timeline-linked source line.
// Priority:
//   1. sections (self.play / self.wait) in source order — a multi-clip play takes its first clip's kind;
//      waits and empty plays are muted.
//   2. lane clips (covers self.add() and any clip not already covered by a section).
//   3. lane construction lines (white "ink" pip).
export function timelineLineKinds(lanes = [], sections = []) {
  const kinds = new Map()
  for (const s of sections ?? []) {
    if (s?.line && !kinds.has(s.line)) {
      kinds.set(s.line, s.clips?.length ? clipKind(s.clips[0]) : "muted")
    }
  }
  for (const l of lanes ?? []) {
    for (const c of l?.clips ?? []) {
      if (c?.line && !kinds.has(c.line)) kinds.set(c.line, clipKind(c))
    }
  }
  for (const l of lanes ?? []) {
    if (l?.line && !kinds.has(l.line)) kinds.set(l.line, "ink")
  }
  return kinds
}
