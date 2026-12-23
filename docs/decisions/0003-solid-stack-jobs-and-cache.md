# ADR-0003: Database-backed jobs and cache via the Solid stack, Solid Queue inside Puma

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

The app needs background jobs (Slack nudges, onboarding follow-ups, nudge scoring)
and a cache store. The conventional Rails answer is Redis + Sidekiq, which adds a
service to run and monitor. The team wants a single-server deploy with no extra
infrastructure tier.

## Decision

Adopt the Rails 8 omakase **Solid stack**: `solid_queue` for Active Job and
`solid_cache` for `Rails.cache`, both backed by the one Postgres database
([ADR-0002](0002-postgresql-single-database.md)) — **no Redis, no Sidekiq**. Run
the Solid Queue supervisor **inside the Puma process** via the puma plugin, gated
on `SOLID_QUEUE_IN_PUMA` (on by default in production), so one container serves web
and jobs. The DB pool is sized `RAILS_MAX_THREADS + 10` to account for the worker
threads; `bin/jobs` remains as a separate-process path for later.

## Alternatives considered

- **Redis + Sidekiq/Resque** and Redis/Memcached cache — rejected: another service
  to operate for no benefit at this size.
- **A dedicated job container from day one** — rejected; kept one flag (`SOLID_QUEUE_IN_PUMA`)
  away, and `SOLID_QUEUE_IN_PUMA=false` splits them when that's needed.

## Consequences

One process runs web + jobs, so a deploy or crash restarts both, and heavy job load
competes with request threads. Queue/cache contention lands on Postgres. Scaling past
one server means moving jobs to their own host — a config change, not a rewrite.

## Evidence

- `Gemfile` (`solid_cache`, `solid_queue`); `config/environments/production.rb` (`:solid_cache_store`, `:solid_queue`)
- `config/puma.rb` (`plugin :solid_queue` under `SOLID_QUEUE_IN_PUMA`); `config/database.yml` (production `max_connections`, the pool math)
- `config/queue.yml` (`JOB_CONCURRENCY`); `config/puma.rb` (`SOLID_QUEUE_IN_PUMA`, on in production)
