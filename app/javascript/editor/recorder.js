// A recorder for what the timeline does under a real hand: every pointer event, what the editor did with it, and
// what the timeline drew, frame by frame. For a drag that goes wrong for you and can't be made to go wrong in a
// test. Off unless asked for: the page opened with ?rec=1, or tlRecord() in the console (tlRecord.stop() ends it,
// tlRecord.dump() is what it kept, as JSON). While it's on, a red "REC" shows in the corner. It only watches:
// nothing it does changes what the editor does. What it keeps stays in the page (it's sent nowhere), gone on reload.

const MAX = 40000 // entries kept, and
const MAX_CHARS = 24e6 // about how much of it (as JSON): past either, the oldest go first (never the first, "start")
const LISTS = ["plays", "clips", "waits", "dividers", "groups", "redraws"] // what's drawn, list by list (frame, drawnAt)
const round = x => (typeof x === "number" && Number.isFinite(x) ? Math.round(x * 100) / 100 : x ?? null)

// An element, said briefly: its tag, its classes, the play it's a handle of, its label
const say = t => {
  if (!t || t === window) return t === window ? "window" : null
  if (t === document) return "document"
  if (!t.tagName) return String(t.nodeName ?? t)
  const cls = typeof t.className === "string" && t.className ? `.${t.className.trim().split(/\s+/).slice(0, 4).join(".")}` : ""
  const sec = t.dataset?.editorSectionParam != null ? `[section=${t.dataset.editorSectionParam}]` : ""
  const label = t.getAttribute?.("aria-label")
  return `${t.tagName.toLowerCase()}${cls}${sec}${label ? `[${label.slice(0, 40)}]` : ""}`
}

export class Recorder {
  constructor(ctl) {
    this.ctl = ctl
    this.on = false
    this.log = []
    this.sizes = []
    this.chars = this.dropped = 0
    this.down = false
    this.heard = [
      ["pointerdown", e => this.pointer(e)], ["pointermove", e => this.pointer(e)], ["pointerup", e => this.pointer(e)],
      ["pointercancel", e => this.pointer(e)], ["gotpointercapture", e => this.pointer(e)], ["lostpointercapture", e => this.pointer(e)],
      ["mousedown", e => this.other(e)], ["mouseup", e => this.other(e)], ["click", e => this.other(e)],
      ["dragstart", e => this.other(e)], ["selectstart", e => this.other(e)], ["contextmenu", e => this.other(e)],
      ["wheel", e => this.note("wheel", { dx: round(e.deltaX), dy: round(e.deltaY), ctrl: e.ctrlKey, on: say(e.target) })],
      ["scroll", e => this.scrolled(e)],
      ["keydown", e => this.key(e)], ["keyup", e => this.key(e)],
      ["blur", e => { if (e.target === window) { this.down = false; this.note("window-blur") } }],
      ["focusin", e => this.note("focusin", { on: say(e.target) })],
      ["resize", () => this.note("resize", { w: innerWidth, h: innerHeight })],
      ["error", e => this.note("error", { message: String(e.message ?? e.error ?? "").slice(0, 300), at: `${e.filename ?? ""}:${e.lineno ?? ""}` })],
      ["unhandledrejection", e => this.note("rejection", { message: String(e.reason?.message ?? e.reason ?? "").slice(0, 300) })],
    ]
    // (nothing thrown in here gets out into the editor's own handling of the event)
    this.heard = this.heard.map(([type, fn]) => [type, e => { try { fn(e) } catch (err) { this.failed(err) } }])
    // After everything else has had the press: whether it was taken, and whether a retime began
    this.after = (e, at) => {
      const r = this.ctl.retiming
      this.note("pointerdown-after", { pressAt: at, prevented: e.defaultPrevented, valueScrubbing: document.documentElement.classList.contains("scrubbing-value"), retiming: r ? { section: r.section, bar: !!r.bar, dragging: !!r.dragging } : null, scrubbing: !!this.ctl.scrubbing })
    }
    this.hidden = () => this.note("visibility", { state: document.visibilityState })
  }

