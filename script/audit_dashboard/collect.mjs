import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { ROOT, ALL_KB_DOMAINS, listChangedStats } from "../audit_scope.mjs"
import { buildAuditPlan } from "../audit_all.mjs"
import { getStatus, HOOK_NAMES, resolveGitDir } from "../audit_indy_main.mjs"
import {
  SHARED_BROWSER_SLOTS_DIR,
  defaultMaxSlots,
  isRemoteEnvironment,
  resolveChromiumPath,
  resolveFfmpeg,
  resolveFfprobe,
  resolvePlaywrightPath,
} from "../transition_audit/env.mjs"
import { summarizeResults } from "../transition_audit/analyze.mjs"
import {
  evaluateExitCriteria,
  listClipFiles,
  loadActivities,
  loadIssues,
  loadRun,
} from "../virtual_user_qa/store.mjs"

function safeReadJson(filePath, fallback = null) {
  try {
    if (!fs.existsSync(filePath)) return fallback
    return JSON.parse(fs.readFileSync(filePath, "utf8"))
  } catch {
    return fallback
  }
}

function safeReadText(filePath, fallback = "") {
  try {
    if (!fs.existsSync(filePath)) return fallback
    return fs.readFileSync(filePath, "utf8")
  } catch {
    return fallback
  }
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

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return err?.code === "EPERM"
  }
}

function inferSlotOwner(pid) {
  try {
    const raw = fs.readFileSync(`/proc/${pid}/cmdline`, "utf8")
    if (/transition_audit|transition-audit/i.test(raw)) return "transition-audit"
    if (/virtual_user_qa|virtual-user-qa|vuser-/i.test(raw)) return "virtual-user-qa"
  } catch {}
  return "other"
}

export function discoverMainRepo(repoRoot = ROOT) {
  const out = gitOut(["worktree", "list", "--porcelain"], repoRoot)
  if (!out) return repoRoot
  let currentPath = null
  for (const line of out.split(/\r?\n/)) {
    if (line.startsWith("worktree ")) {
      currentPath = line.slice("worktree ".length).trim()
    } else if (line.trim() === "branch refs/heads/indy-main" && currentPath) {
      return currentPath
    }
  }
  return repoRoot
}

function commitInfo(ref, cwd) {
  const raw = gitOut(["log", "-1", "--format=%h%x1f%s%x1f%cI", ref], cwd)
  if (!raw) return null
  const [sha, subject, date] = raw.split("\x1f")
  return { sha: sha || null, subject: subject || "", date: date || null }
}

function collectRecentCommits(repoRoot, limit = 12) {
  const raw = gitOut(["log", `-n`, String(limit), "--format=%h%x1f%s%x1f%cI", "HEAD"], repoRoot)
  if (!raw) return []
  return raw
    .split(/\r?\n/)
    .filter(Boolean)
    .map(line => {
      const [sha, subject, authorDate] = line.split("\x1f")
      return { sha: sha || "", subject: subject || "", authorDate: authorDate || null }
    })
}

