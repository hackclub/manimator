# ADR-0052: Gate shipping on 3 hours of heartbeat time and seal the scene immutably

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

A `Scene` accumulates working time as the sum of its heartbeats while being made
([ADR-0007](0007-server-side-heartbeat-time.md)). The pledge requires real effort before a video
is submitted, and once submitted for human review the submission must be trustworthy — the
reviewer and prize accounting must see exactly what was shipped, not a later edit.

## Decision

`ship!(video:, note:)` runs inside `with_lock`, re-reads total seconds, and **refuses via a
`NotShippable` exception** unless the scene has `MIN_SHIP_SECONDS` (= `Pledge::MIN_HOURS_TO_SHIP`
= **3 h**) and a valid MP4 (`video/mp4`, ≤ 500 MB). On success it attaches the MP4, stamps
`shipped_at`, and **freezes `shipped_seconds`** so time stops accruing. A `stays_as_shipped`
validation then makes the record **permanently immutable**: once shipped, any change to `code`,
`frame`, `style_id`, `ship_note`, `shipped_at`, or `shipped_seconds` is rejected. Any `Style`
used by a shipped scene is locked (`Style#locked_by_ship?`): `before_destroy :prevent_destroy_if_shipped, prepend: true`
and an update validation reject edits/deletes, `StylesController` returns `403`, and the Style tab marks it read-only
("Used by a shipped video — your changes save as a new style."). `ShipsController` maps `NotShippable` to 422.

## Alternatives considered

- **Allow re-shipping / editing after submission** — rejected so the review queue and prize
  accounting see a fixed artifact.
- **Store a pointer to live heartbeats** rather than freezing `shipped_seconds` — rejected: the
  shipped figure must be stable.

## Consequences

The MP4 is **stored before the scene is locked**, and only attached inside the lock. Attached there as an upload, Active
Storage would send it after the commit, so one that failed left a scene sealed with no video. The editor says which
version (`edited_at` and style) it made the video from, since exporting and uploading take minutes: if the scene has
changed since, or the video can't be stored, nothing ships and the upload is purged. A daily job clears uploads left by
a server that stopped halfway.

A shipped scene is a sealed record + immutable MP4; mistakes can't be corrected by editing (they
need a new scene). In the editor UI, `setLocked` adds `.app--locked` (`sceneShipped`), hides
add/delete/reorder/chain/drawer mutation controls (including `.tl__chain-add` and `.tl__drawer-btn`),
disables lead/rename/type/anim choosers (`aria-disabled`), disables docs *"Add to my scene"* buttons,
and switches Style cards to read-only preview labels (`"Preview …"` / `"In use: …"`). Feeds the review
lifecycle in [ADR-0053](0053-stubbed-video-approval.md).

## Evidence

- `app/models/scene.rb` (`MIN_SHIP_SECONDS`, `store` then `ship!`'s with_lock + `NotShippable`, freeze `shipped_seconds`, `stays_as_shipped`, `seconds = shipped_seconds || heartbeats.sum`)
- `app/models/pledge.rb` (`MIN_HOURS_TO_SHIP = 3`); `app/controllers/ships_controller.rb` (`NotShippable` → 422)
- `app/javascript/controllers/editor_controller.js` (`setLocked`, `.app--locked`, `sceneShipped` guards), `app/javascript/editor/animate_chain_inspector.js`, `app/javascript/controllers/style_controller.js`, `app/assets/stylesheets/app.css`
