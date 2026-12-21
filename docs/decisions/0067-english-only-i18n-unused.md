# ADR-0067: Keep the app English-only — i18n scaffolding retained but unused

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

Rails auto-loads `config/locales` and provides `I18n.t`/`t()` helpers, nudging apps toward
externalized, translatable copy. This is recorded as a deliberate **non-decision** so the leftover
scaffolding doesn't mislead readers into thinking i18n is wired up.

## Decision

Treat the app as **English-only** and hardcode all user-facing copy directly in views,
controllers, and JS, rather than routing it through Rails i18n. The locale scaffolding is left
untouched — `config/locales/en.yml` is the pristine Rails-generated file (only key:
`hello: "Hello world"`), there are no other locale files, and `I18n.t`/`t()` is never called in
`app/`. The voice-heavy, π-authored copy stays inline.

## Alternatives considered

- **Actually use I18n** — move copy into `en.yml` keys referenced via `t()` to keep translation
  open and copy centralized. Rejected: copy stays inline for directness, accepting that adding a
  second language later would require retrofitting every string.

## Consequences

Adding localization later is a large retrofit (every hardcoded string must be extracted). Copy
edits touch views/JS directly, which is simpler for a single-language product. The leftover
`en.yml` is dead scaffolding — the refactoring report suggests removing or annotating it so it
doesn't imply i18n is active.

## Evidence

- `config/locales/en.yml` (pristine Rails scaffold; only real key `hello: "Hello world"`); only one locale file
- No `I18n.t`/`translate(`/`t('…')` calls across `app/views`, `app/controllers`, `app/models`, `app/helpers`
