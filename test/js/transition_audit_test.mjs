import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { analyzeTelemetry, filterBySeverity, summarizeResults } from "../../script/transition_audit/analyze.mjs"
import { GROUPS, SCENARIOS, selectScenarios } from "../../script/transition_audit/scenarios.mjs"
import { groupsForChangedFiles } from "../../script/transition_audit/changed.mjs"
import { parseShardIndex, shardSessionConfig, DEFAULT_HCA_ID } from "../../script/transition_audit/env.mjs"
import { withBrowserSlot } from "../../script/transition_audit/harness.mjs"
import { withQaBrowserSlot } from "../../script/virtual_user_qa/browser.mjs"

function baseFrame(overrides = {}) {
  return {
    t: 0,
    rebuilds: 0,
    rebuiltNow: false,
    view: "code",
    headJump: false,
    picking: null,
    body: { sl: 0, st: 0, sw: 2000, sh: 600, cw: 1000, ch: 200, l: 48, t: 690, r: 1048, b: 890 },
    ruler: { sl: 0, sw: 2000, cw: 1000 },
    frame: { l: 48, t: 648, r: 1048, b: 890, rowGap: 4 },
    rail: { r: 48, b: 900 },
    bandClip: { l: 48, r: 1048 },
    head: { l: 200, op: 1 },
    rhead: { l: 200, op: 1 },
    inspectors: [],
    catsels: [],
    portals: [],
    rows: [{ i: 0, name: "circle", lt: 700, lb: 726, lh: 26, lmb: 0, lop: 1, lunder: false, lroom: false }],
    gaps: { total: 5, vis: 5, moving: false },
    pips: { total: 10, near: 1, nearTf: "matrix(1, 0, 0, 1, -7, 0)" },
    clips: [],
    plays: [],
    groups: [],
    overlays: { ghosts: 0, why: null, nameWhy: null, undo: null, tooltip: null, dialog: false },
    activeInsTop: null,
    leavingCount: 0,
    screens: [{ l: 48 }, { l: 48 }],
    ...overrides,
  }
}

test("analyzeTelemetry flags DESYNC for ruler scrollLeft, playhead, and trailing inspector", () => {
  const f = baseFrame({
    t: 32,
    ruler: { sl: 12, sw: 2000, cw: 1000 },
    rhead: { l: 215, op: 1 },
    inspectors: [{
      id: 1, isOver: false, inside: false, inert: false, anchorAt: "under", anchorName: "circle",
      l: 48, t: 740, r: 400, b: 766, w: 352, h: 26,
      vr: { l: 48, t: 740, r: 400, b: 766 },
      stop: "740px", op: 1, tf: "none", cp: "none", vis: "visible", menu: null,
    }],
  })
  const hits = analyzeTelemetry([f])
  assert.ok(hits.some(h => h.kind === "DESYNC" && h.msg.includes("rulerBox.scrollLeft")))
  assert.ok(hits.some(h => h.kind === "DESYNC" && h.msg.includes("head.left")))
  assert.ok(hits.some(h => h.kind === "DESYNC" && h.msg.includes('trails row "circle"')))
})

test("analyzeTelemetry flags OVERLAP for rail, undo toast, colliding args, and view switch ghost", () => {
  const f = baseFrame({
    t: 64,
    bandClip: { l: 0, r: 1048 },
    overlays: { undo: { l: 300, t: 730, r: 460, b: 764, op: 1 } },
    inspectors: [{
      id: 2, isOver: false, inside: false, inert: false, anchorAt: "under", anchorName: "circle",
      l: 20, t: 730, r: 500, b: 756, w: 480, h: 26,
      vr: { l: 20, t: 730, r: 500, b: 756 },
      stop: "730px", op: 1, tf: "none", cp: "none", vis: "visible",
      menu: {
        id: 3, l: 48, r: 500, t: 730, op: 1,
        pills: [
          { cls: "tl__arg", txt: "radius", l: 100, r: 180, t: 733, w: 80, h: 20, op: 1, vis: "visible" },
          { cls: "tl__arg", txt: "color", l: 160, r: 230, t: 733, w: 70, h: 20, op: 1, vis: "visible" },
        ],
      },
    }],
  })
  const hits = analyzeTelemetry([f])
  assert.ok(hits.some(h => h.kind === "OVERLAP" && h.msg.includes(".app__rail")))
  assert.ok(hits.some(h => h.kind === "OVERLAP" && h.msg.includes("undo toast")))
  assert.ok(hits.some(h => h.kind === "OVERLAP" && h.msg.includes("inspector args collide")))

  const sw0 = baseFrame({ t: 0, screens: [{ l: 48 }, { l: 48 }] })
  const sw1 = baseFrame({
    t: 16,
    screens: [{ l: -200 }, { l: -200 }],
    inspectors: [{
      id: 2, inside: false, op: 1, vis: "visible", vr: { l: 48, t: 700, r: 400, b: 726 },
      menu: null,
    }],
  })
  assert.ok(analyzeTelemetry([sw0, sw1], { viewSwitch: true }).some(h => h.msg.includes("slid away")))
})

