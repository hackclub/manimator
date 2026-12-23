# ADR-0004: Store durable media in Active Storage on Cloudflare R2, with a disk fallback

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

Shipped MP4s need durable object storage, but the app must still boot in
environments without storage credentials (dev, CI, a fresh container).

## Decision

Use **Active Storage** with **Cloudflare R2** (its S3-compatible API) in production
— `region: auto`, checksum options tuned for R2 — but only when R2 credentials are
present; otherwise **fall back to local disk with a warning**. Dev uses disk, test a
temp folder.

## Alternatives considered

- **AWS S3 proper** — rejected: R2 has no egress fees and is S3-compatible, so the
  SDK (`aws-sdk-s3`) is reused without the AWS bill.
- **Hard-require credentials at boot** — rejected: the graceful fallback keeps the
  app bootable without secrets.

## Consequences

No vendor lock to AWS, at the cost of R2-specific checksum flags for compatibility.
The disk fallback means uploads live on one server's disk when R2 isn't configured (and
are lost with the container, unless `/rails/storage` is a volume, as `config/deploy.yml`
makes it) — logged as a warning so it isn't silent.

## Evidence

- `config/storage.yml` (`r2:` service S3, endpoint/keys from credentials, `region: auto`, `request_checksum_calculation`)
- `config/environments/production.rb:4-11` (conditional on credentials, warn + `:local` fallback)
- `Gemfile` (`aws-sdk-s3`, `require: false`)
