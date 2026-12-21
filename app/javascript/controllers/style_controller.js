import { Controller } from "@hotwired/stimulus"
import { Renderer } from "editor/renderer"
import { FrameStore } from "editor/frames"
import { FONTS, ROLES, renderPayload, ensureFontLinks, loadStyleFont } from "editor/style_fonts"

// The Style tab: pick a font and a palette (a Style) for your video, edit it, or make your own, and see it on a scene
// you can scrub. Two panes are always in view — the style selector and the preview. Clicking a style applies it to your
// video at once (no separate "use it" step). Each card's pencil opens the editor, which slides in over the selector.
//
// Built-in styles are read-only templates: editing one stages a draft (the built-in stays put), auto-names it
// "<Base> (Variant N)", previews it live — on the Style tab AND, when it's the style your video uses, on the main stage
// and export (WYSIWYG) — and only becomes a real style when you "Save as New Style". Leaving a dirty draft asks first.
// Your own styles edit in place and auto-save. The look is applied in the bake (manim.py); here we hand it the palette
// and the font and draw what comes back. Fonts live in editor/style_fonts, shared with the main stage and the export.
const ROLE_LABELS = { background: "Background", text: "Text & ink", accent1: "Accent 1", accent2: "Accent 2", accent3: "Accent 3", accent4: "Accent 4", muted: "Muted" }
const NO_HL = { hoverLine: null, focus: null, overLine: null }
const HEX6 = /^#[0-9a-fA-F]{6}$/
const DISCARD_MSG = "Discard your unsaved changes to this style?"

export default class extends Controller {
  static targets = ["cards", "canvasMine", "canvasDemo", "reel", "note", "play", "time", "total", "status", "timeline", "playhead",
                    "name", "font", "roles", "delete", "saveNew", "saved", "editTitle", "editHint",
                    "sourceMine", "sourceDemo", "srcSwitch", "left", "selector", "editor", "back", "screen"]
  static values = {
    styles: Array, currentId: Number, sceneId: Number, scenesUrl: String, stylesUrl: String,
    mine: String, demo: String, worker: String, manim: String, tex: String,
  }

  connect() {
    this.styles = this.stylesValue.map(s => ({ ...s, palette: { ...s.palette } }))
    this.appliedId = this.currentIdValue || null   // the style your video uses (persisted on the scene); rings its card
    this.edit = null                               // the open edit session, or null (see openEditor)
    this.source = this.hasMineValue && this.mineValue.trim() ? "mine" : "demo"
    this.playing = false
    this.started = false
    this.renderFontOptions()
    this.renderCards()
    this.syncSource()

    this.app = this.element.closest(".app")
    // Opening the Style tab starts the preview the first time, and always re-fits — the pane has no height until it's
    // the shown view, so a fit done while it was hidden measured a zero box.
    this.onView = e => { if (e.detail?.view === "style") { this.ensureStarted(); this.refit() } }
    this.app?.addEventListener("shell:changed", this.onView)
    this.onResize = () => this.fitCanvas()
    window.addEventListener("resize", this.onResize)
    // Leaving the tab (a rail tab) with a dirty draft asks first; the back button and Save as New handle the rest.
    this.onNav = e => {
      if (!this.isDirtyDraft() || !e.target.closest(".app__rail-item")) return
      if (!confirm(DISCARD_MSG)) { e.preventDefault(); e.stopImmediatePropagation(); return }
      this.closeEditor({ restore: true })
    }
    document.addEventListener("click", this.onNav, true)
    if (this.app?.dataset.view === "style") this.ensureStarted()
  }

  disconnect() {
    this.flushNow()
    this.app?.removeEventListener("shell:changed", this.onView)
    window.removeEventListener("resize", this.onResize)
    document.removeEventListener("click", this.onNav, true)
    cancelAnimationFrame(this.raf)
    this.worker?.terminate()
  }