test("analyzeTelemetry flags CLIP when under inspector bleeds outside tl__body", () => {
  const f = baseFrame({
    inspectors: [{
      id: 1, isOver: false, inside: false, inert: false, anchorAt: "under", anchorName: "circle",
      l: 48, t: 680, r: 400, b: 896, w: 352, h: 26,
      vr: { l: 48, t: 680, r: 400, b: 896 },
      stop: "730px", op: 1, tf: "translateY(-10px)", cp: "none", vis: "visible", menu: null,
    }],
  })
  const hits = analyzeTelemetry([f])
  assert.ok(hits.some(h => h.kind === "CLIP" && h.severity === "high"))

  // Fully clipped off-screen pill (vr.b <= vr.t) is invisible and must not trigger CLIP
  const hiddenOffscreen = baseFrame({
    inspectors: [{
      id: 2, isOver: false, inside: false, inert: false, anchorAt: "under", anchorName: "circle",
      l: 48, t: 1000, r: 400, b: 1036, w: 352, h: 28,
      vr: { l: 48, t: 1000, r: 400, b: 999 },
      stop: "1000px", op: 1, tf: "none", cp: "inset(-21px -48px 33px)", vis: "visible", menu: null,
    }],
  })
  assert.equal(analyzeTelemetry([hiddenOffscreen]).some(h => h.kind === "CLIP"), false)
})

test("analyzeTelemetry flags JUMP, FLICKER, CUT, and JUDDER and honors exemptions", () => {
  const f0 = baseFrame({
    t: 0,
    leavingCount: 1,
    body: { sl: 0, st: 0, sw: 2000, sh: 630, cw: 1000, ch: 200, l: 48, t: 690, r: 1048, b: 890 },
    clips: [{ line: 31, l: 100, w: 60, t: 700, op: 1, on: true, past: false }],
    overlays: { why: { l: 10, t: 10, r: 100, b: 30, op: 1 } },
  })
  const f1 = baseFrame({
    t: 16,
    rebuilds: 1,
    rebuiltNow: true,
    leavingCount: 0,
    body: { sl: 0, st: 20, sw: 2000, sh: 600, cw: 1000, ch: 200, l: 48, t: 690, r: 1048, b: 890 },
    rows: [{ i: 0, name: "circle", lt: 700, lb: 710, lh: 10, lmb: 0, lop: 1, lunder: false, lroom: false }],
    gaps: { total: 5, vis: 0, moving: true },
    pips: { total: 10, near: 1, nearTf: "matrix(0.2, 0, 0, 0.2, -7, 0)" },
    clips: [{ line: 31, l: 100, w: 60, t: 700, op: 1, on: false, past: true }],
    overlays: { why: null },
  })
  const f2 = baseFrame({
    t: 32,
    body: { sl: 0, st: 10, sw: 2000, sh: 600, cw: 1000, ch: 200, l: 48, t: 690, r: 1048, b: 890 },
    rows: [{ i: 0, name: "circle", lt: 700, lb: 726, lh: 26, lmb: 0, lop: 1, lunder: false, lroom: false }],
  })
  const hits = analyzeTelemetry([f0, f1, f2])
  assert.ok(hits.some(h => h.kind === "JUMP" && h.msg.includes("scrollTop jumped")))
  assert.ok(hits.some(h => h.kind === "FLICKER" && h.msg.includes(".tl__gap")))
  assert.ok(hits.some(h => h.kind === "FLICKER" && h.msg.includes(".tl__pip--near")))
  assert.ok(hits.some(h => h.kind === "FLICKER" && h.msg.includes("height flashed")))
  assert.ok(hits.some(h => h.kind === "FLICKER" && h.msg.includes("progress state flickered")))
  assert.ok(hits.some(h => h.kind === "CUT" && h.msg.includes(".tl__why")))
  assert.ok(hits.some(h => h.kind === "JUDDER" && h.msg.includes("scrollTop reversed")))

  const userScrollHits = analyzeTelemetry([f0, f1, f2], { allowUserScroll: true })
  assert.equal(userScrollHits.some(h => h.msg.includes("scrollTop jumped")), false)
  assert.equal(userScrollHits.some(h => h.msg.includes("scrollTop reversed")), false)

  const reducedHits = analyzeTelemetry([f0, f1, f2], { reducedMotion: true })
  assert.equal(reducedHits.some(h => h.msg.includes("scrollTop jumped")), false)
  assert.equal(reducedHits.some(h => h.msg.includes(".tl__why")), false)
})

