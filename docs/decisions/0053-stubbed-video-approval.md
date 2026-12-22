# ADR-0053: Defer video approval to a stubbed dev-only shortcut until the review queue is built

- **Status:** evolving
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

`Scene#status` has three states — `making`, `in_review`, `approved` — and a scene only counts
toward a prize once approved. But approval requires a human to review the shipped MP4, and that
review tooling does not exist yet.

## Decision

`Scene#approve!` (sets `approved_at`, requires `shipped?`) is reachable in production through **no
route at all**; the only caller is `DevController#approve`, mounted **only** under
`if Rails.env.development?` at `POST dev/approve/:id`, with a hidden "approve (dev)" button in the
editor. Both the controller comment and the editor JS say "until review is built". Shipped scenes
pile up in `in_review` with their attached MP4 as a de-facto review queue, awaiting a human review
tool that is a known, deliberate TODO.

## Alternatives considered

- **Auto-approve on ship** (no human review) — rejected: keeps the review gate real in the data
  model.
- **Build the reviewer queue UI before launch** — deferred: a dev-only manual approve unblocks
  development without building the UI yet.

## Consequences

In production nothing can transition a scene from `in_review` to `approved` yet, so prize-counted
time is blocked until the review tool ships. The dev shortcut must never leak to production
(guarded by env check + absent route — [ADR-0015](0015-dev-only-sign-in.md)). Status **evolving**:
the real review flow is pending.

## Evidence

- `app/controllers/dev_controller.rb` (dev-only; `approve` comment "until review is built")
- `app/models/scene.rb` (`approve!` raises `NotShippable` unless `shipped?`); `config/routes.rb` (`dev/approve/:id` dev-only); `app/javascript/controllers/editor_controller.js` ("Development only, until review is built")
