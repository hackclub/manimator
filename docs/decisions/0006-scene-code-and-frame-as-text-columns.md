# ADR-0006: Keep scene code and preview frame as capped text columns; MP4 as an attachment

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

A "video" is one Manim-style Python file, plus a small preview frame, plus an
eventual exported MP4. Each has different size and lifecycle characteristics.

## Decision

Store `Scene.code` as a **text column capped at 200 KB** (`MAX_CODE`) so a runaway
paste can't fill the DB. Store the latest preview frame **inline as a base64 JPEG
data-URL text column** (`MAX_FRAME` 400 KB), validated to actually be a JPEG. Store
the exported MP4 as an **Active Storage attachment** (`has_one_attached :video`,
`MAX_VIDEO` 500 MB) — see [ADR-0004](0004-active-storage-cloudflare-r2.md) — not a DB
column.

## Alternatives considered

- **Code/frame on disk or object storage** — rejected: both are small and belong with
  the record for a single-row read (fast scene switching, serving the frame to Slack).
- **Frame as a binary blob/attachment** — rejected: a data-URL is trivially servable;
  the ~33% size overhead is acceptable at these sizes.

## Consequences

Code and frame come back in one row read. Hard caps prevent DB bloat. Large MP4s live
in object storage, keeping rows small. `FramesController` (`ActionController::Base`) serves
`Scene#frame` publicly via non-expiring `find_signed(params[:id], purpose: :frame)` URLs with a
5-minute `public: true` cache header so Slack can fetch preview images without cookies or sign-in.

## Evidence

- `app/models/scene.rb` (`MAX_CODE`, `FRAME_PREFIX data:image/jpeg;base64`, `MAX_FRAME`, `frame_is_a_small_jpeg`, `has_one_attached :video`, `MAX_VIDEO`)
- `app/controllers/frames_controller.rb` (`find_signed(..., purpose: :frame)` public frame endpoint)
- `db/schema.rb` scenes table (`code` text, `frame` text, no video column)
