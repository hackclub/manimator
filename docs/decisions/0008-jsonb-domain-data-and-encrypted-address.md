# ADR-0008: Model semi-structured domain data as jsonb; encrypt the mailing address

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

Several records hold open-ended or nested data — idea concepts/explanations/what-ifs,
style palettes, onboarding answers and UTM params — and one holds PII (a postal
address, used to ship prizes).

## Decision

Model flexible fields as **Postgres `jsonb` columns with app-level validation**
rather than normalized child tables (`ideas.concepts/explain/whatifs`,
`styles.palette`, `onboarding_visits.answers/utm`). Serialize the user's postal
address as JSON and **encrypt it with Active Record Encryption** (keys per
[ADR-0018](0018-derived-encryption-keys.md)), limited to a fixed field allowlist.

## Alternatives considered

- **Normalized tables** for concepts/palette roles/answers — rejected: these are read
  as whole blobs tied to one parent and vary in shape; jsonb avoids the join overhead.
- **Plaintext address** — rejected: it is PII and should not sit in the clear.

## Consequences

Validation lives in Ruby, not the schema, and querying inside the blobs is harder.
The encrypted address requires the Rails encryption keys to be configured (or derived).

## Evidence

- `db/schema.rb` (`ideas.concepts/explain/whatifs` jsonb, `styles.palette` jsonb, `onboarding_visits.answers/utm` jsonb)
- `db/migrate/20261105120000_change_ideas_needs_to_jsonb.rb`
- `app/models/user.rb` (`serialize :address, coder: JSON`; `encrypts :address`; `ADDRESS_FIELDS`)
