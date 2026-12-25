<!-- sources: docs/decisions/0041-in-place-object-selector.md, app/javascript/editor/picking.js, app/javascript/editor/axis_reveal.js, app/javascript/controllers/editor_controller.js -->
# Drawer selector (net-new)

## What it is

The **drawer selector** is the component you called out first, and it is the only one on this page that is genuinely *net-new* — specified but not yet built. ADR-0041 ("in-place object selector") describes the behaviour; no implementation of the generalised component exists yet. Today the timeline's object/type picker opens in place, from a "+" between rows or from the type on [the inspector](/kb/ui/editor/inspector/README) (category label on top, types below), but that logic is hand-wired, not a reusable primitive.

The abstraction you asked for is a **drawer**: a panel that grows in place from the element that opened it (the [“transition everything” principle](../../ui-ux-principles.md) — "drawers grow in place from the element that opened them", and the [“bias for physicality” principle](../../ui-ux-principles.md)), presents a two-level choice (category → type), and hands the selection back to the opener. It should serve three shapes from one core:

1. **In-place type selector** (today's object/type picker) — opens on the object's row.
2. **Horizontal category compaction** — a row of category pills that *slides and compacts into a single pill* when one is chosen, and expands back out. This is the case that needs the [`pillThumb`](segswitch-and-pill-thumb.md) core (thumb hugging a shrinking set of cells) and the horizontal-slide of the [filmstrip](filmstrip.md).
3. **Plain dropdown** — the degenerate single-level case, for "numerous other places that need a dropdown."

## The plan (decided: build on extracted `menu.js` first)

Per the decided answers (Q1 = *on extracted `menu.js` first*), the drawer is **not** built from scratch. The order is:

1. Land [`menu.js`](docked-menu.md) (docking, outside-dismiss, focus-trap, open/close glide, reduced-motion) — the keystone extraction.
2. Land the [`pillThumb`](segswitch-and-pill-thumb.md) core (needed for the category-compaction case) — which the `choiceTo` → `pillThumb` merge produces anyway.
3. Build `drawer.js` as a thin layer over `menu.js` + `pillThumb`: it supplies the two-level category/type body, the compact-to-pill transition, and the selection-handoff contract.

Building the drawer before `menu.js` exists would mean re-deriving docking a third time — exactly the duplication this section is meant to end. So the drawer is sequenced last among the three, on purpose.

Spec reference: [ADR-0041](/kb/decisions/0041-in-place-object-selector), as amended by [ADR-0070](/kb/decisions/0070-inspector-in-the-row). Interface context: [timeline guide](/kb/ui/editor/timeline/README).
