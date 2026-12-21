# ADR-0011: Authenticate solely via Hack Club Auth (OIDC), with no local passwords

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

The app must know who a user is to attribute scenes, pledges, stickers, prizes, and
shipping addresses. Hack Club is the parent org and runs a central identity provider
(`auth.hackclub.com`) that also carries prize-eligibility and verification signals the
editor needs.

## Decision

Use **OmniAuth + `omniauth_openid_connect` against Hack Club Auth** as the sole
identity source — no password column, no Devise. `hca_id` (the HCA subject) is the
stable external identity; all other user fields (email, name, slack_id,
`verification_status`, `ysws_eligible`, address) are **re-copied from HCA claims on
every sign-in** so they stay current.

## Alternatives considered

- **Rails `has_secure_password` / bcrypt** (the scaffold leaves bcrypt commented out) —
  rejected: Hack Club SSO is the org standard.
- **Devise with local accounts** — rejected: local accounts can't supply the
  `verification_status` / `ysws_eligible` claims the editor must trust.

## Consequences

Sign-in requires the app be registered at `auth.hackclub.com` with a redirect URI (see
[ADR-0014](0014-runtime-oauth-redirect-uri.md)). Prize-eligibility and address flow
from HCA and refresh each login, so local edits to those fields would be overwritten.
Modeled on `hackclub/wrong-tool`'s User (see [ADR-0065](0065-port-from-sibling-repos.md)).

## Evidence

- `Gemfile` (`omniauth`, `omniauth-rails_csrf_protection`, `omniauth_openid_connect`; `# gem "bcrypt"` commented)
- `config/initializers/hack_club_auth.rb`; `app/models/user.rb` (`from_omniauth` copies claims each sign-in)
- `config/routes.rb` (`auth/:provider/callback`); commit `1b2d250`
