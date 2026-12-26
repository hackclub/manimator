import fs from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { ROOT } from "../audit_scope.mjs"
import { SHARED_BROWSER_SLOTS_DIR } from "../transition_audit/env.mjs"
import { collectAuditOverview, discoverMainRepo } from "./collect.mjs"
import { createDashboardServer } from "./server.mjs"

function parseArgs(argv) {
  const cmd = argv[0] && !argv[0].startsWith("--") ? argv[0] : "serve"
  const startIdx = argv[0] && !argv[0].startsWith("--") ? 1 : 0
  const flags = {}
  for (const a of argv.slice(startIdx)) {
    if (!a.startsWith("--")) continue
    const eq = a.indexOf("=")
    if (eq === -1) flags[a.slice(2)] = true
    else flags[a.slice(2, eq)] = a.slice(eq + 1)
  }
  return { cmd, flags }
}

function printHelp() {
  console.log(`Usage: bin/audit-dashboard <command> [options]

Commands:
  serve      Start the read-only live audit dashboard HTTP server (default)
  snapshot   Print current audit overview JSON or summary and exit

Options:
  --host=HOST        Bind address (default: AUDIT_DASHBOARD_HOST or 127.0.0.1)
  --port=PORT        Bind port (default: AUDIT_DASHBOARD_PORT or 4100)
  --repo=PATH        Audit worktree path (default: current repo root)
  --main-repo=PATH   Main indy-main repo path (default: auto-discovered via git worktree list)
  --slots-dir=PATH   Browser slot pool directory (default: ${SHARED_BROWSER_SLOTS_DIR})
  --json             Emit machine-readable JSON for snapshot

Environment:
  AUDIT_DASHBOARD_HOST  Default bind host
  AUDIT_DASHBOARD_PORT  Default bind port
  AUDIT_DASHBOARD_AUTH  Optional HTTP Basic Auth credential pair ("user:pass")
`)
}

function main() {
  const { cmd, flags } = parseArgs(process.argv.slice(2))
  if (cmd === "help" || flags.help) {
    printHelp()
    return
  }

  const repoRoot = flags.repo ? path.resolve(flags.repo) : ROOT
  const mainRepoRoot = flags["main-repo"] ? path.resolve(flags["main-repo"]) : discoverMainRepo(repoRoot)
  const slotsDir = flags["slots-dir"] ? path.resolve(flags["slots-dir"]) : SHARED_BROWSER_SLOTS_DIR

  if (cmd === "snapshot") {
    const overview = collectAuditOverview({ repoRoot, mainRepoRoot, slotsDir })
    if (flags.json) {
      console.log(JSON.stringify(overview, null, 2))
    } else {
      const ta = overview.transitionAudit
      const vu = overview.virtualUserQa.latestRun
      const kb = overview.kbAudit
      console.log(`[audit-dashboard] host=${overview.runtime.host.hostname} generatedAt=${overview.generatedAt}`)
      console.log(`  pipeline:   indy-main=${overview.pipeline.indyMain?.sha || "?"} indy-audit=${overview.pipeline.indyAudit?.sha || "?"} unaudited=${overview.pipeline.unauditedCommits}`)
      console.log(`  slots:      ${overview.runtime.activeSlots}/${overview.runtime.maxSlots} active, highWaiters=${overview.runtime.highWaiters}`)
      console.log(`  transition: source=${ta.source} total=${ta.summary.total} high=${ta.summary.high} med=${ta.summary.med} low=${ta.summary.low} shards=${ta.shards.length}`)
      console.log(`  vuser-qa:   run=${vu?.runId || "(none)"} shipped=${vu?.exitStatus?.shippedCount ?? 0}/${vu?.exitStatus?.totalUsers ?? 0} complete=${vu?.exitStatus?.complete ?? false}`)
      console.log(`  kb-audit:   present=${kb.present} high=${kb.summary.counts?.high ?? 0} med=${kb.summary.counts?.med ?? 0} low=${kb.summary.counts?.low ?? 0} openComments=${kb.openComments.length}`)
      console.log(`  questions:  ${overview.openQuestions.length}`)
    }
    return
  }

  if (cmd === "serve") {
    const host = typeof flags.host === "string" ? flags.host : (process.env.AUDIT_DASHBOARD_HOST || "127.0.0.1")
    const port = Number(typeof flags.port === "string" ? flags.port : (process.env.AUDIT_DASHBOARD_PORT || 4100))
    const server = createDashboardServer({
      repoRoot,
      mainRepoRoot,
      slotsDir,
      auth: process.env.AUDIT_DASHBOARD_AUTH || "",
    })

    const shutdown = sig => {
      console.log(`[audit-dashboard] Received ${sig}, shutting down...`)
      server.close(() => process.exit(0))
      setTimeout(() => process.exit(0), 2000).unref()
    }
    process.once("SIGINT", () => shutdown("SIGINT"))
    process.once("SIGTERM", () => shutdown("SIGTERM"))

    server.listen(port, host, () => {
      console.log(`[audit-dashboard] Listening on http://${host}:${port} (repo=${repoRoot}, mainRepo=${mainRepoRoot})`)
    })
    return
  }

  console.error(`Unknown command: ${cmd}\n`)
  printHelp()
  process.exitCode = 1
}

const isEntry = (() => {
  try {
    return (
      process.argv[1] &&
      fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url))
    )
  } catch {
    return process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url
  }
})()

if (isEntry) {
  try {
    main()
  } catch (err) {
    console.error(err?.stack || err)
    process.exitCode = 1
  }
}
