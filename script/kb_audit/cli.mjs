import fs from "node:fs"
import path from "node:path"
import { execFileSync } from "node:child_process"
import {
  ROOT,
  ALL_KB_DOMAINS,
  classifyAuditScope,
  listChangedStats,
} from "../audit_scope.mjs"
import { isRemoteEnvironment, defaultMaxSlots, currentGitSha } from "../transition_audit/env.mjs"
import {
  runAllKbChecks,
  checkKbInbox,
  summarizeKbFindings,
} from "./analyze.mjs"

function parseArgs(argv) {
  const cmd = argv[0] || "help"
  const flags = {}
  for (const a of argv.slice(1)) {
    if (!a.startsWith("--")) continue
    const eq = a.indexOf("=")
    if (eq === -1) flags[a.slice(2)] = true
    else flags[a.slice(2, eq)] = a.slice(eq + 1)
  }
  return { cmd, flags }
}

function printHelp() {
  console.log(`Usage: bin/kb-audit <command> [options]

Commands:
  scope    Classify changed files into KB alignment domains, intensity tier, and agent count (up to 6)
  domains  Print the 6 bidirectional KB <-> codebase audit domains
  check    Run fast deterministic bidirectional KB <-> codebase alignment checks
  inbox    List open notes from tmp/kb_comments.jsonl

Common options:
  --changed[=REF]     Scope to files changed vs REF, indy-main, or HEAD~1
  --intensity=TIER    auto|skip|smoke|targeted|full (default: auto with --changed)
  --max-agents=1..6   Cap parallel subagent domains (tunable resource knob; default: 6)
  --focus=TEXT        Task/change focus hint surfaced in scope output
  --git-freshness     Compare git commit timestamps for UI guides vs declared sources
  --fail-on=LEVEL     Exit non-zero on findings >= high|med|low|none (default: high)
  --out=PATH          Write JSON report (e.g. tmp/kb-audit/report.json)
  --json              Print machine-readable JSON output
`)
}

function loadGitTimestamps(rootDir) {
  const map = new Map()
  try {
    const out = execFileSync(
      "git",
      ["log", "--format=COMMIT:%ct", "--name-only", "-n", "400"],
      { cwd: rootDir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
    )
    let ts = 0
    for (const raw of out.split(/\r?\n/)) {
      const line = raw.trim()
      if (!line) continue
      if (line.startsWith("COMMIT:")) {
        ts = Number(line.slice(7)) * 1000
      } else if (ts && !map.has(line)) {
        map.set(line.replace(/\\/g, "/"), ts)
      }
    }
  } catch {}
  return map
}

async function main() {
  const { cmd, flags } = parseArgs(process.argv.slice(2))

  if (cmd === "help" || cmd === "--help" || flags.help) {
    printHelp()
    return
  }

  if (cmd === "domains") {
    console.log("KB <-> Codebase Alignment Domains (up to 6 parallel subagents):")
    ALL_KB_DOMAINS.forEach((d, i) => console.log(`  ${i + 1}. ${d}`))
    return
  }

  if (cmd === "inbox") {
    const items = checkKbInbox({ rootDir: ROOT })
    if (flags.json) {
      console.log(JSON.stringify({ count: items.length, items }, null, 2))
    } else if (!items.length) {
      console.log("KB comment inbox is empty (0 open notes).")
    } else {
      console.log(`Open KB comments (${items.length}):`)
      for (const it of items) console.log(`  - [${it.file}] ${it.msg}`)
    }
    return
  }

  if (cmd === "scope") {
    const base = typeof flags.changed === "string" ? flags.changed : null
    const stats = listChangedStats({ base })
    const maxAgents = flags["max-agents"] !== undefined ? Number(flags["max-agents"]) : 6
    const scope = classifyAuditScope(stats, {
      intensity: typeof flags.intensity === "string" ? flags.intensity : "auto",
      maxAgents,
      focus: typeof flags.focus === "string" ? flags.focus : "",
    })
    const out = {
      remoteRecommended: !isRemoteEnvironment(),
      defaultMaxSlots: defaultMaxSlots(),
      changedFiles: scope.changedFiles,
      totalLines: scope.totalLines,
      ...scope.kb,
    }
    if (flags.json) {
      console.log(JSON.stringify(out, null, 2))
    } else {
      console.log(`[kb-audit] intensity=${out.intensity} agents=${out.recommendedAgents}/${out.maxAgents} screenshots=${out.needsScreenshots} remoteRecommended=${out.remoteRecommended}`)
      console.log(`  reason:  ${out.reason}`)
      if (out.domains.length) console.log(`  domains: ${out.domains.join(", ")}`)
      for (const h of out.focusHints) console.log(`  focus:   ${h}`)
    }
    return
  }

  if (cmd === "check") {
    const failOn = flags["fail-on"] || "high"
    const changedFiles = flags.changed
      ? listChangedStats({ base: typeof flags.changed === "string" ? flags.changed : null }).map(s => s.file)
      : null
    const gitTimestamps = flags["git-freshness"] ? loadGitTimestamps(ROOT) : null
    const findings = runAllKbChecks({ rootDir: ROOT, changedFiles, gitTimestamps })
    const summary = summarizeKbFindings(findings, failOn)
    const report = {
      generatedAt: new Date().toISOString(),
      gitSha: currentGitSha(),
      changedFiles,
      summary,
      findings,
    }

    if (flags.out && typeof flags.out === "string") {
      const outPath = path.resolve(flags.out)
      fs.mkdirSync(path.dirname(outPath), { recursive: true })
      fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + "\n")
    }

    if (flags.json) {
      console.log(JSON.stringify(report, null, 2))
    } else {
      for (const dir of ["kb->code", "code->kb"]) {
        const list = findings.filter(f => f.direction === dir)
        if (!list.length) continue
        console.log(`\n[${dir}] (${list.length})`)
        for (const f of list) {
          console.log(`  [${f.severity.toUpperCase()} ${f.kind}] ${f.file}: ${f.msg}`)
        }
      }
      console.log(`\nSummary: ${summary.total} finding(s) (high=${summary.counts.high} med=${summary.counts.med} low=${summary.counts.low}; kb->code=${summary.directions["kb->code"]} code->kb=${summary.directions["code->kb"]}; fail-on=${failOn})`)
    }
    if (!summary.ok) process.exitCode = 1
    return
  }

  console.error(`Unknown command: ${cmd}\n`)
  printHelp()
  process.exitCode = 1
}

main().catch(err => {
  console.error(err?.stack || err)
  process.exitCode = 1
})