function collectPipeline(repoRoot, mainRepoRoot) {
  const mainHead = commitInfo("indy-main", repoRoot) || commitInfo("HEAD", mainRepoRoot)
  const auditHead = commitInfo("HEAD", repoRoot)
  const lr = gitOut(["rev-list", "--left-right", "--count", "indy-main...HEAD"], repoRoot)
  let mainAhead = 0
  let auditAhead = 0
  if (lr) {
    const parts = lr.trim().split(/\s+/)
    mainAhead = Number(parts[0] || 0)
    auditAhead = Number(parts[1] || 0)
  }
  const aheadOfOriginMainRaw = gitOut(["rev-list", "--count", "origin/main..HEAD"], repoRoot)
  const aheadOfOriginMain = aheadOfOriginMainRaw != null ? Number(aheadOfOriginMainRaw) : null

  let hookStatus = null
  try {
    const gitDir = resolveGitDir(mainRepoRoot)
    hookStatus = getStatus({ repoRoot: mainRepoRoot, gitDir })
  } catch {
    hookStatus = {
      branch: null,
      headSha: mainHead?.sha || null,
      config: { branch: "indy-main", auditBranch: "indy-audit", mainThreadId: null, auditThreadId: null },
      state: { lastAuditedSha: null, lastQueuedSha: null, lastTriggeredAt: null },
      hooks: Object.fromEntries(HOOK_NAMES.map(h => [h, false])),
    }
  }

  const lastAuditedSha = hookStatus.state?.lastAuditedSha || null
  let unauditedCommits = 0
  if (lastAuditedSha && gitOut(["rev-parse", "--verify", lastAuditedSha], mainRepoRoot)) {
    const countRaw = gitOut(["rev-list", "--count", `${lastAuditedSha}..indy-main`], mainRepoRoot)
    if (countRaw != null) unauditedCommits = Number(countRaw)
  }

  let scopeMode = "baseline"
  let scopeBase = null
  if (unauditedCommits > 0 && lastAuditedSha) {
    scopeMode = "unaudited-delta"
    scopeBase = lastAuditedSha
  } else if (gitOut(["rev-parse", "--verify", "origin/main"], repoRoot)) {
    scopeMode = "baseline"
    scopeBase = "origin/main"
  }

  let planPreview = null
  if (scopeBase) {
    try {
      const targetCwd = scopeMode === "unaudited-delta" ? mainRepoRoot : repoRoot
      const stats = listChangedStats({ base: scopeBase, cwd: targetCwd })
      const baseSha = gitOut(["rev-parse", "--short", scopeBase], targetCwd) || scopeBase
      const headSha = gitOut(["rev-parse", "--short", "HEAD"], targetCwd) || "HEAD"
      const fullPlan = buildAuditPlan(stats, { baseRef: scopeBase, baseSha, headSha })
      planPreview = {
        scopeMode,
        baseRef: scopeBase,
        baseSha,
        headSha,
        changedFileCount: fullPlan.changedFiles.length,
        totalLines: fullPlan.totalLines,
        sinkOnly: fullPlan.sinkOnly,
        allSkipped: fullPlan.allSkipped,
        transition: {
          intensity: fullPlan.audits.transition.intensity,
          recommendedShards: fullPlan.audits.transition.recommendedShards,
        },
        virtualUser: {
          intensity: fullPlan.audits.virtualUser.intensity,
          recommendedAgents: fullPlan.audits.virtualUser.recommendedAgents,
          requireShip: fullPlan.audits.virtualUser.requireShip,
        },
        kb: {
          intensity: fullPlan.audits.kb.intensity,
          recommendedAgents: fullPlan.audits.kb.recommendedAgents,
        },
      }
    } catch {
      planPreview = null
    }
  }

  return {
    indyMain: mainHead,
    indyAudit: auditHead,
    mainAhead,
    auditAhead,
    aheadOfOriginMain,
    branch: hookStatus.branch,
    targetBranch: hookStatus.config?.branch || "indy-main",
    auditBranch: hookStatus.config?.auditBranch || "indy-audit",
    mainThreadId: hookStatus.config?.mainThreadId || null,
    auditThreadId: hookStatus.config?.auditThreadId || null,
    hooks: hookStatus.hooks || Object.fromEntries(HOOK_NAMES.map(h => [h, false])),
    lastAuditedSha,
    lastQueuedSha: hookStatus.state?.lastQueuedSha || null,
    lastTriggeredAt: hookStatus.state?.lastTriggeredAt || null,
    unauditedCommits,
    planPreview,
  }
}

