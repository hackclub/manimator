// Protocol characterization for the shared Python worker host. These pin the exact behaviour the
// four spawn sites must converge to — in particular that a Pyodide load failure (id:-1) is
// surfaced, not dropped into a permanent "rendering…" (the Style-tab hang), and that the blob URL
// is revoked exactly once (the Style-tab leak). Both bugs were live before this extraction.

import { test } from "node:test"
import assert from "node:assert/strict"
import { PythonWorkerHost, spawnPythonWorker } from "editor/python_worker_host"

// A stand-in for the real Worker: records what the host posts, and lets a test push replies.
class FakeWorker {
  posted = []
  terminated = false
  postMessage(msg) { this.posted.push(msg) }
  terminate() { this.terminated = true }
  // Deliver a worker->main message to the host.
  say(data) { this.onmessage({ data }) }
}

// Minimal chunk payload the host appends to its FrameStore.
function chunk(id, n = 1) {
  return {
    type: "chunk", id,
    data: new Float32Array(n), lengths: Int32Array.from(Array(n).fill(1)),
    meta: { strings: [], sections: [], adds: [], names: [], values: {}, background: "#000", font: "", fps: 30 },
  }
}

test("whenReady resolves on the worker's ready", async () => {
  const w = new FakeWorker()
  const host = new PythonWorkerHost(w)
  w.say({ type: "ready", ms: 1 })
  await host.whenReady()
})

test("a run posts after ready and resolves to its FrameStore on done", async () => {
  const w = new FakeWorker()
  const host = new PythonWorkerHost(w)
  w.say({ type: "ready" })

  const frames = []
  const p = host.run("code()", { fps: 60, scene: "S", style: "{}", onFrames: (n) => frames.push(n) })
  await host.whenReady() // let run()'s then-chain post
  await Promise.resolve()

  const runMsg = w.posted.find((m) => m.type === "run")
  assert.ok(runMsg, "a run was posted")
  assert.equal(runMsg.fps, 60)
  assert.equal(runMsg.scene, "S")
  assert.equal(runMsg.style, "{}")

  w.say(chunk(runMsg.id, 2))
  w.say(chunk(runMsg.id, 1))
  w.say({ type: "done", id: runMsg.id, scene: "S", scenes: ["S"], frames: 3 })

  const store = await p
  assert.equal(store.length, 3)
  assert.equal(store.done, true)
  assert.deepEqual(store.scenes, ["S"])
  assert.deepEqual(frames, [2, 3])
})

test("a load failure (id:-1) rejects whenReady and calls onLoadFailure — not a silent hang", async () => {
  const w = new FakeWorker()
  let failed = null
  const host = new PythonWorkerHost(w, { onLoadFailure: (m) => { failed = m } })
  w.say({ type: "error", id: -1, message: "Failed to load Python: boom", line: null, traceback: "" })

  assert.equal(failed, "Failed to load Python: boom")
  await assert.rejects(host.whenReady(), /Failed to load Python/)
})

test("a run issued after a load failure rejects rather than hanging forever (the Style-tab bug)", async () => {
  const w = new FakeWorker()
  const host = new PythonWorkerHost(w)
  w.say({ type: "error", id: -1, message: "Failed to load Python", line: null, traceback: "" })
  await assert.rejects(host.run("code()"), /Failed to load Python/)
})

test("a matching-id error rejects the run, keeping line and traceback", async () => {
  const w = new FakeWorker()
  const host = new PythonWorkerHost(w)
  w.say({ type: "ready" })
  const p = host.run("bad()")
  await host.whenReady(); await Promise.resolve()
  const id = w.posted.find((m) => m.type === "run").id

  w.say({ type: "error", id, message: "NameError: x", line: 4, traceback: "tb" })
  await assert.rejects(p, (e) => {
    assert.equal(e.line, 4)
    assert.equal(e.summary, "NameError: x")
    assert.equal(e.traceback, "tb")
    assert.match(e.message, /line 4: NameError: x/)
    return true
  })
})

test("a stale id's messages are ignored (a superseded bake's leftovers don't settle the current run)", async () => {
  const w = new FakeWorker()
  const host = new PythonWorkerHost(w)
  w.say({ type: "ready" })
  const p = host.run("code()")
  await host.whenReady(); await Promise.resolve()
  const id = w.posted.find((m) => m.type === "run").id

  // A done for a different id must not resolve the pending run.
  w.say({ type: "done", id: id + 99, scene: "X", scenes: ["X"], frames: 1 })
  let settled = false
  p.then(() => { settled = true }, () => { settled = true })
  await Promise.resolve(); await Promise.resolve()
  assert.equal(settled, false, "pending run stayed open")

  w.say({ type: "done", id, scene: "S", scenes: ["S"], frames: 0 })
  await p
})

