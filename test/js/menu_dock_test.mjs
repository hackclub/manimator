import { test } from "node:test"
import assert from "node:assert/strict"
import { OutsideDock } from "editor/menu_dock"

// A fake document that records add/removeEventListener calls so we can assert the listener set never leaks.
function fakeDoc() {
  const live = [] // { handler } currently registered, in registration order
  return {
    live,
    addEventListener(type, handler, capture) {
      assert.equal(type, "pointerdown"); assert.equal(capture, true)
      live.push(handler)
    },
    removeEventListener(type, handler, capture) {
      assert.equal(type, "pointerdown"); assert.equal(capture, true)
      const i = live.indexOf(handler)
      if (i >= 0) live.splice(i, 1)
    },
  }
}

test("showing a slot registers exactly one listener", () => {
  const doc = fakeDoc(), dock = new OutsideDock(doc)
  dock.show("make", () => {})
  assert.equal(doc.live.length, 1)
})

test("re-opening the same slot never leaves two listeners (the original leak)", () => {
  const doc = fakeDoc(), dock = new OutsideDock(doc)
  dock.show("make", () => "first")
  dock.show("make", () => "second") // opener runs again without a close in between
  assert.equal(doc.live.length, 1, "the first make listener must have been removed")
})

test("opening a second menu doesn't leak the first's listener when its slot re-opens", () => {
  const doc = fakeDoc(), dock = new OutsideDock(doc)
  dock.show("insert", () => {})
  dock.show("add", () => {})       // different menu, different slot — both legitimately open
  assert.equal(doc.live.length, 2)
  dock.show("insert", () => {})    // insert re-opens: its old listener goes, add's stays
  assert.equal(doc.live.length, 2)
})

test("hiding a slot removes its listener; hiding again is a no-op", () => {
  const doc = fakeDoc(), dock = new OutsideDock(doc)
  dock.show("edit", () => {})
  dock.hide("edit")
  assert.equal(doc.live.length, 0)
  dock.hide("edit") // already closed
  assert.equal(doc.live.length, 0)
})

test("each slot's own handler is the one removed", () => {
  const doc = fakeDoc(), dock = new OutsideDock(doc)
  const a = () => "a", b = () => "b"
  dock.show("make", a)
  dock.show("insert", b)
  dock.hide("make")
  assert.deepEqual(doc.live, [b], "only make's handler is gone; insert's remains")
})

test("opening every menu then closing every menu leaves nothing registered", () => {
  const doc = fakeDoc(), dock = new OutsideDock(doc)
  for (const slot of ["make", "insert", "add", "edit"]) dock.show(slot, () => {})
  assert.equal(doc.live.length, 4)
  for (const slot of ["make", "insert", "add", "edit"]) dock.hide(slot)
  assert.equal(doc.live.length, 0)
})
