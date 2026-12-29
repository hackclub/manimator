import fs from "node:fs"
import path from "node:path"

const SEV_RANK = { none: 99, high: 3, med: 2, low: 1 }
const REPO_PREFIX_RE = /^(?:app|bin|config|db|docs|lib|script|test|\.agents)\//

function walkFiles(dir, ext = null, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name)
    if (ent.isDirectory()) walkFiles(full, ext, out)
    else if (!ext || ent.name.endsWith(ext)) out.push(full)
  }
  return out
}

const rel = (rootDir, abs) => path.relative(rootDir, abs).replace(/\\/g, "/")

function expandBraces(spec) {
  const m = /^([^{]*)\{([^{}]+)\}(.*)$/.exec(spec)
  if (!m) return [spec]
  const [, pre, inner, post] = m
  return inner.split(",").flatMap(part => expandBraces(`${pre}${part.trim()}${post}`))
}

export function parseSourcesComment(markdown) {
  const m = String(markdown || "").match(/<!--\s*sources:\s*(.+?)\s*-->/ms)
  if (!m) return null
  return m[1]
    .split(",")
    .map(s => s.trim())
    .filter(Boolean)
}

export function checkGuideSources({ rootDir, guidePaths = null, changedFiles = null, gitTimestamps = null }) {
  const findings = []
  const changedSet = changedFiles ? new Set(changedFiles.map(f => f.replace(/\\/g, "/"))) : null
  const docsUiDir = path.join(rootDir, "docs/ui")
  const guides = guidePaths
    ? guidePaths.map(p => (path.isAbsolute(p) ? p : path.join(rootDir, p)))
    : walkFiles(docsUiDir, ".md").filter(p => !["MAINTAINING.md", "template.md"].includes(path.basename(p)))

  for (const abs of guides.sort()) {
    if (!fs.existsSync(abs)) continue
    const guideRel = rel(rootDir, abs)
    const md = fs.readFileSync(abs, "utf8")
    const sources = parseSourcesComment(md)
    if (!sources || sources.length === 0) {
      findings.push({
        direction: "kb->code",
        severity: "med",
        kind: "MISSING_SOURCES_COMMENT",
        file: guideRel,
        msg: `UI guide is missing <!-- sources: ... --> header comment`,
      })
      continue
    }

    for (const src of sources) {
      if (src.startsWith("/") || src.includes("..") || /[^\w.\-/]/.test(src)) {
        findings.push({
          direction: "kb->code",
          severity: "med",
          kind: "INVALID_SOURCE_PATH",
          file: guideRel,
          target: src,
          msg: `Declared source path "${src}" is not a clean repo-relative path`,
        })
        continue
      }
      if (!fs.existsSync(path.join(rootDir, src))) {
        findings.push({
          direction: "kb->code",
          severity: "high",
          kind: "MISSING_SOURCE",
          file: guideRel,
          target: src,
          msg: `Declared source file "${src}" does not exist on disk`,
        })
        continue
      }
      if (changedSet && changedSet.has(src) && !changedSet.has(guideRel)) {
        findings.push({
          direction: "code->kb",
          severity: "med",
          kind: "STALE_GUIDE_FOR_DIFF",
          file: guideRel,
          target: src,
          msg: `Source "${src}" changed in this diff without updating ${guideRel}`,
        })
      }
      if (gitTimestamps) {
        const gTs = gitTimestamps.get(guideRel)
        const sTs = gitTimestamps.get(src)
        if (gTs && sTs && sTs - gTs > 7 * 24 * 3600 * 1000) {
          const days = Math.round((sTs - gTs) / (24 * 3600 * 1000))
          findings.push({
            direction: "kb->code",
            severity: "low",
            kind: "SOURCE_NEWER_THAN_GUIDE",
            file: guideRel,
            target: src,
            msg: `Source "${src}" is ${days} day(s) newer than ${guideRel}`,
          })
        }
      }
    }
  }
  return findings
}

export function checkAdrIntegrity({ rootDir }) {
  const findings = []
  const decDir = path.join(rootDir, "docs/decisions")
  if (!fs.existsSync(decDir)) return findings

  const readmePath = path.join(decDir, "README.md")
  const readmeText = fs.existsSync(readmePath) ? fs.readFileSync(readmePath, "utf8") : ""
  const adrFiles = fs
    .readdirSync(decDir)
    .filter(f => /^\d{4}-.*\.md$/.test(f))
    .sort()
  const adrSet = new Set(adrFiles)

  const indexed = new Set()
  for (const m of readmeText.matchAll(/\]\((\d{4}-[^)#]+\.md)(?:#[^)]*)?\)/g)) {
    const target = m[1]
    indexed.add(target)
    if (!adrSet.has(target)) {
      findings.push({
        direction: "kb->code",
        severity: "high",
        kind: "BROKEN_ADR_INDEX_LINK",
        file: "docs/decisions/README.md",
        target: `docs/decisions/${target}`,
        msg: `ADR index links to missing file "${target}"`,
      })
    }
  }

  for (const f of adrFiles) {
    if (!indexed.has(f)) {
      findings.push({
        direction: "kb->code",
        severity: "high",
        kind: "UNINDEXED_ADR",
        file: `docs/decisions/${f}`,
        msg: `ADR "${f}" is not linked in docs/decisions/README.md`,
      })
    }
  }

  const statuses = new Map()
  const supersedesRefs = []

  for (const f of adrFiles) {
    const abs = path.join(decDir, f)
    const text = fs.readFileSync(abs, "utf8")
    const statusMatch = /^\s*-\s*\*\*Status:\*\*\s*(.+)$/im.exec(text)
    const statusLine = statusMatch ? statusMatch[1].trim() : ""
    statuses.set(f, statusLine)

    for (const sm of statusLine.matchAll(/supersedes\s+(?:\[[^\]]*\]\()?(\d{4}-[^)\s]+\.md)/gi)) {
      supersedesRefs.push({ from: f, to: sm[1] })
    }

    // Skip historical evidence path checks on superseded ADRs ("Supersede, don't rewrite").
    if (/^superseded\b/i.test(statusLine)) continue

    // Check backticked repo paths under ## Evidence (skipping git show / line ranges / globs / negated or removed clauses).
    const evMatch = /^##\s+Evidence\s*$([\s\S]*?)(?=^##\s+|(?![\s\S]))/m.exec(text)
    const evSection = evMatch ? evMatch[1] : text.split(/^##\s+Evidence\s*$/m)[1] || ""
    for (const line of evSection.split(/\r?\n/)) {
      if (/git\s+show/i.test(line)) continue
      for (const clause of line.split(";")) {
        if (/\b(?:removed|deleted)\b/i.test(clause)) continue
        for (const bm of clause.matchAll(/`([^`]+)`/g)) {
          const before = clause.slice(0, bm.index)
          if (/\b(?:no|without)\s+(?:`[^`]+`\s*(?:,|or|and)\s*)*$/i.test(before)) continue
          let token = bm[1].trim()
          if (!token || token.includes(" ") || token.includes("*") || token.includes("<") || token.includes("[")) continue
          token = token.replace(/:\d+(?:-\d+)?$/, "").replace(/#.*$/, "")
          if (!REPO_PREFIX_RE.test(token)) continue
          for (const candidate of expandBraces(token)) {
            if (candidate.includes("{") || candidate.includes("}")) continue
            const full = path.join(rootDir, candidate)
            if (!fs.existsSync(full)) {
              findings.push({
                direction: "kb->code",
                severity: "med",
                kind: "BROKEN_EVIDENCE_PATH",
                file: `docs/decisions/${f}`,
                target: candidate,
                msg: `Evidence path "${candidate}" does not exist on disk`,
              })
            }
          }
        }
      }
    }
  }

  for (const ref of supersedesRefs) {
    const targetStatus = statuses.get(ref.to)
    if (targetStatus !== undefined && !/superseded/i.test(targetStatus)) {
      findings.push({
        direction: "kb->code",
        severity: "med",
        kind: "ASYMMETRIC_SUPERSEDE",
        file: `docs/decisions/${ref.to}`,
        target: `docs/decisions/${ref.from}`,
        msg: `${ref.from} declares it supersedes ${ref.to}, but ${ref.to} status is "${targetStatus}"`,
      })
    }
  }

  return findings
}

export function checkRelativeMarkdownLinks({ rootDir, docPaths = null }) {
  const findings = []
  const docs = docPaths
    ? docPaths.map(p => (path.isAbsolute(p) ? p : path.join(rootDir, p)))
    : walkFiles(path.join(rootDir, "docs"), ".md").filter(p => path.basename(p) !== "template.md")

  for (const abs of docs.sort()) {
    if (!fs.existsSync(abs)) continue
    const fileRel = rel(rootDir, abs)
    const dir = path.dirname(abs)
    const text = fs.readFileSync(abs, "utf8")
    // Strip fenced code blocks before scanning links.
    const prose = text.replace(/```[\s\S]*?```/g, "")
    for (const m of prose.matchAll(/\]\(([^)\s]+)\)/g)) {
      const href = m[1].trim()
      if (/^(?:https?:|mailto:|#|\/)/.test(href)) continue
      const target = href.split("#")[0]
      if (!target || !target.endsWith(".md")) continue
      const resolved = path.resolve(dir, target)
      if (!fs.existsSync(resolved)) {
        findings.push({
          direction: "kb->code",
          severity: "high",
          kind: "BROKEN_DOC_LINK",
          file: fileRel,
          target: href,
          msg: `Relative markdown link "${href}" does not resolve to an existing file`,
        })
      }
    }
  }
  return findings
}

export function checkScreenshotManifest({ rootDir }) {
  const findings = []
  const manifestPath = path.join(rootDir, "docs/ui/screenshots.manifest.json")
  if (!fs.existsSync(manifestPath)) return findings

  const data = JSON.parse(fs.readFileSync(manifestPath, "utf8"))
  const shots = Array.isArray(data.shots) ? data.shots : []
  const manifestImgs = new Set()
  let actualCaptured = 0

  for (const shot of shots) {
    const imgRel = String(shot?.img || "").replace(/\\/g, "/")
    if (!imgRel) continue
    manifestImgs.add(imgRel)
    const exists = fs.existsSync(path.join(rootDir, "docs/ui", imgRel))
    if (exists) actualCaptured++
    if (Boolean(shot.captured) !== exists) {
      findings.push({
        direction: "kb->code",
        severity: "med",
        kind: "MANIFEST_DRIFT",
        file: "docs/ui/screenshots.manifest.json",
        target: `docs/ui/${imgRel}`,
        msg: `Manifest says captured=${Boolean(shot.captured)} for "${imgRel}", but file exists=${exists}`,
      })
    }
  }

  if (data.total_count != null && Number(data.total_count) !== shots.length) {
    findings.push({
      direction: "kb->code",
      severity: "med",
      kind: "MANIFEST_COUNT_DRIFT",
      file: "docs/ui/screenshots.manifest.json",
      msg: `total_count=${data.total_count} does not match shots.length=${shots.length}`,
    })
  }
  if (data.captured_count != null && Number(data.captured_count) !== actualCaptured) {
    findings.push({
      direction: "kb->code",
      severity: "med",
      kind: "MANIFEST_COUNT_DRIFT",
      file: "docs/ui/screenshots.manifest.json",
      msg: `captured_count=${data.captured_count} does not match actual files on disk (${actualCaptured})`,
    })
  }

  const docsUiDir = path.join(rootDir, "docs/ui")
  for (const abs of walkFiles(docsUiDir, ".md")) {
    const text = fs.readFileSync(abs, "utf8").replace(/```[\s\S]*?```/g, "")
    const dir = path.dirname(abs)
    for (const m of text.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)) {
      const src = m[1].trim()
      if (/^(?:https?:|data:|\/)/.test(src)) continue
      const imgAbs = path.resolve(dir, src)
      const imgKey = path.relative(docsUiDir, imgAbs).replace(/\\/g, "/")
      if (!manifestImgs.has(imgKey)) {
        findings.push({
          direction: "kb->code",
          severity: "low",
          kind: "UNMANIFESTED_SCREENSHOT",
          file: rel(rootDir, abs),
          target: `docs/ui/${imgKey}`,
          msg: `Markdown references "${src}" which is not listed in screenshots.manifest.json`,
        })
      }
    }
  }

  return findings
}

export function checkKbInbox({ rootDir }) {
  const findings = []
  const inboxPath = path.join(rootDir, "tmp/kb_comments.jsonl")
  if (!fs.existsSync(inboxPath)) return findings

  const lines = fs.readFileSync(inboxPath, "utf8").split(/\r?\n/).filter(Boolean)
  for (const line of lines) {
    try {
      const entry = JSON.parse(line)
      if (entry?.status === "open") {
        findings.push({
          direction: "kb->code",
          severity: "med",
          kind: "OPEN_KB_COMMENT",
          file: entry.path || "tmp/kb_comments.jsonl",
          msg: `Open KB comment (${entry.id || "?"}): ${String(entry.body || "").slice(0, 140)}`,
        })
      }
    } catch {}
  }
  return findings
}

function stripHtmlComments(text) {
  let out = ""
  let i = 0
  while (i < text.length) {
    const start = text.indexOf("<!--", i)
    if (start === -1) {
      out += text.slice(i)
      break
    }
    out += text.slice(i, start)
    const end = text.indexOf("-->", start + 4)
    if (end === -1) break
    i = end + 3
  }
  return out
}

export function checkHackClubCapitalization({ rootDir, filePaths = null }) {
  const findings = []
  const targets = filePaths
    ? filePaths.map(p => (path.isAbsolute(p) ? p : path.join(rootDir, p)))
    : [
        path.join(rootDir, "AGENTS.md"),
        ...walkFiles(path.join(rootDir, ".agents/skills"), ".md"),
        ...walkFiles(path.join(rootDir, "docs"), ".md"),
        ...walkFiles(path.join(rootDir, "app/views"), ".erb"),
      ]

  const badRe = /\b(Hackclub|HackClub|hack club)\b/g
  for (const abs of targets) {
    if (!fs.existsSync(abs)) continue
    const fileRel = rel(rootDir, abs)
    const lines = fs.readFileSync(abs, "utf8").split(/\r?\n/)
    let inFence = false
    lines.forEach((line, idx) => {
      if (line.trim().startsWith("```")) {
        inFence = !inFence
        return
      }
      if (inFence) return
      // Strip URLs, HTML comments, and inline code spans before checking prose capitalization.
      const scrubbed = stripHtmlComments(line)
        .replace(/`[^`]*`/g, "")
        .replace(/https?:\/\/\S+/g, "")
        .replace(/never\s+"[^"]*"/gi, "")
      for (const m of scrubbed.matchAll(badRe)) {
        // Skip the meta rule line itself that quotes bad forms.
        if (/always write|never\s+/i.test(line)) continue
        findings.push({
          direction: "kb->code",
          severity: "low",
          kind: "BRAND_SPELLING",
          file: `${fileRel}:${idx + 1}`,
          msg: `Found "${m[1]}" — always write "Hack Club"`,
        })
      }
    })
  }
  return findings
}

/**
 * Codebase -> KB invariant checks derived from accepted ADRs and engineering principles.
 */
export function checkCodebaseInvariants({ rootDir }) {
  const findings = []

  // ADR-0066: Fat models / POROs, no app/services directory.
  const servicesDir = path.join(rootDir, "app/services")
  if (fs.existsSync(servicesDir) && walkFiles(servicesDir, ".rb").length > 0) {
    findings.push({
      direction: "code->kb",
      severity: "high",
      kind: "ADR_0066_SERVICE_LAYER",
      file: "app/services",
      msg: "app/services/ contains Ruby files, contradicting ADR-0066 (fat models + POROs, no service layer)",
    })
  }

  // ADR-0064: Email via Loops/Airtable; no ActionMailer.
  const mailersDir = path.join(rootDir, "app/mailers")
  if (fs.existsSync(mailersDir) && walkFiles(mailersDir, ".rb").length > 0) {
    findings.push({
      direction: "code->kb",
      severity: "high",
      kind: "ADR_0064_ACTION_MAILER",
      file: "app/mailers",
      msg: "app/mailers/ exists, contradicting ADR-0064 (ActionMailer removed; email via Loops/Airtable)",
    })
  }
  for (const abs of walkFiles(path.join(rootDir, "app"), ".rb")) {
    const txt = fs.readFileSync(abs, "utf8")
    if (/\bActionMailer\b/.test(txt)) {
      findings.push({
        direction: "code->kb",
        severity: "high",
        kind: "ADR_0064_ACTION_MAILER",
        file: rel(rootDir, abs),
        msg: "References ActionMailer, contradicting ADR-0064",
      })
    }
  }

  // ADR-0072: Models with both user_id and visitor_id must include Owned.
  for (const abs of walkFiles(path.join(rootDir, "app/models"), ".rb")) {
    const base = path.basename(abs)
    if (base === "user.rb" || base === "owned.rb" || base === "application_record.rb") continue
    const txt = fs.readFileSync(abs, "utf8")
    const hasBoth = /belongs_to\s+:user\b/.test(txt) && /\bvisitor_id\b/.test(txt)
    if (hasBoth && !/\binclude\s+Owned\b/.test(txt)) {
      findings.push({
        direction: "code->kb",
        severity: "high",
        kind: "ADR_0072_OWNED_CONCERN",
        file: rel(rootDir, abs),
        msg: "Declares belongs_to :user and visitor_id without `include Owned` (ADR-0072)",
      })
    }
  }

  // docs/engineering-principles.md: Surface stylesheets must not set global :root tokens.
  const cssDir = path.join(rootDir, "app/assets/stylesheets")
  for (const abs of walkFiles(cssDir, ".css")) {
    const base = path.basename(abs)
    if (base === "app.css" || base === "application.css") continue
    const txt = fs.readFileSync(abs, "utf8").replace(/\/\*[\s\S]*?\*\//g, "")
    if (/(?:^|\n)\s*:root\s*\{/.test(txt)) {
      findings.push({
        direction: "code->kb",
        severity: "high",
        kind: "SCOPED_STYLESHEET_ROOT",
        file: rel(rootDir, abs),
        msg: `Surface stylesheet "${base}" defines global :root tokens (violates engineering-principles.md)`,
      })
    }
  }

  // ADR-0047 / UI Principle 2: Route prefers-reduced-motion through editor/reduced_motion.js.
  const jsDir = path.join(rootDir, "app/javascript")
  for (const abs of walkFiles(jsDir, ".js")) {
    const fileRel = rel(rootDir, abs)
    if (fileRel.endsWith("reduced_motion.js")) continue
    const txt = fs.readFileSync(abs, "utf8")
    if (/matchMedia\([^)]*prefers-reduced-motion/.test(txt)) {
      findings.push({
        direction: "code->kb",
        severity: "med",
        kind: "RAW_REDUCED_MOTION_QUERY",
        file: fileRel,
        msg: "Uses raw matchMedia('prefers-reduced-motion') instead of shared editor/reduced_motion.js (ADR-0047)",
      })
    }
    if (!fileRel.endsWith("python_worker_host.js") && /\bnew\s+Worker\s*\(/.test(txt)) {
      findings.push({
        direction: "code->kb",
        severity: "med",
        kind: "RAW_PYTHON_WORKER",
        file: fileRel,
        msg: "Calls `new Worker(...)` directly instead of spawnPythonWorker in editor/python_worker_host.js",
      })
    }
  }

  return findings
}

export function runAllKbChecks({ rootDir, changedFiles = null, gitTimestamps = null }) {
  return [
    ...checkGuideSources({ rootDir, changedFiles, gitTimestamps }),
    ...checkAdrIntegrity({ rootDir }),
    ...checkRelativeMarkdownLinks({ rootDir }),
    ...checkScreenshotManifest({ rootDir }),
    ...checkKbInbox({ rootDir }),
    ...checkHackClubCapitalization({ rootDir }),
    ...checkCodebaseInvariants({ rootDir }),
  ]
}

export function summarizeKbFindings(findings = [], failOn = "high") {
  const counts = { high: 0, med: 0, low: 0 }
  const directions = { "kb->code": 0, "code->kb": 0 }
  for (const f of findings) {
    if (counts[f.severity] != null) counts[f.severity]++
    if (directions[f.direction] != null) directions[f.direction]++
  }
  const threshold = SEV_RANK[String(failOn || "high").toLowerCase()] ?? SEV_RANK.high
  const failing = findings.filter(f => (SEV_RANK[f.severity] || 0) >= threshold)
  return {
    total: findings.length,
    counts,
    directions,
    failOn,
    failingCount: failing.length,
    ok: failing.length === 0,
  }
}