function collectRuntime(slotsDir, nowMs) {
  const maxSlots = defaultMaxSlots()
  const slots = []
  let activeSlots = 0
  for (let i = 0; i < maxSlots; i++) {
    const dir = path.join(slotsDir, `slot-${i}`)
    const pidFile = path.join(dir, "pid")
    if (!fs.existsSync(dir)) {
      slots.push({ index: i, state: "idle", owner: null, pid: null, ageSec: null })
      continue
    }
    let pid = null
    let ageSec = null
    let alive = false
    try {
      const st = fs.statSync(dir)
      ageSec = Math.max(0, Math.round((nowMs - st.mtimeMs) / 1000))
      const rawPid = fs.readFileSync(pidFile, "utf8").trim()
      const parsed = Number(rawPid)
      if (Number.isInteger(parsed) && parsed > 0) {
        pid = parsed
        alive = isPidAlive(pid)
      }
    } catch {}
    if (alive) {
      activeSlots++
      slots.push({ index: i, state: "active", owner: inferSlotOwner(pid), pid, ageSec })
    } else {
      slots.push({ index: i, state: "stale", owner: null, pid, ageSec })
    }
  }

  let highWaiters = 0
  const waitersDir = path.join(slotsDir, "high-waiters")
  if (fs.existsSync(waitersDir)) {
    for (const name of fs.readdirSync(waitersDir)) {
      const m = /^(\d+)/.exec(name)
      const pid = m ? Number(m[1]) : 0
      if (pid && isPidAlive(pid)) highWaiters++
    }
  }

  const hasTool = fn => {
    try {
      return Boolean(fn())
    } catch {
      return false
    }
  }

  return {
    slotsDir,
    maxSlots,
    activeSlots,
    highWaiters,
    slots,
    host: {
      hostname: os.hostname(),
      cpus: os.cpus().length,
      loadAvg: os.loadavg().map(n => Number(n.toFixed(2))),
      totalMemBytes: os.totalmem(),
      freeMemBytes: os.freemem(),
      isRemote: isRemoteEnvironment(),
      tools: {
        playwright: hasTool(() => resolvePlaywrightPath()),
        chromium: hasTool(() => {
          const exe = resolveChromiumPath(null)
          return exe
        }),
        ffmpeg: hasTool(() => resolveFfmpeg()),
        ffprobe: hasTool(() => resolveFfprobe()),
      },
    },
  }
}

