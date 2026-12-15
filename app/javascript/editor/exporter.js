import { Muxer, ArrayBufferTarget } from "mp4-muxer"
import { FrameStore } from "editor/frames"
import { Renderer } from "editor/renderer"
import { renderPayload, loadStyleFont } from "editor/style_fonts"

// What an export is: 16:9 H.264 at a height picked in the editor's export dialog (1080p unless said), at the frame
// rate picked there. Each height has the High profile level that covers it at 60 fps, and a bitrate to match.
export const HEIGHTS = {
  720: { codec: "avc1.640020", bitrate: 5_000_000 }, // level 3.2
  1080: { codec: "avc1.64002a", bitrate: 8_000_000 }, // level 4.2
  1440: { codec: "avc1.640032", bitrate: 16_000_000 }, // level 5.0
  2160: { codec: "avc1.640033", bitrate: 35_000_000 }, // level 5.1
}
const KEYFRAME_EVERY_SECONDS = 2

export function canExport() {
  return typeof VideoEncoder !== "undefined" && typeof VideoFrame !== "undefined"
}

// A video as an MP4: every Scene class in the file, rendered in order, one after another. It runs its own Python
// worker, so the editor keeps working while it goes. onProgress gets a few words for the editor to show.
// Resolves to { blob, seconds }.
export async function exportVideo({ code, workerUrl, manimUrl, texUrl, fps, height = 1080, style = null, onProgress = () => {} }) {
  if (!canExport()) throw new Error("This browser can't make videos. Try Chrome, Edge or Firefox.")
  // The look the video renders in (Style tab): the JSON the bake wants, and the webfont ready so the canvas draws it.
  const styleJson = renderPayload(style) ? JSON.stringify(renderPayload(style)) : null
  if (style) await loadStyleFont(style)
  const { codec, bitrate } = HEIGHTS[height] ?? HEIGHTS[1080]
  const HEIGHT = HEIGHTS[height] ? height : 1080, WIDTH = Math.round((HEIGHT * 16) / 9)
  const config = { codec, width: WIDTH, height: HEIGHT, bitrate, framerate: fps }
  if (!(await VideoEncoder.isConfigSupported(config)).supported) throw new Error(`This browser can't encode ${HEIGHT}p H.264 video. Try a smaller size.`)

  const python = await startPython(workerUrl, manimUrl, texUrl, onProgress)
  try {
    const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: "avc", width: WIDTH, height: HEIGHT, frameRate: fps }, fastStart: "in-memory" })
    let failure = null
    const encoder = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: e => { failure = e } })
    encoder.configure(config)

    const canvas = document.createElement("canvas")
    const renderer = new Renderer(canvas)
    renderer.resizePixels(WIDTH, HEIGHT)

    // A plain run renders the file's last scene and says which scenes there are; the others are run by name
    onProgress("rendering")
    const first = await python.run(code, fps, null, n => onProgress(`rendering · ${n} frames`), styleJson)
    const { scenes } = first
    let frame = 0
    for (const [i, name] of scenes.entries()) {
      const counting = n => onProgress(`rendering ${name} (${i + 1} of ${scenes.length}) · ${n} frames`)
      const store = name === first.scene ? first : await python.run(code, fps, name, counting, styleJson)
      onProgress(`encoding ${name} (${i + 1} of ${scenes.length})`)
      renderer.setBodyFont(store.font) // the style's body font (empty = the serif default)
      for (const data of store.frames) {
        if (failure) throw failure
        renderer.draw(data, store.strings, store.background, {})
        const videoFrame = new VideoFrame(canvas, { timestamp: Math.round((frame * 1e6) / fps), duration: Math.round(1e6 / fps) })
        encoder.encode(videoFrame, { keyFrame: frame % (fps * KEYFRAME_EVERY_SECONDS) === 0 })
        videoFrame.close()
        frame++
        // Don't race ahead of the encoder: frames waiting for it are full-size bitmaps
        while (encoder.encodeQueueSize > 8) await new Promise(resolve => setTimeout(resolve, 5))
      }
    }
    if (frame === 0) throw new Error("There's nothing to export yet: the video has no frames.")
    onProgress("finishing the MP4")
    await encoder.flush()
    if (failure) throw failure
    encoder.close()
    muxer.finalize()
    return { blob: new Blob([muxer.target.buffer], { type: "video/mp4" }), seconds: frame / fps }
  } finally {
    python.stop()
  }
}

// A Python worker of the export's own, as the editor starts one (editor_controller#startWorker)
function startPython(workerUrl, manimUrl, texUrl, onProgress) {
  const src = new URL(workerUrl, location.href).href
  const blob = URL.createObjectURL(new Blob([`import ${JSON.stringify(src)}`], { type: "text/javascript" }))
  const worker = new Worker(blob, { type: "module" })
  URL.revokeObjectURL(blob)
  onProgress("loading Python")

  let pending = null
  let seq = 0
  const ready = new Promise((resolve, reject) => {
    worker.onmessage = ({ data: msg }) => {
      if (msg.type === "ready") return resolve()
      if (msg.type === "error" && msg.id === -1) return reject(new Error(msg.message))
      if (!pending || msg.id !== pending.id) return
      if (msg.type === "chunk") {
        pending.store.append(msg.data, msg.lengths, msg.meta)
        pending.onFrames(pending.store.length)
      } else if (msg.type === "done") {
        pending.store.done = true
        pending.store.scenes = msg.scenes
        pending.store.scene = msg.scene
        pending.resolve(pending.store)
        pending = null
      } else if (msg.type === "error" || msg.type === "cancelled") {
        pending.reject(Object.assign(new Error(msg.line ? `line ${msg.line}: ${msg.message}` : msg.message ?? "cancelled"), { line: msg.line, summary: msg.message ?? "cancelled", traceback: msg.traceback }))
        pending = null
      }
    }
    worker.onerror = e => reject(new Error(e.message))
  })
  worker.postMessage({ type: "init", interrupt: null, manimUrl: new URL(manimUrl, location.href).href, texUrl: texUrl && new URL(texUrl, location.href).href })

  return ready.then(() => ({
    run(code, fps, scene, onFrames, style = null) {
      return new Promise((resolve, reject) => {
        const id = ++seq
        pending = { id, store: new FrameStore(id), onFrames, resolve, reject }
        worker.postMessage({ type: "run", id, code, fps, scene, style })
      })
    },
    stop() { worker.terminate() },
  }), e => { worker.terminate(); throw e })
}
