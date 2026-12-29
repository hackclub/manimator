import { FrameStore } from "editor/frames"

// Spawning and talking to the Python worker (workers/python_worker.js) in one place, so the
// four sites that need one — the editor, the Style preview, the MP4 export and the docs
// examples — stop hand-copying the COEP blob-wrapper and the reply switch. That copy-paste had
// already drifted into two bugs that both lived only in the Style tab's copy: a leaked object
// URL, and the tab hanging on "rendering…" forever when Pyodide failed to load.
//
// A module worker loaded straight off the asset URL won't instantiate on the editor's
// cross-origin-isolated page, so it's wrapped in a blob that imports the real worker by absolute
// URL; the worker needs absolute URLs to fetch manim.py and the TeX bundle too (ADR-0032,
// ADR-0033). Safari checks the imported script as well, so the server sends it with a COEP header
// of its own (lib/middleware/worker_embedder_policy.rb, ADR-0078).

// Build the worker and send its init. `interrupt` is an Int32Array whose SharedArrayBuffer the
// worker maps for SIGINT (the editor's), or null. Pass `onMessage` to take every reply yourself
// — the editor, the docs and the Style tab keep their own message loops and only want the
// spawn; the MP4 export, which bakes once and wants a promise, uses PythonWorkerHost below instead.
export function spawnPythonWorker({ workerUrl, manimUrl, texUrl, interrupt = null, onMessage } = {}) {
  const src = new URL(workerUrl, location.href).href
  const blob = URL.createObjectURL(new Blob([`import ${JSON.stringify(src)}`], { type: "text/javascript" }))
  const worker = new Worker(blob, { type: "module" })
  // The worker has read the blob by now; revoking here (rather than never) is the leak fix.
  URL.revokeObjectURL(blob)
  if (onMessage) {
    let heard = false
    worker.onmessage = (e) => { heard = true; onMessage(e.data) }
    // The script itself never ran (blocked, or not fetched), so nothing in it can say so: said here as Python failing
    // to load is (id -1), or the page would wait on it for good. Once it's spoken it reports its own errors.
    worker.onerror = (e) => {
      if (heard) return
      heard = true
      onMessage({ type: "error", id: -1, message: `Failed to load Python: ${e?.message || "its worker didn't start"}`, line: null, traceback: "" })
    }
  }
  worker.postMessage({
    type: "init",
    interrupt: interrupt ? interrupt.buffer : null,
    manimUrl: new URL(manimUrl, location.href).href,
    texUrl: texUrl ? new URL(texUrl, location.href).href : null,
  })
  return worker
}

// The Error a rejected run carries, keeping the worker's line and traceback for the editor to show.
function bakeError({ message, line, traceback }) {
  const text = line ? `line ${line}: ${message}` : (message ?? "cancelled")
  return Object.assign(new Error(text), { line: line ?? null, summary: message ?? "cancelled", traceback: traceback ?? "" })
}

// A host for a consumer that bakes one scene at a time and wants each run as a promise: the
// MP4 export. It owns the reply switch, so the load-failure reply
// (`{ type: "error", id: -1 }`, which the worker sends once and then answers no run — it resolves
// `booted` even on failure) rejects whenReady() and any pending run, instead of being dropped
// into a permanent "rendering…". A newer run supersedes an older one.
export class PythonWorkerHost {
  #worker
  #seq = 0
  #pending = null
  #ready
  #settleReady
  #onLoadFailure

  // `worker` is anything with postMessage/onmessage/terminate — spawnPythonWorker's, or a fake
  // in a test. onLoadFailure(message) fires if Pyodide never loads.
  constructor(worker, { onLoadFailure } = {}) {
    this.#worker = worker
    this.#onLoadFailure = onLoadFailure
    this.#ready = new Promise((resolve, reject) => { this.#settleReady = { resolve, reject } })
    this.#ready.catch(() => {}) // ready rejects on load failure; swallow so an unawaited host is quiet
    worker.onmessage = (e) => this.#heard(e.data)
    // A worker-script error (not a bake error the worker reports): reject rather than hang.
    worker.onerror = (e) => {
      const err = bakeError({ message: e?.message || "The renderer stopped unexpectedly.", line: null, traceback: "" })
      this.#settleReady.reject(err) // a no-op once ready has resolved
      const pending = this.#pending
      this.#pending = null
      pending?.reject(err)
    }
  }

  // Resolves once Python has loaded, rejects if it failed to — so a caller can surface that
  // rather than wait forever.
  whenReady() { return this.#ready }

  // Bake `code`, resolving to its FrameStore on the worker's "done", or rejecting on
  // error / cancelled / load failure. A run issued while one is pending supersedes it: the older
  // promise rejects with { superseded: true }. onFrames(n) is called as chunks arrive.
  run(code, { fps = 30, scene = null, seek = null, style = null, onFrames } = {}) {
    return this.#ready.then(() => new Promise((resolve, reject) => {
      if (this.#pending) this.#pending.reject(Object.assign(new Error("superseded"), { superseded: true }))
      const id = ++this.#seq
      this.#pending = { id, store: new FrameStore(id), onFrames, resolve, reject }
      this.#worker.postMessage({ type: "run", id, code, fps, scene, seek, style })
    }))
  }

  terminate() { this.#worker.terminate() }

  #heard(msg) {
    if (msg.type === "ready") return this.#settleReady.resolve()
    if (msg.type === "error" && msg.id === -1) {
      this.#onLoadFailure?.(msg.message)
      this.#settleReady.reject(bakeError(msg))
      const pending = this.#pending
      this.#pending = null
      pending?.reject(bakeError(msg))
      return
    }
    const pending = this.#pending
    if (!pending || msg.id !== pending.id) return // a stale (superseded) bake's leftovers
    if (msg.type === "chunk") {
      pending.store.append(msg.data, msg.lengths, msg.meta)
      pending.onFrames?.(pending.store.length)
      return
    }
    this.#pending = null
    if (msg.type === "done") {
      pending.store.done = true
      pending.store.scenes = msg.scenes
      pending.store.scene = msg.scene
      pending.resolve(pending.store)
    } else { // error or cancelled
      pending.reject(bakeError(msg))
    }
  }
}
