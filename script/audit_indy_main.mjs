import fs from "node:fs"
import path from "node:path"
import { execFileSync, spawn } from "node:child_process"
import { pathToFileURL } from "node:url"
import { ROOT, listChangedStats } from "./audit_scope.mjs"
import { buildAuditPlan } from "./audit_all.mjs"
import { isRemoteEnvironment } from "./transition_audit/env.mjs"

export const CONFIG_FILENAME = "manimator-audit-config.json"
export const STATE_FILENAME = "manimator-audit-state.json"
export const HOOK_NAMES = ["post-commit", "post-merge", "post-rewrite"]
export const HOOK_MARKER = "# manimator-audit-indy-main"

export const DEFAULT_CONFIG = {
  branch: "indy-main",
  auditBranch: "indy-audit",
  mainThreadId: null,
  auditThreadId: null,
  remoteEnvironmentId: null,
  remoteProjectId: null,
  providerInstanceId: "antigravity",
}

export const DEFAULT_STATE = {
  lastAuditedSha: null,
  lastQueuedSha: null,
  lastTriggeredAt: null,
}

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

function gitOut(args, cwd) {
  try {
    return execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim()
  } catch {
    return null
  }
}

export function resolveGitDir(repoRoot = ROOT) {
  const raw = gitOut(["rev-parse", "--git-dir"], repoRoot)
  if (!raw) throw new Error(`Not a git repository: ${repoRoot}`)
  return path.isAbsolute(raw) ? raw : path.resolve(repoRoot, raw)
}

export function configPathFor(gitDir) {
  return path.join(gitDir, CONFIG_FILENAME)
}

export function statePathFor(gitDir) {
  return path.join(gitDir, STATE_FILENAME)
}

export function readAuditConfig(gitDir) {
  const file = configPathFor(gitDir)
  if (!fs.existsSync(file)) return { ...DEFAULT_CONFIG }
  try {
    return { ...DEFAULT_CONFIG, ...JSON.parse(fs.readFileSync(file, "utf8")) }
  } catch {
    return { ...DEFAULT_CONFIG }
  }
}

export function writeAuditConfig(gitDir, patch = {}) {
  const next = { ...readAuditConfig(gitDir), ...patch }
  fs.mkdirSync(gitDir, { recursive: true })
  fs.writeFileSync(configPathFor(gitDir), JSON.stringify(next, null, 2) + "\n")
  return next
}

export function readAuditState(gitDir) {
  const file = statePathFor(gitDir)
  if (!fs.existsSync(file)) return { ...DEFAULT_STATE }
  try {
    return { ...DEFAULT_STATE, ...JSON.parse(fs.readFileSync(file, "utf8")) }
  } catch {
    return { ...DEFAULT_STATE }
  }
}

export function writeAuditState(gitDir, patch = {}) {
  const next = { ...readAuditState(gitDir), ...patch }
  fs.mkdirSync(gitDir, { recursive: true })
  fs.writeFileSync(statePathFor(gitDir), JSON.stringify(next, null, 2) + "\n")
  return next
}