  // The 2nd worker, the preview renderer and the fonts, set up the first time the tab is opened (not before).
  ensureStarted() {
    if (this.started) return
    this.started = true
    ensureFontLinks()
    // One canvas per source, each in its own reel cell; one renderer and one baked-frame channel per canvas.
    this.rends = { mine: new Renderer(this.canvasMineTarget), demo: new Renderer(this.canvasDemoTarget) }
    this.chans = { mine: { store: null, frame: 0, key: null, err: null }, demo: { store: null, frame: 0, key: null, err: null } }
    // Same blob-wrapped module worker the editor uses: a plain module worker off the asset URL won't instantiate under
    // the editor's cross-origin isolation, and the worker needs absolute URLs to fetch manim.py and the TeX bundle.
    const src = new URL(this.workerValue, location.href).href
    const blob = URL.createObjectURL(new Blob([`import ${JSON.stringify(src)}`], { type: "text/javascript" }))
    this.worker = new Worker(blob, { type: "module" })
    this.worker.onmessage = e => this.onMessage(e.data)
    this.worker.postMessage({ type: "init", interrupt: null,
      manimUrl: new URL(this.manimValue, location.href).href,
      texUrl: this.texValue && new URL(this.texValue, location.href).href })
    this.refit()
    this.bake()
  }

  // Fit after layout settles (the pane may have just been shown, so its box isn't measurable this tick yet).
  refit() { requestAnimationFrame(() => this.fitCanvas()) }

  // ---- cards -----------------------------------------------------------------------------------------------------

  renderFontOptions() {
    this.fontTarget.innerHTML = ""
    for (const [key, f] of Object.entries(FONTS)) this.fontTarget.append(new Option(f.label, key))
    const soon = new Option("Upload a font… (soon)", "")
    soon.disabled = true
    this.fontTarget.append(soon)
  }

  renderCards() {
    this.cardsTarget.innerHTML = ""
    for (const style of this.styles) this.cardsTarget.append(this.card(style))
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
    const on = style.id === this.appliedId
    const el = document.createElement("div")
    el.className = "style-card"
    el.dataset.id = style.id
    el.classList.toggle("style-card--on", on)
    const accents = ["accent1", "accent2", "accent3", "accent4"].map(r => `<span class="style-card__dot" style="background:${p[r] || p.text}"></span>`).join("")
    el.innerHTML = `
      <button type="button" class="style-card__pick" aria-label="Use ${escapeHtml(style.name)}">
        <span class="style-card__swatch" style="background:${p.background};color:${p.text};font-family:${FONTS[style.font]?.css || "inherit"}">
          <span class="style-card__aa">Aa</span>
          <span class="style-card__dots">${accents}</span>
        </span>
        <span class="style-card__name"><span class="style-card__label">${escapeHtml(style.name)}</span><span class="style-card__check" aria-label="in use"${on ? "" : " hidden"}>✓</span></span>
      </button>
      <button type="button" class="style-card__edit" aria-label="Edit ${escapeHtml(style.name)}" title="Edit this style">✎</button>`
    el.querySelector(".style-card__pick").addEventListener("click", () => this.pick(style.id))
    el.querySelector(".style-card__edit").addEventListener("click", () => this.openEditor(style.id))
    return el
  }

  // Ring and check the applied card, without rebuilding the grid.
  markCards() {
    for (const el of this.cardsTarget.querySelectorAll(".style-card[data-id]")) {
      const on = Number(el.dataset.id) === this.appliedId
      el.classList.toggle("style-card--on", on)
      el.querySelector(".style-card__check")?.toggleAttribute("hidden", !on)
    }
  }

  // Re-draw one card in place (so a colour or name shows at once).
  updateCard(style) {
    const old = this.cardsTarget.querySelector(`.style-card[data-id="${style.id}"]`)
    if (old) old.replaceWith(this.card(style))
  }

  styleOf(id) { return this.styles.find(s => s.id === id) }

  // ---- applying (clicking a card) --------------------------------------------------------------------------------

  // Clicking a style uses it for your video: persisted on the scene, and the main stage + export follow at once.
  pick(id) { this.applyStyle(id) }

