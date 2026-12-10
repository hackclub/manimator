import { FrameStore } from "editor/frames"

// One Python worker for the whole docs page (the editor's, workers/python_worker.js), shared by every live example.
// It bakes one scene at a time. Each example only ever has one bake waiting: asking again replaces it, so dragging a
// number never queues up stale scenes.
let worker = null
let ready = false
let running = null
let seq = 0
let loadFailures = 0
const waiting = [] // { owner, code, on }
const watchers = new Set()

function urls() {
  const meta = name => document.querySelector(`meta[name="${name}"]`)?.content
  return { worker: meta("docs-worker"), manim: meta("docs-manim"), tex: meta("docs-tex") }
}

function start() {
  const { worker: src, manim, tex } = urls()
  // The same way the editor starts it: a blob that imports the worker, so it loads wherever assets are served from
  const blob = URL.createObjectURL(new Blob([`import ${JSON.stringify(new URL(src, location.href).href)}`], { type: "text/javascript" }))
  worker = new Worker(blob, { type: "module" })
  URL.revokeObjectURL(blob)
  worker.onmessage = e => heard(e.data)
  worker.postMessage({ type: "init", interrupt: null, manimUrl: new URL(manim, location.href).href, texUrl: tex && new URL(tex, location.href).href })
}

function next() {
  if (!ready || running || !waiting.length) return
  running = waiting.shift()
  running.id = ++seq
  running.store = new FrameStore(running.id)
  worker.postMessage({ type: "run", id: running.id, code: running.code, fps: 30, scene: null })
}

function heard(msg) {
  if (msg.type === "ready") {
    ready = true
    watchers.forEach(fn => fn())
    watchers.clear()
    return next()
  }
  const job = running
  if (!job || msg.id !== job.id) {
    // Python itself failed to load (Pyodide comes from a CDN, so a dropped connection does it): start again a couple
    // of times, a little later each time, and only then does every example hear about it
    if (msg.type === "error" && msg.id === -1) {
      worker.terminate()
      worker = null
      if (++loadFailures < 3) setTimeout(() => { if (!worker) start() }, 2000 * loadFailures)
      else waiting.splice(0).forEach(j => j.on.error?.(msg.message))
    }
    return
  }
  if (msg.type === "chunk") {
    job.store.append(msg.data, msg.lengths, msg.meta)
    return
  }
  running = null
  // A bake that was asked for again while it ran is already out of date: its owner only wants the newer one
  const stale = waiting.some(j => j.owner === job.owner)
  if (!stale) {
    if (msg.type === "done") { job.store.done = true; job.on.done?.(job.store) }
    else if (msg.type === "error") job.on.error?.(msg.message, msg.line)
  }
  next()
}

// Bake `code` for `owner` (any object), then call on.done(store) or on.error(message, line).
export function bake(owner, code, on) {
  if (!worker) { loadFailures = Math.min(loadFailures, 2); start() }
  const at = waiting.findIndex(j => j.owner === owner)
  if (at >= 0) waiting.splice(at, 1)
  waiting.push({ owner, code, on })
  next()
}

export function forget(owner) {
  const at = waiting.findIndex(j => j.owner === owner)
  if (at >= 0) waiting.splice(at, 1)
}

// Calls fn once Python has loaded (right away if it already has).
export function whenReady(fn) {
  if (ready) fn()
  else watchers.add(fn)
}