export function resolveThreadIds({
  repoRoot = ROOT,
  config = DEFAULT_CONFIG,
  listThreads = null,
} = {}) {
  let { mainThreadId, auditThreadId } = config
  if (mainThreadId && auditThreadId) {
    return { mainThreadId, auditThreadId, discovered: false }
  }
  let threads = []
  try {
    if (typeof listThreads === "function") {
      threads = listThreads(repoRoot) || []
    } else {
      const out = execFileSync("t3", ["thread", "list", "--project", repoRoot, "--json"], {
        cwd: repoRoot,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim()
      const parsed = out ? JSON.parse(out) : []
      threads = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.threads) ? parsed.threads : []
    }
  } catch {
    threads = []
  }

  let discovered = false
  for (const t of threads) {
    const title = String(t?.title || t?.name || "")
    const id = t?.id || t?.threadId || null
    if (!id) continue
    if (!mainThreadId && /main thread/i.test(title)) {
      mainThreadId = id
      discovered = true
    }
    if (!auditThreadId && /audit thread|indy-audit/i.test(title)) {
      auditThreadId = id
      discovered = true
    }
  }
  return { mainThreadId: mainThreadId || null, auditThreadId: auditThreadId || null, discovered }
}

export function installHooks({
  repoRoot = ROOT,
  gitDir = resolveGitDir(repoRoot),
  configPatch = {},
} = {}) {
  const cleanPatch = {}
  for (const [k, v] of Object.entries(configPatch)) {
    if (v !== undefined && v !== null && v !== "") cleanPatch[k] = v
  }
  const config = writeAuditConfig(gitDir, cleanPatch)
  const hooksDir = path.join(gitDir, "hooks")
  fs.mkdirSync(hooksDir, { recursive: true })

  const installed = []
  for (const hookName of HOOK_NAMES) {
    const hookPath = path.join(hooksDir, hookName)
    const localPath = `${hookPath}.local`
    let existing = null
    try {
      existing = fs.readFileSync(hookPath, "utf8")
    } catch (err) {
      if (err?.code !== "ENOENT") throw err
    }
    if (existing !== null && !existing.includes(HOOK_MARKER)) {
      try {
        fs.writeFileSync(localPath, existing, { flag: "wx", mode: 0o755 })
      } catch (err) {
        if (err?.code !== "EEXIST") throw err
      }
    }
    const script = [
      "#!/usr/bin/env bash",
      HOOK_MARKER,
      `HOOK_DIR="$(cd "$(dirname "$0")" && pwd)"`,
      `if [ -x "$HOOK_DIR/${hookName}.local" ]; then`,
      `  "$HOOK_DIR/${hookName}.local" "$@"`,
      "fi",
      `REPO_ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"`,
      `if [ -x "$REPO_ROOT/bin/audit-indy-main" ]; then`,
      `  "$REPO_ROOT/bin/audit-indy-main" trigger --repo="$REPO_ROOT" >/dev/null 2>&1 || true`,
      "fi",
      "exit 0",
      "",
    ].join("\n")
    const fd = fs.openSync(hookPath, "w", 0o755)
    try {
      fs.writeFileSync(fd, script)
      fs.fchmodSync(fd, 0o755)
    } finally {
      fs.closeSync(fd)
    }
    installed.push(hookPath)
  }

  return { gitDir, config, hooks: installed }
}

export function buildHandoffPrompt({
  plan,
  config,
  baseSha,
  headSha,
  auditThreadId,
  remote = isRemoteEnvironment(),
  patchPath = null,
}) {
  const t = plan.audits.transition
  const v = plan.audits.virtualUser
  const k = plan.audits.kb
  const effectivePatch = patchPath || path.join(ROOT, "tmp", `manimator-indy-main-${headSha}.patch`)

  const syncStep = remote
    ? `Run \`git merge ${config.branch}\` directly in the \`${config.auditBranch}\` checkout on \`manimator-codespace\`.`
    : `Apply patch \`${effectivePatch}\` (\`git diff --binary ${baseSha}..HEAD\`) into \`${config.auditBranch}\` before auditing.`

  return [
    `[Auto-Audit Trigger] New \`${config.branch}\` delta \`${baseSha}..${headSha}\` (${plan.changedFiles.length} file(s), ${plan.totalLines} line(s); sinkOnly=${plan.sinkOnly}).`,
    "",
    "Pre-computed `bin/audit-all` scope:",
    `- transition-audit: ${t.intensity} (shards=${t.recommendedShards}/${plan.maxAgents}, groups=${t.groups.join(", ") || "none"})`,
    `- virtual-user-qa: ${v.intensity} (agents=${v.recommendedAgents}/${plan.maxAgents}, requireShip=${v.requireShip})`,
    `- kb-audit: ${k.intensity} (agents=${k.recommendedAgents}/${plan.maxAgents}, domains=${k.domains.join(", ") || "none"})`,
    "",
    `Non-blocking handoff: forward this delta to \`Audit Thread: ${config.auditBranch}\` (${auditThreadId || "<resolve-audit-thread>"}) via \`t3_thread_send\` with \`mode: "auto"\` so editing on \`${config.branch}\` stays unblocked.`,
    `- Sync step: ${syncStep}`,
    `- Convergence: run Wave 1 active audits in parallel (max ${plan.maxParallelBrowsers} browsers via shared \`${plan.sharedSlotsDir}\`), then \`bin/audit-all plan-wave --since=${baseSha} --json\`, land \`docs/\` sink last, and seal with \`bin/kb-audit check --fail-on=med\`.`,
    `- On convergence: run \`bin/audit-indy-main mark-audited --sha=${headSha}\`.`,
  ].join("\n")
}

export function runTrigger({
  repoRoot = ROOT,
  gitDir = resolveGitDir(repoRoot),
  changed = null,
  dryRun = false,
  env = process.env,
  remote = isRemoteEnvironment(),
  listThreads = null,
  spawnSend = null,
} = {}) {
  if (env.MANIMATOR_SKIP_AUTO_AUDIT) {
    return { action: "skipped", reason: "MANIMATOR_SKIP_AUTO_AUDIT is set" }
  }

  const config = readAuditConfig(gitDir)
  const branch = gitOut(["rev-parse", "--abbrev-ref", "HEAD"], repoRoot)
  if (branch !== config.branch) {
    return { action: "skipped", reason: `Current branch "${branch}" !== "${config.branch}"`, branch }
  }

  const headSha = gitOut(["rev-parse", "--short", "HEAD"], repoRoot)
  const state = readAuditState(gitDir)

  let baseRef = typeof changed === "string" && changed.trim() ? changed.trim() : null
  if (!baseRef && state.lastAuditedSha && gitOut(["rev-parse", "--verify", state.lastAuditedSha], repoRoot)) {
    baseRef = state.lastAuditedSha
  }
  if (!baseRef && gitOut(["rev-parse", "--verify", "HEAD~1"], repoRoot)) {
    baseRef = "HEAD~1"
  }
  const baseSha = baseRef ? gitOut(["rev-parse", "--short", baseRef], repoRoot) : null

  if (baseSha && headSha && baseSha === headSha) {
    return { action: "skipped", reason: `HEAD (${headSha}) already audited`, headSha }
  }

  const stats = listChangedStats({ base: baseRef, cwd: repoRoot })
  const plan = buildAuditPlan(stats, {
    baseRef,
    baseSha,
    headSha,
    remote,
  })

  if (plan.allSkipped) {
    if (!dryRun && headSha) {
      writeAuditState(gitDir, { lastAuditedSha: headSha })
    }
    return {
      action: "auto-advanced",
      reason: "All 3 audits skipped for this delta",
      baseSha,
      headSha,
      plan,
    }
  }

  const threads = resolveThreadIds({ repoRoot, config, listThreads })
  const patchPath = remote ? null : path.join(repoRoot, "tmp", `manimator-indy-main-${headSha}.patch`)
  const prompt = buildHandoffPrompt({
    plan,
    config,
    baseSha: baseSha || "HEAD~1",
    headSha: headSha || "HEAD",
    auditThreadId: threads.auditThreadId,
    remote,
    patchPath,
  })

  if (dryRun) {
    return {
      action: "dry-run",
      branch,
      baseSha,
      headSha,
      remote,
      patchPath,
      threads,
      plan,
      prompt,
    }
  }

  if (!remote && baseSha && patchPath) {
    try {
      const patch = execFileSync("git", ["diff", "--binary", `${baseSha}..HEAD`], {
        cwd: repoRoot,
        maxBuffer: 32 * 1024 * 1024,
      })
      fs.mkdirSync(path.dirname(patchPath), { recursive: true, mode: 0o700 })
      fs.writeFileSync(patchPath, patch, { mode: 0o600 })
    } catch {}
  }

  const nowIso = new Date().toISOString()
  writeAuditState(gitDir, { lastQueuedSha: headSha, lastTriggeredAt: nowIso })

  if (!threads.mainThreadId) {
    return {
      action: "queued-no-thread",
      reason: "No mainThreadId configured or discovered via t3 thread list",
      baseSha,
      headSha,
      patchPath,
      plan,
      prompt,
    }
  }

  if (typeof spawnSend === "function") {
    spawnSend(threads.mainThreadId, prompt)
  } else {
    try {
      const child = spawn("t3", ["thread", "send", threads.mainThreadId, prompt], {
        cwd: repoRoot,
        detached: true,
        stdio: "ignore",
      })
      child.unref()
    } catch {}
  }

  return {
    action: "triggered",
    branch,
    baseSha,
    headSha,
    remote,
    patchPath,
    mainThreadId: threads.mainThreadId,
    auditThreadId: threads.auditThreadId,
    plan,
    prompt,
  }
}

export function getStatus({ repoRoot = ROOT, gitDir = resolveGitDir(repoRoot) } = {}) {
  const branch = gitOut(["rev-parse", "--abbrev-ref", "HEAD"], repoRoot)
  const headSha = gitOut(["rev-parse", "--short", "HEAD"], repoRoot)
  const config = readAuditConfig(gitDir)
  const state = readAuditState(gitDir)
  const hooks = {}
  for (const h of HOOK_NAMES) {
    const p = path.join(gitDir, "hooks", h)
    hooks[h] = fs.existsSync(p) && fs.readFileSync(p, "utf8").includes(HOOK_MARKER)
  }
  return {
    repoRoot,
    gitDir,
    branch,
    headSha,
    isRemote: isRemoteEnvironment(),
    config,
    state,
    hooks,
  }
}

function printHelp() {
  console.log(`Usage: bin/audit-indy-main <command> [options]

Commands:
  install-hooks  Install non-blocking git hooks (post-commit, post-merge, post-rewrite) & save config
  status         Print current config, state, branch, and installed hook status
  trigger        Evaluate delta on indy-main and asynchronously notify Main Thread to hand off to indy-audit
  mark-audited   Record a converged SHA as lastAuditedSha

Options:
  --repo=PATH           Target git repository (default: current manimator repo)
  --main-thread=ID      Main Thread ID for notifications
  --audit-thread=ID     Audit Thread (indy-audit) ID
  --remote-env=ID       Remote T3 environment ID
  --remote-project=ID   Remote T3 project ID
  --changed=REF         Override base ref for trigger
  --sha=SHA             Commit SHA for mark-audited (default: HEAD)
  --dry-run             Print plan and handoff prompt without mutating state or sending
  --json                Print machine-readable JSON
`)
}

function main() {
  const { cmd, flags } = parseArgs(process.argv.slice(2))
  if (cmd === "help" || cmd === "--help" || flags.help) {
    printHelp()
    return
  }

  const repoRoot = flags.repo ? path.resolve(flags.repo) : ROOT
  const gitDir = resolveGitDir(repoRoot)

  if (cmd === "install-hooks") {
    const res = installHooks({
      repoRoot,
      gitDir,
      configPatch: {
        mainThreadId: flags["main-thread"],
        auditThreadId: flags["audit-thread"],
        remoteEnvironmentId: flags["remote-env"],
        remoteProjectId: flags["remote-project"],
      },
    })
    console.log(JSON.stringify({ ok: true, ...res }, null, 2))
    return
  }

  if (cmd === "status") {
    const st = getStatus({ repoRoot, gitDir })
    if (flags.json) {
      console.log(JSON.stringify(st, null, 2))
    } else {
      console.log(`[audit-indy-main] branch=${st.branch} head=${st.headSha} remote=${st.isRemote}`)
      console.log(`  targetBranch: ${st.config.branch} -> auditBranch: ${st.config.auditBranch}`)
      console.log(`  mainThreadId:  ${st.config.mainThreadId || "(auto-discover)"}`)
      console.log(`  auditThreadId: ${st.config.auditThreadId || "(auto-discover)"}`)
      console.log(`  lastAudited:   ${st.state.lastAuditedSha || "(none)"}`)
      console.log(`  lastQueued:    ${st.state.lastQueuedSha || "(none)"}`)
      console.log(`  hooks:         ${HOOK_NAMES.map(h => `${h}=${st.hooks[h] ? "on" : "off"}`).join(" ")}`)
    }
    return
  }

  if (cmd === "mark-audited") {
    const rawSha = typeof flags.sha === "string" && flags.sha.trim() ? flags.sha.trim() : "HEAD"
    const sha = gitOut(["rev-parse", "--short", rawSha], repoRoot) || rawSha
    const state = writeAuditState(gitDir, { lastAuditedSha: sha })
    console.log(JSON.stringify({ ok: true, state }, null, 2))
    return
  }

  if (cmd === "trigger") {
    const res = runTrigger({
      repoRoot,
      gitDir,
      changed: typeof flags.changed === "string" ? flags.changed : null,
      dryRun: !!flags["dry-run"],
    })
    if (flags["dry-run"] || flags.json) {
      console.log(JSON.stringify(res, null, 2))
    } else {
      console.log(`[audit-indy-main] ${res.action}${res.reason ? `: ${res.reason}` : ""}`)
    }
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
