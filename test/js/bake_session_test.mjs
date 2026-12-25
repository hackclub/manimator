import test from "node:test"
import assert from "node:assert/strict"
import { BakeSession } from "editor/bake_session"

function makeMockSpawner() {
  const workers = []
  const spawn = opts => {
    const w = {
      opts,
      posted: [],
      terminated: false,
      postMessage(msg) { this.posted.push(msg) },
      terminate() { this.terminated = true },
      send(msg) { opts.onMessage(msg) },
    }
    workers.push(w)
    return w
  }
  return { spawn, workers }
}

test("BakeSession dispatches first run with id 1 and forwards matching messages", () => {
  const { spawn, workers } = makeMockSpawner()
  const seen = []
  const session = new BakeSession({
    spawn,
    buildPayload: ({ kind, id, code }) => ({ type: "run", kind, id, code }),
    onMessage: msg => seen.push(msg),
  })
  session.start()
  session.requestRun("print(1)")
  assert.equal(workers[0].posted.length, 0) // waits for ready

  workers[0].send({ type: "ready" })
  assert.deepEqual(workers[0].posted, [{ type: "run", kind: "bake", id: 1, code: "print(1)" }])

  workers[0].send({ type: "chunk", id: 1, data: "a" })
  workers[0].send({ type: "done", id: 1 })
  assert.deepEqual(seen.map(m => m.type), ["ready", "chunk", "done"])
  assert.equal(session.busy, false)
})

test("BakeSession drops stale messages from superseded runs", () => {
  const { spawn, workers } = makeMockSpawner()
  const seen = []
  const session = new BakeSession({ spawn, onMessage: msg => seen.push(msg) })
  session.start()
  workers[0].send({ type: "ready" })
  session.requestRun("v1")
  assert.equal(session.runSeq, 1)

  // Worker completes v1, then v2 starts
  workers[0].send({ type: "done", id: 1 })
  session.requestRun("v2")
  assert.equal(session.runSeq, 2)

  // Late chunk/done/error from run 1 must be ignored
  workers[0].send({ type: "chunk", id: 1, data: "stale" })
  workers[0].send({ type: "error", id: 1, message: "stale err" })
  workers[0].send({ type: "done", id: 1 })
  workers[0].send({ type: "chunk", id: 2, data: "fresh" })

  const chunks = seen.filter(m => m.type === "chunk")
  assert.deepEqual(chunks, [{ type: "chunk", id: 2, data: "fresh" }])
  assert.equal(session.busy, true)
})

test("BakeSession interrupts via SAB Atomics when present and coalesces pending run/seek", () => {
  const { spawn, workers } = makeMockSpawner()
  const sab = new Int32Array(new SharedArrayBuffer(4))
  const session = new BakeSession({ spawn, interrupt: sab })
  session.start()
  workers[0].send({ type: "ready" })
  session.requestRun("v1")
  assert.equal(session.runSeq, 1)

  // Two edits while busy: only latest pendingCode survives, SAB interrupt written
  session.requestRun("v2")
  session.requestRun("v3")
  assert.equal(Atomics.load(sab, 0), 2)
  assert.equal(workers.length, 1) // no respawn
  assert.equal(workers[0].terminated, false)

  // Seek also supersedes pending order on dispatch
  session.requestSeek("v3", 12)
  workers[0].send({ type: "cancelled", id: 1 })
  assert.equal(workers[0].posted[1].id, 2)
  assert.equal(workers[0].posted[1].seek, 12)
  workers[0].send({ type: "done", id: 2 })
  assert.equal(workers[0].posted[2].id, 3)
  assert.equal(workers[0].posted[2].code, "v3")
})

test("BakeSession terminates and respawns without SAB while preserving latest pending code", () => {
  const { spawn, workers } = makeMockSpawner()
  const session = new BakeSession({ spawn, interrupt: null })
  session.start()
  workers[0].send({ type: "ready" })
  session.requestRun("v1")
  session.requestRun("v2")
  session.requestRun("v3")

  assert.equal(workers[0].terminated, true)
  assert.equal(workers.length, 2) // v3 coalesces onto the already-respawning worker 1 without thrashing
  // Late message from terminated worker 0 is ignored
  workers[0].send({ type: "done", id: 1 })
  assert.equal(session.ready, false)

  workers[1].send({ type: "ready" })
  assert.equal(workers[1].posted.length, 1)
  assert.equal(workers[1].posted[0].code, "v3")
})

test("BakeSession surfaces id:-1 load failure and recovers on subsequent run", () => {
  const { spawn, workers } = makeMockSpawner()
  const errors = []
  const session = new BakeSession({ spawn, onError: msg => errors.push(msg) })
  session.start()
  workers[0].send({ type: "error", id: -1, message: "pyodide failed" })
  assert.equal(errors.length, 1)
  assert.equal(session.failed, true)
  assert.equal(session.ready, false)

  // Subsequent run respawns and recovers
  session.requestRun("retry")
  assert.equal(workers.length, 2)
  assert.equal(session.failed, false)
  workers[1].send({ type: "ready" })
  assert.equal(workers[1].posted[0].code, "retry")
})

test("BakeSession destroy terminates active worker and drops late messages", () => {
  const { spawn, workers } = makeMockSpawner()
  const seen = []
  const session = new BakeSession({ spawn, onMessage: msg => seen.push(msg) })
  session.start()
  workers[0].send({ type: "ready" })
  session.requestRun("v1")
  session.destroy()

  assert.equal(workers[0].terminated, true)
  assert.equal(session.busy, false)
  workers[0].send({ type: "done", id: 1 })
  workers[0].send({ type: "error", id: -1, message: "after destroy" })
  assert.deepEqual(seen.map(m => m.type), ["ready"])
})
