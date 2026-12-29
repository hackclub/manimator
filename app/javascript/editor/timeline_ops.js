// Pure timeline data helpers: clip classification, animation catalog & matching, empty-cell scoping,
// and optimistic empty-play splicing into a FrameStore. No DOM or Stimulus dependencies, so tested on
// Node in test/js/timeline_ops_test.mjs.

import { CALL_ARGS, METHOD_ARG, summary, turnWords } from "editor/args_parse"

export { CLIP_KINDS, APPEAR_LABELS, DEPART_LABELS, clipKind, timelineLineKinds } from "editor/clip_kind"

export function isWaitSection(s) {
  return !!s && (s.kind ? s.kind === "wait" : !s.clips?.length)
}

const say = (name, code, fallback) => summary(name, code) ?? fallback

export const BRING_IN = [
  { label: "Create", fn: "Create", does: n => `draws ${n} on, line by line`, tag: () => "drawn on" },
  { label: "Write", fn: "Write", does: n => `writes ${n} on, as if by hand`, tag: () => "written on" },
  {
    label: "FadeIn", fn: "FadeIn", does: (n, v) => `fades ${n} in${v.shift ? `, drifting by ${say("shift", v.shift)}` : ""}${v.scale ? `, from ×${say("scale", v.scale)} its size` : ""}`,
    tag: v => `opacity 0 → 1${v.shift ? " · moving" : ""}`,
  },
  { label: "GrowFromCenter", fn: "GrowFromCenter", does: n => `grows ${n} out from its middle`, tag: () => "scale 0 → 1" },
  { label: "SpinIn", fn: "SpinInFromNothing", does: n => `spins ${n} in from nothing`, tag: () => "scale 0 → 1 · spin" },
]
export const CHANGE = [
  { label: "Move", method: "shift", init: { vector: "RIGHT" }, does: (n, v) => `slides ${n} by ${say("vector", v.vector)}`, tag: v => `position + ${say("vector", v.vector)}` },
  { label: "Move to", method: "move_to", init: { point_or_mobject: "ORIGIN" }, does: (n, v) => `slides ${n} to ${say("point_or_mobject", v.point_or_mobject)}`, tag: v => `position → ${say("point_or_mobject", v.point_or_mobject)}` },
  { label: "Rotate", fn: "Rotate", init: { angle: "PI / 2" }, does: (n, v) => `turns ${n} ${turnWords(v.angle ?? "PI")}`, tag: v => `rotation ${say("angle", v.angle ?? "PI")}` },
  { label: "Scale", method: "scale", init: { scale_factor: "1.5" }, does: (n, v) => `scales ${n} by ×${say("scale_factor", v.scale_factor)}`, tag: v => `scale ×${say("scale_factor", v.scale_factor)}` },
  { label: "Color", method: "set_color", init: { color: "YELLOW" }, does: (n, v) => `turns ${n} ${say("color", v.color)}`, tag: v => `color → ${say("color", v.color)}` },
  { label: "Opacity", method: "set_opacity", init: { opacity: "0.5" }, does: (n, v) => `sets ${n}'s opacity to ${say("opacity", v.opacity)}`, tag: v => `opacity → ${say("opacity", v.opacity)}` },
]
export const POINT_AT = [
  { label: "Indicate", fn: "Indicate", does: (n, v) => `makes ${n} pulse bigger and ${say("color", v.color, "yellow")} for a moment`, tag: v => `scale ×${say("scale_factor", v.scale_factor, "1.2")} · color → ${say("color", v.color, "yellow")}, and back` },
  { label: "Circumscribe", fn: "Circumscribe", does: (n, v) => `draws a ${say("color", v.color, "yellow")} outline around ${n}, then takes it away`, tag: () => "outline drawn around" },
  { label: "Wiggle", fn: "Wiggle", does: n => `wiggles ${n}`, tag: () => "rotation · scale, wobbling" },
  { label: "Flash", fn: "Flash", does: (n, v) => `flashes ${say("color", v.color, "yellow")} lines out from ${n}`, tag: () => "lines flash out" },
]
export const TAKE_OUT = [
  { label: "FadeOut", fn: "FadeOut", does: (n, v) => `fades ${n} out${v.shift ? `, drifting by ${say("shift", v.shift)}` : ""}`, tag: v => `opacity 1 → 0${v.shift ? " · moving" : ""}` },
  { label: "Uncreate", fn: "Uncreate", does: n => `undraws ${n}, the reverse of Create`, tag: () => "drawn off" },
]
export const transformInto = o => ({ label: o, fn: "Transform", extra: [o], does: n => `morphs ${n} into the shape of ${o}`, tag: () => `shape → ${o}` })
export const APPEAR = { label: "Appear", statement: n => `self.add(${n})`, does: n => `puts ${n} on screen all at once, with no animation,`, tag: () => "on screen, no animation" }
export const CATALOGUE = [...BRING_IN, ...CHANGE, ...POINT_AT, ...TAKE_OUT]
export const entryArgs = e => (e.statement ? [] : e.fn ? CALL_ARGS[e.fn] ?? ["run_time"] : [METHOD_ARG[e.method], "run_time"])
export const entryValues = e => Object.fromEntries(entryArgs(e).map(a => [a, e.init?.[a] ?? null]))