  applyStyle(id) {
    const style = this.styleOf(id)
    if (!style) return
    this.appliedId = id
    this.markCards()
    this.persistSceneStyle(id)
    this.dispatch("changed", { detail: { style, apply: true } })
    if (!this.edit) this.bake()
  }

  async persistSceneStyle(styleId) {
    if (!this.sceneIdValue) return
    await this.api(`${this.scenesUrlValue}/${this.sceneIdValue}`, "PATCH", { scene: { style_id: styleId } })
  }

  // ---- editing (the pencil → the sliding editor) -----------------------------------------------------------------

  openEditor(id) {
    const style = this.styleOf(id)
    if (!style) return
    // A fresh working copy. For your own styles we also write straight back to the real one as you go (auto-save); for a
    // built-in the draft stays separate until you Save as New Style — the built-in isn't touched.
    this.edit = {
      base: style,
      builtIn: !!style.built_in,
      draft: { id: style.id, name: style.name, font: style.font, palette: { ...style.palette } },
      dirty: false,
      nameAuto: true,  // the name is still the style's own — a colour/font change may auto-rename it to a Variant
    }
    this.editTitleTarget.textContent = style.built_in ? `Edit ${style.name}` : "Edit style"
    this.editHintTarget.hidden = !style.built_in
    if (style.built_in) this.editHintTarget.textContent = "A built-in is a template — your changes save as a new style."
    this.nameTarget.value = style.name
    this.fontTarget.value = style.font
    this.deleteTarget.hidden = !!style.built_in
    this.saveNewTarget.classList.remove("is-shown")   // slides in once a built-in draft is dirty
    this.savedTarget.textContent = ""
    this.renderRoles(this.edit.draft)
    this.leftTarget.classList.add("is-editing")
    this.editorTarget.removeAttribute("aria-hidden"); this.editorTarget.inert = false
    this.selectorTarget.setAttribute("aria-hidden", "true"); this.selectorTarget.inert = true
    this.bake()
  }

