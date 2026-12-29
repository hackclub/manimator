# ADR-0075: Deploy on Orchard, from pushes to main

- **Status:** accepted (supersedes [ADR-0020](0020-kamal-docker-deploy.md))
- **Date:** 2026-12-23
- **Deciders:** manimator maintainers

## Context

[ADR-0020](0020-kamal-docker-deploy.md) recorded Kamal, but its `config/deploy.yml` never got past the generator's
placeholder addresses. Production runs on [Orchard](https://github.com/hackclub/orchard), Hack Club's own hosting
platform, and its bot records a deployment on GitHub for each push to `main`.

## Decision

Production is deployed by **Orchard**: a push to `main` builds the repo's `Dockerfile` and rolls it out. The Kamal gem,
`bin/kamal`, `.kamal/` and `config/deploy.yml` are removed. The image itself is as ADR-0020 describes it: multi-stage,
non-root, Thruster in front of Puma, and an entrypoint that runs `db:prepare` before the server.

Settings live in Orchard, not here. The app needs `RAILS_MASTER_KEY` and `DATABASE_URL`; everything else has a default
(`config/puma.rb` runs the jobs inside Puma in production unless told not to).

## Alternatives considered

- **Keep the Kamal files as a fallback** — rejected: they'd never been used, and read as if they were how it's deployed.

## Consequences

- **Merging to `main` is releasing.** Work that isn't ready stays on its branch.
- Orchard's default rollout starts the new version before it stops the old one, so for a moment the old code runs on the
  new schema. **A migration mustn't take away what the running version still uses**: remove the code in one release and
  the column or table in a later one.
- Rolling back brings back an earlier image and, unless asked, leaves the database as it is. That's a second reason for
  the same rule.

## Evidence

- `Dockerfile`; `bin/docker-entrypoint`; `config/puma.rb`
- GitHub deployments to the `manimator` environment by `hack-club-orchard[bot]`, one for each merge to `main`
- [Orchard: update strategies](https://docs.orchard.hackclub.com/deploy/update-strategies.md) and
  [rollbacks](https://docs.orchard.hackclub.com/deploy/rollbacks.md)
