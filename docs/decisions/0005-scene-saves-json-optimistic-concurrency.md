# ADR-0005: Persist scenes as JSON REST saves with optimistic concurrency, no websockets

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

The editor switches scenes and autosaves continuously while keeping an in-browser
Python runtime warm ([ADR-0029](0029-pyodide-in-browser-python.md)). A collaborative
or live approach would reach for Action Cable; a naive save risks a second tab
clobbering the first.

## Decision

Save and open scenes over **plain JSON REST** endpoints (`ScenesController`
show/create/update). The editor switches scenes without reloading, so Pyodide stays
warm. Guard concurrent edits with **optimistic concurrency**: the client sends `base`
(the `edited_at` it started from); if the code changed since, the server returns
**409 Conflict** with the current scene rather than overwriting. Cursor moves save
without bumping `edited_at`. There is **no Action Cable** at all.

## Alternatives considered

- **Action Cable / live collaborative editing** — rejected: single-user scenes don't
  need realtime, and websockets are infrastructure to run.
- **Last-write-wins saves** — rejected: a second tab would silently clobber work.

## Consequences

Simple, stateless saves with no websocket tier. Multi-tab conflicts surface to the
user as a choice (load that version, or keep mine) rather than being merged automatically.
The check and the save run under a row lock, so two saves at once can't both pass, nor one land on a scene as it ships
([ADR-0052](0052-ship-gate-and-seal.md)). Only the code is guarded, not the style
([ADR-0074](0074-scene-style-outside-the-concurrency-guard.md)).

## Evidence

- `app/controllers/scenes_controller.rb` (`save_edit`: `base` vs `edited_at_was` → `:conflict`); its header comment
- `config/application.rb` leaves `action_cable/engine` commented out; no `config/cable.yml`, no `solid_cable` in the Gemfile
- `app/models/scene.rb#as_json` (the editor-switch payload)
