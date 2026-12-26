import { Controller } from "@hotwired/stimulus"
import { Renderer } from "editor/renderer"
import { FrameStore } from "editor/frames"
import { spawnPythonWorker } from "editor/python_worker_host"
import { FONTS, ROLES, renderPayload, ensureFontLinks, loadStyleFont } from "editor/style_fonts"
import { segswitch } from "editor/segswitch"
import { play as sound } from "editor/sounds"
import { slideSwap } from "editor/reel"
import { prefersReducedMotion } from "editor/reduced_motion"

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
const CELL_INSET = 14   // px of breathing room on each side of a preview, so the two don't touch as the reel slides
const STYLE_CACHE_MAX = 12   // rendered styles kept per source before the least-recently-used is dropped (see this.cache)
const HEX6 = /^#[0-9a-fA-F]{6}$/
const DISCARD_MSG = "Discard your unsaved changes to this style?"

export default class extends Controller {
  static targets = ["cards", "canvasMine", "canvasDemo", "reel", "note", "play", "time", "total", "status", "timeline", "playhead",
                    "name", "font", "roles", "delete", "saveNew", "saved", "editTitle", "editHint",
                    "srcSwitch", "left", "selector", "editor", "back", "screen", "previewPane",
                    "placeholder", "phAa", "phDots"]
  static values = {
    styles: Array, currentId: Number, sceneId: Number, shipped: Boolean, scenesUrl: String, stylesUrl: String,
    mine: String, demo: String, worker: String, manim: String, tex: String,
  }

  connect() {
    this.styles = this.stylesValue.map(s => ({ ...s, palette: { ...s.palette } }))
    this.sceneStyleId = this.currentIdValue || null           // what's actually persisted on the scene (null = plain Manim)
    this.sceneShipped = this.shippedValue
    this.appliedId = this.resolveStyleId(this.sceneStyleId)  // visual ring on the grid (falls back to first card when null)
    this.edit = null                               // the open edit session, or null (see openEditor)
    this.sceneId = this.sceneIdValue || null       // the open scene, which a pick is saved on (null until its first save)
    this.mine = this.mineValue                     // its code as it is now, which "Your video" previews (codeChanged)
    this.source = this.mine.trim() ? "mine" : "demo"
    this.playing = false
    this.wantPlay = true   // the selected preview auto-plays (and loops); the pause button / scrubbing clears this
    this.started = false
    this.shown = false     // the Style tab is the one in view: nothing bakes behind another
    this.renderFontOptions()
    this.renderCards()
    this.buildSourceSwitch()
    this.syncSource()

    this.app = this.element.closest(".app")
    // Opening the Style tab starts the preview the first time, and always re-fits — the pane has no height until it's
    // the shown view, so a fit done while it was hidden measured a zero box.
    this.onView = e => {
      this.shown = e.detail?.view === "style"
      if (this.shown) this.show()
      else this.pause()   // don't loop the preview on a hidden pane; syncPlay resumes it when the tab's shown again
    }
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
    if (this.app?.dataset.view === "style") { this.shown = true; this.ensureStarted(); this.revealAppliedCard() }
  }

  // In view: started the first time, and since then your code or your scene may have changed under it.
  show() {
    if (this.started) {
      this.retryLoad()
      this.serveFromCache(this.source)
      this.bake()
      this.syncPlaceholder()
      this.showNote(this.source)
    } else this.ensureStarted()
    this.refit()
    this.syncPlay()
    this.revealAppliedCard()
  }

  resolveStyleId(id) {
    return (id && this.styleOf(id)?.id) || this.styles[0]?.id || null
  }

  revealAppliedCard() {
    requestAnimationFrame(() => {
      const card = this.cardsTarget.querySelector(".style-card--on")
      const sel = this.selectorTarget
      if (!card || !sel) return
      const sr = sel.getBoundingClientRect()
      const cr = card.getBoundingClientRect()
      if (sr.height < 2 || cr.height < 2) return
      if (cr.top < sr.top || cr.bottom > sr.bottom) {
        sel.scrollTop = Math.max(0, sel.scrollTop + (cr.top - sr.top) - (sel.clientHeight - cr.height) / 2)
      }
    })
  }

  // The scene's code as you edit it, and as another one opens (editor:changed). Baked now if the tab's in view, or
  // else when it next is.
  codeChanged({ detail }) {
    this.mine = detail.code
    if (!this.started || !this.shown) return
    this.bake()
    this.syncPlaceholder()
    this.syncPlay()
  }

  // Another scene's open (editor:switched), or this one has just been saved for the first time: picks go to it from
  // here on, and it's its own style that's in use.
  sceneSwitched({ detail }) {
    if (detail.tabOnly) {
      if (detail.code != null) this.mine = detail.code
      this.revealAppliedCard()
      return
    }
    this.sceneId = detail.id
    if (detail.made) { // (a style picked before there was a scene to keep it on)
      if (this.unkeptId) this.persistSceneStyle(this.unkeptId)
      return
    }
    this.unkeptId = null
    if (this.edit) this.closeEditor({ restore: true })
    this.sceneShipped = !!detail.shipped
    this.sceneStyleId = detail.styleId || null
    this.appliedId = this.resolveStyleId(this.sceneStyleId)
    this.markCards()
    if (this.shown && !this.edit) {
      this.cancelSlide()
      this.serveFromCache(this.source)
      this.bake()
      this.syncPlaceholder()
      this.syncPlay()
      this.revealAppliedCard()
    }
  }

