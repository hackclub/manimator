# ADR-0020: Deploy as a self-built Docker image via Kamal to owned servers

- **Status:** superseded by [ADR-0075](0075-deploy-on-orchard.md) (Orchard deploys it; the image stands)
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

The app must ship to production on infrastructure the team controls, with the standard
Rails 8 / 37signals toolchain.

## Decision

Use **Kamal** (`bin/kamal`, `config/deploy.yml`) to build an amd64 **Docker** image
(multi-stage `Dockerfile`, non-root uid 1000, jemalloc, libvips, `postgresql-client`)
and deploy to explicit server IPs. The entrypoint runs `db:prepare` + `db:seed` on
boot. Secrets flow through `.kamal/secrets` from ENV/`master.key`
(`RAILS_MASTER_KEY`, `DATABASE_URL`), never raw in git.

## Alternatives considered

- **A managed PaaS** (Heroku/Fly/Render) or **Kubernetes** — rejected in favor of
  Kamal's single-command container deploy, matching the sibling project
  `hackclub/wrong-tool` (see [ADR-0065](0065-port-from-sibling-repos.md)).

## Consequences

Requires self-managed hosts, a container registry, and SSL termination arranged
externally (see [ADR-0021](0021-thruster-and-upstream-ssl.md)). Running `db:seed` on
every boot assumes idempotent seeds.

## Evidence

- `config/deploy.yml` (service manimator, `servers.web`, registry, `env.secret`)
- `Dockerfile` (multi-stage, `USER 1000`, jemalloc, `ENTRYPOINT bin/docker-entrypoint`)
- `bin/docker-entrypoint` (`db:prepare` + `db:seed`); `.kamal/secrets`; commit `c06cfcc`
