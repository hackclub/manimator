# ADR-0002: Run on PostgreSQL in a single database

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

The app began on SQLite (the Rails 8 default). SQLite mechanics had leaked into
the domain (an idea "draw" relied on `BEGIN IMMEDIATE`; see [ADR-0055](0055-idea-draw-pool-superseded.md)),
and Rails 8 scaffolds four separate databases (primary, cache, queue, cable).
Growing toward concurrent users, Active Record Encryption, jsonb columns, and a
Kamal registry deploy needed a server-grade database — and a deploy story simple
enough to run on one box.

## Decision

Use **PostgreSQL in every environment**, and keep everything — app data, Solid
Queue, and Solid Cache — in **one** database. The Solid tables are created by an
ordinary app migration (not a separate schema load), so production needs only a
single `DATABASE_URL`. This deliberately collapses Rails 8's default four-database
layout.

## Alternatives considered

- **Stay on SQLite** — rejected: concurrency and upsert limits, and the SQLite-only
  locking that had leaked into the domain.
- **The default multi-database split** (distinct cache/queue/cable databases) —
  rejected as operational overhead unjustified at this scale.

## Consequences

The simplest possible deploy (one DB URL). All load — app, jobs, cache — lands on
one Postgres instance, which is adequate now; splitting later is a migration. Local
dev and CI must provide a Postgres. Relates to [ADR-0003](0003-solid-stack-jobs-and-cache.md).

## Evidence

- `config/database.yml:1-2` ("PostgreSQL everywhere... production needs just one: DATABASE_URL")
- `db/migrate/20261105130000_create_solid_tables.rb` (Solid tables share the app DB)
- `Gemfile` (`gem "pg", "~> 1.6"`); `config/deploy.yml` `DATABASE_URL`
- Commits `c0d1a69` ("Switch to Postgres"), `b4fa32f` ("Keep Solid Queue and Solid Cache in the app's one database")