test("filterBySeverity and summarizeResults enforce fail thresholds", () => {
  const results = [
    { id: "A", findings: [{ kind: "CUT", severity: "low", t: 10, msg: "low" }], consoleErrors: [] },
    { id: "B", findings: [{ kind: "JUDDER", severity: "med", t: 20, msg: "med" }], consoleErrors: [] },
    { id: "C", findings: [{ kind: "DESYNC", severity: "high", t: 30, msg: "high" }], consoleErrors: [], error: "boom" },
  ]
  assert.equal(filterBySeverity(results[0].findings, "high").length, 0)
  assert.equal(filterBySeverity(results[2].findings, "high").length, 1)
  const sumHigh = summarizeResults(results, "high")
  assert.deepEqual(sumHigh.counts, { high: 1, med: 1, low: 1 })
  assert.equal(sumHigh.errors, 1)
  assert.deepEqual(sumHigh.failing, ["C"])
  assert.equal(sumHigh.ok, false)
  assert.deepEqual(summarizeResults(results, "med").failing, ["B", "C"])
  assert.equal(summarizeResults(results, "none").ok, false)
  assert.equal(summarizeResults(results.slice(0, 2), "none").ok, true)
})

test("SCENARIOS catalog is well-formed and 6-way sharding partitions all 55 cleanly", () => {
  assert.equal(SCENARIOS.length, 55)
  const ids = new Set()
  const groupSet = new Set(GROUPS)
  const validVps = new Set(["desktop", "laptop", "mobile", "reduced"])
  for (const s of SCENARIOS) {
    assert.ok(!ids.has(s.id), `duplicate scenario id: ${s.id}`)
    ids.add(s.id)
    assert.ok(groupSet.has(s.group), `invalid group for ${s.id}: ${s.group}`)
    assert.ok(validVps.has(s.vp), `invalid viewport for ${s.id}: ${s.vp}`)
    assert.equal(typeof s.action, "function")
  }
  const seen = []
  for (let k = 1; k <= 6; k++) {
    const part = selectScenarios({ shard: `${k}/6` })
    assert.ok(part.length >= 8 && part.length <= 10, `shard ${k}/6 size=${part.length}`)
    seen.push(...part.map(s => s.id))
  }
  assert.equal(seen.length, SCENARIOS.length)
  assert.equal(new Set(seen).size, SCENARIOS.length)
})

test("analyzeTelemetry allows smooth bottom-clamp scrollTop easing while catching abrupt or unclamped jumps", () => {
  const c0 = baseFrame({
    t: 0,
    rebuiltNow: false,
    body: { sl: 0, st: 477, sw: 2000, sh: 684, cw: 1000, ch: 207, l: 48, t: 690, r: 1048, b: 890 },
  })
  const c1 = baseFrame({
    t: 16,
    rebuiltNow: false,
    body: { sl: 0, st: 469, sw: 2000, sh: 676, cw: 1000, ch: 207, l: 48, t: 690, r: 1048, b: 890 },
  })
  assert.equal(analyzeTelemetry([c0, c1]).some(h => h.kind === "JUMP"), false)

  const abrupt = baseFrame({
    t: 16,
    rebuiltNow: false,
    body: { sl: 0, st: 447, sw: 2000, sh: 654, cw: 1000, ch: 207, l: 48, t: 690, r: 1048, b: 890 },
  })
  assert.ok(analyzeTelemetry([c0, abrupt]).some(h => h.kind === "JUMP" && h.severity === "high"))

  const u0 = baseFrame({
    t: 0,
    rebuiltNow: false,
    body: { sl: 0, st: 200, sw: 2000, sh: 684, cw: 1000, ch: 207, l: 48, t: 690, r: 1048, b: 890 },
  })
  const u1 = baseFrame({
    t: 16,
    rebuiltNow: false,
    body: { sl: 0, st: 192, sw: 2000, sh: 684, cw: 1000, ch: 207, l: 48, t: 690, r: 1048, b: 890 },
  })
  assert.ok(analyzeTelemetry([u0, u1]).some(h => h.kind === "JUMP" && h.severity === "high"))
})

