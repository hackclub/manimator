// Characterization tests for renderPayload — the single source of the bake's style record,
// shared by the editor main stage, the Style preview, and the MP4 export (ADR-0036). Pinning
// its shape guards against preview/export divergence when the worker-host and style threading
// are unified. Pure function, no DOM.

import { test } from "node:test"
import assert from "node:assert/strict"
import { renderPayload, ROLES, FONTS } from "../../app/javascript/editor/style_fonts.js"

test("no style renders as null (manim's plain defaults)", () => {
  assert.equal(renderPayload(null), null)
  assert.equal(renderPayload(undefined), null)
})

test("palette roles present are flattened onto the payload; absent roles are omitted", () => {
  const payload = renderPayload({
    font: "inter",
    palette: { background: "#000", text: "#fff", accent1: "#f00" },
  })
  assert.equal(payload.background, "#000")
  assert.equal(payload.text, "#fff")
  assert.equal(payload.accent1, "#f00")
  // Roles not supplied are not emitted (so manim keeps its default for them).
  assert.ok(!("accent2" in payload))
  assert.ok(!("muted" in payload))
})

test("font key maps to its CSS family stack; every ROLE is a legal key", () => {
  const payload = renderPayload({ font: "inter", palette: {} })
  assert.equal(payload.font, FONTS.inter.css)
  // Guard the role vocabulary so a renamed role can't silently drop from the payload.
  assert.deepEqual(ROLES, ["background", "text", "accent1", "accent2", "accent3", "accent4", "muted"])
})

test("an unknown font key yields an empty family (never undefined)", () => {
  const payload = renderPayload({ font: "does-not-exist", palette: {} })
  assert.equal(payload.font, "")
})

test("a null role value is treated as absent (not written as null)", () => {
  const payload = renderPayload({ font: "inter", palette: { text: null, accent1: "#0f0" } })
  assert.ok(!("text" in payload))
  assert.equal(payload.accent1, "#0f0")
})

test("a missing palette object is tolerated", () => {
  const payload = renderPayload({ font: "inter" })
  assert.equal(payload.font, FONTS.inter.css)
  for (const r of ROLES) assert.ok(!(r in payload))
})