  renderRoles(src) {
    this.rolesTarget.innerHTML = ""
    for (const role of ROLES) {
      const hex = (src.palette[role] || "#000000").slice(0, 7)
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
    if (!this.edit) return
    this.edit.draft.name = this.nameTarget.value
    this.edit.nameAuto = false               // a rename of a built-in forks too; don't overwrite their name with a Variant
    this.commitEdit({ renamed: true })
  }

  editFont() {
    if (!this.edit) return
    this.edit.draft.font = this.fontTarget.value
    this.commitEdit({ renamed: false })
  }

  editColor(role, hex) {
    if (!this.edit) return
    this.edit.draft.palette[role] = hex
    this.commitEdit({ renamed: false })
  }

  commitEdit({ renamed }) {
    const e = this.edit
    if (e.builtIn) {
      // Stage it: name auto-becomes "<Base> (Variant N)" on a colour/font change (unless they've renamed it themselves),
      // the Save button appears, and the preview + the live video (if this built-in is the one in use) follow the draft.
      if (!renamed && e.nameAuto) {
        e.draft.name = this.variantName(e.base.name)
        this.nameTarget.value = e.draft.name
      }
      e.dirty = true
      this.saveNewTarget.classList.add("is-shown")
      this.dispatch("changed", { detail: { style: { ...e.draft, palette: { ...e.draft.palette } }, apply: false } })
      this.bake()
    } else {
      // Your own style: write back to the real one, auto-save, and follow it live if your video uses it.
      Object.assign(e.base, { name: e.draft.name, font: e.draft.font, palette: { ...e.draft.palette } })
      this.updateCard(e.base)
      this.save()
      if (this.appliedId === e.base.id) this.dispatch("changed", { detail: { style: e.base, apply: false } })
      this.bake()
    }
  }

  // The lowest free "<base> (Variant N)".
  variantName(base) {
    const taken = new Set(this.styles.map(s => s.name.toLowerCase()))
    let n = 1
    while (taken.has(`${base} (variant ${n})`.toLowerCase())) n++
    return `${base} (Variant ${n})`
  }

  isDirtyDraft() { return !!(this.edit && this.edit.builtIn && this.edit.dirty) }

  // The back arrow: close the editor, asking first if a built-in draft has unsaved changes.
  back() {
    if (this.isDirtyDraft() && !confirm(DISCARD_MSG)) return
    this.closeEditor({ restore: true })
  }

  // Leave the editor and return to the selector. `restore`: put the built-in's look back on the main stage (its live
  // copy was standing in for the draft while we edited).
  closeEditor({ restore }) {
    this.flushNow()   // persist a debounced edit to one of your own styles before the editor goes away
    const e = this.edit
    this.edit = null
    this.leftTarget.classList.remove("is-editing")
    this.editorTarget.setAttribute("aria-hidden", "true"); this.editorTarget.inert = true
    this.selectorTarget.removeAttribute("aria-hidden"); this.selectorTarget.inert = false
    this.saveNewTarget.classList.remove("is-shown")
    if (restore && e?.builtIn) this.dispatch("changed", { detail: { style: e.base, apply: false } })
    this.bake()
  }

  // ---- saving (styles CRUD) --------------------------------------------------------------------------------------

  // Your own style, edited: debounced PATCH. The style to save is captured now, not read from this.edit when the timer
  // fires — so backing out of the editor (which clears this.edit) within the debounce window can't drop the save.
  save() {
    clearTimeout(this.saveTimer)
    this.pendingSaveStyle = this.edit?.base || null
    this.savedTarget.textContent = "saving…"
    this.saveTimer = setTimeout(() => this.flush(), 500)
  }

  async flush() {
    const style = this.pendingSaveStyle
    if (!style) return
    this.pendingSaveStyle = null
    const body = { name: style.name, font: style.font, palette: pick(style.palette, ROLES) }
    const res = await this.api(`${this.stylesUrlValue}/${style.id}`, "PATCH", { style: body })
    this.savedTarget.textContent = res?.ok ? "saved" : "couldn't save"
    if (res?.ok) setTimeout(() => { if (this.savedTarget.textContent === "saved") this.savedTarget.textContent = "" }, 1500)
  }

  // Persist a debounced edit at once — before leaving the editor, or on teardown — so a quick back-out doesn't lose it.
  flushNow() {
    clearTimeout(this.saveTimer)
    if (this.pendingSaveStyle) this.flush()
  }

  // Built-in draft → a real new style. Then use it for the video and go back to the selector.
  async saveAsNew() {
    const e = this.edit
    if (!e) return
    const name = (e.draft.name || "").trim() || this.variantName(e.base.name)
    const res = await this.api(this.stylesUrlValue, "POST", { style: { name, font: e.draft.font, palette: pick(e.draft.palette, ROLES) } })
    if (!res?.ok) { this.savedTarget.textContent = "couldn't save"; return }
    const created = { ...res.body, palette: { ...res.body.palette } }
    this.styles.push(created)
    this.closeEditor({ restore: true })      // put the built-in's look back, then…
    this.renderCards()
    this.applyStyle(created.id)              // …use the new style
  }

  async newStyle() {
    const from = this.styleOf(this.appliedId) || this.styles[0]
    const base = from ? { font: from.font, palette: { ...from.palette } } : { font: "inter", palette: defaultPalette() }
    const res = await this.api(this.stylesUrlValue, "POST", { style: { name: this.freshName(), ...base, palette: pick(base.palette, ROLES) } })
    if (!res?.ok) return
    const created = { ...res.body, palette: { ...res.body.palette } }
    this.styles.push(created)
    this.renderCards()
    this.applyStyle(created.id)   // a new style is yours to use…
    this.openEditor(created.id)   // …and drops you straight into editing it
  }

  async destroy() {
    const e = this.edit
    if (!e || e.builtIn) return
    const style = e.base
    if (!confirm(`Delete “${style.name}”?`)) return
    const res = await this.api(`${this.stylesUrlValue}/${style.id}`, "DELETE")
    if (!res?.ok) return
    this.styles = this.styles.filter(s => s.id !== style.id)
    const wasApplied = this.appliedId === style.id
    if (wasApplied) this.appliedId = null
    this.closeEditor({ restore: false })
    this.renderCards()
    if (wasApplied) { this.persistSceneStyle(null); this.dispatch("changed", { detail: { style: null, apply: true } }) }
  }

  // ---- preview bake + playback ----------------------------------------------------------------------------------
  //
  // Two sources — your scene ("mine") and the feature demo — each get their own canvas in a sliding reel (mine = left
  // cell, demo = right cell). Switching glides the reel horizontally in the switch's own direction. Both are baked at
  // the current style so each cell holds a real frame: the single worker bakes one at a time (active source first, then
  // the other), and whenever the style moves on it re-bakes whatever's gone stale the next time it falls idle.

  // The style the preview shows: the draft while editing, otherwise the applied one (or the first, just to show something).
  previewStyle() { return this.edit ? this.edit.draft : (this.styleOf(this.appliedId) || this.styles[0]) }

  // The active channel: its canvas, baked frames and scrub position drive playback and the transport.
  active() { return this.chans[this.source] }

  showMine() { this.setSource("mine") }
  showDemo() { this.setSource("demo") }
  setSource(src) {
    if (this.source === src) return
    this.pause()
    this.source = src
    this.syncSource()          // slides the reel (and the switch knob) in the switch's direction
    this.refreshTransport()    // the new source's duration/time, at once
    this.drawChan(src)         // its last frame, if already baked (so the slide carries real content)
    this.showNote(src)         // this source's own render error (or none)
    this.pump()                // (re)bake it if its frames are missing or stale; land() draws when ready
  }

  // Show the active source's render error, if it failed at the current style; otherwise clear the note.
  showNote(src) {
    const c = this.chans[src]
    if (c.err && c.key === this.styleKey()) { this.noteTarget.textContent = c.err; this.noteTarget.hidden = false }
    else this.noteTarget.hidden = true
  }

  // Reflect the current source: the reel slides to its cell, the knob slides to its side, the active label brightens.
  syncSource() {
    this.sourceMineTarget.classList.toggle("is-on", this.source === "mine")
    this.sourceDemoTarget.classList.toggle("is-on", this.source === "demo")
    this.srcSwitchTarget.classList.toggle("is-demo", this.source === "demo")
    this.reelTarget.classList.toggle("is-demo", this.source === "demo")
  }

  // The code for a source: your scene, or the feature demo (and the demo as a fallback if your scene is empty).
  codeFor(src) {
    const mine = (this.mineValue || "").trim()
    return src === "mine" && mine ? this.mineValue : this.demoValue
  }

  // A signature of the current look. When it changes, every channel's frames are stale and want re-baking.
  styleKey() { const s = this.previewStyle(); return s ? JSON.stringify(renderPayload(s)) : null }

  // Ask for a bake pass (debounced). The pump re-bakes whatever no longer matches the current style.
  bake() {
    if (!this.started || !this.worker) return
    clearTimeout(this.bakeTimer)
    this.bakeTimer = setTimeout(() => this.pump(), 250)
  }

  // Bake one stale channel at a time — the active source first (live feedback), then the other — until both match the
  // current style. One bake in flight; nothing queues behind it, so the single-threaded worker never builds a backlog.
  pump() {
    if (!this.started || !this.worker || this.baking) return
    const want = this.styleKey()
    if (!want) return
    const order = this.source === "mine" ? ["mine", "demo"] : ["demo", "mine"]
    const src = order.find(s => this.chans[s].key !== want)
    if (src) this.dispatchBake(src, want)
  }

  dispatchBake(src, want) {
    this.baking = true
    this.bakeId = (this.bakeId || 0) + 1
    this.bakeFor = src
    this.bakingKey = want
    this.incoming = new FrameStore(this.bakeId)
    if (src === this.source) { this.statusTarget.textContent = "rendering…"; this.noteTarget.hidden = true }
    this.worker.postMessage({ type: "run", id: this.bakeId, code: this.codeFor(src), fps: 30, scene: null, style: want })
  }

  onMessage(msg) {
    if (msg.id !== this.bakeId) return
    const src = this.bakeFor
    const chan = this.chans[src]
    if (msg.type === "error") {
      // Mark this style as attempted (key), so pump() treats the channel as settled instead of re-baking the failing
      // scene on a tight loop. It retries only when the style actually changes (a new key), or you re-pick the source.
      chan.key = this.bakingKey
      chan.err = msg.message || "That scene didn't render."
      if (src === this.source) { this.statusTarget.textContent = ""; this.noteTarget.textContent = chan.err; this.noteTarget.hidden = false }
      this.baking = false; this.pump()
      return
    }
    if (msg.type === "cancelled") { this.baking = false; this.pump(); return }
    if (msg.type === "chunk") {
      this.incoming.append(msg.data, msg.lengths, msg.meta)
    } else if (msg.type === "done") {
      this.incoming.done = true
      chan.store = this.incoming
      chan.key = this.bakingKey
      chan.err = null
      chan.frame = Math.min(chan.frame, Math.max(0, this.incoming.length - 1))
      this.baking = false
      this.land(src)
      this.pump()   // bake the other source next (or re-bake this one, if the style moved on while it ran)
    }
  }

  // A finished bake for a source: load its font, then draw it into its canvas; if it's the active one, clear "rendering".
  async land(src) {
    const chan = this.chans[src]
    const store = chan.store
    await loadStyleFont(this.previewStyle())
    if (chan.store !== store) return   // a newer bake landed while the font loaded
    this.rends[src].setBodyFont(store.font)
    if (src === this.source) { this.statusTarget.textContent = ""; this.refreshTransport() }
    this.fitCanvas()
    this.drawChan(src)
  }

  // The active source's duration on the transport (and 0 before it has baked).
  refreshTransport() {
    const c = this.active()
    this.totalTarget.textContent = c?.store ? (c.store.length / c.store.fps).toFixed(2) : "0.00"
  }

  // Fit both canvases inside the preview's box — the largest 16:9 that fits its width and height, so it never scrolls.
  fitCanvas() {
    if (!this.rends || !this.hasScreenTarget) return
    const r = this.screenTarget.getBoundingClientRect()
    if (r.width < 2 || r.height < 2) return
    let w = r.width, h = w * 9 / 16
    if (h > r.height) { h = r.height; w = h * 16 / 9 }
    for (const src of ["mine", "demo"]) {
      this.rends[src].resize(Math.round(w), Math.round(h))
      if (this.chans[src].store) this.drawChan(src)
    }
  }

  // Draw one channel's current frame into its canvas; for the active one, also move the playhead and time readout.
  drawChan(src) {
    const c = this.chans[src]
    if (!c?.store) return
    const i = Math.max(0, Math.min(c.store.length - 1, Math.floor(c.frame)))
    this.rends[src].draw(c.store.frames[i], c.store.strings, c.store.background, NO_HL)
    if (src === this.source) {
      this.timeTarget.textContent = (i / c.store.fps).toFixed(2)
      this.playheadTarget.style.left = `${c.store.length > 1 ? (i / (c.store.length - 1)) * 100 : 0}%`
    }
  }

  draw() { this.drawChan(this.source) }

  toggle() {
    const c = this.active()
    if (!c.store || c.store.length < 2) return
    this.playing ? this.pause() : this.play()
  }

  play() {
    const c = this.active()
    this.playing = true
    this.playTarget.textContent = "⏸"
    this.playTarget.setAttribute("aria-label", "Pause")
    if (c.frame >= c.store.length - 1) c.frame = 0
    this.last = performance.now()
    const step = now => {
      if (!this.playing) return
      const a = this.active()   // playback pauses on a source switch, so this stays the channel we started on
      a.frame += ((now - this.last) / 1000) * a.store.fps
      this.last = now
      if (a.frame >= a.store.length - 1) { a.frame = a.store.length - 1; this.draw(); return this.pause() }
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
    const c = this.active()
    if (!c.store || c.store.length < 2) return
    this.pause()
    const move = ev => {
      const a = this.active()
      const r = this.timelineTarget.getBoundingClientRect()
      const t = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width))
      a.frame = t * (a.store.length - 1)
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
