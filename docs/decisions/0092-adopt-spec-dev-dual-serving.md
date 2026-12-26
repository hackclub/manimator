# ADR-0092: Adopt `spec` dev dual-serving alongside `/kb`

- **Status:** accepted
- **Date:** 2026-12-26
- **Deciders:** manimator maintainers

## Context

`manimator` already maintains its in-repo knowledgebase under `docs/` and serves it in development at `/kb` ([0069](0069-kb-viewer-file-inbox.md)) with review comments in `tmp/kb_comments.jsonl`. We want the same documentation to also be browsable across all projects in the central `spec` console and at `/~/spec/` in local development, while keeping this Hack Club repository strictly free of personal theme/audit tools.

## Decision

Adopt `spec` with `ownership: "hackclub"`, `themePolicy: "project-custom"`, and `tools: ["spec"]` ONLY (no `vendor/palette`, no `vendor/audit`). Preserve all existing `docs/` guides, ADRs, and `AGENTS.md` (adding only the managed `spec` block and `docs/onboarding-context.md`). Wire `vendor/spec/adapters/rails/spec_dev_middleware.rb` (`SpecDevMiddleware`) into `config/environments/development.rb` to serve `/~/spec/` alongside `/kb` in development only. Keep `bin/spec-sync` and `.githooks/{post-checkout,post-merge}` cooldown-throttled and fail-open, while chaining `.githooks/post-merge.local` and adding pass-through `.githooks/{post-commit,post-rewrite}` hooks so existing `.git/hooks/` auto-audit hooks (`bin/audit-indy-main`) continue firing.

## Alternatives considered

- **Replacing `/kb` immediately** — rejected: `/kb` is proven in daily Rails workflows and has zero external process dependency; dual-serving keeps both working identically over the same `docs/` and `tmp/kb_comments.jsonl`.
- **Adding `vendor/palette` or `vendor/audit`** — rejected: Hack Club repositories stay `themePolicy: "project-custom"` and do not bundle personal audit/palette submodules.

## Consequences

Developers can browse `docs/` at either `/kb` or `/~/spec/` in development (zero production routes or middleware). Because `core.hooksPath` is set to `.githooks`, `.githooks/{post-commit,post-rewrite}` forward to `$(git rev-parse --git-common-dir)/hooks/<name>`, and `.githooks/*.local` is gitignored.

## Evidence

- `spec.config.json`
- `bin/spec-sync`
- `config/environments/development.rb`
- `vendor/spec/adapters/rails/spec_dev_middleware.rb`
