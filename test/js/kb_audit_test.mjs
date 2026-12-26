import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  parseSourcesComment,
  checkGuideSources,
  checkAdrIntegrity,
  checkRelativeMarkdownLinks,
  checkScreenshotManifest,
  checkKbInbox,
  checkHackClubCapitalization,
  checkCodebaseInvariants,
  summarizeKbFindings,
} from "../../script/kb_audit/analyze.mjs"

function makeTempRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kb-audit-test-"))
  const put = (rel, content) => {
    const full = path.join(dir, rel)
    fs.mkdirSync(path.dirname(full), { recursive: true })
    fs.writeFileSync(full, content)
  }
  return { dir, put, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) }
}

test("parseSourcesComment extracts trimmed repo-relative paths", () => {
  assert.deepEqual(parseSourcesComment("<!-- sources: a.rb, app/js/b.js -->\n# Title"), ["a.rb", "app/js/b.js"])
  assert.equal(parseSourcesComment("# No comment here"), null)
})

test("checkGuideSources catches missing header, missing file, and stale diff", () => {
  const repo = makeTempRepo()
  try {
    repo.put("app/views/foo.html.erb", "<div/>")
    repo.put("docs/ui/no-header.md", "# No sources")
    repo.put("docs/ui/template.md", "<!-- sources: path/to/file -->\n# Template")
    repo.put("docs/ui/missing.md", "<!-- sources: app/missing.rb -->\n# Missing")
    repo.put("docs/ui/stale.md", "<!-- sources: app/views/foo.html.erb -->\n# Stale")

    const findings = checkGuideSources({
      rootDir: repo.dir,
      changedFiles: ["app/views/foo.html.erb"],
    })
    assert.ok(findings.some(f => f.kind === "MISSING_SOURCES_COMMENT" && f.file === "docs/ui/no-header.md"))
    assert.ok(!findings.some(f => f.file === "docs/ui/template.md"))
    assert.ok(findings.some(f => f.kind === "MISSING_SOURCE" && f.target === "app/missing.rb"))
    assert.ok(findings.some(f => f.kind === "STALE_GUIDE_FOR_DIFF" && f.file === "docs/ui/stale.md"))
  } finally {
    repo.cleanup()
  }
})

test("checkAdrIntegrity detects unindexed ADR, broken link, asymmetric supersede, and broken evidence path", () => {
  const repo = makeTempRepo()
  try {
    repo.put("app/a.rb", "")
    repo.put("app/b.rb", "")
    repo.put("docs/decisions/README.md", "- [0001](0001-old.md)\n- [0002](0002-new.md)\n- [0099](0099-gone.md)\n")
    repo.put("docs/decisions/0001-old.md", "# ADR-0001\n- **Status:** accepted\n## Evidence\n- `app/{a,b}.rb`\n")
    repo.put("docs/decisions/0002-new.md", "# ADR-0002\n- **Status:** accepted (supersedes [ADR-0001](0001-old.md))\n## Evidence\n- `app/nope.rb:12`\n")
    repo.put("docs/decisions/0003-orphan.md", "# ADR-0003\n- **Status:** accepted\n## Evidence\n- `git show abc:app/deleted.rb`\n")

    const findings = checkAdrIntegrity({ rootDir: repo.dir })
    assert.ok(findings.some(f => f.kind === "BROKEN_ADR_INDEX_LINK" && f.target.endsWith("0099-gone.md")))
    assert.ok(findings.some(f => f.kind === "UNINDEXED_ADR" && f.file.endsWith("0003-orphan.md")))
    assert.ok(findings.some(f => f.kind === "ASYMMETRIC_SUPERSEDE" && f.file.endsWith("0001-old.md")))
    assert.ok(findings.some(f => f.kind === "BROKEN_EVIDENCE_PATH" && f.target === "app/nope.rb"))
    assert.ok(!findings.some(f => f.target === "app/a.rb"))
    assert.ok(!findings.some(f => f.target === "app/deleted.rb"))
  } finally {
    repo.cleanup()
  }
})

