---
name: spec
description: >-
  Work with the spec wiki-style knowledgebase, read/write docs and ADRs, review
  open human comments in tmp/kb_comments.jsonl, onboard new or existing repos,
  and keep personal tools (spec, audit, palette) synced via bin/spec-sync.
---

# `spec` Knowledgebase Workflow

1. **Before modifying a subsystem**, read:
   - `docs/README.md`
   - `docs/engineering-principles.md`
   - `docs/ui-ux-principles.md`
   - `docs/decisions/README.md`
   - `tmp/kb_comments.jsonl` (or run `spec comments --status=open`)
2. **When making a consequential change**, update the docs in the same change:
   - Record or supersede an ADR in `docs/decisions/` and update `docs/decisions/README.md`.
   - Keep `<!-- sources: ... -->` comments accurate on every guide under `docs/ui/` (except `MAINTAINING.md`).
   - Update `docs/ui/screenshots.manifest.json` when UI screenshots change.
3. **Dual-serving & AI endpoints**:
   - In dev, browse `/~/spec/` (plus `/~/spec/index.json`, `/~/spec/llms.txt`, `/~/spec/raw/<path>.md`, `/~/spec/comments.json`).
   - On the central console, browse `/<slug>/` (and `/setup` to onboard or create projects).
4. **Personal tools sync**:
   - Run `./bin/spec-sync` to pull latest `vendor/<tool>` submodules (cooldown-throttled, fail-open, leaves bumps unstaged).
   - Use `./bin/spec-sync --check` to inspect outdated tools or `./bin/spec-sync --commit` to commit pointer bumps explicitly.
5. **Verify**:
   - Run `spec check --dir . --fail-on=med` before finishing.
