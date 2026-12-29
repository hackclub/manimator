// One document-level "pointerdown outside" listener per menu, kept in a single slot each, so opening a menu while
// another is open — or re-opening the same menu — can never leave a previous menu's capture-phase listener still on
// the document, routing a stray click to a closed menu's callback.
//
// The bug this replaces: each opener did `this.xOutside = ev => …; document.addEventListener(…, this.xOutside, true)`,
// and the closer removed `this.xOutside`. With three openers sharing one field, a second open reassigned the field
// and added a second listener; by the time the closer ran, the field pointed at the newer handler, so the older
// listener was never removed. The dock removes the slot's current handler *before* replacing it, so add and remove
// always balance.
export class OutsideDock {
  constructor(doc) {
    this.doc = doc
    this.open = new Map() // slot name -> the handler currently registered for it
  }

  // Register handler as the outside-pointerdown listener for `slot`, replacing (and removing) any current one.
  show(slot, handler) {
    this.hide(slot)
    this.open.set(slot, handler)
    this.doc.addEventListener("pointerdown", handler, true)
  }

  // Remove `slot`'s listener if one is registered. A no-op if the menu is already closed.
  hide(slot) {
    const handler = this.open.get(slot)
    if (!handler) return
    this.doc.removeEventListener("pointerdown", handler, true)
    this.open.delete(slot)
  }
}