  start() {
    if (this.on) return
    this.on = true
    this.t0 = performance.now()
    this.lastState = this.lastDrawn = null
    this.codeSeen = undefined
    this.log = []
    this.sizes = []
    this.chars = this.dropped = 0
    this.lastMove = this.activeAt = -Infinity
    this.down = false
    for (const [type, fn] of this.heard) window.addEventListener(type, fn, { capture: true, passive: true })
    document.addEventListener("visibilitychange", this.hidden)
    this.badge = Object.assign(document.createElement("div"), { textContent: "● REC", title: "Recording the timeline (tlRecord.stop() ends it)" })
    this.badge.style.cssText = "position:fixed;right:8px;bottom:8px;z-index:99999;font:600 11px/1 system-ui;color:#fff;background:#d33;padding:4px 6px;border-radius:4px;pointer-events:none;opacity:.85"
    document.body.append(this.badge)
    const c = this.ctl
    this.note("start", {
      url: location.pathname + location.search, w: innerWidth, h: innerHeight, dpr: devicePixelRatio, agent: navigator.userAgent,
      fps: c.store?.fps ?? null, pps: round(c.pps), isolated: !!c.interrupt,
    })
    this.code("start")
    this.sections("start")
  }

  stop() {
    if (!this.on) return
    this.note("stop")
    this.on = false
    for (const [type, fn] of this.heard) window.removeEventListener(type, fn, { capture: true })
    document.removeEventListener("visibilitychange", this.hidden)
    this.badge?.remove()
  }

  note(type, data) {
    if (!this.on) return
    const entry = { t: round(performance.now() - this.t0), type, ...data }
    let size = 0
    try { size = JSON.stringify(entry).length } catch { return } // (something that can't be written down: not kept)
    this.log.push(entry)
    this.sizes.push(size)
    this.chars += size
    this.activeAt = performance.now()
    // (the oldest dropped, but for "start", which has the code: what's drawn is then said in full again, since what
    // it was a change from may be gone)
    while (this.log.length > MAX || (this.chars > MAX_CHARS && this.log.length > 2)) {
      const [gone] = this.log.splice(1, 1)
      this.chars -= this.sizes.splice(1, 1)[0]
      this.dropped++
      if (gone.type === "drawn" && gone.full) this.lastDrawn = null
      if (gone.type === "code") this.codeSeen = undefined
    }
  }

  // The code in full, when it isn't what was last said (once the editor's there, and at each press): never per write
  code(why) {
    const code = this.ctl.editor?.code
    if (code == null || code === this.codeSeen) return
    this.codeSeen = code
    this.note("code", { why, fps: this.ctl.store?.fps ?? null, code })
  }

  // Something in here threw (tick): said once, and it stops, so it can't get in the editor's way
  failed(err) {
    this.note("recorder-failed", { message: String(err?.stack ?? err).slice(0, 600) })
    this.stop()
  }

  // The plays as the timeline last drew them, and as the bake on show has them (mid-bake they differ)
  sections(why) {
    const c = this.ctl
    this.note("sections", {
      why,
      drawn: (c.tlSections ?? []).map(s => [s.start, s.end, s.line]), drawnLength: c.tlLength ?? null,
      store: (c.store?.sections ?? []).map(s => [s.start, s.end, s.line]), storeLength: c.store?.length ?? null,
      storeId: c.store?.runId ?? null, done: !!c.store?.done,
    })
  }

