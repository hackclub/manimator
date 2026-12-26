# ADR-0090: Enforce bidirectional KB and codebase alignment with a shared risk-scaled audit

- **Status:** accepted
- **Date:** 2026-12-25
- **Deciders:** Hack Club / manimator maintainers

## Context

`AGENTS.md` makes *"update the docs in the same change"* a non-negotiable rule because
manimator's main failure mode is drift between code and recorded intent. `KbController`
([ADR-0069](0069-kb-viewer-file-inbox.md)) exposes freshness footers (`<!-- sources: -->`),
placeholder screenshot tags, and a comment inbox (`tmp/kb_comments.jsonl`), yet nothing
systematically checked **both directions** of drift:
- **KB → Codebase:** missing source files, unindexed ADRs, asymmetric `supersedes` status lines,
  broken `## Evidence` paths, broken relative `.md` links, `screenshots.manifest.json` drift, open
  KB comments, and `"Hack Club"` spelling slips.
- **Codebase → KB:** violations of accepted decisions (service-layer creep against
  [ADR-0066](0066-fat-model-no-service-layer.md), `ActionMailer` against
  [ADR-0064](0064-email-via-loops-airtable.md), missing `include Owned` against
  [ADR-0072](0072-owned-concern.md), unscoped `:root` blocks in surface stylesheets, raw
  `prefers-reduced-motion` queries outside `reduced_motion.js`, or raw `new Worker(` calls outside
  `python_worker_host.js`).

## Decision

We will maintain a third reusable audit — `bin/kb-audit` (`script/kb_audit/{analyze,cli}.mjs`)
paired with `.agents/skills/kb-audit/SKILL.md` — integrated directly into the shared
`script/audit_scope.mjs` risk-scaling engine and `bin/audit-all` 2-wave convergence planner
([ADR-0089](0089-remote-first-risk-scaled-audits.md)):

- **Zero-dependency pure analyzer (`script/kb_audit/analyze.mjs`):** Tested directly on Node
  ([ADR-0073](0073-node-tests-for-pure-modules.md)) in `test/js/kb_audit_test.mjs`, running both
  KB → Codebase and Codebase → KB checks deterministically with `high | med | low | none`
  threshold gating (`--fail-on`). Preserves historical ADRs ("Supersede, don't rewrite") by
  skipping `BROKEN_EVIDENCE_PATH` on `superseded` ADRs and on negated/removed clauses (`no \`path\``,
  `without \`path\``, or `removed`/`deleted` clauses).
- **Topological `docs/` sink seal:** In multi-audit waves (`bin/audit-all`), `docs/` updates land
  last as a topological sink (`sinkOnly: true` skips browser audits), sealed by
  `bin/kb-audit check --fail-on=med` with 0 high and 0 med findings.
- **6 parallelizable alignment domains (`script/audit_scope.mjs`):** `homepage-onboarding`,
  `editor-shell-timeline`, `style-docs-sound-ship`, `components-principles`,
  `platform-growth-backend`, and `engine-tooling-meta`. Auto-intensity scales from `skip` to
  `smoke` (1–2 domains), `targeted` (2–4 domains), and `full` (up to **6 parallel subagents**,
  tunable via `--max-agents=1..6`), focusing briefs on the exact diff (`focusHints`).
- **Remote-first execution for subagent/browser work:** Fast static `scope` and `check` run
  anywhere without launching browsers; multi-subagent semantic reviews, live `/kb` verification,
  and `docs/ui/screenshots.manifest.json` re-captures execute on the linked remote machine.
- **Bidirectional resolution contract:** Unintentional code drift fixes the code; intentional
  code evolution updates the KB (ADR/guide/sources/manifest); ambiguous intent is logged as an
  open question in `tmp/kb-audit/<run-id>/questions.md` rather than guessed.

## Alternatives considered

- **Rely only on `KbController` freshness footers at `/kb`:** Rejected — freshness dates are
  passive (only visible when a human opens a specific doc) and never catch Codebase → KB
  invariant violations, broken ADR index links, or stale evidence paths.
- **Build a separate scoping table just for `kb-audit`:** Rejected — reusing
  `script/audit_scope.mjs` keeps intensity tiers, `--max-agents=1..6`, and diff parsing identical
  across all three audits (`transition-audit`, `virtual-user-qa`, `kb-audit`).

## Consequences

- Agents and contributors can verify KB ↔ codebase alignment in milliseconds before finishing a
  change, and fan out up to 6 focused domain subagents on the remote machine for large diffs.
- Historical ADRs that cite moved/deleted files are surfaced explicitly by `check` so they can
  either be annotated (`git show`) or updated rather than silently rotting.
- Related decisions: [ADR-0001](0001-record-architecture-decisions.md),
  [ADR-0069](0069-kb-viewer-file-inbox.md),
  [ADR-0073](0073-node-tests-for-pure-modules.md),
  [ADR-0085](0085-transition-integrity-audit.md),
  [ADR-0088](0088-virtual-user-qa-skill.md),
  [ADR-0089](0089-remote-first-risk-scaled-audits.md).

## Evidence

- `bin/kb-audit`, `bin/audit-all`, `bin/audit-indy-main`
- `script/kb_audit/{analyze,cli}.mjs`
- `script/audit_scope.mjs`, `script/audit_all.mjs`, `script/audit_indy_main.mjs`
- `test/js/kb_audit_test.mjs`
- `test/js/audit_scope_test.mjs`
- `.agents/skills/kb-audit/SKILL.md`
- `AGENTS.md` (`## Testing & verifying`)
