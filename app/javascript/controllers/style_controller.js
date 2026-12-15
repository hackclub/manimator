import { Controller } from "@hotwired/stimulus"
import { Renderer } from "editor/renderer"
import { FrameStore } from "editor/frames"

// The Style tab: pick a font and a palette (a Style) for your video, edit it, or make your own, and see it on a scene
// you can scrub. The preview runs its own Python worker — a second one, booted only when you first open this tab, so
// everyone else pays nothing for it. The look is applied in the bake (manim.py); here we just hand it the palette and
// the font and draw what comes back.
//
// Fonts the editor knows how to load and name. `css` is the family stack the canvas draws with (and what the bake
// echoes back); `load` is the exact family to wait for before drawing (null = already on the system); `google` adds it
// to one Google Fonts request. Uploading your own font is a later seam — the picker shows it, disabled.
const FONTS = {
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
const ROLES = ["background", "text", "accent1", "accent2", "accent3", "accent4", "muted"]
const ROLE_LABELS = { background: "Background", text: "Text & ink", accent1: "Accent 1", accent2: "Accent 2", accent3: "Accent 3", accent4: "Accent 4", muted: "Muted" }
const NO_HL = { hoverLine: null, focus: null, overLine: null }
const HEX6 = /^#[0-9a-fA-F]{6}$/

export default class extends Controller {
  static targets = ["cards", "panel", "canvas", "note", "play", "time", "total", "status", "timeline", "playhead",
                    "name", "font", "roles", "delete", "apply", "saved", "inUse", "editTitle", "sourceMine", "sourceDemo"]
  static values = {
    styles: Array, currentId: Number, sceneId: Number, scenesUrl: String, stylesUrl: String,
    mine: String, demo: String, worker: String, manim: String, tex: String,
  }

  connect() {
    this.styles = this.stylesValue.map(s => ({ ...s, palette: { ...s.palette } }))
    this.selectedId = this.currentIdValue || this.styles[0]?.id || null
    this.source = this.hasMineValue && this.mineValue.trim() ? "mine" : "demo"
    this.frame = 0
    this.playing = false
    this.started = false
    this.renderFontOptions()
    this.renderCards()
    this.select(this.selectedId, { bake: false })

    this.app = this.element.closest(".app")
    this.onView = e => { if (e.detail?.view === "style") this.ensureStarted() }
    this.app?.addEventListener("shell:changed", this.onView)
    this.onResize = () => this.fitCanvas()
    window.addEventListener("resize", this.onResize)
    if (this.app?.dataset.view === "style") this.ensureStarted()
  }

  disconnect() {
    this.app?.removeEventListener("shell:changed", this.onView)
    window.removeEventListener("resize", this.onResize)
    cancelAnimationFrame(this.raf)
    this.worker?.terminate()
  }

  // The 2nd worker, the preview renderer and the fonts, set up the first time the tab is opened (not before).
  ensureStarted() {
    if (this.started) return
    this.started = true
    this.loadFonts()
    this.renderer = new Renderer(this.canvasTarget)
    // Same blob-wrapped module worker the editor uses: a plain module worker off the asset URL won't instantiate under
    // the editor's cross-origin isolation, and the worker needs absolute URLs to fetch manim.py and the TeX bundle.
    const src = new URL(this.workerValue, location.href).href
    const blob = URL.createObjectURL(new Blob([`import ${JSON.stringify(src)}`], { type: "text/javascript" }))
    this.worker = new Worker(blob, { type: "module" })
    this.worker.onmessage = e => this.onMessage(e.data)
    this.worker.postMessage({ type: "init", interrupt: null,
      manimUrl: new URL(this.manimValue, location.href).href,
      texUrl: this.texValue && new URL(this.texValue, location.href).href })
    this.fitCanvas()
    this.bake()
  }

  // One Google Fonts request for every family the styles use, plus the CSS so the cards' samples show the real font.
  loadFonts() {
    const families = [...new Set(Object.values(FONTS).map(f => f.google).filter(Boolean))]
    if (!families.length || document.getElementById("style-fonts")) return
    const link = document.createElement("link")
    link.id = "style-fonts"
    link.rel = "stylesheet"
    link.href = `https://fonts.googleapis.com/css2?${families.map(f => `family=${f}`).join("&")}&display=swap`
    document.head.appendChild(link)
  }

  // ---- cards -----------------------------------------------------------------------------------------------------

  renderFontOptions() {
    this.fontTarget.innerHTML = ""
    for (const [key, f] of Object.entries(FONTS)) {
      this.fontTarget.append(new Option(f.label, key))
    }
    const soon = new Option("Upload a font… (soon)", "")
    soon.disabled = true
    this.fontTarget.append(soon)
  }

  renderCards() {
    this.cardsTarget.innerHTML = ""
    for (const style of this.styles) {
      this.cardsTarget.append(this.card(style))
    }
    const add = document.createElement("button")
    add.type = "button"
    add.className = "style-card style-card--new"
    add.setAttribute("aria-label", "New style")
    add.innerHTML = `<span class="style-card__plus" aria-hidden="true">+</span><span class="style-card__name">New style</span>`
    add.addEventListener("click", () => this.newStyle())
    this.cardsTarget.append(add)
  }

  card(style) {
    const p = style.palette
    const el = document.createElement("button")
    el.type = "button"
    el.className = "style-card"
    el.dataset.id = style.id
    el.classList.toggle("style-card--on", style.id === this.selectedId)
    el.classList.toggle("style-card--inuse", style.id === this.currentIdValue)
    const accents = ["accent1", "accent2", "accent3", "accent4"].map(r => `<span class="style-card__dot" style="background:${p[r] || p.text}"></span>`).join("")
    el.innerHTML = `
      <span class="style-card__swatch" style="background:${p.background};color:${p.text};font-family:${FONTS[style.font]?.css || "inherit"}">
        <span class="style-card__aa">Aa</span>
        <span class="style-card__dots">${accents}</span>
      </span>
      <span class="style-card__name">${escapeHtml(style.name)}${style.id === this.currentIdValue ? ' <span class="style-card__check" aria-hidden="true">✓</span>' : ""}</span>`
    el.addEventListener("click", () => this.select(style.id))
    return el
  }

  styleOf(id) { return this.styles.find(s => s.id === id) }
  get selected() { return this.styleOf(this.selectedId) }

  // ---- selecting + editing ---------------------------------------------------------------------------------------

  select(id, { bake = true } = {}) {
    this.selectedId = id
    const style = this.selected
    if (!style) { this.panelTarget.hidden = true; return }
    this.panelTarget.hidden = false
    for (const el of this.cardsTarget.querySelectorAll(".style-card[data-id]")) {
      el.classList.toggle("style-card--on", Number(el.dataset.id) === id)
    }
    this.editTitleTarget.textContent = style.built_in ? `Edit ${style.name}` : "Edit style"
    this.nameTarget.value = style.name
    this.fontTarget.value = style.font
    this.deleteTarget.hidden = !!style.built_in
    this.renderRoles(style)
    this.refreshApply()
    if (bake && this.started) this.bake()
  }

  renderRoles(style) {
    this.rolesTarget.innerHTML = ""
    for (const role of ROLES) {
      const hex = (style.palette[role] || "#000000").slice(0, 7)
      const row = document.createElement("div")
      row.className = "style__role"
      row.innerHTML = `
        <span class="style__rlabel">${ROLE_LABELS[role]}</span>
        <input type="color" class="style__swatch-input" value="${HEX6.test(hex) ? hex : "#000000"}" aria-label="${ROLE_LABELS[role]}">
        <input type="text" class="style__hex mono-sm" value="${hex}" spellcheck="false" maxlength="7" aria-label="${ROLE_LABELS[role]} hex">`
      const [picker, text] = row.querySelectorAll("input")
      picker.addEventListener("input", () => { text.value = picker.value; this.editColor(role, picker.value) })
      text.addEventListener("input", () => { if (HEX6.test(text.value)) { picker.value = text.value; this.editColor(role, text.value) } })
      this.rolesTarget.append(row)
    }
  }

  editName() {
    const style = this.selected
    if (!style) return
    style.name = this.nameTarget.value
    this.updateCard(style)
    this.save()
  }

  editFont() {
    const style = this.selected
    if (!style) return
    style.font = this.fontTarget.value
    this.updateCard(style)
    this.save()
    this.bake()
  }

  editColor(role, hex) {
    const style = this.selected
    if (!style) return
    style.palette[role] = hex
    this.updateCard(style)
    this.save()
    this.bake()
  }

  // Re-draw one card in place (so a colour or name shows at once, without rebuilding the grid).
  updateCard(style) {
    const old = this.cardsTarget.querySelector(`.style-card[data-id="${style.id}"]`)
    if (old) old.replaceWith(this.card(style))
  }

  // ---- saving (styles CRUD) --------------------------------------------------------------------------------------

  save() {
    clearTimeout(this.saveTimer)
    this.savedTarget.textContent = "saving…"
    this.saveTimer = setTimeout(() => this.flush(), 500)
  }

  async flush() {
    const style = this.selected
    if (!style) return
    const body = { name: style.name, font: style.font, palette: pick(style.palette, ROLES) }
    const res = await this.api(`${this.stylesUrlValue}/${style.id}`, "PATCH", { style: body })
    this.savedTarget.textContent = res?.ok ? "saved" : "couldn't save"
    if (res?.ok) setTimeout(() => { if (this.savedTarget.textContent === "saved") this.savedTarget.textContent = "" }, 1500)
  }

  async newStyle() {
    const from = this.selected || this.styles[0]
    const base = from ? { font: from.font, palette: { ...from.palette } } : { font: "inter", palette: defaultPalette() }
    const name = this.freshName()
    const res = await this.api(this.stylesUrlValue, "POST", { style: { name, ...base, palette: pick(base.palette, ROLES) } })
    if (!res?.ok) return
    const created = { ...res.body, palette: { ...res.body.palette } }
    this.styles.push(created)
    this.renderCards()
    this.select(created.id)
  }

  async destroy() {
    const style = this.selected
    if (!style || style.built_in) return
    if (!confirm(`Delete “${style.name}”?`)) return
    const res = await this.api(`${this.stylesUrlValue}/${style.id}`, "DELETE")
    if (!res?.ok) return
    this.styles = this.styles.filter(s => s.id !== style.id)
    if (this.currentIdValue === style.id) this.currentIdValue = this.styles.find(s => s.built_in)?.id || 0
    this.renderCards()
    this.select(this.styles[0]?.id)
  }

  // Set the picked style as the one the video renders in (persisted on the scene).
  async applyToVideo() {
    const style = this.selected
    if (!style || !this.sceneIdValue) return
    const res = await this.api(`${this.scenesUrlValue}/${this.sceneIdValue}`, "PATCH", { scene: { style_id: style.id } })
    if (!res?.ok) return
    this.currentIdValue = style.id
    this.renderCards()
    this.select(style.id, { bake: false })
  }

  refreshApply() {
    const inUse = this.selectedId === this.currentIdValue
    this.inUseTarget.hidden = !inUse
    this.applyTarget.disabled = inUse
    this.applyTarget.textContent = inUse ? "In use" : "Use for my video"
  }

  // ---- preview bake + playback ----------------------------------------------------------------------------------

  showMine() { this.setSource("mine") }
  showDemo() { this.setSource("demo") }
  setSource(src) {
    if (this.source === src) return
    this.source = src
    this.sourceMineTarget.classList.toggle("style__source--on", src === "mine")
    this.sourceDemoTarget.classList.toggle("style__source--on", src === "demo")
    this.bake()
  }

  // The code to preview: your scene, or the feature demo (and the demo as a fallback if your scene is empty).
  previewCode() {
    const mine = (this.mineValue || "").trim()
    return this.source === "mine" && mine ? this.mineValue : this.demoValue
  }

  styleObject(style) {
    return { ...pick(style.palette, ROLES), font: FONTS[style.font]?.css || "" }
  }

  bake() {
    if (!this.started || !this.worker) return
    clearTimeout(this.bakeTimer)
    this.bakeTimer = setTimeout(() => this.dispatchBake(), 250)
  }

  dispatchBake() {
    const style = this.selected
    if (!style) return
    this.bakeId = (this.bakeId || 0) + 1
    this.incoming = new FrameStore(this.bakeId)
    this.statusTarget.textContent = "rendering…"
    this.noteTarget.hidden = true
    this.worker.postMessage({
      type: "run", id: this.bakeId, code: this.previewCode(), fps: 30, scene: null,
      style: JSON.stringify(this.styleObject(style)),
    })
  }

  onMessage(msg) {
    if (msg.type === "error" && msg.id === this.bakeId) {
      this.statusTarget.textContent = ""
      this.noteTarget.textContent = msg.message || "That scene didn't render."
      this.noteTarget.hidden = false
      return
    }
    if (msg.id !== this.bakeId) return
    if (msg.type === "chunk") {
      this.incoming.append(msg.data, msg.lengths, msg.meta)
    } else if (msg.type === "done") {
      this.incoming.done = true
      this.store = this.incoming
      this.statusTarget.textContent = ""
      this.frame = Math.min(this.frame, Math.max(0, this.store.length - 1))
      this.land()
    }
  }

  // A finished bake: load its font (so the canvas draws the real letters, not a fallback), then show it.
  async land() {
    const fam = FONTS[this.selected?.font]?.load
    if (fam && document.fonts) { try { await document.fonts.load(`16px "${fam}"`) } catch { /* draw with the fallback */ } }
    if (!this.store) return
    this.renderer.setBodyFont(this.store.font)
    this.totalTarget.textContent = (this.store.length / this.store.fps).toFixed(2)
    this.fitCanvas()
    this.draw()
  }

  fitCanvas() {
    if (!this.renderer || !this.canvasTarget.clientWidth) return
    this.renderer.resize(this.canvasTarget.clientWidth, this.canvasTarget.clientWidth * 9 / 16)
    if (this.store) this.draw()
  }

  draw() {
    if (!this.store || !this.renderer) return
    const i = Math.max(0, Math.min(this.store.length - 1, Math.floor(this.frame)))
    this.renderer.draw(this.store.frames[i], this.store.strings, this.store.background, NO_HL)
    this.timeTarget.textContent = (i / this.store.fps).toFixed(2)
    this.playheadTarget.style.left = `${this.store.length > 1 ? (i / (this.store.length - 1)) * 100 : 0}%`
  }

  toggle() {
    if (!this.store || this.store.length < 2) return
    this.playing ? this.pause() : this.play()
  }

  play() {
    this.playing = true
    this.playTarget.textContent = "⏸"
    this.playTarget.setAttribute("aria-label", "Pause")
    if (this.frame >= this.store.length - 1) this.frame = 0
    this.last = performance.now()
    const step = now => {
      if (!this.playing) return
      this.frame += ((now - this.last) / 1000) * this.store.fps
      this.last = now
      if (this.frame >= this.store.length - 1) { this.frame = this.store.length - 1; this.draw(); return this.pause() }
      this.draw()
      this.raf = requestAnimationFrame(step)
    }
    this.raf = requestAnimationFrame(step)
  }

  pause() {
    this.playing = false
    cancelAnimationFrame(this.raf)
    this.playTarget.textContent = "▶"
    this.playTarget.setAttribute("aria-label", "Play")
  }

  scrub(e) {
    if (!this.store || this.store.length < 2) return
    this.pause()
    const move = ev => {
      const r = this.timelineTarget.getBoundingClientRect()
      const t = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width))
      this.frame = t * (this.store.length - 1)
      this.draw()
    }
    move(e)
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up) }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
  }

  // ---- helpers ---------------------------------------------------------------------------------------------------

  freshName() {
    const base = "My style"
    let n = 1, name = base
    const taken = new Set(this.styles.map(s => s.name.toLowerCase()))
    while (taken.has(name.toLowerCase())) name = `${base} ${++n}`
    return name
  }

  async api(url, method, body) {
    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json", "Accept": "application/json", "X-CSRF-Token": csrf() },
        body: body ? JSON.stringify(body) : undefined,
      })
      const text = await res.text()
      return { ok: res.ok, status: res.status, body: text ? JSON.parse(text) : null }
    } catch {
      return { ok: false, status: 0, body: null }
    }
  }
}

function csrf() { return document.querySelector('meta[name="csrf-token"]')?.content || "" }
function pick(obj, keys) { return Object.fromEntries(keys.filter(k => obj[k] != null).map(k => [k, obj[k]])) }
function escapeHtml(s) { return String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])) }
function defaultPalette() {
  return { background: "#000000", text: "#FFFFFF", accent1: "#58C4DD", accent2: "#83C167", accent3: "#FFFF00", accent4: "#FC6255", muted: "#888888" }
}