  pointer(e) {
    // (a move with no button down: the release was lost, to a menu or another window)
    if (e.type === "pointerdown") { this.down = true; this.code("pointerdown") }
    else if (e.type === "pointerup" || e.type === "pointercancel" || (e.type === "pointermove" && e.buttons === 0)) this.down = false
    const held = e.buttons !== 0 || this.down
    // (a pointer just passing over: ten a second is plenty)
    if (e.type === "pointermove" && !held) {
      const now = performance.now()
      if (now - this.lastMove < 100) return
      this.lastMove = now
    }
    const at = { x: round(e.clientX), y: round(e.clientY), buttons: e.buttons, button: e.button, id: e.pointerId, kind: e.pointerType, on: say(e.target), trusted: e.isTrusted }
    if (e.type === "pointerdown") {
      // What's under the press, top down, and the nearest play's handle: where it is, and whether the press is on it
      at.under = document.elementsFromPoint(e.clientX, e.clientY).slice(0, 6).map(say)
      const handles = [...document.querySelectorAll(".tl__playblock-handle")].map(h => [h, h.getBoundingClientRect()])
        .sort((a, b) => Math.abs((a[1].left + a[1].right) / 2 - e.clientX) - Math.abs((b[1].left + b[1].right) / 2 - e.clientX))
      const [h, box] = handles[0] ?? []
      if (h) at.handle = { section: h.dataset.editorSectionParam, left: round(box.left), right: round(box.right), top: round(box.top), bottom: round(box.bottom) }
      at.mods = [e.shiftKey && "shift", e.altKey && "alt", e.ctrlKey && "ctrl", e.metaKey && "meta"].filter(Boolean)
    }
    this.note(e.type, at)
    // (once every handler has had the press: a task, since the editor's own stop it going any further)
    if (e.type === "pointerdown") { const t = this.log.at(-1)?.t; setTimeout(() => this.after(e, t), 0) }
  }

  other(e) {
    if (e.type === "contextmenu") this.down = false // (its release goes to the menu)
    this.note(e.type, { x: round(e.clientX), y: round(e.clientY), on: say(e.target), button: e.button ?? null })
  }

  scrolled(e) {
    const t = e.target === document ? document.scrollingElement : e.target
    if (!t?.tagName) return
    this.note("scroll", { on: say(t), left: round(t.scrollLeft), top: round(t.scrollTop) })
  }

  // (which key, never what's typed into the code: a letter there is just "char")
  key(e) {
    const typing = e.target?.closest?.(".cm-editor, input, textarea, [contenteditable]")
    const k = typeof e.key === "string" ? e.key : null
    this.note(e.type, { key: typing && k?.length === 1 && !e.metaKey && !e.ctrlKey ? "char" : k, on: say(e.target), repeat: !!e.repeat })
  }

