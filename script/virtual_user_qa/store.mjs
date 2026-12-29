import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const ROOT = path.resolve(HERE, "../..")
export const QA_ROOT = path.resolve(process.env.VIRTUAL_USER_QA_DIR || path.join(ROOT, "tmp/virtual-user-qa"))

export const STATUSES = ["open", "fixed", "question"]
export const SEVERITIES = ["high", "med", "low"]
export const CATEGORIES = ["functional", "error", "ux", "layout", "transition", "copy"]

export function resolveRunDir(runId, qaRoot = QA_ROOT) {
  if (!runId || !/^[a-zA-Z0-9._-]+$/.test(runId)) {
    throw new Error(`Invalid --run-id="${String(runId)}" (use letters, digits, ., _, -)`)
  }
  return path.join(qaRoot, runId)
}

export function allocateIssueId(issues = []) {
  let max = 0
  for (const it of issues) {
    const m = /^VU-(\d+)$/i.exec(String(it?.id || ""))
    if (m) max = Math.max(max, Number(m[1]))
  }
  return `VU-${String(max + 1).padStart(2, "0")}`
}

function uniqStrings(values) {
  const seen = new Set()
  const out = []
  for (const v of values) {
    const s = String(v || "").trim()
    if (!s || seen.has(s)) continue
    seen.add(s)
    out.push(s)
  }
  return out
}

export function normalizeIssue(input, existingIssues = [], { now = new Date().toISOString() } = {}) {
  if (!input || typeof input !== "object") {
    throw new Error("Issue payload must be an object")
  }
  const id = String(input.id || allocateIssueId(existingIssues)).trim().toUpperCase()
  if (!/^VU-\d+$/.test(id)) {
    throw new Error(`Invalid issue ID "${id}" (expected VU-01, VU-02, ...)`)
  }
  const severity = String(input.severity || "med").toLowerCase()
  if (!SEVERITIES.includes(severity)) {
    throw new Error(`Invalid severity "${severity}" (expected: ${SEVERITIES.join(", ")})`)
  }
  const category = String(input.category || "functional").toLowerCase()
  if (!CATEGORIES.includes(category)) {
    throw new Error(`Invalid category "${category}" (expected: ${CATEGORIES.join(", ")})`)
  }
  const status = String(input.status || "open").toLowerCase()
  if (!STATUSES.includes(status)) {
    throw new Error(`Invalid status "${status}" (expected: ${STATUSES.join(", ")})`)
  }
  const title = String(input.title || "").trim()
  if (!title) throw new Error(`Issue ${id} requires a non-empty title`)

  const reporters = uniqStrings(
    Array.isArray(input.reporters) ? input.reporters : input.reporter ? [input.reporter] : []
  )
  const options = uniqStrings(
    Array.isArray(input.options)
      ? input.options
      : typeof input.options === "string" && input.options.trim()
        ? input.options.split("||")
        : []
  )
  const question = String(input.question || "").trim()
  if (status === "question" && !question) {
    throw new Error(`Issue ${id} has status "question" and must include a non-empty question`)
  }

  return {
    id,
    title,
    severity,
    category,
    status,
    reporters,
    viewport: String(input.viewport || "").trim(),
    surface: String(input.surface || "").trim(),
    symptom: String(input.symptom || "").trim(),
    repro: String(input.repro || "").trim(),
    expected: String(input.expected || "").trim(),
    rootCause: String(input.rootCause || "").trim(),
    commitSha: String(input.commitSha || "").trim(),
    beforeClip: String(input.beforeClip || "").trim(),
    afterClip: String(input.afterClip || "").trim(),
    question,
    options,
    createdAt: input.createdAt || now,
    updatedAt: now,
  }
}

