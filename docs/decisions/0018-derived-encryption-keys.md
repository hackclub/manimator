# ADR-0018: Derive Active Record Encryption keys from secret_key_base when unset

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

The app persists postal addresses (for stickers/prizes) from HCA's address claim — PII
that should not sit in plaintext ([ADR-0008](0008-jsonb-domain-data-and-encrypted-address.md))
— but it should work in every environment without mandatory extra key setup.

## Decision

`encrypts :address` on `User`. Encryption keys come from `ACTIVE_RECORD_ENCRYPTION_*`
env vars when present; otherwise they are **derived deterministically from
`secret_key_base`** via `key_generator`, so every environment has keys without adding
config.

## Alternatives considered

- **Require explicitly configured ARE keys everywhere** (Rails' default expectation) —
  rejected: setup friction in dev/CI.
- **Store the address in plaintext** — rejected: it is PII.

## Consequences

If `secret_key_base` changes and no explicit ARE keys are set, existing ciphertext
becomes undecryptable. PII encryption strength is thus tied to `secret_key_base`
management.

## Evidence

- `config/initializers/active_record_encryption.rb` (`ENV.fetch(...) { key_generator... }`)
- `app/models/user.rb` (`serialize :address`, `encrypts :address`, `ADDRESS_FIELDS`)
