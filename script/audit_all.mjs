import fs from "node:fs"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { pathToFileURL } from "node:url"
import {
  ROOT,
  MAX_PARALLEL_AGENTS,
  classifyAuditScope,
  listChangedStats,
} from "./audit_scope.mjs"
import {
  SHARED_BROWSER_SLOTS_DIR,
  defaultMaxSlots,
  isRemoteEnvironment,
} from "./transition_audit/env.mjs"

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

function resolveGitSha(ref, cwd = ROOT) {
  if (!ref) return null
  try {
    return execFileSync("git", ["rev-parse", "--short", String(ref)], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim()
  } catch {
    return null
  }
}

export function resolveBaseRef(explicitRef = null, cwd = ROOT) {
  if (typeof explicitRef === "string" && explicitRef.trim()) return explicitRef.trim()
  const indyMain = resolveGitSha("indy-main", cwd)
  const head = resolveGitSha("HEAD", cwd)
  if (indyMain && head && indyMain !== head) return "indy-main"
  if (resolveGitSha("HEAD~1", cwd)) return "HEAD~1"
  return null
}

/**
 * Builds a unified 3-audit convergence plan (Wave 1 parallel audits + Wave 2 --changed=<S0>
 * delta cross-check + docs/ topological sink seal) from file change stats.
 */
export function buildAuditPlan(
  fileStats,
  {
    baseRef = null,
    baseSha = null,
    headSha = null,
    maxAgents = MAX_PARALLEL_AGENTS,
    intensity = "auto",
    focus = "",
    wave = 1,
    remote = isRemoteEnvironment(),
    maxParallelBrowsers = null,
  } = {}
) {
  const scope = classifyAuditScope(fileStats, { intensity, maxAgents, focus })
  const t = scope.transition
  const v = scope.virtualUser
  const k = scope.kb

  const allSkipped = t.intensity === "skip" && v.intensity === "skip" && k.intensity === "skip"
  const sinkOnly = t.intensity === "skip" && v.intensity === "skip" && k.intensity !== "skip"
  const browserCap =
    maxParallelBrowsers != null
      ? Number(maxParallelBrowsers)
      : Math.min(scope.maxAgents, remote ? 6 : defaultMaxSlots())
  const refArg = baseSha || baseRef || "HEAD~1"

  const waves = []

  if (!allSkipped) {
    if (sinkOnly) {
      waves.push({
        wave,
        name: "docs-sink-seal",
        parallel: false,
        browserSlotsNeeded: 0,
        description: "Only docs/KB files changed; skip browser audits and seal KB alignment directly.",
        audits: [
          {
            audit: "kb-audit",
            intensity: k.intensity,
            recommendedAgents: k.recommendedAgents,
            domains: k.domains,
            needsScreenshots: k.needsScreenshots,
            command: `bin/kb-audit check --changed=${refArg} --fail-on=med`,
          },
        ],
      })
    } else {
      const parallelAudits = []
      if (t.intensity !== "skip") {
        parallelAudits.push({
          audit: "transition-audit",
          priority: "high",
          intensity: t.intensity,
          recommendedShards: t.recommendedShards,
          groups: t.groups,
          bursts: t.bursts,
          viewports: t.viewports,
          slotsDir: SHARED_BROWSER_SLOTS_DIR,
          command:
            t.recommendedShards > 1
              ? `bin/transition-audit check --changed=${refArg} --shard=k/${t.recommendedShards} --max-slots=${browserCap} --fail-on=high`
              : `bin/transition-audit check --changed=${refArg} --max-slots=${browserCap} --fail-on=high`,
        })
      }
      if (v.intensity !== "skip") {
        parallelAudits.push({
          audit: "virtual-user-qa",
          priority: "normal",
          intensity: v.intensity,
          recommendedAgents: v.recommendedAgents,
          personaIds: v.personaIds,
          requireShip: v.requireShip,
          slotsDir: SHARED_BROWSER_SLOTS_DIR,
          command: `bin/virtual-user-qa init --changed=${refArg} --max-agents=${scope.maxAgents}`,
        })
      }
      if (k.intensity !== "skip") {
        parallelAudits.push({
          audit: "kb-audit",
          priority: "static",
          intensity: k.intensity,
          recommendedAgents: k.recommendedAgents,
          domains: k.domains,
          needsScreenshots: k.needsScreenshots,
          command: `bin/kb-audit check --changed=${refArg} --fail-on=med`,
        })
      }

      waves.push({
        wave,
        name: wave === 1 ? "parallel-audit-and-fix" : "delta-cross-check",
        parallel: true,
        browserSlotsNeeded: browserCap,
        sharedSlotsDir: SHARED_BROWSER_SLOTS_DIR,
        description:
          wave === 1
            ? "Run active audits concurrently (transition-audit fast-lane high priority, virtual-user-qa normal priority, kb-audit static/semantic)."
            : `Cross-check Wave ${wave - 1} fix delta since ${refArg} across only affected subsystems.`,
        audits: parallelAudits,
      })

      waves.push({
        wave: wave + 1,
        name: "delta-cross-check-and-docs-sink",
        parallel: false,
        browserSlotsNeeded: 0,
        description:
          "After landing code fixes, run `bin/audit-all plan-wave --since=<S0> --json` to verify only affected subsystems, then commit docs/ updates last and run the static KB seal.",
        commands: [
          `bin/audit-all plan-wave --since=${refArg} --max-agents=${scope.maxAgents} --json`,
          "bin/kb-audit check --fail-on=med",
        ],
      })
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    wave,
    baseRef: baseRef || null,
    baseSha: baseSha || null,
    headSha: headSha || null,
    remoteRecommended: !remote,
    maxAgents: scope.maxAgents,
    maxParallelBrowsers: browserCap,
    sharedSlotsDir: SHARED_BROWSER_SLOTS_DIR,
    changedFiles: scope.changedFiles,
    totalLines: scope.totalLines,
    focus: scope.focus,
    allSkipped,
    sinkOnly,
    convergenceReady: allSkipped || sinkOnly,
    audits: {
      transition: t,
      virtualUser: v,
      kb: k,
    },
    waves,
  }
}

export function formatAuditPlanText(plan) {
  const lines = [
    `[audit-all] wave=${plan.wave} base=${plan.baseSha || plan.baseRef || "working-tree"}..${plan.headSha || "HEAD"} files=${plan.changedFiles.length} lines=${plan.totalLines} maxBrowsers=${plan.maxParallelBrowsers} sinkOnly=${plan.sinkOnly} allSkipped=${plan.allSkipped}`,
    `  transition-audit: ${plan.audits.transition.intensity} (shards=${plan.audits.transition.recommendedShards}/${plan.maxAgents}, groups=${plan.audits.transition.groups.join(",") || "none"})`,
    `  virtual-user-qa:  ${plan.audits.virtualUser.intensity} (agents=${plan.audits.virtualUser.recommendedAgents}/${plan.maxAgents}, ship=${plan.audits.virtualUser.requireShip})`,
    `  kb-audit:         ${plan.audits.kb.intensity} (agents=${plan.audits.kb.recommendedAgents}/${plan.maxAgents}, domains=${plan.audits.kb.domains.join(",") || "none"})`,
  ]
  for (const w of plan.waves) {
    lines.push(`  Wave ${w.wave} [${w.name}]: ${w.description}`)
    for (const a of w.audits || []) {
      lines.push(`    - ${a.audit} (${a.intensity}${a.priority ? `, priority=${a.priority}` : ""}): ${a.command}`)
    }
    for (const c of w.commands || []) {
      lines.push(`    - ${c}`)
    }
  }
  return lines.join("\n")
}

function printHelp() {
  console.log(`Usage: bin/audit-all <command> [options]

Commands:
  scope      Scope all 3 audits (transition-audit, virtual-user-qa, kb-audit) and emit Wave 1/Wave 2 plan
  plan-wave  Plan a Wave 2 delta cross-check for fixes landed since --since=<S0>

Options:
  --changed[=REF]     Base git ref for scope (default: indy-main or HEAD~1)
  --since=REF         Base git ref S0 for plan-wave
  --max-agents=1..6   Cap parallel agents/shards (default: 6)
  --intensity=TIER    auto|skip|smoke|targeted|full (default: auto)
  --focus=TEXT        Optional task focus hint
  --repo=PATH         Repository path (default: current manimator repo)
  --json              Emit machine-readable JSON
`)
}

function main() {
  const { cmd, flags } = parseArgs(process.argv.slice(2))
  if (cmd === "help" || cmd === "--help" || flags.help) {
    printHelp()
    return
  }

  const cwd = flags.repo ? path.resolve(flags.repo) : ROOT
  const maxAgents = flags["max-agents"] !== undefined ? Number(flags["max-agents"]) : MAX_PARALLEL_AGENTS
  const intensity = typeof flags.intensity === "string" ? flags.intensity : "auto"
  const focus = typeof flags.focus === "string" ? flags.focus : ""

  if (cmd === "scope" || cmd === "plan-wave") {
    const wave = cmd === "plan-wave" ? 2 : 1
    const rawRef =
      cmd === "plan-wave"
        ? typeof flags.since === "string"
          ? flags.since
          : typeof flags.changed === "string"
            ? flags.changed
            : null
        : typeof flags.changed === "string"
          ? flags.changed
          : null
    if (cmd === "plan-wave" && !rawRef) {
      throw new Error("plan-wave requires --since=<ref> (e.g., --since=5ce9cda)")
    }
    const baseRef = resolveBaseRef(rawRef, cwd)
    const baseSha = resolveGitSha(baseRef, cwd)
    const headSha = resolveGitSha("HEAD", cwd)
    const stats = listChangedStats({ base: baseRef, cwd })
    const plan = buildAuditPlan(stats, {
      baseRef,
      baseSha,
      headSha,
      maxAgents,
      intensity,
      focus,
      wave,
    })
    if (flags.json) console.log(JSON.stringify(plan, null, 2))
    else console.log(formatAuditPlanText(plan))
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