export function mergeIssue(issues = [], patch = {}, { now = new Date().toISOString() } = {}) {
  const list = [...issues]
  const id = patch.id ? String(patch.id).trim().toUpperCase() : null
  const idx = id ? list.findIndex(it => it.id === id) : -1

  if (idx === -1) {
    const created = normalizeIssue(patch, list, { now })
    list.push(created)
    list.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }))
    return { issues: list, issue: created, created: true }
  }

  const prev = list[idx]
  const nextReporters = uniqStrings([
    ...(prev.reporters || []),
    ...(Array.isArray(patch.reporters) ? patch.reporters : patch.reporter ? [patch.reporter] : []),
  ])
  const mergedInput = {
    ...prev,
    ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined && v !== null && v !== "")),
    id: prev.id,
    reporters: nextReporters,
    options: patch.options !== undefined && patch.options !== "" ? patch.options : prev.options,
    createdAt: prev.createdAt || now,
  }
  const updated = normalizeIssue(mergedInput, list, { now })
  list[idx] = updated
  return { issues: list, issue: updated, created: false }
}

/**
 * Evaluates the strict stop/completion criteria for a virtual-user QA run.
 */
export function evaluateExitCriteria({ run, activities = [], issues = [], existingClips = null } = {}) {
  const personas = run?.personas || []
  const byUser = new Map(activities.map(a => [a?.persona?.id || a?.userId, a]))
  const reasons = []
  const unshippedUsers = []
  const missingEvidence = []

  const hasClip = name => {
    if (!name) return false
    if (!existingClips) return true
    return existingClips.has(path.basename(name))
  }

  const requireShip = run?.requireShip !== false
  let shippedCount = 0
  for (const p of personas) {
    const act = byUser.get(p.id)
    const userOk = requireShip
      ? !!act?.ship?.shipped &&
        act?.ship?.status === "in_review" &&
        !!act?.ship?.videoAttached &&
        !!act?.ship?.immutableVerified &&
        !!act?.gateCheck?.uiBlocked
      : !!act && Array.isArray(act.steps) && act.steps.length > 0 && (act.pageErrors?.length || 0) === 0
    if (userOk) {
      shippedCount++
    } else {
      const missing = []
      if (!act) missing.push("no activity log")
      else if (requireShip) {
        if (!act.gateCheck?.uiBlocked) missing.push("3h UI gate unverified")
        if (!act.ship?.shipped) missing.push("not shipped")
        if (act.ship?.status !== "in_review") missing.push(`status=${act.ship?.status || "none"}`)
        if (!act.ship?.videoAttached) missing.push("MP4 missing")
        if (!act.ship?.immutableVerified) missing.push("immutability unverified")
      } else {
        if (!act.steps?.length) missing.push("no recorded workflow steps")
        if ((act.pageErrors?.length || 0) > 0) missing.push(`${act.pageErrors.length} page error(s)`)
      }
      unshippedUsers.push({ id: p.id, missing })
    }
  }

  if (personas.length === 0) {
    reasons.push("No personas defined in run.json")
  } else if (shippedCount < personas.length) {
    reasons.push(
      requireShip
        ? `Only ${shippedCount}/${personas.length} virtual users shipped with full gate + immutability verification`
        : `Only ${shippedCount}/${personas.length} virtual users completed clean smoke verification`
    )
  }

  const openIssues = issues.filter(i => i.status === "open")
  const fixedIssues = issues.filter(i => i.status === "fixed")
  const questionIssues = issues.filter(i => i.status === "question")

  if (openIssues.length > 0) {
    reasons.push(`${openIssues.length} issue(s) remain open: ${openIssues.map(i => i.id).join(", ")}`)
  }

  for (const it of fixedIssues) {
    const gaps = []
    if (!it.commitSha) gaps.push("commitSha")
    if (!hasClip(it.beforeClip)) gaps.push("beforeClip")
    if (!hasClip(it.afterClip)) gaps.push("afterClip")
    if (gaps.length) {
      missingEvidence.push({ id: it.id, status: "fixed", gaps })
      reasons.push(`Fixed issue ${it.id} missing evidence: ${gaps.join(", ")}`)
    }
  }

  for (const it of questionIssues) {
    const gaps = []
    if (!it.question) gaps.push("question")
    if (!hasClip(it.beforeClip)) gaps.push("beforeClip")
    if (gaps.length) {
      missingEvidence.push({ id: it.id, status: "question", gaps })
      reasons.push(`Question issue ${it.id} missing evidence: ${gaps.join(", ")}`)
    }
  }

  return {
    complete: reasons.length === 0,
    shippedCount,
    totalUsers: personas.length,
    unshippedUsers,
    openIssues: openIssues.length,
    fixedIssues: fixedIssues.length,
    questionIssues: questionIssues.length,
    missingEvidence,
    reasons,
  }
}

