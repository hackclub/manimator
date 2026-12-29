import fs from "node:fs"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const ROOT = path.resolve(HERE, "..")

export const INTENSITIES = ["skip", "smoke", "targeted", "full"]
export const MAX_PARALLEL_AGENTS = 6
export const ALL_TRANSITION_GROUPS = [
  "chooser-drawer",
  "over-row",
  "under-clip",
  "play-group",
  "args-edits",
  "scroll-drag-shell",
]
export const ALL_PERSONA_IDS = [
  "vuser-1",
  "vuser-2",
  "vuser-3",
  "vuser-4",
  "vuser-5",
  "vuser-6",
]
export const ALL_KB_DOMAINS = [
  "homepage-onboarding",
  "editor-shell-timeline",
  "style-docs-sound-ship",
  "components-principles",
  "platform-growth-backend",
  "engine-tooling-meta",
]

// Transition integrity rules (shared with script/transition_audit/changed.mjs).
export const TRANSITION_RULES = [
  { re: /^app\/javascript\/editor\/(picking|axis_reveal|segswitch)\.js$/, groups: ["chooser-drawer"], hint: "Verify chooser/drawer AxisReveal, segswitch sliding, and rail clamping" },
  { re: /^app\/javascript\/editor\/inspector_band\.js$/, groups: ["over-row", "under-clip", "play-group"], hint: "Verify over-row/under-clip inspector placement, scroll tracking, and playhead layering" },
  { re: /^app\/javascript\/editor\/(args|args_parse|animate_chain|animate_chain_inspector)\.js$/, groups: ["args-edits", "under-clip"], hint: "Verify inline arg edits, chained .animate inspector steps, and re-bake scroll preservation" },
  { re: /^app\/javascript\/editor\/(pan|playback|reduced_motion)\.js$/, groups: ["scroll-drag-shell"], hint: "Verify timeline pan/zoom sync, playback head easing, and reduced-motion instant paths" },
  { re: /^app\/javascript\/controllers\/bottombar_controller\.js$/, groups: ["scroll-drag-shell"], viewports: ["mobile"], hint: "Verify mobile bottombar relocation, dial reveal, and narrow viewport fit" },
  { re: /^app\/javascript\/editor\/(timeline_ops|clip_kind|code_ast|code_editor|sounds|style_apply)\.js$/, groups: ["under-clip", "play-group", "args-edits"], hint: "Verify optimistic play splicing, semantic clip colors, and CodeMirror undo/selection parity" },
  { re: /^app\/javascript\/controllers\/editor_controller\.js$/, groups: "all", broad: true, hint: "Audit editor controller interactions, inspector lifecycle, and ship/export transitions" },
  { re: /^app\/assets\/stylesheets\/app\.css$/, groups: "all", broad: true, viewports: ["desktop", "mobile"], hint: "Audit desktop and mobile CSS transitions, stacking order, clipping, and overflow" },
  { re: /^app\/views\/editors?\//, groups: "all", broad: true, viewports: ["desktop", "mobile"], hint: "Audit editor ERB layout, targets, and responsive chrome" },
  { re: /^db\/scenes\/feature_demo\.py$/, groups: "all", broad: true, hint: "Audit all FeatureDemo scenarios after demo scene changes" },
  { re: /^script\/transition_audit\//, groups: "all", broad: true, forceFull: true, hint: "Run full 6-shard transition audit after harness/detector changes" },
]

// Virtual-user E2E rules: map changed paths to affected user journeys & risk flags.
export const VIRTUAL_USER_RULES = [
  {
    re: /^(app\/assets\/stylesheets\/landing\.css|app\/views\/pages\/|app\/javascript\/controllers\/(particles|deck|scrub|hours|walk|menu|pi)_controller\.js)/,
    subsystem: "homepage",
    personas: ["vuser-1", "vuser-5"],
    hint: "Homepage /, deck cards, scrubber, FAQ, and mobile menu drawer",
  },
  {
    re: /^(app\/javascript\/controllers\/story_controller\.js|app\/assets\/stylesheets\/story\.css|app\/views\/onboarding\/|app\/controllers\/onboarding_controller\.rb|app\/models\/onboarding_visit\.rb|app\/controllers\/dev_controller\.rb|app\/javascript\/onboarding\/question_order\.js|config\/demo_questions\.yml|config\/demos\/|config\/initializers\/hack_club_auth\.rb)/,
    subsystem: "onboarding",
    personas: ["vuser-2", "vuser-5"],
    hint: "Onboarding /start flow, puzzle picker cards, email prompt, back button, and portal sign-in",
  },
  {
    re: /^(app\/javascript\/controllers\/style_controller\.js|app\/javascript\/editor\/style_fonts\.js|app\/views\/editors\/_style\.html\.erb)/,
    subsystem: "style",
    personas: ["vuser-3"],
    hint: "Style tab swatches, font loading, Demo vs Your video preview, and custom style saving",
  },
  {
    re: /^(app\/models\/style\.rb|app\/controllers\/styles_controller\.rb)/,
    subsystem: "style",
    personas: ["vuser-3"],
    shipSensitive: true,
    hint: "Style persistence and post-ship 403 style locking",
  },
  {
    re: /^(app\/javascript\/controllers\/(docs_filter|docs_live|sound|sound_options)_controller\.js|app\/javascript\/(sfx|audio)\.js|app\/models\/proof\.rb|config\/proofs\.yml|app\/views\/docs\/|app\/views\/editors\/_proof\.html\.erb)/,
    subsystem: "docs-proof-sound",
    personas: ["vuser-4"],
    hint: "Docs live recipes & Add to my scene, Proof tab, and Sound options dialog",
  },
  {
    re: /^app\/javascript\/editor\/(animate_chain|animate_chain_inspector|args|args_parse|inspector_band|picking|axis_reveal|segswitch|timeline_ops|clip_kind|code_ast|code_editor|pan|playback|reduced_motion)\.js$/,
    subsystem: "inspector-timeline",
    personas: ["vuser-1", "vuser-2", "vuser-4"],
    hint: "Timeline scrubbing, inspector drawers, chained .animate edits, zoom/fold, and undo/redo",
  },
  {
    re: /^app\/javascript\/controllers\/(bottombar|shell|goal|heartbeat)_controller\.js$/,
    subsystem: "shell-mobile",
    personas: ["vuser-5", "vuser-6"],
    hint: "Shell navigation, mobile bottombar relocation, goal dial, and heartbeat updates",
  },
  {
    re: /^(app\/javascript\/editor\/(exporter|renderer|frames|python_worker_host|bake_session)\.js|app\/javascript\/workers\/|app\/assets\/python\/manim\.py)/,
    subsystem: "engine-export",
    personas: "all",
    broad: true,
    shipSensitive: true,
    hint: "Pyodide baking, Canvas2D rendering, WebCodecs MP4 export, and uploaded video verification",
  },
  {
    re: /^(app\/models\/(scene|heartbeat|activity|pledge|user)\.rb|app\/controllers\/(ships|scenes|heartbeats|pledges|editors|sessions)_controller\.rb)/,
    subsystem: "backend-ship",
    personas: "all",
    broad: true,
    shipSensitive: true,
    hint: "3h ship gate (UI + 422), MP4 upload, in_review seal, and post-ship immutability",
  },
  {
    re: /^(app\/javascript\/controllers\/editor_controller\.js|app\/assets\/stylesheets\/app\.css|app\/views\/editors\/show\.html\.erb|app\/views\/layouts\/|app\/javascript\/aura\.js)/,
    subsystem: "editor-core",
    personas: "all",
    broad: true,
    shipSensitive: true,
    hint: "Core editor layout, desktop & mobile ergonomics, errors, Home tab, and shipping flow",
  },
  {
    re: /^script\/(virtual_user_qa|audit_scope\.mjs)/,
    subsystem: "qa-harness",
    personas: "all",
    broad: true,
    forceFull: true,
    shipSensitive: true,
    hint: "Run full 6-user virtual-user QA suite after harness/scoping changes",
  },
]

// Bidirectional KB <-> codebase alignment rules.
export const KB_RULES = [
  {
    re: /^(docs\/ui\/(homepage|onboarding)\/|app\/assets\/stylesheets\/(landing|story)\.css|app\/views\/(pages|onboarding)\/|app\/controllers\/(pages|onboarding)_controller\.rb|app\/models\/onboarding_visit\.rb|app\/javascript\/controllers\/(story|particles|deck|scrub|hours|walk|menu|pi)_controller\.js|app\/javascript\/onboarding\/|config\/demo_questions\.yml|config\/demos\/|docs\/decisions\/(0009|0012|0063|0068|0077)-)/,
    domains: ["homepage-onboarding"],
    visual: true,
    hint: "Align homepage/onboarding guides, screenshots, and ADRs 0009/0012/0063/0068/0077",
  },
  {
    re: /^(docs\/ui\/editor\/(README|shell)\.md|docs\/ui\/editor\/(timeline|objects|inspector)\/|app\/javascript\/controllers\/(editor|shell|bottombar|gaze)_controller\.js|app\/javascript\/editor\/(animate_chain|animate_chain_inspector|args|args_parse|clip_kind|code_ast|code_editor|examples|highlight|inspector_band|pan|playback|recorder|timeline_ops)|app\/assets\/stylesheets\/app\.css|app\/views\/editors\/(show|_shroud|_goal)\.html\.erb|db\/scenes\/feature_demo\.py|docs\/decisions\/(0037|0038|0039|0040|0041|0042|0043|0044|0050|0051|0070|0079|0080|0081|0082|0083|0084)-)/,
    domains: ["editor-shell-timeline"],
    visual: true,
    hint: "Align editor shell/timeline/inspector guides, sources comments, and ADRs 0037-0044/0050-0051/0070/0079-0084",
  },
  {
    re: /^(docs\/ui\/editor\/(style|code-and-docs|export-and-ship|sound)\/|app\/javascript\/controllers\/(style|docs_filter|docs_live|sound|sound_options|goal|heartbeat)_controller\.js|app\/javascript\/editor\/(exporter|style_fonts|style_apply)\.js|app\/javascript\/(sfx|audio)\.js|app\/models\/(style|scene|proof|heartbeat|activity)\.rb|app\/controllers\/(styles|ships|scenes|docs|heartbeats)_controller\.rb|app\/views\/(docs\/|editors\/_(style|proof)\.html\.erb)|config\/proofs\.yml|docs\/decisions\/(0035|0036|0045|0046|0047|0048|0049|0052|0053|0074|0076)-)/,
    domains: ["style-docs-sound-ship"],
    visual: true,
    hint: "Align style/docs/sound/export/ship guides, sources comments, and ADRs 0035-0036/0045-0049/0052-0053/0074/0076",
  },
  {
    re: /^(docs\/ui\/components\/|app\/javascript\/editor\/(segswitch|reel|axis_reveal|reduced_motion|el|picking|inspector_band|menu_dock)\.js|app\/javascript\/aura\.js)/,
    domains: ["components-principles"],
    visual: true,
    hint: "Align shared UI primitive docs under docs/ui/components/ and UI/UX principles",
  },
  {
    re: /^(docs\/(engineering-principles|ui-ux-principles|refactoring-notes)\.md)/,
    domains: "all",
    broad: true,
    forceFull: true,
    hint: "Principles or refactoring notes changed — check code and docs alignment across all domains",
  },
  {
    re: /^(app\/models\/|app\/controllers\/|config\/|db\/schema\.rb|Dockerfile|docs\/decisions\/(0002|0003|0004|0005|0006|0007|0008|0010|0011|0013|0014|0015|0016|0017|0018|0019|0020|0021|0022|0023|0024|0025|0026|0027|0028|0056|0057|0058|0059|0060|0061|0062|0064|0065|0066|0067|0071|0072|0075)-)/,
    domains: ["platform-growth-backend"],
    hint: "Align backend models/controllers/config/schema with platform, security, and growth ADRs",
  },
  {
    re: /^db\/schema\.rb$/,
    domains: "all",
    broad: true,
    forceFull: true,
    hint: "Database schema changed — verify data-model ADRs and two-step migration notes",
  },
  {
    re: /^(app\/assets\/python\/manim\.py|app\/javascript\/workers\/|app\/javascript\/editor\/(frames|renderer|python_worker_host|bake_session)\.js|app\/controllers\/kb_controller\.rb|docs\/ui\/(MAINTAINING\.md|screenshots\.manifest\.json)|docs\/decisions\/(0001|0029|0030|0031|0032|0033|0034|0069|0073|0078|0085|0086|0087|0088|0089|0090|0091)-|AGENTS\.md|GEMINI\.md|\.agents\/skills\/|bin\/(ci|transition-audit|virtual-user-qa|kb-audit|audit-.*)|config\/ci\.rb|script\/(transition_audit|virtual_user_qa|audit_dashboard)\/|script\/audit_.*|test\/js\/(audit_dashboard|audit_scope|kb_audit|transition_audit|virtual_user_qa)_test\.mjs)/,
    domains: ["engine-tooling-meta"],
    hint: "Align engine/tooling docs, ADR Evidence paths, AGENTS.md, and skills",
  },
  {
    re: /^(docs\/decisions\/README\.md|script\/kb_audit\/)/,
    domains: "all",
    broad: true,
    forceFull: true,
    hint: "ADR index or kb-audit harness changed — run full bidirectional KB audit",
  },
]

const normalizePath = raw => String(raw || "").replace(/\\/g, "/").replace(/^\.\//, "").trim()

export function parseGitNumstat(text) {
  const out = []
  for (const rawLine of String(text || "").split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const parts = line.split("\t")
    if (parts.length < 3) continue
    const [aRaw, dRaw, ...rest] = parts
    const file = normalizePath(rest.join("\t"))
    if (!file) continue
    const binary = aRaw === "-" || dRaw === "-"
    const added = binary ? 0 : Number(aRaw) || 0
    const deleted = binary ? 0 : Number(dRaw) || 0
    out.push({ file, added, deleted, lines: added + deleted, binary })
  }
  return out
}

function gitText(args, cwd) {
  try {
    return execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    })
  } catch {
    return null
  }
}

function gitOk(args, cwd) {
  try {
    execFileSync("git", args, { cwd, stdio: "ignore" })
    return true
  } catch {
    return false
  }
}

function countFileLines(absPath) {
  let fd = null
  try {
    fd = fs.openSync(absPath, "r")
    const st = fs.fstatSync(fd)
    if (!st.isFile() || st.size > 2 * 1024 * 1024) return 0
    const content = fs.readFileSync(fd, "utf8")
    if (!content) return 0
    return content.split(/\r?\n/).length
  } catch {
    return 0
  } finally {
    if (fd !== null) { try { fs.closeSync(fd) } catch {} }
  }
}

function mergeStats(map, entries) {
  for (const e of entries) {
    const prev = map.get(e.file)
    if (!prev) {
      map.set(e.file, { ...e })
    } else {
      prev.added = Math.max(prev.added, e.added)
      prev.deleted = Math.max(prev.deleted, e.deleted)
      prev.lines = Math.max(prev.lines, e.lines)
      prev.binary = prev.binary || e.binary
    }
  }
}

export function listChangedStats({ base = null, cwd = ROOT } = {}) {
  const byFile = new Map()
  const working = []

  const unstaged = gitText(["diff", "--numstat"], cwd)
  const staged = gitText(["diff", "--cached", "--numstat"], cwd)
  const untracked = gitText(["ls-files", "--others", "--exclude-standard"], cwd)

  if (unstaged) working.push(...parseGitNumstat(unstaged))
  if (staged) working.push(...parseGitNumstat(staged))
  if (untracked) {
    for (const raw of untracked.split(/\r?\n/)) {
      const file = normalizePath(raw)
      if (!file) continue
      const lines = countFileLines(path.join(cwd, file))
      working.push({ file, added: lines, deleted: 0, lines, binary: false })
    }
  }
  mergeStats(byFile, working)

  if (typeof base === "string" && base.trim()) {
    const ref = base.trim()
    const committed = gitText(["diff", "--numstat", `${ref}...HEAD`], cwd) ?? gitText(["diff", "--numstat", ref], cwd)
    if (committed) mergeStats(byFile, parseGitNumstat(committed))
  } else {
    const indyMain = gitText(["rev-parse", "--verify", "indy-main"], cwd)?.trim()
    const head = gitText(["rev-parse", "--verify", "HEAD"], cwd)?.trim()
    if (indyMain && head && indyMain !== head) {
      const branchDiff = gitText(["diff", "--numstat", "indy-main...HEAD"], cwd)
      if (branchDiff) mergeStats(byFile, parseGitNumstat(branchDiff))
    } else if (byFile.size === 0 && gitOk(["rev-parse", "--verify", "HEAD~1"], cwd)) {
      const prevDiff = gitText(["diff", "--numstat", "HEAD~1..HEAD"], cwd)
      if (prevDiff) mergeStats(byFile, parseGitNumstat(prevDiff))
    }
  }

  return [...byFile.values()].sort((a, b) => a.file.localeCompare(b.file))
}

function normalizeStats(input) {
  return (input || [])
    .map(item => {
      if (typeof item === "string") {
        return { file: normalizePath(item), added: 0, deleted: 0, lines: 0, binary: false }
      }
      const file = normalizePath(item?.file)
      const added = Number(item?.added) || 0
      const deleted = Number(item?.deleted) || 0
      const lines = item?.lines != null ? Number(item.lines) || 0 : added + deleted
      return { file, added, deleted, lines, binary: !!item?.binary }
    })
    .filter(e => e.file)
}

function pickAutoIntensity({ matchedFiles, relevantLines, highRiskFiles, subsystemCount, forceFull }) {
  if (matchedFiles.length === 0) return { intensity: "skip", reason: "No relevant files changed" }
  if (forceFull) return { intensity: "full", reason: "Audit harness or scoping rules changed" }
  if (highRiskFiles.length >= 2) return { intensity: "full", reason: `${highRiskFiles.length} high-risk broad files changed` }
  if (highRiskFiles.length === 1 && relevantLines > 120) {
    return { intensity: "full", reason: `Broad file changed with ${relevantLines} lines (>120)` }
  }
  if (matchedFiles.length >= 5) return { intensity: "full", reason: `${matchedFiles.length} relevant files changed (>=5)` }
  if (relevantLines > 250) return { intensity: "full", reason: `${relevantLines} relevant lines changed (>250)` }
  if (subsystemCount >= 4) return { intensity: "full", reason: `${subsystemCount} subsystems touched (>=4)` }

  if (matchedFiles.length <= 2 && relevantLines <= 60 && highRiskFiles.length === 0 && subsystemCount <= 2) {
    return {
      intensity: "smoke",
      reason: `Small, low-risk diff (${matchedFiles.length} file(s), ${relevantLines} line(s))`,
    }
  }
  return {
    intensity: "targeted",
    reason: `Moderate diff (${matchedFiles.length} file(s), ${relevantLines} line(s), ${highRiskFiles.length} broad file(s))`,
  }
}

function validateIntensity(intensity) {
  const val = String(intensity || "auto").toLowerCase()
  if (val === "auto" || INTENSITIES.includes(val)) return val
  throw new Error(`Invalid intensity "${intensity}" (expected: auto, ${INTENSITIES.join(", ")})`)
}

function validateMaxAgents(maxAgents) {
  const n = Number(maxAgents)
  if (!Number.isInteger(n) || n < 1 || n > MAX_PARALLEL_AGENTS) {
    throw new Error(`Invalid maxAgents "${maxAgents}" (expected integer 1..${MAX_PARALLEL_AGENTS})`)
  }
  return n
}

function uniq(list) {
  return [...new Set(list.filter(Boolean))]
}

/**
 * Classifies changed files into focused groups/personas and a risk-scaled intensity tier
 * for both the transition (animation) audit and the virtual-user E2E audit.
 */
export function classifyAuditScope(
  fileStats,
  {
    intensity = "auto",
    focus = "",
    maxAgents = MAX_PARALLEL_AGENTS,
    allTransitionGroups = ALL_TRANSITION_GROUPS,
    allPersonaIds = ALL_PERSONA_IDS,
    allKbDomains = ALL_KB_DOMAINS,
  } = {}
) {
  const requested = validateIntensity(intensity)
  const cap = validateMaxAgents(maxAgents)
  const stats = normalizeStats(fileStats)
  const totalLines = stats.reduce((sum, s) => sum + s.lines, 0)
  const focusClean = String(focus || "").trim()

  // --- Transition audit scope ---
  const tMatched = []
  const tHighRisk = []
  const tGroups = new Set()
  const tViewports = new Set()
  const tHints = []
  let tForceFull = false
  let tLines = 0
  let tSubsystems = new Set()

  for (const s of stats) {
    let hit = false
    let broad = false
    for (const rule of TRANSITION_RULES) {
      if (!rule.re.test(s.file)) continue
      hit = true
      if (rule.groups === "all") {
        for (const g of allTransitionGroups) tGroups.add(g)
        tSubsystems.add("broad")
      } else {
        for (const g of rule.groups) {
          tGroups.add(g)
          tSubsystems.add(g)
        }
      }
      if (rule.viewports) for (const vp of rule.viewports) tViewports.add(vp)
      if (rule.broad) broad = true
      if (rule.forceFull) tForceFull = true
      if (rule.hint) tHints.push(rule.hint)
    }
    if (hit) {
      tMatched.push(s.file)
      tLines += s.lines
      if (broad) tHighRisk.push(s.file)
    }
  }

  const tAuto = pickAutoIntensity({
    matchedFiles: tMatched,
    relevantLines: tLines,
    highRiskFiles: tHighRisk,
    subsystemCount: tSubsystems.size,
    forceFull: tForceFull,
  })
  const tIntensity = requested === "auto" ? tAuto.intensity : requested
  const tReason = requested === "auto" ? tAuto.reason : `Forced intensity=${requested}`

  let finalGroups = []
  let tShards = 0
  let bursts = false
  if (tIntensity === "full") {
    finalGroups = [...allTransitionGroups]
    tShards = Math.min(cap, allTransitionGroups.length)
    bursts = true
  } else if (tIntensity === "targeted") {
    finalGroups = allTransitionGroups.filter(g => tGroups.has(g))
    if (!finalGroups.length) finalGroups = [...allTransitionGroups]
    tShards = Math.min(cap, Math.max(2, finalGroups.length))
    bursts = true
  } else if (tIntensity === "smoke") {
    finalGroups = allTransitionGroups.filter(g => tGroups.has(g))
    if (!finalGroups.length) finalGroups = [allTransitionGroups[0]]
    tShards = Math.min(cap, Math.min(2, finalGroups.length))
    bursts = false
  }
  if (focusClean) tHints.unshift(`Task focus: ${focusClean}`)

  // --- Virtual-user QA scope ---
  const vMatched = []
  const vHighRisk = []
  const vPersonas = new Set()
  const vSubsystems = new Set()
  const vHints = []
  let vForceFull = false
  let vShipSensitive = false
  let vLines = 0

  for (const s of stats) {
    let hit = false
    let broad = false
    for (const rule of VIRTUAL_USER_RULES) {
      if (!rule.re.test(s.file)) continue
      hit = true
      vSubsystems.add(rule.subsystem)
      if (rule.personas === "all") {
        for (const p of allPersonaIds) vPersonas.add(p)
      } else {
        for (const p of rule.personas) vPersonas.add(p)
      }
      if (rule.broad) broad = true
      if (rule.forceFull) vForceFull = true
      if (rule.shipSensitive) vShipSensitive = true
      if (rule.hint) vHints.push(rule.hint)
    }
    if (hit) {
      vMatched.push(s.file)
      vLines += s.lines
      if (broad) vHighRisk.push(s.file)
    }
  }

  const vAuto = pickAutoIntensity({
    matchedFiles: vMatched,
    relevantLines: vLines,
    highRiskFiles: vHighRisk,
    subsystemCount: vSubsystems.size,
    forceFull: vForceFull,
  })
  const vIntensity = requested === "auto" ? vAuto.intensity : requested
  const vReason = requested === "auto" ? vAuto.reason : `Forced intensity=${requested}`

  let finalPersonas = []
  let requireShip = true
  if (vIntensity === "full") {
    finalPersonas = allPersonaIds.slice(0, cap)
    requireShip = true
  } else if (vIntensity === "targeted") {
    finalPersonas = allPersonaIds.filter(p => vPersonas.has(p))
    if (!finalPersonas.length) finalPersonas = allPersonaIds.slice(0, 3)
    finalPersonas = finalPersonas.slice(0, Math.min(4, cap))
    requireShip = vShipSensitive
  } else if (vIntensity === "smoke") {
    finalPersonas = allPersonaIds.filter(p => vPersonas.has(p))
    if (!finalPersonas.length) finalPersonas = [allPersonaIds[0]]
    finalPersonas = finalPersonas.slice(0, Math.min(2, cap))
    requireShip = vShipSensitive
  } else {
    requireShip = false
  }
  if (focusClean) vHints.unshift(`Task focus: ${focusClean}`)

  // --- Bidirectional KB <-> codebase alignment scope ---
  const kMatched = []
  const kHighRisk = []
  const kDomains = new Set()
  const kHints = []
  let kForceFull = false
  let kVisual = false
  let kLines = 0

  for (const s of stats) {
    let hit = false
    let broad = false
    for (const rule of KB_RULES) {
      if (!rule.re.test(s.file)) continue
      hit = true
      if (rule.domains === "all") {
        for (const d of allKbDomains) kDomains.add(d)
      } else {
        for (const d of rule.domains) kDomains.add(d)
      }
      if (rule.broad) broad = true
      if (rule.forceFull) kForceFull = true
      if (rule.visual) kVisual = true
      if (rule.hint) kHints.push(rule.hint)
    }
    if (hit) {
      kMatched.push(s.file)
      kLines += s.lines
      if (broad) kHighRisk.push(s.file)
    }
  }

  const kAuto = pickAutoIntensity({
    matchedFiles: kMatched,
    relevantLines: kLines,
    highRiskFiles: kHighRisk,
    subsystemCount: kDomains.size,
    forceFull: kForceFull,
  })
  const kIntensity = requested === "auto" ? kAuto.intensity : requested
  const kReason = requested === "auto" ? kAuto.reason : `Forced intensity=${requested}`

  let finalDomains = []
  let needsScreenshots = false
  if (kIntensity === "full") {
    finalDomains = allKbDomains.slice(0, cap)
    needsScreenshots = kVisual || stats.some(s => s.file.startsWith("docs/ui/"))
  } else if (kIntensity === "targeted") {
    finalDomains = allKbDomains.filter(d => kDomains.has(d))
    if (!finalDomains.length) finalDomains = allKbDomains.slice(0, 3)
    finalDomains = finalDomains.slice(0, Math.min(4, cap))
    needsScreenshots = kVisual
  } else if (kIntensity === "smoke") {
    finalDomains = allKbDomains.filter(d => kDomains.has(d))
    if (!finalDomains.length) finalDomains = [allKbDomains[0]]
    finalDomains = finalDomains.slice(0, Math.min(2, cap))
    needsScreenshots = false
  }
  if (focusClean) kHints.unshift(`Task focus: ${focusClean}`)

  return {
    changedFiles: stats.map(s => s.file),
    totalLines,
    focus: focusClean,
    maxAgents: cap,
    transition: {
      intensity: tIntensity,
      reason: tReason,
      maxAgents: cap,
      matchedFiles: tMatched,
      relevantLines: tLines,
      highRiskFiles: tHighRisk,
      groups: finalGroups,
      recommendedShards: tShards,
      bursts,
      viewports: uniq([...tViewports]),
      focusHints: uniq(tHints),
    },
    virtualUser: {
      intensity: vIntensity,
      reason: vReason,
      maxAgents: cap,
      matchedFiles: vMatched,
      relevantLines: vLines,
      highRiskFiles: vHighRisk,
      subsystems: [...vSubsystems],
      personaIds: finalPersonas,
      recommendedAgents: finalPersonas.length,
      requireShip,
      focusHints: uniq(vHints),
    },
    kb: {
      intensity: kIntensity,
      reason: kReason,
      maxAgents: cap,
      matchedFiles: kMatched,
      relevantLines: kLines,
      highRiskFiles: kHighRisk,
      domains: finalDomains,
      recommendedAgents: finalDomains.length,
      needsScreenshots,
      focusHints: uniq(kHints),
    },
  }
}