test("a newer run supersedes an older one with { superseded: true }", async () => {
  const w = new FakeWorker()
  const host = new PythonWorkerHost(w)
  w.say({ type: "ready" })
  const first = host.run("one()")
  const second = host.run("two()")
  await host.whenReady(); await Promise.resolve(); await Promise.resolve()

  await assert.rejects(first, (e) => e.superseded === true)
  const runs = w.posted.filter((m) => m.type === "run")
  w.say({ type: "done", id: runs.at(-1).id, scene: "S", scenes: ["S"], frames: 0 })
  await second
})

test("spawnPythonWorker revokes the blob URL exactly once and posts init with absolute URLs", () => {
  const created = []
  const revoked = []
  const blobs = []
  const workers = []
  const g = globalThis
  const saved = { URL: g.URL, Blob: g.Blob, Worker: g.Worker, location: g.location }
  try {
    g.location = { href: "https://app.example/editor" }
    g.Blob = class { constructor(parts, opts) { blobs.push({ parts, opts }) } }
    g.URL = class extends saved.URL {
      static createObjectURL(b) { const u = `blob:${created.length}`; created.push(b); return u }
      static revokeObjectURL(u) { revoked.push(u) }
    }
    g.Worker = class { constructor(src, opts) { this.src = src; this.opts = opts; this.posted = []; workers.push(this) }
      postMessage(m) { this.posted.push(m) } }

    const worker = spawnPythonWorker({ workerUrl: "/w.js", manimUrl: "/m.py", texUrl: "/t.js" })

    assert.equal(created.length, 1, "one object URL created")
    assert.deepEqual(revoked, ["blob:0"], "revoked exactly once")
    assert.equal(worker.opts.type, "module")
    const init = worker.posted[0]
    assert.equal(init.type, "init")
    assert.equal(init.interrupt, null)
    assert.equal(init.manimUrl, "https://app.example/m.py")
    assert.equal(init.texUrl, "https://app.example/t.js")
  } finally {
    Object.assign(g, saved)
  }
})

test("spawnPythonWorker sends the interrupt buffer when given an Int32Array", () => {
  const g = globalThis
  const saved = { URL: g.URL, Blob: g.Blob, Worker: g.Worker, location: g.location }
  try {
    g.location = { href: "https://app.example/editor" }
    g.Blob = class {}
    g.URL = class extends saved.URL { static createObjectURL() { return "blob:x" } static revokeObjectURL() {} }
    g.Worker = class { constructor() { this.posted = [] } postMessage(m) { this.posted.push(m) } }
    const interrupt = new Int32Array(new SharedArrayBuffer(4))
    const worker = spawnPythonWorker({ workerUrl: "/w.js", manimUrl: "/m.py", texUrl: null, interrupt })
    assert.equal(worker.posted[0].interrupt, interrupt.buffer)
    assert.equal(worker.posted[0].texUrl, null)
  } finally {
    Object.assign(g, saved)
  }
})

// Safari blocked the worker's script and the editor sat at 0.00 / 0.00s saying nothing: a script that never runs has to
// be heard as Python failing to load.
test("spawnPythonWorker reports a script that never starts as a load failure, once", () => {
  const g = globalThis
  const saved = { URL: g.URL, Blob: g.Blob, Worker: g.Worker, location: g.location }
  try {
    g.location = { href: "https://app.example/editor" }
    g.Blob = class {}
    g.URL = class extends saved.URL { static createObjectURL() { return "blob:x" } static revokeObjectURL() {} }
    g.Worker = class { postMessage() {} }
    const spawn = (heard) => spawnPythonWorker({ workerUrl: "/w.js", manimUrl: "/m.py", onMessage: (m) => heard.push(m) })

    const blocked = []
    const a = spawn(blocked)
    a.onerror({})
    a.onerror({})
    assert.equal(blocked.length, 1)
    assert.equal(blocked[0].type, "error")
    assert.equal(blocked[0].id, -1)
    assert.match(blocked[0].message, /Failed to load Python/)

    const running = []
    const b = spawn(running)
    b.onmessage({ data: { type: "ready" } })
    b.onerror({ message: "later" })
    assert.deepEqual(running, [{ type: "ready" }])
  } finally {
    Object.assign(g, saved)
  }
})
