import test from "node:test"
import assert from "node:assert/strict"

function makeStubDom() {
  class El {
    constructor(tag) {
      this.tag = tag
      this.children = []
      this.parentElement = null
      this.attrs = new Map()
      this.dataset = {}
      this.style = {}
      this.listeners = new Map()
      this.classes = new Set()
      this.offsetLeft = 0
      this.offsetWidth = 60
      this._anims = []
      this.classList = {
        add: (...cs) => cs.forEach(c => this.classes.add(c)),
        remove: (...cs) => cs.forEach(c => this.classes.delete(c)),
        toggle: (c, on) => (on ? this.classes.add(c) : this.classes.delete(c)),
        contains: c => this.classes.has(c),
      }
    }
    set className(v) { this.classes = new Set(String(v).split(/\s+/).filter(Boolean)) }
    get className() { return [...this.classes].join(" ") }
    setAttribute(k, v) { this.attrs.set(k, String(v)) }
    getAttribute(k) { return this.attrs.get(k) }
    removeAttribute(k) { this.attrs.delete(k) }
    append(...nodes) {
      for (const n of nodes) {
        n.parentElement = this
        if (n.tag === "button") { n.offsetLeft = this.children.filter(c => c.tag === "button").length * 60 }
        this.children.push(n)
      }
    }
    addEventListener(type, fn) {
      const list = this.listeners.get(type) ?? []
      list.push(fn)
      this.listeners.set(type, list)
    }
    removeEventListener(type, fn) {
      this.listeners.set(type, (this.listeners.get(type) ?? []).filter(f => f !== fn))
    }
    dispatch(type, ev = {}) {
      let stopped = false, prevented = false
      const e = {
        type,
        stopPropagation() { stopped = true },
        preventDefault() { prevented = true },
        ...ev,
      }
      for (const fn of this.listeners.get(type) ?? []) fn(e)
      return { stopped, prevented }
    }
    contains(target) {
      if (target === this) return true
      return this.children.some(c => c.contains?.(target))
    }
    getBoundingClientRect() {
      const w = this.classes.has("is-collapsed")
        ? 64
        : this.classes.has("segswitch")
          ? Math.max(60, this.children.reduce((acc, c) => acc + (c.tag === "div" ? c.children.filter(x => x.tag === "button").length * 60 : c.tag === "button" ? 60 : 0), 0) + 4)
          : this.offsetWidth
      return { width: w, height: 20, left: this.offsetLeft, right: this.offsetLeft + w, top: 0, bottom: 20 }
    }
    animate(kf, opts) {
      const a = {
        kf, opts, onfinish: null, cancelled: false,
        cancel() { this.cancelled = true },
        finish() { this.onfinish?.() },
      }
      this._anims.push(a)
      return a
    }
    focus() {}
  }

  let roDisconnected = false
  const prevDoc = globalThis.document
  const prevRO = globalThis.ResizeObserver
  const prevGCS = globalThis.getComputedStyle
  globalThis.document = { createElement: tag => new El(tag), activeElement: null }
  globalThis.getComputedStyle = () => ({ transform: "none", opacity: "1", paddingLeft: "2px", paddingRight: "2px" })
  globalThis.ResizeObserver = class {
    constructor(cb) { this.cb = cb }
    observe() { this.cb([]) }
    disconnect() { roDisconnected = true }
  }
  return {
    isDisconnected: () => roDisconnected,
    restore() {
      globalThis.document = prevDoc
      globalThis.ResizeObserver = prevRO
      globalThis.getComputedStyle = prevGCS
    },
  }
}

test("segswitch standard mode updates value and ignores reselect", async () => {
  const dom = makeStubDom()
  try {
    const { segswitch } = await import("editor/segswitch")
    const seen = []
    const sw = segswitch(
      [{ value: "a", label: "A" }, { value: "b", label: "B" }],
      { value: "a", variant: "tl", onChange: v => seen.push(v) }
    )
    const btns = sw.el.children.filter(c => c.tag === "button")
    btns[0].dispatch("click")
    assert.deepEqual(seen, [])
    btns[1].dispatch("click")
    assert.equal(sw.value(), "b")
    assert.deepEqual(seen, ["b"])
    sw.set("a")
    assert.equal(sw.value(), "a")
    assert.deepEqual(seen, ["b"])
    sw.dispose()
    assert.equal(dom.isDisconnected(), true)
  } finally {
    dom.restore()
  }
})

test("segswitch preview mode previews on hover/focus, restores on leave, commits on reselect", async () => {
  const dom = makeStubDom()
  try {
    const { segswitch } = await import("editor/segswitch")
    const previews = [], commits = []
    let leaves = 0
    const sw = segswitch(
      [{ value: "Create", label: "Create" }, { value: "FadeIn", label: "Fade in" }],
      {
        value: "Create",
        variant: "tl",
        preview: true,
        allowReselect: true,
        onPreview: v => previews.push(v),
        onLeave: () => leaves++,
        onChange: v => commits.push(v),
      }
    )
    const [thumb, b0, b1] = sw.el.children
    assert.equal(sw.el.classList.contains("segswitch--preview"), true)
    b1.dispatch("pointerenter", { pointerType: "mouse" })
    assert.deepEqual(previews, ["FadeIn"])
    assert.equal(sw.value(), "Create")
    assert.equal(b1.classList.contains("is-on"), true)
    assert.equal(b0.classList.contains("is-on"), false)
    assert.equal(thumb.style.transform, "translateX(60px)")
    sw.el.dispatch("pointerleave", { pointerType: "mouse" })
    assert.equal(leaves, 1)
    assert.equal(b0.classList.contains("is-on"), true)
    assert.equal(b1.classList.contains("is-on"), false)
    assert.equal(thumb.style.transform, "translateX(0px)")
    b0.dispatch("click")
    assert.deepEqual(commits, ["Create"])
    assert.equal(sw.el.classList.contains("is-committed"), true)
    // After commit, hover/leave/click are ignored
    b1.dispatch("pointerenter", { pointerType: "mouse" })
    b1.dispatch("click")
    assert.deepEqual(previews, ["FadeIn"])
    assert.deepEqual(commits, ["Create"])
    sw.dispose()
    assert.equal(dom.isDisconnected(), true)
  } finally {
    dom.restore()
  }
})

