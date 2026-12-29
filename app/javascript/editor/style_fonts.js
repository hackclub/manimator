// The fonts a Style can use, and how to load them. Shared by the Style tab (style_controller), the editor's main stage
// and the MP4 export (editor_controller, exporter), so the font key -> real family mapping lives in one place.
//
// `css` is the family stack the canvas draws with (and what the bake echoes back as meta.font); `load` is the exact
// family to wait for before drawing (null = already on the system); `google` adds it to one Google Fonts request.
// Uploading a custom font is a later seam — the picker shows it, disabled.
export const FONTS = {
  "serif-cmu":      { label: "Computer Modern (serif)", css: `"Computer Modern Serif","Latin Modern Roman",Georgia,serif`, load: null },
  "garamond":       { label: "EB Garamond (serif)", css: `"EB Garamond",Georgia,serif`, load: "EB Garamond", google: "EB+Garamond:ital,wght@0,400;0,600;1,400" },
  "inter":          { label: "Inter (sans)", css: `"Inter","Helvetica Neue",Arial,sans-serif`, load: "Inter", google: "Inter:wght@400;600;700" },
  "nunito":         { label: "Nunito (rounded)", css: `"Nunito","Segoe UI",sans-serif`, load: "Nunito", google: "Nunito:wght@400;700" },
  "archivo-narrow": { label: "Archivo Narrow (condensed)", css: `"Archivo Narrow","Arial Narrow",sans-serif`, load: "Archivo Narrow", google: "Archivo+Narrow:wght@400;600" },
  "caveat":         { label: "Caveat (handwritten)", css: `"Caveat","Comic Sans MS",cursive`, load: "Caveat", google: "Caveat:wght@400;700" },
  "shantell":       { label: "Shantell Sans (marker)", css: `"Shantell Sans","Comic Neue",cursive`, load: "Shantell Sans", google: "Shantell+Sans:wght@400;600" },
  "jetbrains-mono": { label: "JetBrains Mono", css: `"JetBrains Mono",ui-monospace,monospace`, load: "JetBrains Mono", google: "JetBrains+Mono:wght@400;700" },
  "orbitron":       { label: "Orbitron (display)", css: `"Orbitron","Trebuchet MS",sans-serif`, load: "Orbitron", google: "Orbitron:wght@500;700" },
}

export const ROLES = ["background", "text", "accent1", "accent2", "accent3", "accent4", "muted"]

// What the bake wants for a style record ({ font: key, palette: { role: hex } }): the palette flattened, plus the CSS
// font family. Null for no style (manim's plain defaults).
export function renderPayload(style) {
  if (!style) return null
  const p = style.palette || {}
  const out = { font: FONTS[style.font]?.css || "" }
  for (const r of ROLES) if (p[r] != null) out[r] = p[r]
  return out
}

// One Google Fonts <link> for every family the styles use (idempotent; also gives the cards' samples their real font).
// Resolves once its stylesheet is in, or failed: until then the page has no such fonts to load.
let linked = null
export function ensureFontLinks() {
  if (typeof document === "undefined") return Promise.resolve()
  if (linked && document.getElementById("style-fonts")) return linked
  const families = [...new Set(Object.values(FONTS).map(f => f.google).filter(Boolean))]
  const link = document.createElement("link")
  link.id = "style-fonts"
  link.rel = "stylesheet"
  link.href = `https://fonts.googleapis.com/css2?${families.map(f => `family=${f}`).join("&")}&display=swap`
  linked = new Promise(resolve => { link.onload = link.onerror = () => resolve() })
  document.head.appendChild(link)
  return linked
}

// Make sure a style's font is actually loaded before a canvas draws with it (else it falls back and mismeasures).
// Google Fonts can hang (on a school's network, say), and a video mustn't wait on it: after `limit` ms this resolves
// anyway, to draw with the fallback, and `onLate` is called if the font does come in after all.
const FONT_WAIT = 3000
const gaveUp = new Set() // families already waited out once: not waited for again on every bake
export async function loadStyleFont(style, { limit, onLate } = {}) {
  const fam = FONTS[style?.font]?.load
  if (!fam || typeof document === "undefined" || !document.fonts) return // (one of our own fonts asks Google nothing)
  const links = ensureFontLinks()
  // (asked for before the links are in, document.fonts.load finds no such family and resolves at once, with nothing)
  const loaded = links.then(() => document.fonts.load(`16px "${fam}"`)).catch(() => {}).then(() => { gaveUp.delete(fam) })
  let timer
  const tooLong = new Promise(resolve => { timer = setTimeout(() => resolve(true), limit ?? (gaveUp.has(fam) ? 0 : FONT_WAIT)) })
  if (await Promise.race([loaded, tooLong])) {
    gaveUp.add(fam)
    if (onLate) loaded.then(onLate)
  }
  clearTimeout(timer)
}