export function entryCode(e, n, v) {
  if (e.statement) return null
  if (e.fn) return `${e.fn}(${[n, ...(e.extra ?? []), ...entryArgs(e).filter(a => v[a] != null).map(a => `${a}=${v[a]}`)].join(", ")})`
  return `${n}.animate${v.run_time != null ? `(run_time=${v.run_time})` : ""}.${e.method}(${v[METHOD_ARG[e.method]]})`
}

export function animCatalog(spot, n, { sections = [], lanes = [], values = {}, nameUsableAt = () => true, allowAppear = false } = {}) {
  const on = spot.mode === "join" ? spot.join.onScreen : spot.after.onScreen
  if (!on) return [["Bring in", allowAppear && spot.mode === "new" ? [...BRING_IN, APPEAR] : BRING_IN]]
  const at = spot.mode === "join" ? spot.join.line : spot.after.line + 1
  const shown = (spot.mode === "join" ? spot.join : spot.after).shown
  const upTo = sections.slice(0, Math.max(0, spot.section) + (spot.mode === "join" ? 0 : 1))
  const gone = name => !!shown && !shown.includes(name) && upTo.some(x => x.on_start?.includes(name) || x.on_end?.includes(name))
  const others = lanes.filter(l => l.name !== n && !l.unnamed && l.line < at && nameUsableAt(l, at) && !values[l.name] && !gone(l.name)).map(l => l.name)
  return [
    ["Change It", CHANGE],
    ["Highlight It", POINT_AT],
    ...(others.length ? [["Transform It", others.map(transformInto)]] : []),
    ["Remove It", TAKE_OUT],
  ]
}

export function animMatch(catalog, a) {
  if (a?.kind === "call") {
    if (/Transform/.test(a.fn)) {
      const other = a.args?.items?.filter(i => !i.name)[1]?.text
      const group = catalog.find(([c]) => c === "Transform It")
      const idx = group && other ? group[1].findIndex(e => e.label === other) : -1
      if (idx >= 0) return { category: "Transform It", entry: group[1][idx], index: idx }
    }
    for (const [category, items] of catalog) {
      const idx = items.findIndex(e => e.fn === a.fn)
      if (idx >= 0) return { category, entry: items[idx], index: idx }
    }
  } else if (a?.kind === "animate" && a.methods?.length === 1) {
    const name = a.methods[0].name
    for (const [category, items] of catalog) {
      const idx = items.findIndex(e => e.method === name || (name === "rotate" && e.fn === "Rotate"))
      if (idx >= 0) return { category, entry: items[idx], index: idx }
    }
  }
  return { category: catalog[0][0], entry: null, index: 0 }
}

