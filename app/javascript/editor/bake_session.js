import { spawnPythonWorker } from "editor/python_worker_host"

// Dependency-injected Python worker bake/seek/interrupt session manager.
// Encapsulates worker spawn/respawn, SharedArrayBuffer Atomics interrupt vs terminate+respawn,
// pendingCode/pendingSeek coalescing, monotonic runId stale-message filtering (preserving id === -1
// load failures), and clean destroy().
export class BakeSession {
  constructor({
    spawn = spawnPythonWorker,
    workerUrl,
    manimUrl,
    texUrl,
    interrupt = null,
    buildPayload,
    onMessage,
    onError,
    onReady,
    onState,
  } = {}) {
    this.spawn = spawn
    this.workerUrl = workerUrl
    this.manimUrl = manimUrl
    this.texUrl = texUrl
    this.interrupt = interrupt
    this.buildPayload = buildPayload
    this.onMessage = onMessage
    this.onError = onError
    this.onReady = onReady
    this.onState = onState

    this.worker = null
    this.ready = false
    this.busy = false
    this.failed = false
    this.destroyed = false
    this.stopping = false
    this.runSeq = 0
    this.runCode = null
    this.runIsPreview = false
    this.runSeek = null
    this.pendingCode = null
    this.pendingPreview = false
    this.pendingSeek = null
  }

  _emitState() {
    this.onState?.({
      ready: this.ready,
      busy: this.busy,
      failed: this.failed,
      runSeq: this.runSeq,
      runSeek: this.runSeek,
      pendingCode: this.pendingCode,
      pendingSeek: this.pendingSeek,
    })
  }

  start() {
    if (this.destroyed) return null
    this.ready = false
    this.busy = false
    this.failed = false
    this.runSeek = null
    if (this.interrupt) Atomics.store(this.interrupt, 0, 0)
    const worker = this.spawn({
      workerUrl: this.workerUrl,
      manimUrl: this.manimUrl,
      texUrl: this.texUrl,
      interrupt: this.interrupt,
      onMessage: msg => {
        if (this.destroyed || this.worker !== worker) return
        this.handleMessage(msg)
      },
    })
    this.worker = worker
    this._emitState()
    return worker
  }

  requestRun(code, preview = false) {
    if (this.destroyed) return
    this.pendingCode = code
    this.pendingPreview = preview
    if (this.failed) this.start()
    if (!this.ready) { this._emitState(); return }
    if (this.busy) {
      if (this.runSeek != null) { this._emitState(); return } // a seek is quick: bake follows it
      this._interruptOrRestart()
      return
    }
    this.dispatch()
  }

  requestSeek(code, frame) {
    if (this.destroyed) return
    this.pendingSeek = { code, frame }
    if (this.failed) this.start()
    if (!this.ready) { this._emitState(); return }
    if (this.busy) {
      if (this.runSeek == null) this._interruptOrRestart()
      else this._emitState()
      return
    }
    this.dispatch()
  }

  clearPendingCode() {
    this.pendingCode = null
    this._emitState()
  }

  _interruptOrRestart() {
    if (this.interrupt) {
      Atomics.store(this.interrupt, 0, 2) // SIGINT -> KeyboardInterrupt in Python
      this._emitState()
      return
    }
    this.worker?.terminate()
    this.start()
  }

  dispatch() {
    if (this.destroyed || !this.ready || this.busy || !this.worker) return null
    const seek = this.pendingSeek
    if (seek) {
      this.pendingSeek = null
      const id = ++this.runSeq
      this.busy = true
      this.runSeek = seek
      const payload = this.buildPayload
        ? this.buildPayload({ kind: "seek", id, code: seek.code, frame: seek.frame })
        : { type: "run", id, code: seek.code, seek: seek.frame }
      this.worker.postMessage(payload)
      this._emitState()
      return { kind: "seek", id, seek }
    }
    this.runSeek = null
    if (this.pendingCode == null) { this._emitState(); return null }
    const code = this.pendingCode
    const preview = !!this.pendingPreview
    this.pendingCode = null
    const id = ++this.runSeq
    this.busy = true
    this.runCode = code
    this.runIsPreview = preview
    const payload = this.buildPayload
      ? this.buildPayload({ kind: "bake", id, code, preview })
      : { type: "run", id, code }
    this.worker.postMessage(payload)
    this._emitState()
    return { kind: "bake", id, code, preview }
  }

  stop() {
    if (this.destroyed || !this.busy) return false
    this.pendingCode = null
    this.stopping = true
    if (this.interrupt) {
      Atomics.store(this.interrupt, 0, 2)
      this._emitState()
      return true
    }
    const id = this.runSeq
    this.worker?.terminate()
    this.start()
    this.handleMessage({ type: "cancelled", id })
    return true
  }

  handleMessage(msg) {
    if (this.destroyed || !msg) return
    if (msg.type === "ready") {
      this.ready = true
      this.failed = false
      this.onReady?.(msg)
      this.onMessage?.(msg)
      this.dispatch()
      return
    }
    // Load failure (id === -1): always surface and mark failed so future runs can recover via restart
    if (msg.type === "error" && msg.id === -1) {
      this.ready = false
      this.busy = false
      this.failed = true
      this.runSeek = null
      this.onError?.(msg)
      this.onMessage?.(msg)
      this._emitState()
      return
    }
    // Drop stale messages from superseded runs
    if (msg.id !== this.runSeq) return
    if (msg.type === "done" || msg.type === "cancelled" || msg.type === "error") {
      this.busy = false
      const wasSeek = this.runSeek != null
      const wasStopping = this.stopping
      if (msg.type === "cancelled") this.stopping = false
      if (msg.type === "error") this.onError?.(msg)
      this.onMessage?.(msg, { wasSeek, wasStopping })
      this.runSeek = null
      if (!this.destroyed) this.dispatch()
      else this._emitState()
      return
    }
    this.onMessage?.(msg, { wasSeek: this.runSeek != null, wasStopping: this.stopping })
  }

  destroy() {
    if (this.destroyed) return
    this.destroyed = true
    this.ready = false
    this.busy = false
    this.pendingCode = null
    this.pendingSeek = null
    this.runSeek = null
    this.stopping = false
    const w = this.worker
    this.worker = null
    w?.terminate()
    this._emitState()
  }
}