test("analyzeTelemetry allowInterruptReversal permits 1 intentional reversal and still flags 2+", () => {
  const mk = (t, l) => baseFrame({
    t,
    catsels: [{
      id: 1, l: 0, r: 400, t: 700, b: 726, op: 1, vis: "visible",
      pills: [{ cat: "Lines", l, r: l + 60, t: 700, w: 60, h: 20, op: 1 }],
    }],
  })
  const oneRev = [mk(0, 100), mk(16, 112), mk(32, 106), mk(48, 100)]
  assert.ok(analyzeTelemetry(oneRev).some(h => h.kind === "JUDDER" && h.msg.includes('catsel "Lines"')))
  assert.equal(analyzeTelemetry(oneRev, { allowInterruptReversal: true }).some(h => h.kind === "JUDDER"), false)

  const twoRevs = [mk(0, 100), mk(16, 112), mk(32, 106), mk(48, 114)]
  assert.ok(analyzeTelemetry(twoRevs, { allowInterruptReversal: true }).some(h => h.kind === "JUDDER" && h.severity === "med" && h.msg.includes('catsel "Lines"')))
})

test("groupsForChangedFiles maps non-UI, targeted modules, unions, and broad files accurately", () => {
  assert.deepEqual(groupsForChangedFiles(["app/models/scene.rb", "docs/ui-ux-principles.md"]), {
    groups: [],
    matchedFiles: [],
    all: false,
  })
  assert.deepEqual(groupsForChangedFiles(["app/javascript/editor/picking.js"]), {
    groups: ["chooser-drawer"],
    matchedFiles: ["app/javascript/editor/picking.js"],
    all: false,
  })
  assert.deepEqual(groupsForChangedFiles(["app/javascript/editor/inspector_band.js"]), {
    groups: ["over-row", "under-clip", "play-group"],
    matchedFiles: ["app/javascript/editor/inspector_band.js"],
    all: false,
  })
  assert.deepEqual(groupsForChangedFiles(["app/javascript/editor/animate_chain_inspector.js"]), {
    groups: ["under-clip", "args-edits"],
    matchedFiles: ["app/javascript/editor/animate_chain_inspector.js"],
    all: false,
  })
  assert.deepEqual(groupsForChangedFiles(["app/javascript/editor/pan.js"]), {
    groups: ["scroll-drag-shell"],
    matchedFiles: ["app/javascript/editor/pan.js"],
    all: false,
  })
  const union = groupsForChangedFiles([
    "app/javascript/editor/pan.js",
    "app/javascript/editor/picking.js",
    "app/javascript/editor/args.js",
    "app/javascript/editor/axis_reveal.js",
  ])
  assert.equal(union.all, false)
  assert.deepEqual(union.groups, GROUPS.filter(g => ["under-clip", "chooser-drawer", "args-edits", "scroll-drag-shell"].includes(g)))

  for (const broad of [
    "app/javascript/controllers/editor_controller.js",
    "app/assets/stylesheets/app.css",
    "app/views/editor/show.html.erb",
  ]) {
    const res = groupsForChangedFiles([broad])
    assert.equal(res.all, true, broad)
    assert.deepEqual(res.groups, GROUPS, broad)
  }
})

test("parseShardIndex and shardSessionConfig isolate per-shard users and cache files", () => {
  assert.equal(parseShardIndex(null), null)
  assert.equal(parseShardIndex(""), null)
  assert.equal(parseShardIndex("3/6"), 3)
  assert.equal(parseShardIndex("5"), 5)
  assert.throws(() => parseShardIndex("7/6"))
  assert.throws(() => parseShardIndex("0/6"))

  const unsharded = shardSessionConfig(null, { auditDir: "/tmp/audit-test" })
  assert.equal(unsharded.shardIndex, null)
  assert.equal(unsharded.hcaId, DEFAULT_HCA_ID)
  assert.equal(unsharded.sessionFile, "/tmp/audit-test/.session.json")

  const shard4 = shardSessionConfig("4/6", { auditDir: "/tmp/audit-test" })
  assert.equal(shard4.shardIndex, 4)
  assert.equal(shard4.hcaId, "dev!ui-transitions-shard-4@example.test")
  assert.equal(shard4.sessionFile, "/tmp/audit-test/.session-shard-4.json")
})

