// Fixed per-item header, see the layout notes at the top of manim.py. This is BOTH the field count and the stride
// before an item's point pairs; it, the field map F below, and manim.py's layout + emission are one contract — a
// field added on one side without the others mis-strides every frame, silently. manim.py asserts its own emitted
// header length against its own HEADER, and frame_header_test pins F's consistency with this constant.
export const HEADER = 15

// The float32 index of each header field within an item (see the layout at the top of manim.py). Named so the layout
// is written once and a read says which field it is, instead of a bare h + 11.
export const F = {
  KIND: 0, LINE: 1, N: 2,
  STROKE_R: 3, STROKE_G: 4, STROKE_B: 5, STROKE_A: 6, STROKE_W: 7,
  FILL_R: 8, FILL_G: 9, FILL_B: 10, FILL_A: 11,
  TEXT: 12, REVEAL: 13, FONT: 14,
}

// Walk the drawable items packed back-to-back in one frame buffer: each is HEADER header floats then N point pairs,
// so the stride is HEADER + N * 2. Pure (no canvas), so the striding — the part that corrupts everything downstream
// if it drifts from the header layout — is golden-tested in Node. Yields { kind, line, offset, n }, where offset is
// where this item's point pairs begin (header start + HEADER).
export function* walkItems(frame) {
  let o = 0
  while (o < frame.length) {
    const n = frame[o + F.N]
    yield { kind: frame[o + F.KIND], line: frame[o + F.LINE], offset: o + HEADER, n }
    o += HEADER + n * 2
  }
}

// All baked frames of one run. Chunks stay as received; frames are views into them.
export class FrameStore {
  frames = []
  strings = []
  sections = []
  adds = []
  names = [] // every mobject construct() named: { lane, lane_line }, a lane each even if nothing animates it
  values = {} // ValueTracker lane name -> value per frame
  background = "#000000"
  font = "" // the style's body-font CSS family (renderer.setBodyFont); empty = the serif default
  fps = 30
  done = false

  constructor(runId) {
    this.runId = runId
  }

  append(data, lengths, meta) {
    let off = 0
    for (const len of lengths) {
      this.frames.push(data.subarray(off, off + len))
      off += len
    }
    this.strings.push(...meta.strings)
    this.sections.push(...meta.sections)
    this.adds.push(...meta.adds)
    this.names.push(...(meta.names ?? []))
    for (const [name, { start, values }] of Object.entries(meta.values)) {
      const arr = (this.values[name] ??= [])
      values.forEach((v, i) => { arr[start + i] = v })
    }
    this.background = meta.background
    this.font = meta.font ?? ""
    this.fps = meta.fps
  }

  get length() {
    return this.frames.length
  }

  sectionAt(frame) {
    return this.sections.find((s) => frame >= s.start && frame < s.end) ?? this.sections[this.sections.length - 1]
  }
}