  onSceneShipped({ detail }) {
    if (detail?.id !== this.sceneId) return
    this.sceneShipped = true
    const s = this.styleOf(this.sceneStyleId)
    if (s) s.locked = true
    this.markCards()
  }

  disconnect() {
    this.flushNow()
    clearTimeout(this.savedTimer)
    this._endScrub?.()
    this.app?.removeEventListener("shell:changed", this.onView)
    window.removeEventListener("resize", this.onResize)
    document.removeEventListener("click", this.onNav, true)
    cancelAnimationFrame(this.raf)
    clearTimeout(this.bakeTimer) // (its pump could start a new worker)
    this.srcSwitch?.dispose()
    this.worker?.terminate()
  }

  // The source switch ("Your video" | "Feature demo"), built from the shared segswitch so it matches the editor's
  // switch. Picking a side drives setSource; syncSource() mirrors the model back onto it.
  buildSourceSwitch() {
    this.srcSwitch = segswitch(
      [{ value: "mine", label: "Your video" }, { value: "demo", label: "Feature demo" }],
      { value: this.source, variant: "light", ariaLabel: "What to preview",
        sound: v => sound("whisper", s => s.tick(v === "demo" ? 2 : 0)), onChange: v => this.setSource(v) }
    )
    this.srcSwitchTarget.append(this.srcSwitch.el)
  }

  // The 2nd worker, the preview renderer and the fonts, set up the first time the tab is opened (not before).
  ensureStarted() {
    if (this.started) return
    this.started = true
    ensureFontLinks()
    // One canvas per source, each in its own reel cell; one renderer and one baked-frame channel per canvas.
    this.rends = { mine: new Renderer(this.canvasMineTarget), demo: new Renderer(this.canvasDemoTarget) }
    this.chans = { mine: { store: null, frame: 0, key: null, err: null },
                   demo: { store: null, frame: 0, key: null, err: null } }
    // Rendered styles, kept so flipping back to one is instant (no re-bake): per source, keyFor(source) -> FrameStore, bounded
    // LRU (insertion order; a hit re-inserts to the end, the oldest is evicted past the cap). See serveFromCache/cacheStore.
    this.cache = { mine: new Map(), demo: new Map() }
    this.spawnWorker()
    this.refit()
    this.bake()
    this.syncPlaceholder()   // show the stand-in until the first bake lands
  }

  // Spawn through the shared host — it owns the COEP blob-wrap, the revoke, and the init, in one place for all four
  // worker consumers. We keep our own message loop (onMessage) for the two per-source channels, so we take
  // spawnPythonWorker's `onMessage` rather than PythonWorkerHost (which is for single-bake consumers). See
  // editor/python_worker_host.
  spawnWorker() {
    this.worker = spawnPythonWorker({
      workerUrl: this.workerValue, manimUrl: this.manimValue, texUrl: this.texValue,
      onMessage: data => this.onMessage(data),
    })
  }

