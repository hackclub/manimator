# ADR-0035: Encode the MP4 in-browser with WebCodecs + mp4-muxer, in a dedicated worker

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

Users need to download their animation as a shareable video. With all rendering client-side
and no backend doing Python/ffmpeg ([ADR-0029](0029-pyodide-in-browser-python.md)), the file
must be produced in the browser.

## Decision

`exportVideo` runs its **own** Pyodide worker (so the editor stays responsive), re-bakes every
`Scene` class in order, draws each baked frame to an offscreen canvas via the shared
`Renderer`, and feeds `VideoFrame`s to a **WebCodecs `VideoEncoder`** whose chunks are muxed by
**`mp4-muxer`** into an H.264 MP4 Blob. Export height is chosen in a dialog
(720/1080/1440/2160), each with a hardcoded H.264 level codec string and bitrate; keyframes
every 2 s; the encode queue is throttled (`encodeQueueSize > 8` → await). `canExport()` /
`isConfigSupported` gate on browser support with a "try Chrome/Edge/Firefox" error.

## Alternatives considered

- **Server-side ffmpeg encoding** — needs a backend + frame upload, contradicting the
  client-side architecture.
- **ffmpeg.wasm** — heavier. WebCodecs gives hardware-accelerated H.264 directly; mp4-muxer
  just containers it. The cost is Safari's WebCodecs gaps, hence the capability gate.

## Consequences

Export is a **full re-bake** (preview frames aren't persisted) and spins up a third Pyodide
worker, so the boot cost is paid again per export. Style must be threaded into the export bake
so the video matches the preview ([ADR-0036](0036-style-via-engine-globals.md)). Hardcoded
codec levels; a height not in the table falls back to 1080p, and one the browser can't
encode is an error. (This worker is spawned through the shared blob-wrapper helper —
[ADR-0033](0033-blob-wrapper-worker.md).)

## Evidence

- `app/javascript/editor/exporter.js` (mp4-muxer import; HEIGHTS table; `VideoEncoder` + Muxer; throttle; own worker, through `PythonWorkerHost`)
- `config/importmap.rb` (pin `mp4-muxer`); commits `9057b06`, `f3f453e`
