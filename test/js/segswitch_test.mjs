import test from "node:test"
import assert from "node:assert/strict"

function makeStubDom() {
  class El {
    constructor(tag) {
      this.tag = tag
      this.children = []
      this.attrs = new Map()
      this.dataset = {}
      this.style = {}
      this.listeners = new Map()
      this.classes = new Set()
      this.offsetLeft = 0
      this.offsetWidth = 60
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
    append(...nodes) {
      for (const n of nodes) {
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
      const e = { type, stopPropagation() {}, preventDefault() {}, ...ev }
      for (const fn of this.listeners.get(type) ?? []) fn(e)
    }
    contains(target) { return target === this || this.children.includes(target) }
    focus() {}
  }

  let roDisconnected = false
  const prevDoc = globalThis.document
  const prevRO = globalThis.ResizeObserver
  globalThis.document = { createElement: tag => new El(tag) }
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