const mdCell = v => String(v ?? "").replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim()

export function renderActivityMarkdown(activity) {
  const p = activity?.persona || {}
  const puzzle = p.puzzle || {}
  const ship = activity?.ship || {}
  const gate = activity?.gateCheck || {}
  const lines = [
    `# Activity Log — ${p.id || activity?.userId || "unknown"}`,
    "",
    `- **Viewport:** \`${p.viewport || "desktop"}\``,
    `- **Start path:** \`${p.startPath || "/start"}\``,
    `- **Workflow:** \`${p.workflow || ""}\``,
    `- **Puzzle:** \`${puzzle.slug || ""}\` (${puzzle.area || ""}) — ${puzzle.question || ""}`,
    `- **Scene ID:** \`${activity?.sceneId ?? "—"}\``,
    `- **3h Gate:** UI blocked=${!!gate.uiBlocked} (${gate.uiLabel || "—"}), API 422=${gate.apiStatus ?? "—"}`,
    `- **Shipped:** ${!!ship.shipped} (\`${ship.status || "making"}\`), MP4=${ship.videoBytes ? `${Math.round(ship.videoBytes / 1024)} KB` : "—"}, duration=${ship.durationSec ?? "—"}s, immutable=${!!ship.immutableVerified}`,
    `- **Console/Page Errors:** ${(activity?.consoleErrors || []).length} / ${(activity?.pageErrors || []).length}`,
    `- **Failed Network Requests (>=400):** ${(activity?.failedRequests || []).length}`,
    "",
    "## Timeline",
    "",
    "| Time | Phase | Action | Status | Duration | Notes |",
    "| --- | --- | --- | --- | --- | --- |",
  ]
  for (const ev of activity?.steps || []) {
    lines.push(
      `| ${mdCell(ev.at || "")} | ${mdCell(ev.phase || "")} | ${mdCell(ev.action || "")} | ${ev.ok === false ? "FAIL" : "OK"} | ${ev.durationMs != null ? `${ev.durationMs}ms` : "—"} | ${mdCell(ev.notes || "")} |`
    )
  }
  if (activity?.consoleErrors?.length || activity?.pageErrors?.length) {
    lines.push("", "## Errors", "")
    for (const e of [...(activity.pageErrors || []), ...(activity.consoleErrors || [])]) {
      lines.push(`- ${mdCell(e)}`)
    }
  }
  return lines.join("\n") + "\n"
}

export function renderQuestionsMarkdown({ run, issues = [] }) {
  const qs = issues.filter(i => i.status === "question")
  const lines = [
    `# Open Questions — Virtual-User QA (${run?.runId || "run"})`,
    "",
    qs.length
      ? `${qs.length} issue(s) paused pending product/design input. None were guessed or changed.`
      : "No uncertain questions were logged in this run.",
    "",
  ]
  for (const q of qs) {
    lines.push(`## ${q.id}: ${q.title}`)
    lines.push("")
    lines.push(`- **Severity:** ${q.severity.toUpperCase()} · **Category:** ${q.category} · **Reporters:** ${(q.reporters || []).join(", ") || "—"}`)
    if (q.surface) lines.push(`- **Surface:** ${q.surface}`)
    if (q.beforeClip) lines.push(`- **Before clip:** [\`${q.beforeClip}\`](clips/${path.basename(q.beforeClip)})`)
    if (q.symptom) lines.push(`- **Observation:** ${q.symptom}`)
    if (q.repro) lines.push(`- **Reproduction:** ${q.repro}`)
    lines.push(`- **Question:** ${q.question}`)
    if (q.options?.length) {
      lines.push("- **Options:**")
      for (const opt of q.options) lines.push(`  - ${opt}`)
    }
    lines.push("")
  }
  return lines.join("\n")
}

