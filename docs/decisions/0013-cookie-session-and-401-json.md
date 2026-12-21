# ADR-0013: Store the session as user_id in an encrypted cookie; JSON endpoints answer 401

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

After OIDC sign-in the app must remember the user across requests for a largely
JSON/Turbo editor UI, without managing tokens.

## Decision

Store only `session[:user_id]` in the Rails encrypted cookie session;
`current_user = User.find_by(id: session[:user_id])`, memoized. `reset_session` on
every sign-in and sign-out. Editor JSON endpoints use `require_sign_in`, which replies
**`head :unauthorized` (401)** rather than redirecting — the editor itself routes
unauthenticated users into onboarding.

## Alternatives considered

- **JWT / bearer tokens or an API-token model** for the editor's JSON calls — rejected:
  the SPA-like editor is same-origin Hotwire, so plain cookie sessions + CSRF suffice.

## Consequences

Auth state is tied to the cookie jar and CSRF protection. A mismatched cookie silently
empties the session — which is exactly the multi-worktree failure mode that
[ADR-0016](0016-per-worktree-session-cookie.md) fixes.

## Evidence

- `app/controllers/application_controller.rb` (`current_user`, `signed_in?`, `require_sign_in` → `head :unauthorized`)
- `app/controllers/sessions_controller.rb` (`reset_session`; `session[:user_id] = user.id`); `app/controllers/dev_controller.rb`