test("checkAdrIntegrity handles uppercase Z in Evidence, skips superseded ADRs, and ignores negated/removed clauses", () => {
  const repo = makeTempRepo()
  try {
    repo.put("app/exists.rb", "")
    repo.put(
      "docs/decisions/README.md",
      "- [0001](0001-zoom.md)\n- [0002](0002-old.md)\n- [0003](0003-negated.md)\n"
    )
    repo.put(
      "docs/decisions/0001-zoom.md",
      "# ADR-0001\n- **Status:** accepted\n## Evidence\n- `app/exists.rb` (ZoomedScene / Zoom helper)\n- `app/after_z_missing.rb`\n"
    )
    repo.put(
      "docs/decisions/0002-old.md",
      "# ADR-0002\n- **Status:** superseded by [ADR-0001](0001-zoom.md)\n## Evidence\n- `app/historical_gone.rb`\n"
    )
    repo.put(
      "docs/decisions/0003-negated.md",
      [
        "# ADR-0003",
        "- **Status:** accepted",
        "## Evidence",
        "- `app/exists.rb`; no `config/cable.yml`, without `app/services`",
        "- `app/exists.rb`; commit `34e3778` (`app/mailers/application_mailer.rb` removed in Phase 4C)",
        "- `app/old_thing.rb` deleted in refactor",
        "- `app/truly_missing.rb`",
      ].join("\n") + "\n"
    )

    const findings = checkAdrIntegrity({ rootDir: repo.dir })
    // Uppercase Z must NOT truncate ## Evidence before app/after_z_missing.rb
    assert.ok(findings.some(f => f.kind === "BROKEN_EVIDENCE_PATH" && f.target === "app/after_z_missing.rb"))
    // Superseded ADR historical path must be skipped
    assert.ok(!findings.some(f => f.target === "app/historical_gone.rb"))
    // Negated & removed/deleted clauses must be skipped, while real missing paths still flag
    assert.ok(!findings.some(f => f.target === "config/cable.yml"))
    assert.ok(!findings.some(f => f.target === "app/services"))
    assert.ok(!findings.some(f => f.target === "app/mailers/application_mailer.rb"))
    assert.ok(!findings.some(f => f.target === "app/old_thing.rb"))
    assert.ok(findings.some(f => f.kind === "BROKEN_EVIDENCE_PATH" && f.target === "app/truly_missing.rb"))
  } finally {
    repo.cleanup()
  }
})

test("checkRelativeMarkdownLinks, checkScreenshotManifest, checkKbInbox, and brand spelling work", () => {
  const repo = makeTempRepo()
  try {
    repo.put("docs/a.md", "See [ok](b.md) and [bad](missing.md) and Hackclub!")
    repo.put("docs/b.md", "```\n[ignored](nope.md)\n```\nAlways write \"Hack Club\", never \"HackClub\".")
    repo.put("docs/ui/editor/README.md", "<!-- sources: app/x.rb -->\n![Shot](images/real.png)\n![Unlisted](images/unlisted.png)\n")
    repo.put("docs/ui/editor/images/real.png", "png")
    repo.put("docs/ui/screenshots.manifest.json", JSON.stringify({
      shots: [
        { img: "editor/images/real.png", captured: false },
      ],
      captured_count: 0,
      total_count: 2,
    }))
    repo.put("tmp/kb_comments.jsonl", JSON.stringify({ id: "abc1", path: "docs/a.md", status: "open", body: "stale note" }) + "\n")

    const links = checkRelativeMarkdownLinks({ rootDir: repo.dir })
    assert.equal(links.length, 1)
    assert.equal(links[0].target, "missing.md")

    const manifest = checkScreenshotManifest({ rootDir: repo.dir })
    assert.ok(manifest.some(f => f.kind === "MANIFEST_DRIFT"))
    assert.ok(manifest.some(f => f.kind === "MANIFEST_COUNT_DRIFT"))
    assert.ok(manifest.some(f => f.kind === "UNMANIFESTED_SCREENSHOT"))

    const inbox = checkKbInbox({ rootDir: repo.dir })
    assert.equal(inbox.length, 1)

    const brand = checkHackClubCapitalization({ rootDir: repo.dir, filePaths: ["docs/a.md", "docs/b.md"] })
    assert.equal(brand.length, 1)
    assert.equal(brand[0].file, "docs/a.md:1")
  } finally {
    repo.cleanup()
  }
})

test("checkCodebaseInvariants detects architectural drift and summarizeKbFindings gates severity", () => {
  const repo = makeTempRepo()
  try {
    repo.put("app/services/bad.rb", "class Bad; end")
    repo.put("app/models/thing.rb", "class Thing < ApplicationRecord\n  belongs_to :user\n  validates :visitor_id, presence: true\nend")
    repo.put("app/models/mailer_user.rb", "ActionMailer::Base.new")
    repo.put("app/assets/stylesheets/landing.css", ":root { --oops: 1; }")
    repo.put("app/javascript/other.js", "window.matchMedia('(prefers-reduced-motion: reduce)')\nnew Worker('x.js')")

    const findings = checkCodebaseInvariants({ rootDir: repo.dir })
    assert.ok(findings.some(f => f.kind === "ADR_0066_SERVICE_LAYER"))
    assert.ok(findings.some(f => f.kind === "ADR_0064_ACTION_MAILER"))
    assert.ok(findings.some(f => f.kind === "ADR_0072_OWNED_CONCERN"))
    assert.ok(findings.some(f => f.kind === "SCOPED_STYLESHEET_ROOT"))
    assert.ok(findings.some(f => f.kind === "RAW_REDUCED_MOTION_QUERY"))
    assert.ok(findings.some(f => f.kind === "RAW_PYTHON_WORKER"))

    const highSummary = summarizeKbFindings(findings, "high")
    assert.equal(highSummary.ok, false)
    assert.equal(highSummary.counts.high, 4)
    assert.equal(highSummary.counts.med, 2)
    assert.equal(summarizeKbFindings([{ severity: "low", direction: "kb->code" }], "high").ok, true)
  } finally {
    repo.cleanup()
  }
})
