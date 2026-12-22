# ADR-0038: Render frames to a 2D canvas in Manim's coordinate system, with per-instance font state

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

Previews must show the baked Manim scene (and a scrubbable thumbnail, and the Style-tab
preview) without a server render or a video file.

## Decision

`editor/renderer.js` draws baked frame buffers directly to a **Canvas 2D** context
(`alpha:false`) in **Manim units** (`FRAME_HEIGHT=8`, 16:9). Font families are an array on each
`Renderer` **instance**, so a Style can swap the body font on one canvas without affecting
another; a `widthCache` memoizes text measurement and is cleared when the font changes or the
webfont finishes loading. Multiple `Renderer` instances exist (main stage, home thumb, two
Style-tab canvases).

## Alternatives considered

- **Server-side video render**, **`<video>`/image-sequence playback**, or **WebGL** — rejected
  for latency and the simplicity of 2D vector drawing.

## Consequences

Instant client-side preview and scrubbing with no video pipeline; styling (palette + body
font) is applied in the bake and the canvas just draws what comes back. Text metrics depend on
fonts being loaded, so redraws are forced on font load. MP4 export reuses the same `Renderer`
([ADR-0035](0035-webcodecs-mp4-export.md)).

## Evidence

- `app/javascript/editor/renderer.js` (Canvas 2D, Manim coords, per-instance fonts, `widthCache`)
- `app/javascript/controllers/editor_controller.js` (multiple Renderers, redraw on font load); `editor/frames.js` (background/font in the store)