function parseLogOpenQuestions(logPath) {
  const md = safeReadText(logPath, "")
  if (!md) return []
  const items = []
  let inSection = false
  for (const raw of md.split(/\r?\n/)) {
    if (/^##\s+Open Questions\b/i.test(raw)) {
      inSection = true
      continue
    }
    if (inSection && /^##\s+/.test(raw)) break
    if (!inSection) continue
    const m = /^\s*\d+\.\s+(.*)$/.exec(raw)
    if (m && m[1].trim() && !/^none\.?$/i.test(m[1].trim())) {
      items.push(m[1].trim())
    }
  }
  return items
}

function parseKbQuestionsMd(filePath, runId) {
  const md = safeReadText(filePath, "")
  if (!md) return []
  const items = []
  let current = null
  for (const raw of md.split(/\r?\n/)) {
    const h2 = /^##\s+(.+)$/.exec(raw)
    if (h2) {
      if (current) items.push(current)
      current = { runId, title: h2[1].trim(), body: "" }
      continue
    }
    if (current && raw.trim()) {
      current.body = current.body ? `${current.body}\n${raw.trim()}` : raw.trim()
    }
  }
  if (current) items.push(current)
  if (!items.length) {
    for (const raw of md.split(/\r?\n/)) {
      const m = /^\s*(?:\d+\.|-|\*)\s+(.+)$/.exec(raw)
      if (m && m[1].trim() && !/^none\.?$/i.test(m[1].trim())) {
        items.push({ runId, title: m[1].trim().slice(0, 120), body: m[1].trim() })
      }
    }
  }
  return items
}

function collectTransitionAudit(repoRoot) {
  const dir = path.join(repoRoot, "tmp/transition-audit")
  const reportPath = path.join(dir, "report.json")
  const logPath = path.join(dir, "log.md")
  const galleryPath = path.join(dir, "log.html")
  const clipsDir = path.join(dir, "clips")
  const sheetsDir = path.join(dir, "sheets")

  const shards = []
  let newestShardMtime = 0
  let shardResults = []

  if (fs.existsSync(dir)) {
    const shardFiles = fs
      .readdirSync(dir)
      .filter(f => /^shard-\d+\.json$/.test(f))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    for (const f of shardFiles) {
      const full = path.join(dir, f)
      let mtimeMs = 0
      try { mtimeMs = fs.statSync(full).mtimeMs } catch {}
      if (mtimeMs > newestShardMtime) newestShardMtime = mtimeMs
      const data = safeReadJson(full)
      if (!data) continue
      const shardNum = Number(/^shard-(\d+)\.json$/.exec(f)[1])
      const s = data.summary || summarizeResults(data.results || [], data.failOn || "high")
      shards.push({
        shard: shardNum,
        file: f,
        total: s.total ?? (data.results?.length || 0),
        high: s.counts?.high ?? 0,
        med: s.counts?.med ?? 0,
        low: s.counts?.low ?? 0,
        consoleErrors: s.consoleErrors ?? 0,
        errors: s.errors ?? (data.results || []).filter(r => r.error).length,
        ok: Boolean(s.ok),
        updatedAt: data.generatedAt || (mtimeMs ? new Date(mtimeMs).toISOString() : null),
      })
      for (const r of data.results || []) shardResults.push(r)
    }
  }

  let reportMtime = 0
  const report = safeReadJson(reportPath)
  if (report) {
    try { reportMtime = fs.statSync(reportPath).mtimeMs } catch {}
  }

  let source = "none"
  let activeSummary = null
  let activeResults = []
  let generatedAt = null
  let gitSha = null
  let baseUrl = null
  let failOn = "high"

  if (report && reportMtime >= newestShardMtime) {
    source = "report"
    activeResults = Array.isArray(report.results) ? report.results : []
    activeSummary = report.summary || summarizeResults(activeResults, report.failOn || "high")
    generatedAt = report.generatedAt || (reportMtime ? new Date(reportMtime).toISOString() : null)
    gitSha = report.gitSha || null
    baseUrl = report.baseUrl || null
    failOn = report.failOn || "high"
  } else if (shardResults.length > 0) {
    source = "shards"
    activeResults = shardResults
    activeSummary = summarizeResults(shardResults, "high")
    generatedAt = newestShardMtime ? new Date(newestShardMtime).toISOString() : null
  }

  const flagged = activeResults
    .filter(r => {
      const hasHighOrMed = (r.findings || []).some(f => f.severity === "high" || f.severity === "med")
      return hasHighOrMed || (r.consoleErrors?.length || 0) > 0 || Boolean(r.error)
    })
    .map(r => ({
      id: r.id,
      title: r.title || "",
      group: r.group || "",
      vp: r.vp || "",
      findings: (r.findings || []).map(f => ({
        severity: f.severity,
        kind: f.kind,
        t: f.t,
        msg: f.msg,
      })),
      consoleErrors: r.consoleErrors || [],
      error: r.error || null,
    }))

  let beforeClips = 0
  let afterClips = 0
  let totalClipBytes = 0
  const clips = []
  if (fs.existsSync(clipsDir)) {
    for (const f of fs.readdirSync(clipsDir).sort()) {
      if (!f.endsWith(".mp4")) continue
      let sizeBytes = 0
      try { sizeBytes = fs.statSync(path.join(clipsDir, f)).size } catch {}
      totalClipBytes += sizeBytes
      if (f.endsWith("-before.mp4")) beforeClips++
      if (f.endsWith("-after.mp4")) afterClips++
      clips.push({ name: f, sizeBytes, url: `/transition-audit/clips/${encodeURIComponent(f)}` })
    }
  }

  let sheetCount = 0
  if (fs.existsSync(sheetsDir)) {
    for (const f of fs.readdirSync(sheetsDir)) {
      if (/\.(?:jpe?g|png|webp)$/i.test(f)) sheetCount++
    }
  }

  const openQuestions = parseLogOpenQuestions(logPath)
  const cleanCount = activeResults.filter(
    r => !r.error && !(r.consoleErrors?.length) && !(r.findings || []).some(f => f.severity === "high" || f.severity === "med")
  ).length

  return {
    source,
    present: source !== "none",
    generatedAt,
    gitSha,
    baseUrl,
    failOn,
    summary: activeSummary
      ? {
          total: activeSummary.total ?? activeResults.length,
          clean: cleanCount,
          flagged: flagged.length,
          high: activeSummary.counts?.high ?? 0,
          med: activeSummary.counts?.med ?? 0,
          low: activeSummary.counts?.low ?? 0,
          consoleErrors: activeSummary.consoleErrors ?? 0,
          errors: activeSummary.errors ?? activeResults.filter(r => r.error).length,
          ok: Boolean(activeSummary.ok),
        }
      : {
          total: 0,
          clean: 0,
          flagged: 0,
          high: 0,
          med: 0,
          low: 0,
          consoleErrors: 0,
          errors: 0,
          ok: true,
        },
    shards,
    flagged,
    clips: {
      before: beforeClips,
      after: afterClips,
      totalBytes: totalClipBytes,
      files: clips,
    },
    sheetCount,
    hasGallery: fs.existsSync(galleryPath),
    galleryUrl: fs.existsSync(galleryPath) ? "/transition-audit/log.html" : null,
    hasLogMd: fs.existsSync(logPath),
    logMdUrl: fs.existsSync(logPath) ? "/transition-audit/log.md" : null,
    openQuestions,
  }
}

function collectVirtualUserQa(repoRoot) {
  const root = path.join(repoRoot, "tmp/virtual-user-qa")
  if (!fs.existsSync(root)) return { runs: [], latestRun: null }

  const entries = []
  for (const ent of fs.readdirSync(root, { withFileTypes: true })) {
    if (!ent.isDirectory() || ent.name.startsWith(".") || ent.name.startsWith("tmp-frames-") || ent.name === "slots") {
      continue
    }
    const runDir = path.join(root, ent.name)
    const runFile = path.join(runDir, "run.json")
    if (!fs.existsSync(runFile)) continue
    let run = null
    try { run = loadRun(runDir) } catch { continue }
    let mtimeMs = 0
    try { mtimeMs = fs.statSync(runFile).mtimeMs } catch {}
    const activities = loadActivities(runDir)
    const issues = loadIssues(runDir)
    const clipSizes = listClipFiles(runDir)
    const exitStatus = evaluateExitCriteria({
      run,
      activities,
      issues,
      existingClips: new Set(clipSizes.keys()),
    })

    let beforeClips = 0
    let afterClips = 0
    let totalClipBytes = 0
    for (const [name, size] of clipSizes.entries()) {
      totalClipBytes += size
      if (name.endsWith("-before.mp4")) beforeClips++
      if (name.endsWith("-after.mp4")) afterClips++
    }

    const sortTs = Date.parse(run.createdAt || "") || mtimeMs
    entries.push({
      sortTs,
      runDir,
      runId: run.runId || ent.name,
      run,
      activities,
      issues,
      clipSizes,
      exitStatus,
      clipStats: { before: beforeClips, after: afterClips, totalBytes: totalClipBytes },
      hasReportHtml: fs.existsSync(path.join(runDir, "report.html")),
      hasLogMd: fs.existsSync(path.join(runDir, "log.md")),
      hasQuestionsMd: fs.existsSync(path.join(runDir, "questions.md")),
    })
  }

  entries.sort((a, b) => b.sortTs - a.sortTs)

  const runs = entries.map(e => ({
    runId: e.runId,
    createdAt: e.run.createdAt || null,
    gitSha: e.run.gitSha || null,
    intensity: e.run.intensity || "full",
    requireShip: e.run.requireShip !== false,
    focus: e.run.focus || "",
    exitStatus: e.exitStatus,
    clipStats: e.clipStats,
    issueCount: e.issues.length,
    reportUrl: e.hasReportHtml ? `/virtual-user-qa/${encodeURIComponent(e.runId)}/report.html` : null,
  }))

  let latestRun = null
  if (entries.length > 0) {
    const top = entries[0]
    const byUser = new Map(top.activities.map(a => [a?.persona?.id || a?.userId, a]))
    const encRun = encodeURIComponent(top.runId)
    const personas = (top.run.personas || []).map(p => {
      const a = byUser.get(p.id) || null
      return {
        id: p.id,
        viewport: p.viewport || "desktop",
        startPath: p.startPath || "/start",
        workflow: p.workflow || "",
        puzzle: p.puzzle || null,
        hasActivity: Boolean(a),
        sceneId: a?.sceneId ?? null,
        gateCheck: a?.gateCheck || null,
        ship: a?.ship || null,
        stepsCount: a?.steps?.length || 0,
        consoleErrorsCount: a?.consoleErrors?.length || 0,
        pageErrorsCount: a?.pageErrors?.length || 0,
        failedRequestsCount: a?.failedRequests?.length || 0,
        activityMdUrl:
          a && fs.existsSync(path.join(top.runDir, "users", p.id, "activity.md"))
            ? `/virtual-user-qa/${encRun}/users/${encodeURIComponent(p.id)}/activity.md`
            : null,
      }
    })
    const issues = top.issues.map(it => {
      const bFile = it.beforeClip ? path.basename(it.beforeClip) : ""
      const aFile = it.afterClip ? path.basename(it.afterClip) : ""
      return {
        id: it.id,
        title: it.title,
        severity: it.severity,
        category: it.category,
        status: it.status,
        reporters: it.reporters || [],
        viewport: it.viewport || "",
        surface: it.surface || "",
        symptom: it.symptom || "",
        rootCause: it.rootCause || "",
        commitSha: it.commitSha || "",
        question: it.question || "",
        options: it.options || [],
        beforeClip: bFile || null,
        afterClip: aFile || null,
        beforeClipUrl: bFile && top.clipSizes.has(bFile) ? `/virtual-user-qa/${encRun}/clips/${encodeURIComponent(bFile)}` : null,
        afterClipUrl: aFile && top.clipSizes.has(aFile) ? `/virtual-user-qa/${encRun}/clips/${encodeURIComponent(aFile)}` : null,
      }
    })

    latestRun = {
      runId: top.runId,
      baseUrl: top.run.baseUrl || null,
      createdAt: top.run.createdAt || null,
      gitSha: top.run.gitSha || null,
      intensity: top.run.intensity || "full",
      requireShip: top.run.requireShip !== false,
      focus: top.run.focus || "",
      focusHints: top.run.focusHints || [],
      exitStatus: top.exitStatus,
      clipStats: top.clipStats,
      hasReportHtml: top.hasReportHtml,
      reportUrl: top.hasReportHtml ? `/virtual-user-qa/${encRun}/report.html` : null,
      hasLogMd: top.hasLogMd,
      logMdUrl: top.hasLogMd ? `/virtual-user-qa/${encRun}/log.md` : null,
      hasQuestionsMd: top.hasQuestionsMd,
      questionsMdUrl: top.hasQuestionsMd ? `/virtual-user-qa/${encRun}/questions.md` : null,
      personas,
      issues,
    }
  }

  return { runs, latestRun }
}

function collectKbComments(repoRoot, mainRepoRoot) {
  const seen = new Set()
  const open = []
  const candidates = [
    path.join(repoRoot, "tmp/kb_comments.jsonl"),
    path.join(mainRepoRoot, "tmp/kb_comments.jsonl"),
  ]
  for (const file of [...new Set(candidates)]) {
    if (!fs.existsSync(file)) continue
    for (const line of safeReadText(file).split(/\r?\n/)) {
      if (!line.trim()) continue
      try {
        const entry = JSON.parse(line)
        if (entry?.status !== "open") continue
        const key = entry.id || `${entry.path}:${entry.body}`
        if (seen.has(key)) continue
        seen.add(key)
        open.push({
          id: entry.id || null,
          path: entry.path || "",
          heading: entry.heading || null,
          body: String(entry.body || ""),
          createdAt: entry.created_at || null,
        })
      } catch {}
    }
  }
  return open
}

function collectAdrSummary(repoRoot) {
  const dir = path.join(repoRoot, "docs/decisions")
  const counts = { total: 0, accepted: 0, evolving: 0, superseded: 0, other: 0 }
  if (!fs.existsSync(dir)) return counts
  for (const f of fs.readdirSync(dir)) {
    if (!/^\d{4}-.*\.md$/.test(f)) continue
    counts.total++
    const txt = safeReadText(path.join(dir, f))
    const m = /^\s*-\s*\*\*Status:\*\*\s*(.+)$/im.exec(txt)
    const status = (m ? m[1] : "").toLowerCase()
    if (/^superseded\b/.test(status)) counts.superseded++
    else if (/^evolving\b/.test(status)) counts.evolving++
    else if (/^accepted\b/.test(status)) counts.accepted++
    else counts.other++
  }
  return counts
}

function collectScreenshotsSummary(repoRoot) {
  const manifestPath = path.join(repoRoot, "docs/ui/screenshots.manifest.json")
  const data = safeReadJson(manifestPath)
  if (!data) return { present: false, capturedCount: 0, totalCount: 0 }
  const shots = Array.isArray(data.shots) ? data.shots : []
  const totalCount = data.total_count != null ? Number(data.total_count) : shots.length
  const capturedCount =
    data.captured_count != null
      ? Number(data.captured_count)
      : shots.filter(s => Boolean(s?.captured)).length
  return { present: true, capturedCount, totalCount }
}

function collectKbAudit(repoRoot, mainRepoRoot) {
  const kbDir = path.join(repoRoot, "tmp/kb-audit")
  const report = safeReadJson(path.join(kbDir, "report.json"))
  const domainsMap = new Map(
    ALL_KB_DOMAINS.map(d => [d, { domain: d, status: "pending", fixCode: 0, updateKb: 0, questions: 0, findings: [] }])
  )
  const semanticRuns = []
  const semanticQuestions = []

  if (fs.existsSync(kbDir)) {
    const subdirs = fs
      .readdirSync(kbDir, { withFileTypes: true })
      .filter(e => e.isDirectory() && !e.name.startsWith("."))
      .map(e => e.name)
      .sort()

    for (const name of subdirs) {
      const runPath = path.join(kbDir, name)
      const findingsFile = path.join(runPath, "findings.json")
      const questionsFile = path.join(runPath, "questions.md")
      const findingsData = safeReadJson(findingsFile)
      const hasFindings = findingsData != null
      const hasQuestions = fs.existsSync(questionsFile)
      if (!hasFindings && !hasQuestions) continue

      let entryCount = 0
      if (hasFindings) {
        const list = Array.isArray(findingsData)
          ? findingsData
          : Array.isArray(findingsData?.findings)
            ? findingsData.findings
            : Array.isArray(findingsData?.domains)
              ? findingsData.domains.flatMap(d => (d.findings || []).map(f => ({ ...f, domain: f.domain || d.domain })))
              : []
        entryCount = list.length
        for (const item of list) {
          const domKey = item?.domain || null
          if (domKey && !domainsMap.has(domKey)) {
            domainsMap.set(domKey, { domain: domKey, status: "checked", fixCode: 0, updateKb: 0, questions: 0, findings: [] })
          }
          if (domKey) {
            const slot = domainsMap.get(domKey)
            slot.status = "checked"
            const kind = String(item.type || item.category || item.action || "").toLowerCase()
            if (/fix/.test(kind)) slot.fixCode++
            else if (/question/.test(kind)) slot.questions++
            else slot.updateKb++
            slot.findings.push(item)
          }
        }
        if (Array.isArray(findingsData?.domains)) {
          for (const d of findingsData.domains) {
            if (!d?.domain) continue
            const slot = domainsMap.get(d.domain) || {
              domain: d.domain,
              status: "checked",
              fixCode: 0,
              updateKb: 0,
              questions: 0,
              findings: [],
            }
            slot.status = d.status || "checked"
            domainsMap.set(d.domain, slot)
          }
        }
      }

      if (fs.existsSync(runPath)) {
        for (const f of fs.readdirSync(runPath).filter(n => /^domain-.*\.json$/.test(n)).sort()) {
          const dData = safeReadJson(path.join(runPath, f))
          const domName = dData?.domain || f.replace(/^domain-/, "").replace(/\.json$/, "")
          const slot = domainsMap.get(domName) || {
            domain: domName,
            status: "checked",
            fixCode: 0,
            updateKb: 0,
            questions: 0,
            findings: [],
          }
          slot.status = dData?.status || "checked"
          const items = Array.isArray(dData?.findings) ? dData.findings : []
          for (const it of items) {
            const kind = String(it.type || it.category || it.action || "").toLowerCase()
            if (/fix/.test(kind)) slot.fixCode++
            else if (/question/.test(kind)) slot.questions++
            else slot.updateKb++
            slot.findings.push(it)
          }
          domainsMap.set(domName, slot)
        }
      }

      if (hasQuestions) {
        semanticQuestions.push(...parseKbQuestionsMd(questionsFile, name))
      }

      semanticRuns.push({
        runId: name,
        hasFindings,
        findingsCount: entryCount,
        findingsUrl: hasFindings ? `/kb-audit/${encodeURIComponent(name)}/findings.json` : null,
        hasQuestions,
        questionsUrl: hasQuestions ? `/kb-audit/${encodeURIComponent(name)}/questions.md` : null,
      })
    }
  }

  const openComments = collectKbComments(repoRoot, mainRepoRoot)
  const adrs = collectAdrSummary(repoRoot)
  const screenshots = collectScreenshotsSummary(repoRoot)

  const summary = report?.summary || {
    total: 0,
    counts: { high: 0, med: 0, low: 0 },
    directions: { "kb->code": 0, "code->kb": 0 },
    failOn: "none",
    failingCount: 0,
    ok: true,
  }

  return {
    present: Boolean(report),
    generatedAt: report?.generatedAt || null,
    gitSha: report?.gitSha || null,
    reportUrl: report ? "/kb-audit/report.json" : null,
    summary,
    findings: Array.isArray(report?.findings) ? report.findings : [],
    domains: [...domainsMap.values()],
    semanticRuns,
    semanticQuestions,
    openComments,
    adrs,
    screenshots,
  }
}

function buildUnifiedOpenQuestions({ transitionAudit, virtualUserQa, kbAudit }) {
  const list = []
  const latest = virtualUserQa.latestRun
  if (latest) {
    for (const it of latest.issues) {
      if (it.status !== "question") continue
      list.push({
        source: "virtual-user-qa",
        id: `${latest.runId}:${it.id}`,
        badge: it.id,
        severity: it.severity || "med",
        title: it.title,
        question: it.question,
        options: it.options || [],
        clipUrl: it.beforeClipUrl || null,
        linkUrl: latest.reportUrl ? `${latest.reportUrl}#${encodeURIComponent(it.id)}` : null,
      })
    }
  }
  transitionAudit.openQuestions.forEach((text, i) => {
    list.push({
      source: "transition-audit",
      id: `TA-Q${i + 1}`,
      badge: `TA-Q${i + 1}`,
      severity: "med",
      title: text.slice(0, 120),
      question: text,
      options: [],
      clipUrl: null,
      linkUrl: transitionAudit.galleryUrl ? `${transitionAudit.galleryUrl}#open-questions` : null,
    })
  })
  kbAudit.semanticQuestions.forEach((q, i) => {
    list.push({
      source: "kb-audit",
      id: `KB-${q.runId}-${i + 1}`,
      badge: "KB-Q",
      severity: "med",
      title: q.title,
      question: q.body,
      options: [],
      clipUrl: null,
      linkUrl: `/kb-audit/${encodeURIComponent(q.runId)}/questions.md`,
    })
  })
  kbAudit.openComments.forEach((c, i) => {
    list.push({
      source: "kb-comment",
      id: c.id || `KBC-${i + 1}`,
      badge: "KB note",
      severity: "low",
      title: c.path || "KB comment",
      question: c.body,
      options: [],
      clipUrl: null,
      linkUrl: null,
    })
  })
  return list
}

export function collectAuditOverview({
  repoRoot = ROOT,
  mainRepoRoot = null,
  slotsDir = SHARED_BROWSER_SLOTS_DIR,
  now = new Date(),
} = {}) {
  const resolvedRepo = path.resolve(repoRoot)
  const resolvedMain = path.resolve(mainRepoRoot || discoverMainRepo(resolvedRepo))
  const resolvedSlots = path.resolve(slotsDir || SHARED_BROWSER_SLOTS_DIR)
  const nowMs = now instanceof Date ? now.getTime() : Number(now) || Date.now()

  const pipeline = collectPipeline(resolvedRepo, resolvedMain)
  const runtime = collectRuntime(resolvedSlots, nowMs)
  const transitionAudit = collectTransitionAudit(resolvedRepo)
  const virtualUserQa = collectVirtualUserQa(resolvedRepo)
  const kbAudit = collectKbAudit(resolvedRepo, resolvedMain)
  const openQuestions = buildUnifiedOpenQuestions({ transitionAudit, virtualUserQa, kbAudit })
  const recentCommits = collectRecentCommits(resolvedRepo, 12)

  return {
    generatedAt: new Date(nowMs).toISOString(),
    pipeline,
    runtime,
    transitionAudit,
    virtualUserQa,
    kbAudit,
    openQuestions,
    recentCommits,
  }
}