test("withBrowserSlot fast-lane prioritizes high-priority transition shards ahead of normal QA callers", async () => {
  const slotsDir = fs.mkdtempSync(path.join(os.tmpdir(), "audit-slots-test-"))
  try {
    const order = []
    let releaseBlocker
    const blockerHeld = new Promise(resolve => { releaseBlocker = resolve })
    let blockerAcquired
    const blockerReady = new Promise(resolve => { blockerAcquired = resolve })

    // Occupy the single slot first.
    const pBlocker = withBrowserSlot(async () => {
      blockerAcquired()
      await blockerHeld
    }, { maxSlots: 1, slotsDir, pollMs: 15, yieldMs: 60, priority: "high" })

    await blockerReady

    // Queue a normal-priority QA caller first, then a high-priority transition shard.
    const pNormal = withQaBrowserSlot(async () => {
      order.push("normal")
    }, { maxSlots: 1, slotsDir, pollMs: 15, yieldMs: 80 })

    const pHigh = withBrowserSlot(async () => {
      order.push("high")
    }, { maxSlots: 1, slotsDir, pollMs: 15, yieldMs: 80, priority: "high" })

    // Give pHigh a moment to register its high-waiters/<pid> file.
    await new Promise(r => setTimeout(r, 40))
    const waiters = fs.readdirSync(path.join(slotsDir, "high-waiters"))
    assert.ok(waiters.length >= 1, "expected high-waiters entry while high-priority caller waits")

    releaseBlocker()
    await Promise.all([pBlocker, pNormal, pHigh])

    assert.deepEqual(order, ["high", "normal"])
    assert.equal(fs.readdirSync(path.join(slotsDir, "high-waiters")).length, 0)

    // Verify stale high-waiter PID files are cleaned up automatically so normal callers don't starve.
    fs.writeFileSync(path.join(slotsDir, "high-waiters", "999999"), "999999")
    let ranAfterStale = false
    await withQaBrowserSlot(async () => {
      ranAfterStale = true
    }, { maxSlots: 1, slotsDir, pollMs: 15, yieldMs: 30 })
    assert.equal(ranAfterStale, true)
    assert.equal(fs.readdirSync(path.join(slotsDir, "high-waiters")).length, 0)
  } finally {
    fs.rmSync(slotsDir, { recursive: true, force: true })
  }
})

test("analyzeTelemetry understands floating pill geometry and inner body clip-path transitions", () => {
  const validUnder = baseFrame({
    t: 0,
    inspectors: [{
      id: 10, isOver: false, isPill: true, inside: false, inert: false,
      anchorAt: "under", anchorName: "circle",
      l: 120, t: 733, r: 340, b: 888, w: 220, h: 28,
      vr: { l: 120, t: 733, r: 340, b: 888 },
      stop: "733px", op: 1, tf: "none", cp: "none",
      shellOp: 1, shellTf: "none", bodyCp: "inset(0px 60px 10px 60px round 14px)",
      vis: "visible", menu: null,
    }],
  })
  assert.deepEqual(analyzeTelemetry([validUnder]), [])

  const validTop = baseFrame({
    t: 0,
    inspectors: [{
      id: 11, isOver: false, isPill: true, inside: false, inert: false,
      anchorAt: "top", anchorName: null,
      l: 120, t: 696, r: 340, b: 724, w: 220, h: 28,
      vr: { l: 120, t: 696, r: 340, b: 724 },
      stop: "696px", op: 1, tf: "none", cp: "none",
      shellOp: 0.4, shellTf: "matrix(1, 0, 0, 1, 0, -2)", bodyCp: "none",
      vis: "visible", menu: null,
    }],
  })
  assert.deepEqual(analyzeTelemetry([validTop]), [])

  const badPill = baseFrame({
    t: 16,
    inspectors: [{
      id: 12, isOver: false, isPill: true, inside: false, inert: false,
      anchorAt: "under", anchorName: "circle",
      l: 120, t: 740, r: 340, b: 896, w: 220, h: 28,
      vr: { l: 120, t: 740, r: 340, b: 896 },
      stop: "740px", op: 1, tf: "none", cp: "none",
      shellOp: 1, shellTf: "none", bodyCp: "none",
      vis: "visible", menu: null,
    }],
  })
  const hits = analyzeTelemetry([validUnder, badPill])
  assert.ok(hits.some(h => h.kind === "DESYNC" && h.msg.includes('trails row "circle"')))
  assert.ok(hits.some(h => h.kind === "CLIP" && h.msg.includes("past .tl__body bottom")))
  assert.ok(hits.some(h => h.kind === "CUT"))
})