// While an inspector is open, only allow creating new elements on the same row (element/add/row inspector)
// or within the same column (play inspector); any other empty cell has no hover highlight and clicks dismiss.
export function spotAllowed(spot, state) {
  if (!spot) return false
  if (state.editLane != null) return spot.name === state.editLane
  if (state.addName != null) return spot.name === state.addName
  if (state.playLine != null) return spot.mode === "join" && state.sections?.[spot.section]?.line === state.playLine
  if (state.groupOpen) return false
  if (state.subject != null) return spot.name === state.subject
  return true
}

// Stable identity for a blocked ("dead") timeline cell so a first click can move the playhead
// quietly and a second click on the same cell shows its explanatory tooltip.
export function blockedCellKey(block) {
  if (!block) return null
  return `${block.row}:${block.from}:${block.to ?? ""}:${block.later ? 1 : 0}:${block.why}`
}

// State transition when the user clicks a blocked cell:
// - First click on a dead cell arms it and returns { action: "arm", key, armedKey: key }
//   (assumed to be a playhead move, so no tooltip or refusal sound yet).
// - Second click on the same dead cell (or another click while its tooltip is already visible)
//   returns { action: "show", key, armedKey: null } so the tooltip shows (and once dismissed,
//   the next click on that cell starts fresh as a playhead move again).
// - Clicking a different dead cell switches the armed cell to the new key without showing a tooltip.
export function blockedCellClick(block, { armedKey = null, tipKey = null } = {}) {
  const key = blockedCellKey(block)
  if (!key) return { action: "clear", key: null, armedKey: null }
  if (key === armedKey || key === tipKey) return { action: "show", key, armedKey: null }
  return { action: "arm", key, armedKey: key }
}

// Optimistically splice a newly inserted empty self.play() (1.0s) into `store` so the timeline and inspector
// respond immediately while the background Python bake reconciles the real frames.
export function spliceOptimisticPlay(store, line, insertAt, addedLines, code) {
  const len = Math.max(1, Math.round(store.fps))
  let idx = store.sections.findIndex(s => s.start >= insertAt)
  if (idx < 0) idx = store.sections.length
  const onScreen = idx > 0 ? [...(store.sections[idx - 1].on_end ?? [])] : [...(store.sections[0]?.on_start ?? [])]
  for (const s of store.sections) {
    if (s.line >= line) s.line += addedLines
    for (const c of s.clips ?? []) {
      if (c.line >= line) c.line += addedLines
      if (c.lane_line >= line) c.lane_line += addedLines
    }
    if (s.start >= insertAt) {
      s.start += len
      s.end += len
      for (const c of s.clips ?? []) { c.start += len; c.end += len }
      for (const g of s.groups ?? []) { g.start += len; g.end += len }
    }
  }
  store.sections.splice(idx, 0, {
    start: insertAt, end: insertAt + len, line, label: "play()", kind: "play",
    clips: [], groups: [], on_start: [...onScreen], on_end: [...onScreen],
  })
  for (const a of store.adds ?? []) {
    if (a.line >= line) a.line += addedLines
    if (a.lane_line >= line) a.lane_line += addedLines
    if (a.frame > insertAt || (a.frame === insertAt && a.line >= line)) a.frame += len
  }
  for (const n of store.names ?? []) {
    if (n.lane_line >= line) n.lane_line += addedLines
  }
  const hold = store.frames[Math.min(store.frames.length - 1, Math.max(0, insertAt - 1))] ?? new Float32Array(0)
  store.frames.splice(Math.min(insertAt, store.frames.length), 0, ...Array(len).fill(hold))
  for (const arr of Object.values(store.values ?? {})) {
    if (!arr?.length) continue
    const v = arr[Math.min(arr.length - 1, Math.max(0, insertAt - 1))]
    arr.splice(Math.min(insertAt, arr.length), 0, ...Array(len).fill(v))
  }
  store.code = code
  return { idx, start: insertAt, end: insertAt + len, len }
}