  // Each frame, after the editor has drawn it (tick): its state, and where everything in the timeline is, kept when
  // either has changed. Only while something's going on: a pointer down, a retime, a bake, or just after any of them.
  frame() {
    if (!this.on) return
    if (this.codeSeen === undefined) this.code("frame")
    const c = this.ctl, now = performance.now()
    if (this.down || c.retiming || c.busy || c.pendingCode != null || c.timelineDirty || c.scrubbing) this.activeAt = now
    if (now - this.activeAt > 1500) return
    const body = c.tlBodyTarget, track = c.timelineTarget
    const left = track.getBoundingClientRect().left
    const r = c.retiming, ed = c.editing, st = c.store, inc = c.incoming
    const state = {
      frame: c.frame, playing: !!c.playing, busy: !!c.busy, pending: c.pendingCode != null, seek: c.runSeek != null, runSeq: c.runSeq ?? null,
      current: !!c.bakeIsCurrent?.(), dirty: !!c.timelineDirty,
      store: st ? [st.runId, st.length, !!st.done, st.sections?.length ?? 0, !!st.preview] : null,
      incoming: inc && inc !== st ? [inc.runId, inc.length, !!inc.done] : null,
      drawnLength: c.tlLength ?? null, drawnPlays: c.tlSections?.length ?? null,
      retiming: r ? { bar: !!r.bar, dragging: !!r.dragging, section: r.section, preview: round(r.preview), shown: round(r.shown), mix: round(r.mix), end: round(r.end), clip: r.clip?.id ?? null, was: round(r.was) } : null,
      editing: ed ? { section: ed.section, line: ed.line, pinned: !!ed.pinned, resume: !!ed.resume } : null,
      scroll: [round(body.scrollLeft), body.scrollWidth, body.clientWidth], ruler: [round(c.rulerBoxTarget.scrollLeft), c.rulerBoxTarget.scrollWidth, c.rulerBoxTarget.clientWidth], own: round(c.ownScrollLeft), trackLeft: round(left), pps: round(c.pps), headX: round(c.headX),
      scrubbing: !!c.scrubbing, slide: !!c.pageSlide, spring: !!c.viewSpring, glideView: !!c.tlGlide, glide: c.glide ? round(c.glide.target) : null,
      headHeld: c.headHeld ?? null, playMode: c.playMode ?? null, loopRange: c.loopRange ? [...c.loopRange] : null, autoLoop: c.autoLoop ? [...c.autoLoop] : null, peeked: c.peekedLine ?? null,
      playMenu: c.makeMenu?.playLine ?? null, editMenu: !!c.editMenu?.isConnected, focus: say(document.activeElement), bodyScrubbing: document.body.classList.contains("scrubbing"), valueScrubbing: document.documentElement.classList.contains("scrubbing-value"),
    }
    const s = JSON.stringify(state)
    if (s !== this.lastState) { this.lastState = s; this.note("state", state) }
    // Where it all is on the page, measured (not what the editor meant to draw): px from the track's left edge
    const box = x => { const b = x.el.getBoundingClientRect(); return [round(b.left - left), round(b.width)] }
    const drawn = {
      plays: (c.playEls ?? []).map(p => [p.section, p.line, ...box(p), p.dur?.textContent ?? null]),
      clips: (c.clipEls ?? []).map(k => [k.section, k.lane, k.line, ...box(k)]),
      waits: (c.waitEls ?? []).map(w => [w.section, ...box(w)]),
      dividers: (c.dividerEls ?? []).map(x => [x.section, box(x)[0]]),
      groups: (c.groupEls ?? []).map(g => [g.section, g.index, ...box(g)]),
      redraws: (c.redrawEls ?? []).map(x => [x.lane, ...box(x)]),
      after: c.rulerTarget.querySelectorAll(".tl__tick--after").length, ticks: c.rulerTarget.children.length,
      end: [...track.querySelectorAll(".tl__end")].map(x => round(x.getBoundingClientRect().left - left)),
      width: round(track.getBoundingClientRect().width),
    }
    // Kept when it's changed, and then only what has: in each list, [where in the list, ...the thing] for each one
    // that moved (drawnAt puts a whole one back together). In full the first time, and when a list's length changes.
    const was = this.lastDrawn
    const lists = LISTS
    const full = !was || lists.some(k => was[k].length !== drawn[k].length)
    const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i])
    if (full) this.note("drawn", { full: true, ...drawn })
    else {
      const d = {}
      for (const k of lists) {
        const moved = drawn[k].flatMap((v, i) => (same(v, was[k][i]) ? [] : [[i, ...v]]))
        if (moved.length) d[k] = moved
      }
      if (!same(drawn.end, was.end)) d.end = drawn.end
      for (const k of ["width", "after", "ticks"]) if (drawn[k] !== was[k]) d[k] = drawn[k]
      if (Object.keys(d).length) this.note("drawn", d)
    }
    this.lastDrawn = drawn
  }

  // The timeline as it was drawn at entry i of what's kept: the last one said in full, with each change since
  drawnAt(i) {
    let at = i
    while (at >= 0 && !(this.log[at].type === "drawn" && this.log[at].full)) at--
    if (at < 0) return null
    const { t, type, full, ...first } = this.log[at]
    const out = JSON.parse(JSON.stringify(first))
    for (let n = at + 1; n <= i; n++) {
      const e = this.log[n]
      if (e.type !== "drawn") continue
      for (const k of LISTS) for (const [where, ...v] of e[k] ?? []) out[k][where] = v
      if (e.end) out.end = e.end
      for (const k of ["width", "after", "ticks"]) if (e[k] != null) out[k] = e[k]
    }
    return out
  }

  // What it kept, as JSON: all of it, or count entries from one on
  dump(from = 0, count = Infinity) {
    return JSON.stringify({ total: this.log.length, dropped: this.dropped, from, entries: this.log.slice(from, from + count) })
  }
}