  // Coming back to the tab after Python didn't load: what failed for that is worth another go (a failed scene isn't).
  retryLoad() {
    for (const chan of Object.values(this.chans)) if (chan.unloaded) Object.assign(chan, { key: null, err: null, unloaded: false })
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

  inUseId() { return this.sceneShipped ? this.sceneStyleId : this.appliedId }

  card(style) {
    const p = style.palette
    const on = style.id === this.inUseId()
    const previewing = this.sceneShipped && style.id === this.appliedId && !on
    const el = document.createElement("div")
    el.className = "style-card"
    el.dataset.id = style.id
    el.classList.toggle("style-card--on", on)
    el.classList.toggle("style-card--preview", previewing)
    const accents = ["accent1", "accent2", "accent3", "accent4"].map(r => `<span class="style-card__dot" style="background:${escapeHtml(p[r] || p.text)}"></span>`).join("")
    const pickLabel = this.sceneShipped ? (on ? `In use: ${style.name}` : `Preview ${style.name}`) : `Use ${style.name}`
    el.innerHTML = `
      <button type="button" class="style-card__pick" aria-label="${escapeHtml(pickLabel)}">
        <span class="style-card__swatch" style="background:${escapeHtml(p.background)};color:${escapeHtml(p.text)};font-family:${escapeHtml(FONTS[style.font]?.css || "inherit")}">
          <span class="style-card__aa">Aa</span>
          <span class="style-card__dots">${accents}</span>
        </span>
        <span class="style-card__name"><span class="style-card__label">${escapeHtml(style.name)}</span><span class="style-card__check" aria-label="in use"${on ? "" : " hidden"}>✓</span></span>
      </button>
      <button type="button" class="style-card__edit" aria-label="Edit ${escapeHtml(style.name)}" title="Edit this style">✎</button>`
    el.querySelector(".style-card__pick").addEventListener("click", () => this.pick(style.id))
    el.querySelector(".style-card__edit").addEventListener("click", () => this.editStyle(style.id))
    return el
  }

  // Ring and check the applied card, without rebuilding the grid.
  markCards() {
    const inUse = this.inUseId()
    for (const el of this.cardsTarget.querySelectorAll(".style-card[data-id]")) {
      const id = Number(el.dataset.id)
      const on = id === inUse
      const st = this.styleOf(id)
      el.classList.toggle("style-card--on", on)
      el.classList.toggle("style-card--preview", this.sceneShipped && id === this.appliedId && !on)
      el.querySelector(".style-card__check")?.toggleAttribute("hidden", !on)
      if (st) {
        const pickLabel = this.sceneShipped ? (on ? `In use: ${st.name}` : `Preview ${st.name}`) : `Use ${st.name}`
        el.querySelector(".style-card__pick")?.setAttribute("aria-label", pickLabel)
      }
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

  applyStyle(id, opts = {}) {
    const style = this.styleOf(id)
    if (!style) return
    // Direction of the preview filmstrip: it tracks the list order, like scrolling to the style. A later style (further
    // down the list) comes in from the bottom (the old view rises away, the new one climbs up from below); an earlier
    // one comes in from the top.
    const fromIndex = opts.fromIndex != null ? opts.fromIndex : this.styleIndex(this.appliedId)
    const toIndex = this.styles.indexOf(style)
    if (this.appliedId !== id && this.appliedId != null) sound("whisper", s => s.tick(2), { key: "style-pick", gap: 90 })
    const changed = this.appliedId !== id || (!this.sceneShipped && this.sceneStyleId !== id)
    if (!this.sceneShipped) this.sceneStyleId = id
    this.appliedId = id
    this.markCards()
    if (!this.sceneShipped) {
      this.persistSceneStyle(id)
      this.dispatch("changed", { detail: { style, apply: true } })
    }
    if (!this.edit) {
      this.serveFromCache(this.source)   // if we've rendered this style before, hydrate the channel now — no re-bake
      // Slide on every real style change — even to a style that's still warm in the channel. "Already baked" doesn't
      // mean "already on screen": you might be looking at the previous style's stand-in while this one sits ready, and
      // snapping straight to it skips the transition. slideStyle rides the ready render in; an unbaked one gets a stand-in.
      const slide = changed && this.hasPlaceholderTarget && !prefersReducedMotion()
      this.bake()
      // slide: a fresh filmstrip (slideStyle drops any previous one). Otherwise we're settling in place — clicking back
      // to the style that's still on screen mid-slide, say — so cancel any slide still running, or its orphaned strip
      // keeps gliding to the abandoned style and then snaps back.
      if (slide) this.slideStyle(toIndex >= fromIndex ? "bottom" : "top")
      else { this.cancelSlide(); this.syncPlaceholder() }
      this.syncPlay()   // a cache hit plays at once; an unbaked style pauses now and land() resumes once it's in
    }
  }

  styleIndex(id) { return this.styles.findIndex(s => s.id === id) }

  async persistSceneStyle(styleId) {
    if (this.sceneShipped) return
    this.unkeptId = this.sceneId ? null : styleId
    if (!this.sceneId) return
    await this.api(`${this.scenesUrlValue}/${this.sceneId}`, "PATCH", { scene: { style_id: styleId } })
  }

  // ---- editing (the pencil → the sliding editor) -----------------------------------------------------------------

  // The pencil: if this style isn't the one persisted on the scene (even when pre-ringed on a nil scene), apply it first.
  editStyle(id) {
    if (id !== this.sceneStyleId) this.applyStyle(id)
    this.openEditor(id)
  }

  openEditor(id) {
    const style = this.styleOf(id)
    if (!style) return
    this.pause()   // editing holds on a still frame (easier to judge colours); playback resumes when the editor closes
    // A fresh working copy. For your own styles we also write straight back to the real one as you go (auto-save); for a
    // built-in the draft stays separate until you Save as New Style — the built-in isn't touched.
    const readOnly = !!(style.built_in || style.locked)
    this.edit = {
      base: style,
      builtIn: readOnly,
      draft: { id: style.id, name: style.name, font: style.font, palette: { ...style.palette } },
      dirty: false,
      nameAuto: true,  // the name is still the style's own — a colour/font change may auto-rename it to a Variant
    }
    this.editTitleTarget.textContent = readOnly ? `Edit ${style.name}` : "Edit style"
    this.editHintTarget.hidden = !readOnly
    if (style.built_in) this.editHintTarget.textContent = "A built-in is a template — your changes save as a new style."
    else if (style.locked) this.editHintTarget.textContent = "Used by a shipped video — your changes save as a new style."
    this.nameTarget.value = style.name
    this.fontTarget.value = style.font
    this.deleteTarget.hidden = readOnly
    this.saveNewTarget.classList.remove("is-shown")   // slides in once a built-in draft is dirty
    this.savedTarget.textContent = ""
    this.renderRoles(this.edit.draft)
    this.leftTarget.classList.add("is-editing")
    sound("soft", s => s.arrive())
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
      if (!this.sceneShipped || this.sceneStyleId !== e.base.id) {
        this.dispatch("changed", { detail: { style: { ...e.draft, palette: { ...e.draft.palette } }, apply: false } })
      }
      this.bake()
    } else {
      // Your own style: write back to the real one, auto-save, and follow it live if your video uses it.
      Object.assign(e.base, { name: e.draft.name, font: e.draft.font, palette: { ...e.draft.palette } })
      this.updateCard(e.base)
      this.save()
      if ((!this.sceneShipped || this.sceneStyleId !== e.base.id) && this.appliedId === e.base.id) {
        this.dispatch("changed", { detail: { style: e.base, apply: false } })
      }
      this.bake()
    }
    this.syncPlaceholder()   // reflect the edited look while it re-bakes; land() reveals the render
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
    sound("whisper", s => s.press())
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
    if (restore && e?.builtIn && (!this.sceneShipped || this.sceneStyleId !== e.base.id)) {
      this.dispatch("changed", { detail: { style: e.base, apply: false } })
    }
    this.bake()
    this.syncPlay()   // back to the selector — resume auto-play (land() alone wouldn't, if nothing re-baked)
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
    this.savedTarget.textContent = res?.ok ? "saved" : formatStyleError(res?.body)
    clearTimeout(this.savedTimer)
    if (res?.ok) this.savedTimer = setTimeout(() => { if (this.element.isConnected && this.savedTarget.textContent === "saved") this.savedTarget.textContent = "" }, 1500)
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
    if (!res?.ok) { this.savedTarget.textContent = formatStyleError(res?.body); return }
    const created = { ...res.body, palette: { ...res.body.palette } }
    this.styles.push(created)
    sound("notable", s => s.chime([2, 4, 7], .06))
    this.closeEditor({ restore: true })      // put the built-in's look back, then…
    this.renderCards()
    this.applyStyle(created.id)              // …use the new style
  }

  async newStyle() {
    const from = this.styleOf(this.appliedId) || this.styles[0]
    const base = from ? { font: from.font, palette: { ...from.palette } } : { font: "inter", palette: defaultPalette() }
    const res = await this.api(this.stylesUrlValue, "POST", { style: { name: this.freshName(), ...base, palette: pick(base.palette, ROLES) } })
    if (!res?.ok) { this.flashNewStyleError(); return }   // never fail silently — tell the user it didn't take
    const created = { ...res.body, palette: { ...res.body.palette } }
    this.styles.push(created)
    sound("notable", s => s.chime([2, 4, 7], .06))
    this.renderCards()
    this.applyStyle(created.id)   // a new style is yours to use…
    this.openEditor(created.id)   // …and drops you straight into editing it
  }

  // The new-style POST failed (usually an expired session): say so on the "+ New style" card instead of no-op silence.
  flashNewStyleError() {
    const label = this.cardsTarget.querySelector(".style-card--new .style-card__name")
    if (!label) return
    const was = label.textContent
    label.textContent = "Couldn't create — try again"
    setTimeout(() => { if (label.textContent === "Couldn't create — try again") label.textContent = was }, 2500)
  }

  async destroy() {
    const e = this.edit
    if (!e || e.builtIn) return
    const style = e.base
    if (!confirm(`Delete “${style.name}”?`)) return
    const res = await this.api(`${this.stylesUrlValue}/${style.id}`, "DELETE")
    if (!res?.ok) { if (res?.body?.error) this.savedTarget.textContent = res.body.error; return }
    const fromIndex = this.styleIndex(style.id)   // where the deleted style sat — the slide's "from"
    this.styles = this.styles.filter(s => s.id !== style.id)
    if (this.appliedId === style.id) this.appliedId = null   // so applyStyle below counts as a real switch
    this.closeEditor({ restore: false })   // leave the editor…
    this.renderCards()
    // …and switch to a random remaining style, which animates the preview over to it (there are always built-ins).
    const pool = this.styles
    if (pool.length) this.applyStyle(pool[Math.floor(Math.random() * pool.length)].id, { fromIndex })
    else { this.sceneStyleId = null; this.appliedId = null; this.persistSceneStyle(null); this.dispatch("changed", { detail: { style: null, apply: true } }) }
  }

  // ---- preview bake + playback ----------------------------------------------------------------------------------
  //
  // Two sources — your scene ("mine") and the feature demo — each get their own canvas in a sliding reel (demo = left
  // cell, mine = right cell). Switching glides the reel horizontally in the switch's own direction. Both are baked at
  // the current style so each cell holds a real frame: the single worker bakes one at a time (active source first, then
  // the other), and whenever the style moves on it re-bakes whatever's gone stale the next time it falls idle.

  // The style the preview shows: the draft while editing, otherwise the applied one (or the first, just to show something).
  previewStyle() { return this.edit ? this.edit.draft : (this.styleOf(this.appliedId) || this.styles[0]) }

  // The active channel: its canvas, baked frames and scrub position drive playback and the transport.
  active() { return this.chans[this.source] }

  setSource(src) {
    if (this.source === src) return
    this.pause()               // stop the source we're leaving — only the selected one plays
    this.source = src
    this.chans[src].frame = 0  // the newly selected preview plays from the start
    this.wantPlay = true       // selecting a source plays it (the whole point: the shown preview is the playing one)
    this.syncSource()          // slides the reel (and the switch knob) in the switch's direction
    this.refreshTransport()    // the new source's duration/time, at once
    this.drawChan(src)         // its last frame, if already baked (so the slide carries real content)
    this.showNote(src)         // this source's own render error (or none)
    this.syncPlaceholder()     // placeholder up if this source has no fresh frame yet
    this.pump()                // (re)bake it if its frames are missing or stale; land() draws when ready
    this.syncPlay()            // play it now if it's ready; otherwise land() starts it once its bake arrives
  }

  // Show the active source's render error, if it failed at the current style; otherwise clear the note.
  showNote(src) {
    const c = this.chans[src]
    if (c.err && c.key === this.keyFor(src)) { this.noteTarget.textContent = c.err; this.noteTarget.hidden = false }
    else this.noteTarget.hidden = true
  }

  // ---- the "still rendering" placeholder + the style-change filmstrip --------------------------------------------
  //
  // While the active source has no frame for the current style, we don't wait on a black screen: we show a card-like
  // stand-in (the previewed style's Aa + its accent dots, bouncing) that fades out to reveal the finished render. On a
  // style change the stand-in instead rides in on a vertical filmstrip (slideStyle) alongside the outgoing view, so
  // the old look physically leaves as the new one arrives — the same motion as the source switch, vertical.

  // Is the active source already showing the current style (no re-bake, nothing to wait on)?
  activeFresh() {
    const c = this.active()
    const want = this.keyFor(this.source)
    return (c.store && c.key === want && !c.err) || (c.err && c.key === want)
  }

  // Paint the placeholder with the previewed style and show it (centred, just a fade — the sliding is the filmstrip's
  // job). Used for a live colour edit, the first load, and to stand behind the filmstrip so it's there once it clears.
  showPlaceholder() {
    if (!this.hasPlaceholderTarget) return
    const s = this.previewStyle()
    if (!s) return
    this.paintPlaceholder(this.placeholderTarget, s)
    this.placeholderTarget.classList.add("is-shown")
  }

  hidePlaceholder() { if (this.hasPlaceholderTarget) this.placeholderTarget.classList.remove("is-shown") }

  // Show the placeholder when the active source has no fresh frame for the current style; hide it once it does (or when
  // that source errored — the error note takes over then).
  syncPlaceholder() {
    if (!this.hasPlaceholderTarget) return
    if (this.activeFresh()) this.hidePlaceholder()
    else this.showPlaceholder()
  }

  // The style-change transition: a filmstrip carrying the outgoing view (the current render, or the placeholder as it
  // looks now) out of the frame as the new style's stand-in rides in from `from` ("bottom" for a later style, "top" for
  // an earlier one). The real placeholder is painted for the new style and shown underneath, so when the strip clears
  // the stand-in is already there with its dots bouncing, until the render lands and syncPlaceholder reveals it.
  //
  // The slide OWNS the reveal while it runs. The new style's render often lands mid-slide (a fast bake), and its reveal
  // (placeholder → render) would otherwise happen hidden under the opaque strip — so the strip's end would pop straight
  // to the finished frame instead of settling. So land() holds the reveal back while `sliding`, and we do it here once
  // the strip has cleared: the slide always settles onto the matching stand-in first, then that cross-fades to the
  // render. A token guards against a newer slide (rapid clicks) having superseded this one by the time it resolves.
  // Stop a style-change filmstrip in flight and let whatever's underneath (the render, or the stand-in) stand on its own:
  // drop the strip, release its hold on the reveal, and invalidate its pending resolve so it can't re-sync once we've
  // moved on. Used when a click settles in place instead of sliding (e.g. clicking back to the on-screen style mid-slide).
  cancelSlide() {
    this.screenTarget.querySelectorAll(".style__slidereel").forEach(el => el.remove())
    this.sliding = false
    this.slideToken = (this.slideToken || 0) + 1   // a stale slideSwap .then now finds a newer token and no-ops
  }

  slideStyle(from) {
    this.screenTarget.querySelectorAll(".style__slidereel").forEach(el => el.remove())   // no stacking on rapid changes
    const outgoing = this.currentView()                      // what's on screen now (a render, or the old stand-in)
    const active = this.active()
    // If the new style's frame is already baked (you flipped to one still warm in the channel), ride the real render in
    // so the slide settles onto the finished frame — no stand-in flash. Otherwise the new style's stand-in rides in and
    // the render cross-fades in once it lands (the .then below, via land()/syncPlaceholder).
    const freshRender = !!(active.store && active.key === this.keyFor(this.source) && !active.err)
    let incoming
    if (freshRender) {
      this.rends[this.source].setBodyFont(active.store.font)   // the cached/warm store may use a different font than the last draw
      this.drawChan(this.source)         // paint the ready frame into the live canvas (hidden behind the strip)...
      incoming = this.snapshotView()     // ...and slide a copy of it in, so the strip lands on the real render
    } else {
      incoming = this.buildPlaceholderView(this.previewStyle())
      this.showPlaceholder()             // the real stand-in waits underneath; land() reveals the render later
    }
    this.sliding = true
    const token = (this.slideToken = (this.slideToken || 0) + 1)
    slideSwap(this.screenTarget, outgoing, incoming, { from, gap: 2 * CELL_INSET }).then(() => {   // same breathing room as the source reel
      if (this.slideToken !== token) return   // a newer slide took over; let it own the reveal
      this.sliding = false
      this.syncPlaceholder()                  // cross-fade to the render if it landed (or was already ready) while we slid
    })
  }

  // What the preview shows right now, as a detached element to slide out. If the stand-in is up (we're mid-render on the
  // old style), a copy of it as it currently looks — that's what's actually on screen, not the stale render beneath it.
  // Otherwise a snapshot of the live render. Null if there's nothing yet.
  currentView() {
    if (this.hasPlaceholderTarget && this.placeholderTarget.classList.contains("is-shown")) {
      const clone = this.placeholderTarget.cloneNode(true)   // keeps the old style's colours (not yet repainted)
      clone.classList.add("style__phview", "is-shown")
      clone.style.opacity = "1"
      clone.querySelectorAll("[data-style-target]").forEach(n => n.removeAttribute("data-style-target"))
      clone.removeAttribute("data-style-target")
      return clone
    }
    return this.chans[this.source]?.store ? this.snapshotView() : null
  }

  // A detached copy of the active source's live canvas (its current frame), as a slide cell. Null if it isn't sized yet.
  snapshotView() {
    const canvas = this.source === "mine" ? this.canvasMineTarget : this.canvasDemoTarget
    if (!canvas.width || !canvas.height) return null
    const view = document.createElement("div")
    view.className = "style__phview"
    const copy = document.createElement("canvas")
    copy.className = "style__canvas"
    copy.width = canvas.width; copy.height = canvas.height
    copy.style.width = canvas.style.width; copy.style.height = canvas.style.height
    copy.getContext("2d").drawImage(canvas, 0, 0)
    view.append(copy)
    return view
  }

  // A fresh placeholder-looking view (the style's Aa + bouncing accent dots on its background) for a filmstrip cell.
  buildPlaceholderView(style) {
    const view = document.createElement("div")
    view.className = "style__phview"
    const stage = document.createElement("div"); stage.className = "style__ph-stage"
    const aa = document.createElement("span"); aa.className = "style__ph-aa"; aa.textContent = "Aa"
    const dots = document.createElement("span"); dots.className = "style__ph-dots"
    for (let i = 0; i < 4; i++) dots.append(Object.assign(document.createElement("span"), { className: "style__ph-dot" }))
    stage.append(aa, dots); view.append(stage)
    this.paintPlaceholder(view, style, { aa, dots })
    return view
  }

  // Colour a placeholder view (the real one or a filmstrip cell) from a style's palette + font.
  paintPlaceholder(root, style, parts) {
    const p = style.palette
    const aa = parts?.aa || root.querySelector(".style__ph-aa")
    const dots = parts?.dots || root.querySelector(".style__ph-dots")
    root.style.background = p.background || "#000"
    if (aa) { aa.style.color = p.text || "#fff"; aa.style.fontFamily = FONTS[style.font]?.css || "inherit" }
    if (dots) ["accent1", "accent2", "accent3", "accent4"].forEach((r, i) => { if (dots.children[i]) dots.children[i].style.background = p[r] || p.text })
  }

  // Reflect the current source: the reel slides to its cell and the switch mirrors the model (without re-firing it).
  syncSource() {
    this.srcSwitch?.set(this.source)
    this.reelTarget.classList.toggle("is-demo", this.source === "demo")
  }

  // The code for a source: your scene, or the feature demo (and the demo as a fallback if your scene is empty).
  codeFor(src) {
    return src === "mine" && this.mine.trim() ? this.mine : this.demoValue
  }

  // The current look, as the JSON the bake wants.
  styleKey() { const s = this.previewStyle(); return s ? JSON.stringify(renderPayload(s)) : null }

  // What a source's frames are of: its code in the current look. When either changes they're stale and want re-baking.
  keyFor(src) { const look = this.styleKey(); return look && `${look}\n${this.codeFor(src)}` }

  // Ask for a bake pass (debounced). The pump re-bakes whatever no longer matches the current style.
  bake() {
    if (!this.started) return
    clearTimeout(this.bakeTimer)
    this.bakeTimer = setTimeout(() => this.pump(), 250)
  }

  // Bake one stale channel at a time — the active source first (live feedback), then the other — until both match the
  // current style. One bake in flight; nothing queues behind it, so the single-threaded worker never builds a backlog.
  // A channel whose frames we've cached is served from there first (no worker), so only the genuinely-new ones bake.
  pump() {
    if (!this.started || !this.shown || this.baking) return
    if (!this.styleKey()) return
    if (!this.worker) this.spawnWorker() // (the last one never got Python up: see onMessage)
    const order = this.source === "mine" ? ["mine", "demo"] : ["demo", "mine"]
    const stale = s => this.chans[s].key !== this.keyFor(s)
    for (const s of order) if (stale(s)) this.serveFromCache(s)
    const src = order.find(stale)
    if (src) this.dispatchBake(src)
  }

  // Serve a source's current-style frames straight from the cache if we've rendered them before: hydrate the channel,
  // set the font, draw, and (for the active source) refresh the transport. Returns whether it was served. No worker,
  // so this is instant — the slide then rides the real render in, and pump() skips re-baking it.
  serveFromCache(src) {
    const want = this.keyFor(src)
    const chan = this.chans[src]
    if (!want || chan.key === want) return false
    const store = this.cache?.[src]?.get(want)
    if (!store) return false
    this.cache[src].delete(want); this.cache[src].set(want, store)   // LRU: a hit becomes most-recent
    chan.store = store; chan.key = want; chan.err = null
    chan.frame = Math.min(chan.frame, Math.max(0, store.length - 1))
    this.rends[src].setBodyFont(store.font)
    this.drawChan(src)
    if (src === this.source) { this.statusTarget.textContent = ""; this.refreshTransport(); this.showNote(src) }
    return true
  }

  // Keep a finished render for reuse, newest last; drop the least-recently-used past the cap. Drafts (mid-edit) churn a
  // new key on every keystroke, so they're not cached — only committed styles are.
  cacheStore(src, key, store) {
    const m = this.cache?.[src]
    if (!m || !key || this.edit) return
    m.delete(key); m.set(key, store)
    while (m.size > STYLE_CACHE_MAX) m.delete(m.keys().next().value)
  }

  dispatchBake(src) {
    this.baking = true
    this.bakeId = (this.bakeId || 0) + 1
    this.bakeFor = src
    this.bakingKey = this.keyFor(src)
    this.bakingStyle = this.previewStyle()
    this.incoming = new FrameStore(this.bakeId)
    if (src === this.source) { this.statusTarget.textContent = "rendering…"; this.noteTarget.hidden = true }
    this.worker.postMessage({ type: "run", id: this.bakeId, code: this.codeFor(src), fps: 30, scene: null, style: this.styleKey() })
  }

  onMessage(msg) {
    // A Pyodide load failure arrives as id -1, which no bake owns, so the id guard below would drop it
    // and leave the tab stuck on "rendering…". Surface it instead (as the editor/exporter/docs copies do). That worker
    // answers no run after it, so it goes: the next bake starts another (a new style, or coming back to the tab).
    if (msg.type === "error" && msg.id === -1) {
      this.worker.terminate()
      this.worker = null
      const src = this.bakeFor || this.source
      const chan = this.chans[src]
      if (chan) { chan.key = this.keyFor(src); chan.err = msg.message || "Python didn't load."; chan.unloaded = true }
      if (src === this.source) {
        this.statusTarget.textContent = ""
        this.noteTarget.textContent = chan?.err || "Python didn't load."
        this.noteTarget.hidden = false
        this.hidePlaceholder()
      }
      this.baking = false
      return
    }
    if (msg.id !== this.bakeId) return
    const src = this.bakeFor
    const chan = this.chans[src]
    if (msg.type === "error") {
      // Mark this style as attempted (key), so pump() treats the channel as settled instead of re-baking the failing
      // scene on a tight loop. It retries only when the style actually changes (a new key), or you re-pick the source.
      chan.key = this.bakingKey
      chan.err = msg.message || "That scene didn't render."
      chan.unloaded = false
      if (src === this.source) { this.statusTarget.textContent = ""; this.noteTarget.textContent = chan.err; this.noteTarget.hidden = false; this.hidePlaceholder() }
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
      chan.unloaded = false
      chan.frame = Math.min(chan.frame, Math.max(0, this.incoming.length - 1))
      this.cacheStore(src, chan.key, chan.store)   // keep it, so flipping back to this style later is instant
      this.baking = false
      this.land(src, this.bakingStyle)
      this.pump()   // bake the other source next (or re-bake this one, if the style moved on while it ran)
    }
  }

  // A finished bake for a source: load its font, then draw it into its canvas; if it's the active one, clear "rendering".
  async land(src, style = this.previewStyle()) {
    const chan = this.chans[src]
    const store = chan.store
    await loadStyleFont(style, { onLate: () => {
      if (!this.element.isConnected || chan.store !== store) return
      this.rends[src].widthCache.clear() // measured in the font standing in for it
      if (chan.key === this.keyFor(src)) this.drawChan(src)
    } })
    if (chan.store !== store) return   // a newer bake landed while the font loaded
    this.rends[src].setBodyFont(store.font)
    // Only paint this bake if it's still the current style. A late/stale bake (the style moved on while it ran) is kept
    // for the cache, but drawing it now would flash the old look behind the stand-in — so leave the canvas be and let the
    // stand-in hold until the fresh bake lands. fitCanvas resizes both but (fitInto) only repaints channels that match.
    const fresh = chan.key === this.keyFor(src)
    if (fresh && src === this.source) { this.statusTarget.textContent = ""; this.refreshTransport() }
    this.fitCanvas()
    if (fresh) this.drawChan(src)
    // Reveal the render only if this landed bake matches the current style (syncPlaceholder checks). Mid-slide we hold the
    // reveal back — the slide's completion (slideStyle) owns it, so the strip never pops to the render at its end.
    if (src === this.source && !this.sliding) this.syncPlaceholder()
    if (fresh && src === this.source) this.syncPlay()   // auto-play the selected preview once its render is in
  }

  // The active source's duration on the transport (and 0 before it has baked).
  refreshTransport() {
    const c = this.active()
    this.totalTarget.textContent = c?.store ? (c.store.length / c.store.fps).toFixed(2) : "0.00"
  }

  // Size the preview and fit both canvases into it.
  //   Wide (side-by-side): the preview is a full-height column — fit the largest 16:9 into the screen box.
  //   Stacked (below the selector): grow the screen to show the video at full width (16:9), but never past
  //   half the stacked area; the selector keeps the rest. The screen height is content-driven, so set it here.
  fitCanvas() {
    if (!this.rends || !this.hasScreenTarget) return
    const screen = this.screenTarget
    const sw = screen.getBoundingClientRect().width
    if (sw < 2) return
    const stacked = window.matchMedia("(max-width: 960px)").matches
    if (stacked && this.hasPreviewPaneTarget) {
      const body = this.element.querySelector(".style__body")
      const availH = body ? body.getBoundingClientRect().height : 0
      const paneH = this.previewPaneTarget.getBoundingClientRect().height
      const chrome = Math.max(0, paneH - screen.getBoundingClientRect().height)   // timeline + transport + padding
      const availW = Math.max(2, sw - 2 * CELL_INSET)                              // inset leaves a gap between previews
      const fullH = availW * 9 / 16                                               // the video at (inset) full width
      const capH = availH ? availH / 2 - chrome : fullH                           // ...but at most half the area
      const h = Math.max(60, Math.min(fullH, capH))
      screen.style.height = `${Math.round(h)}px`
      this.fitInto(availW, h)
    } else {
      screen.style.height = ""   // wide: a definite grid-row height drives the flex:1 box
      const r = screen.getBoundingClientRect()
      if (r.height < 2) return
      this.fitInto(Math.max(2, r.width - 2 * CELL_INSET), r.height)
    }
  }

  // Resize both canvases to the largest 16:9 that fits w×h, then redraw each — but only a channel whose frames match the
  // current style. A re-fit mid-switch (e.g. the other source's bake landing) would otherwise repaint a stale channel's
  // previous-style frame into the live canvas, flashing the old look behind the stand-in. The resize clears it; a stale
  // channel stays blank until its own bake lands.
  fitInto(w, h) {
    let cw = w, ch = cw * 9 / 16
    if (ch > h) { ch = h; cw = ch * 16 / 9 }
    const rw = Math.round(cw), rh = Math.round(ch)
    if (this.hasScreenTarget) {
      this.screenTarget.style.setProperty("--ph-w", `${rw}px`)
      this.screenTarget.style.setProperty("--ph-h", `${rh}px`)
    }
    for (const src of ["mine", "demo"]) {
      this.rends[src].resize(rw, rh)
      const chan = this.chans[src]
      if (chan.store && chan.key === this.keyFor(src)) this.drawChan(src)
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
    this.wantPlay = !this.playing   // the button flips the intent: pause what's playing, play what's paused
    this.syncPlay()
  }

  // Keep the selected preview playing and everything else paused. Plays the active source when its render is ready (and
  // the user hasn't paused or scrubbed); otherwise makes sure nothing is running. Called whenever what's on screen can
  // change — a source switch, a style change, a bake landing — so the shown preview is always the one that's playing.
  syncPlay() {
    const c = this.active()
    const ready = !!(c.store && c.store.length >= 2 && !c.err && c.key === this.keyFor(this.source))
    const should = this.shown && this.wantPlay && ready && !this.edit
    if (should && !this.playing) this.play()
    else if (!should && this.playing) this.pause()
  }

  play() {
    const c = this.active()
    if (!c.store || c.store.length < 2) return
    this.playing = true
    this.playTarget.textContent = "❚❚"
    this.playTarget.setAttribute("aria-label", "Pause")
    if (c.frame >= c.store.length - 1) c.frame = 0
    this.last = performance.now()
    const step = now => {
      if (!this.playing) return
      const a = this.active()   // playback pauses on a source switch, so this stays the channel we started on
      a.frame += (Math.max(0, now - this.last) / 1000) * a.store.fps
      this.last = now
      if (a.frame >= a.store.length - 1) a.frame = 0   // loop the selected preview rather than stopping at the end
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
    this.wantPlay = false   // scrubbing is manual control — stay paused on the frame they land on
    e.preventDefault()   // don't let the drag start a text selection (the global guard suppresses it elsewhere)
    this.pause()
    const move = ev => {
      const a = this.active()
      const r = this.timelineTarget.getBoundingClientRect()
      const t = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width))
      a.frame = t * (a.store.length - 1)
      this.draw()
    }
    move(e)
    this._endScrub?.()
    const up = () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      window.removeEventListener("pointercancel", up)
      window.removeEventListener("blur", up)
      this._endScrub = null
    }
    this._endScrub = up
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", up)
    window.addEventListener("blur", up)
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
function formatStyleError(body) {
  if (typeof body?.error === "string" && body.error.trim()) return body.error
  if (body && typeof body === "object") {
    const parts = Object.entries(body)
      .filter(([, msgs]) => (Array.isArray(msgs) && msgs.length > 0) || (typeof msgs === "string" && msgs.trim()))
      .map(([field, msgs]) => `${field} ${Array.isArray(msgs) ? msgs.join(", ") : msgs}`)
    if (parts.length > 0) return parts.join("; ")
  }
  return "couldn't save"
}
function defaultPalette() {
  return { background: "#000000", text: "#FFFFFF", accent1: "#58C4DD", accent2: "#83C167", accent3: "#FFFF00", accent4: "#FC6255", muted: "#888888" }
}
