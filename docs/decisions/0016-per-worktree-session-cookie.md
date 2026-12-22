# ADR-0016: Give each dev checkout its own session cookie name, keyed to secret_key_base

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

Several dev servers run at once from separate git worktrees on different ports but a
shared host (`localhost`/`127.0.0.1`). Rails' default cookie name `_web_session` is the
same for all of them, yet each worktree has its own `secret_key_base`, so one server's
cookie is undecryptable to another: whichever server you touched last wins, the others
see an empty session ([ADR-0013](0013-cookie-session-and-401-json.md)), and the next
write fails CSRF ("couldn't save") or bounces the editor to `/start`.

## Decision

In **development only**, set
`session_store :cookie_store, key: "_web_session_#{Digest::SHA256.hexdigest(secret_key_base)[0,8]}"`,
giving each checkout its own cookie jar. Production keeps the default cookie name,
untouched.

## Alternatives considered

- **Keep the shared default cookie name** — rejected: it is the behavior that caused the
  clobbering.
- **Assign a static per-worktree name by hand** — rejected: keying by secret needs no
  manual config and guarantees uniqueness.

## Consequences

Each worktree's dev login is independent (sign in once per checkout); the suffix changes
if `secret_key_base` changes, invalidating existing dev sessions. Pairs with the
operational rule that each dev worktree runs on its own port and never blind-kills port
3000.

## Evidence

- `config/initializers/session_store.rb` (full rationale in its header comment)
- Commit `44991e0` ("…dev session fix")