test("segswitch collapsible mode starts collapsed, expands/collapses on click, guards arrow keys, and mirrors set()", async () => {
  const dom = makeStubDom()
  try {
    const { segswitch } = await import("editor/segswitch")
    const changes = [], toggles = []
    const sw = segswitch(
      [
        { value: "Create", label: "Create", title: "Create(circle)" },
        { value: "Write", label: "Write", title: "Write(circle)" },
        { value: "FadeIn", label: "FadeIn", title: "FadeIn(circle)" },
      ],
      {
        value: "Write",
        variant: "tl",
        ariaLabel: "How to bring it in",
        collapsible: true,
        onChange: v => changes.push(v),
        onToggle: (open, meta) => toggles.push({ open, user: meta?.user }),
      }
    )

    const [track] = sw.el.children
    const [thumb, b0, b1, b2] = track.children
    assert.equal(sw.isExpanded(), false)
    assert.equal(sw.el.classList.contains("segswitch--collapsible"), true)
    assert.equal(sw.el.classList.contains("is-collapsed"), true)
    assert.equal(sw.el.getAttribute("role"), "group")
    assert.equal(b1.getAttribute("aria-expanded"), "false")
    assert.equal(b1.getAttribute("role"), undefined)
    assert.equal(b1.title, "How to bring it in (click to change)")
    assert.equal(b0.getAttribute("aria-hidden"), "true")
    assert.equal(b2.getAttribute("aria-hidden"), "true")

    // Arrow keys are ignored while collapsed (let inspector navigate)
    const collapsedKey = sw.el.dispatch("keydown", { key: "ArrowRight" })
    assert.equal(collapsedKey.prevented, false)
    assert.equal(collapsedKey.stopped, false)
    assert.equal(sw.value(), "Write")
    assert.deepEqual(changes, [])

    // Clicking the collapsed active property expands without firing onChange
    b1.dispatch("click")
    assert.equal(sw.isExpanded(), true)
    assert.equal(sw.el.classList.contains("is-expanded"), true)
    assert.equal(sw.el.classList.contains("is-collapsed"), false)
    assert.equal(sw.el.classList.contains("is-ready"), true)
    assert.equal(sw.el.getAttribute("role"), "radiogroup")
    assert.equal(b1.getAttribute("role"), "radio")
    assert.equal(b1.getAttribute("aria-checked"), "true")
    assert.equal(b1.getAttribute("aria-expanded"), "true")
    assert.equal(b1.title, "Write(circle)")
    assert.equal(b0.getAttribute("aria-hidden"), undefined)
    assert.equal(thumb.style.transform, "translateX(60px)")
    assert.deepEqual(changes, [])
    assert.deepEqual(toggles, [{ open: true, user: true }])
    const expandAnim = sw.el._anims.at(-1)
    assert.ok(expandAnim)
    expandAnim.finish()

    // Arrow keys work while expanded and stop propagation
    const expandedKey = sw.el.dispatch("keydown", { key: "ArrowRight" })
    assert.equal(expandedKey.prevented, true)
    assert.equal(expandedKey.stopped, true)
    assert.equal(sw.value(), "FadeIn")
    assert.deepEqual(changes, ["FadeIn"])
    assert.equal(sw.isExpanded(), true)

    // Clicking another option changes value and keeps the switch open
    b0.dispatch("click")
    assert.equal(sw.value(), "Create")
    assert.deepEqual(changes, ["FadeIn", "Create"])
    assert.equal(sw.isExpanded(), true)

    // Clicking the active option collapses without firing onChange
    b0.dispatch("click")
    assert.equal(sw.isExpanded(), false)
    assert.deepEqual(changes, ["FadeIn", "Create"])
    assert.deepEqual(toggles, [{ open: true, user: true }, { open: false, user: true }])
    const collapseAnim = sw.el._anims.at(-1)
    assert.ok(collapseAnim)
    assert.equal(sw.el.classList.contains("is-collapsing"), true)
    collapseAnim.finish()
    assert.equal(sw.el.classList.contains("is-collapsed"), true)
    assert.equal(sw.el.classList.contains("is-collapsing"), false)

    // Mirror external state while collapsed
    sw.set("Write")
    assert.equal(sw.value(), "Write")
    assert.equal(b1.classList.contains("is-on"), true)
    assert.equal(b1.getAttribute("aria-expanded"), "false")
    assert.equal(b0.getAttribute("aria-hidden"), "true")

    // Programmatic expand/collapse + external set mid-animation settles cleanly
    sw.expand()
    assert.equal(sw.isExpanded(), true)
    assert.deepEqual(toggles.at(-1), { open: true, user: false })
    sw.set("FadeIn")
    assert.equal(sw.el.classList.contains("is-animating"), false)
    assert.equal(sw.value(), "FadeIn")
    assert.equal(b2.getAttribute("aria-checked"), "true")
    sw.collapse()
    assert.equal(sw.isExpanded(), false)
    assert.deepEqual(toggles.at(-1), { open: false, user: false })
    sw.el._anims.at(-1).finish()
    assert.equal(sw.el.classList.contains("is-collapsed"), true)

    sw.dispose()
    assert.equal(dom.isDisconnected(), true)
  } finally {
    dom.restore()
  }
})