export function renderLogMarkdown({ run, activities = [], issues = [], exitStatus = null, headSha = "" }) {
  const byUser = new Map(activities.map(a => [a?.persona?.id || a?.userId, a]))
  const lines = [
    `# Virtual-User QA Log — ${run?.runId || "run"}`,
    "",
    `- **Base URL:** \`${run?.baseUrl || ""}\``,
    `- **Started:** ${run?.createdAt || ""}`,
    `- **HEAD SHA:** \`${headSha || run?.gitSha || "unknown"}\``,
    `- **Exit Criteria:** ${exitStatus?.complete ? "PASS" : "INCOMPLETE"} (${exitStatus?.shippedCount ?? 0}/${exitStatus?.totalUsers ?? 0} shipped, ${exitStatus?.openIssues ?? 0} open, ${exitStatus?.fixedIssues ?? 0} fixed, ${exitStatus?.questionIssues ?? 0} questions)`,
    `- **Gallery:** [report.html](report.html) · **Questions:** [questions.md](questions.md)`,
    "",
    "## Virtual Users",
    "",
    "| User | Viewport | Puzzle | Area | Gate | Shipped | MP4 | Errors | Log |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  ]
  for (const p of run?.personas || []) {
    const a = byUser.get(p.id)
    const gate = a?.gateCheck?.uiBlocked ? "PASS" : "PENDING"
    const ship = a?.ship?.shipped ? `\`${a.ship.status}\`` : "pending"
    const mp4 = a?.ship?.videoBytes ? `${Math.round(a.ship.videoBytes / 1024)} KB` : "—"
    const errs = a ? (a.consoleErrors?.length || 0) + (a.pageErrors?.length || 0) : "—"
    lines.push(
      `| \`${p.id}\` | \`${p.viewport}\` | \`${p.puzzle?.slug || ""}\` | ${mdCell(p.puzzle?.area || "")} | ${gate} | ${ship} | ${mp4} | ${errs} | [activity.md](users/${p.id}/activity.md) |`
    )
  }

  lines.push(
    "",
    "## Issues",
    "",
    "| ID | Severity | Category | Status | Title | Reporters | Commit | Before | After |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |"
  )
  for (const it of issues) {
    const before = it.beforeClip ? `[\`${path.basename(it.beforeClip)}\`](clips/${path.basename(it.beforeClip)})` : "—"
    const after = it.afterClip ? `[\`${path.basename(it.afterClip)}\`](clips/${path.basename(it.afterClip)})` : "—"
    const sha = it.commitSha ? `\`${it.commitSha}\`` : "—"
    lines.push(
      `| **${it.id}** | ${it.severity.toUpperCase()} | ${it.category} | ${it.status} | ${mdCell(it.title)} | ${mdCell((it.reporters || []).join(", "))} | ${sha} | ${before} | ${after} |`
    )
  }
  if (!issues.length) lines.push("| — | — | — | — | No issues logged yet | — | — | — | — |")

  const qs = issues.filter(i => i.status === "question")
  lines.push("", "## Open Questions", "")
  if (!qs.length) {
    lines.push("None.")
  } else {
    qs.forEach((q, idx) => {
      lines.push(`${idx + 1}. **${q.id}** (${q.title}): ${q.question}${q.options?.length ? ` Options: ${q.options.join(" / ")}` : ""}`)
    })
  }
  return lines.join("\n") + "\n"
}

export function ensureRunDirs(runDir) {
  fs.mkdirSync(runDir, { recursive: true })
  fs.mkdirSync(path.join(runDir, "clips"), { recursive: true })
  fs.mkdirSync(path.join(runDir, "issues"), { recursive: true })
  fs.mkdirSync(path.join(runDir, "users"), { recursive: true })
  fs.mkdirSync(path.join(QA_ROOT, "slots"), { recursive: true })
}

export function atomicWriteFile(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const tmp = `${filePath}.tmp.${process.pid}.${Date.now()}`
  fs.writeFileSync(tmp, content)
  fs.renameSync(tmp, filePath)
}

export function atomicWriteJson(filePath, data) {
  atomicWriteFile(filePath, JSON.stringify(data, null, 2) + "\n")
}

export function withRunLockSync(runDir, fn, { timeoutMs = 15000, staleMs = 30000 } = {}) {
  fs.mkdirSync(runDir, { recursive: true })
  const lockDir = path.join(runDir, ".lock")
  const pidFile = path.join(lockDir, "pid")
  const deadline = Date.now() + timeoutMs
  let held = false

  while (!held) {
    try {
      fs.mkdirSync(lockDir)
      fs.writeFileSync(pidFile, String(process.pid))
      held = true
    } catch (err) {
      if (err.code !== "EEXIST") throw err
      try {
        const st = fs.statSync(lockDir)
        const pid = Number(fs.readFileSync(pidFile, "utf8").trim())
        let alive = false
        if (pid > 0) {
          try { process.kill(pid, 0); alive = true } catch {}
        }
        if (!alive || Date.now() - st.mtimeMs > staleMs) {
          fs.rmSync(lockDir, { recursive: true, force: true })
          continue
        }
      } catch {}
      if (Date.now() >= deadline) {
        throw new Error(`Timed out acquiring run lock at ${lockDir}`)
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50)
    }
  }

  try {
    return fn()
  } finally {
    try { fs.rmSync(lockDir, { recursive: true, force: true }) } catch {}
  }
}

export function initRun({
  runId,
  baseUrl,
  personas,
  gitSha,
  intensity = "full",
  focus = "",
  focusHints = [],
  changedFiles = [],
  requireShip = true,
  qaRoot = QA_ROOT,
}) {
  const runDir = resolveRunDir(runId, qaRoot)
  ensureRunDirs(runDir)
  for (const p of personas) {
    fs.mkdirSync(path.join(runDir, "users", p.id), { recursive: true })
  }
  const run = {
    runId,
    baseUrl,
    gitSha,
    intensity,
    focus,
    focusHints,
    changedFiles,
    requireShip,
    createdAt: new Date().toISOString(),
    personas,
  }
  atomicWriteJson(path.join(runDir, "run.json"), run)
  const issuesPath = path.join(runDir, "issues/issues.json")
  if (!fs.existsSync(issuesPath)) atomicWriteJson(issuesPath, [])
  return { runDir, run }
}

export function loadRun(runDir) {
  const p = path.join(runDir, "run.json")
  if (!fs.existsSync(p)) throw new Error(`Run not initialized at ${p}`)
  return JSON.parse(fs.readFileSync(p, "utf8"))
}

export function loadIssues(runDir) {
  const p = path.join(runDir, "issues/issues.json")
  if (!fs.existsSync(p)) return []
  return JSON.parse(fs.readFileSync(p, "utf8"))
}

export function upsertIssue(runDir, patch) {
  return withRunLockSync(runDir, () => {
    const existing = loadIssues(runDir)
    const result = mergeIssue(existing, patch)
    atomicWriteJson(path.join(runDir, "issues/issues.json"), result.issues)
    return result
  })
}

export function saveActivity(runDir, activity) {
  const id = activity?.persona?.id || activity?.userId
  if (!id || !/^vuser-\d+$/.test(id)) {
    throw new Error(`Invalid activity user id "${String(id)}"`)
  }
  const userDir = path.join(runDir, "users", id)
  fs.mkdirSync(userDir, { recursive: true })
  atomicWriteJson(path.join(userDir, "activity.json"), activity)
  atomicWriteFile(path.join(userDir, "activity.md"), renderActivityMarkdown(activity))
  return userDir
}

export function loadActivities(runDir) {
  const usersDir = path.join(runDir, "users")
  if (!fs.existsSync(usersDir)) return []
  const out = []
  for (const name of fs.readdirSync(usersDir).sort()) {
    const p = path.join(usersDir, name, "activity.json")
    if (!fs.existsSync(p)) continue
    try {
      out.push(JSON.parse(fs.readFileSync(p, "utf8")))
    } catch {}
  }
  return out
}

export function listClipFiles(runDir) {
  const clipsDir = path.join(runDir, "clips")
  const sizes = new Map()
  if (!fs.existsSync(clipsDir)) return sizes
  for (const f of fs.readdirSync(clipsDir)) {
    if (!f.endsWith(".mp4")) continue
    try {
      sizes.set(f, fs.statSync(path.join(clipsDir, f)).size)
    } catch {}
  }
  return sizes
}
