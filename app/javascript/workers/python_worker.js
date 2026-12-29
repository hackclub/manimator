// Python worker: boots Pyodide once, then bakes scenes into frame buffers and
// streams them to the main thread after every self.play() / self.wait().
// Runs as a module worker outside the importmap, so it imports nothing by bare name.
// Served with a COEP header of its own, which Safari needs to run it (ADR-0078).
const PYODIDE_URL = "https://cdn.jsdelivr.net/pyodide/v314.0.7/full/"
const WORKER_ORIGIN = new URL(import.meta.url).origin

function sameOriginAssetUrl(raw) {
  if (typeof raw !== "string" || !raw) return null
  const u = new URL(raw, WORKER_ORIGIN)
  if (u.origin !== WORKER_ORIGIN || !u.pathname.startsWith("/")) return null
  return `${WORKER_ORIGIN}${u.pathname}${u.search}`
}

let interrupt = null
let runScene = null
let pyodide = null
let booted = null

// LaTeX: MathJax, built to run without a DOM (vendor/javascript/tex_paths.js, 1.6 MB, 0.6 MB over the wire), loads
// alongside Pyodide. manim.py asks it for an equation's outlines while it bakes, so it has to answer at once:
// (tex) -> JSON of the glyphs, or of { error } with TeX's message. If it fails to load, equations stay plain text.
async function loadTex(texUrl) {
  if (!texUrl) return null
  try {
    const { texToPaths } = await import(texUrl)
    return (tex) => {
      try { return JSON.stringify(texToPaths(tex)) } catch (e) { return JSON.stringify({ error: String(e?.message ?? e) }) }
    }
  } catch { return null }
}

async function boot(manimUrl, texUrl) {
  const safeManimUrl = sameOriginAssetUrl(manimUrl)
  if (!safeManimUrl) throw new Error("Invalid manim.py asset URL")
  const safeTexUrl = texUrl ? sameOriginAssetUrl(texUrl) : null
  const t0 = performance.now()
  const [{ loadPyodide }, manimSource, tex] = await Promise.all([
    import(`${PYODIDE_URL}pyodide.mjs`),
    fetch(safeManimUrl).then((r) => r.text()),
    loadTex(safeTexUrl),
  ])
  pyodide = await loadPyodide({ indexURL: PYODIDE_URL })
  await pyodide.loadPackage("numpy")
  pyodide.FS.writeFile("/home/pyodide/manim.py", manimSource)
  pyodide.runPython("import sys; sys.path.insert(0, '/home/pyodide'); import manim")
  const manim = pyodide.pyimport("manim")
  if (tex) manim._set_tex_renderer(tex)
  runScene = manim._run_user_scene
  if (interrupt) pyodide.setInterruptBuffer(interrupt)
  self.postMessage({ type: "ready", ms: performance.now() - t0 })
}

// seek: a frame number, to bake only that frame (a value being scrubbed, shown at once); it comes as one chunk.
// style: a JSON string of the look to render in (the editor's Style tab), or null for manim's plain defaults.
function run(id, code, fps, scene, seek = null, style = null) {
  if (interrupt) Atomics.store(interrupt, 0, 0)
  const t0 = performance.now()
  let frames = 0
  const emit = (data, lengths, meta) => {
    const d = data.getBuffer()
    const l = lengths.getBuffer()
    const f32 = new Float32Array(d.data)
    const i32 = new Int32Array(l.data)
    d.release()
    l.release()
    frames += i32.length
    self.postMessage({ type: "chunk", id, data: f32, lengths: i32, meta: JSON.parse(meta) }, [f32.buffer, i32.buffer])
  }
  try {
    // seek and style go as keyword args so each can be left off cleanly (JS null isn't Python None); no extra args
    // means the plain call the editor has always made.
    const kw = {}
    if (seek != null) kw.seek = seek
    if (style != null) kw.style = style
    const result = Object.keys(kw).length ? runScene.callKwargs(code, emit, fps, scene, kw) : runScene(code, emit, fps, scene)
    const [name, scenes] = result.toJs()
    result.destroy()
    self.postMessage({ type: "done", id, ms: performance.now() - t0, frames, scene: name, scenes })
  } catch (err) {
    const text = String(err?.message ?? err)
    const lines = [...text.matchAll(/File "<scene>", line (\d+)/g)]
    const line = lines.length ? Number(lines[lines.length - 1][1]) : null
    if (text.includes("KeyboardInterrupt")) {
      self.postMessage({ type: "cancelled", id, line, traceback: cleanTraceback(text) }) // the line it was on, if stopped
      return
    }
    const summary = text.trim().split("\n").filter(Boolean).pop() ?? text
    self.postMessage({ type: "error", id, message: summary, line, traceback: cleanTraceback(text) })
  }
}

// Drop frames from the engine itself so tracebacks point at the user's code.
function cleanTraceback(text) {
  const out = []
  let skip = false
  for (const line of text.split("\n")) {
    if (/^\s+File "/.test(line)) skip = !line.includes('"<scene>"')
    if (!skip) out.push(line)
  }
  return out.join("\n")
}

self.onmessage = async (e) => {
  // Dedicated workers receive e.origin === "" from their creator; guard against any mismatched origin anyway.
  if (e.origin && e.origin !== self.location.origin) return
  const msg = e.data
  if (msg.type === "init") {
    interrupt = msg.interrupt ? new Int32Array(msg.interrupt) : null
    booted = boot(msg.manimUrl, msg.texUrl).catch((err) => {
      self.postMessage({ type: "error", id: -1, message: `Failed to load Python: ${err}`, line: null, traceback: "" })
    })
    return
  }
  if (msg.type === "run") {
    await booted
    if (runScene) run(msg.id, msg.code, msg.fps, msg.scene, msg.seek ?? null, msg.style ?? null)
  }
}
