import { execFileSync } from "node:child_process"
import { ROOT } from "./env.mjs"
import { GROUPS } from "./scenarios.mjs"

// Path -> scenario group mapping for diff-aware transition audits.
// Pure rule table (zero DOM/Playwright imports) tested in test/js/transition_audit_test.mjs.
export const CHANGED_RULES = [
  { re: /^app\/javascript\/editor\/(picking|axis_reveal|segswitch)\.js$/, groups: ["chooser-drawer"] },
  { re: /^app\/javascript\/editor\/inspector_band\.js$/, groups: ["over-row", "under-clip", "play-group"] },
  { re: /^app\/javascript\/editor\/(args|args_parse|animate_chain|animate_chain_inspector)\.js$/, groups: ["args-edits", "under-clip"] },
  { re: /^app\/javascript\/editor\/(pan|playback|reduced_motion)\.js$/, groups: ["scroll-drag-shell"] },
  { re: /^app\/javascript\/editor\/(timeline_ops|clip_kind|code_ast|code_editor|sounds|style_apply)\.js$/, groups: ["under-clip", "play-group", "args-edits"] },
  { re: /^app\/javascript\/controllers\/editor_controller\.js$/, groups: "all" },
  { re: /^app\/assets\/stylesheets\/app\.css$/, groups: "all" },
  { re: /^app\/views\/editor\//, groups: "all" },
  { re: /^db\/scenes\/feature_demo\.py$/, groups: "all" },
  { re: /^script\/transition_audit\//, groups: "all" },
]

export function groupsForChangedFiles(files, allGroups = GROUPS) {
  const matchedFiles = []
  const picked = new Set()
  let all = false

  for (const raw of files || []) {
    const file = String(raw || "").replace(/\\/g, "/").replace(/^\.\//, "").trim()
    if (!file) continue
    let matched = false
    for (const rule of CHANGED_RULES) {
      if (!rule.re.test(file)) continue
      matched = true
      if (rule.groups === "all") {
        all = true
        for (const g of allGroups) picked.add(g)
      } else {
        for (const g of rule.groups) picked.add(g)
      }
    }
    if (matched) matchedFiles.push(file)
  }

  return {
    groups: allGroups.filter(g => picked.has(g)),
    matchedFiles,
    all,
  }
}

function gitLines(args, cwd) {
  try {
    const out = execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    })
    return out.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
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

export function listChangedFiles({ base = null, cwd = ROOT } = {}) {
  const files = new Set()
  const addAll = list => {
    if (!list) return
    for (const f of list) files.add(f.replace(/\\/g, "/"))
  }

  // Always include unstaged, staged, and untracked working-tree changes.
  addAll(gitLines(["diff", "--name-only"], cwd))
  addAll(gitLines(["diff", "--cached", "--name-only"], cwd))
  addAll(gitLines(["ls-files", "--others", "--exclude-standard"], cwd))

  if (typeof base === "string" && base.trim()) {
    const ref = base.trim()
    const committed = gitLines(["diff", "--name-only", `${ref}...HEAD`], cwd)
    addAll(committed ?? gitLines(["diff", "--name-only", ref], cwd))
  } else {
    const indyMain = gitLines(["rev-parse", "--verify", "indy-main"], cwd)?.[0]
    const head = gitLines(["rev-parse", "--verify", "HEAD"], cwd)?.[0]
    if (indyMain && head && indyMain !== head) {
      addAll(gitLines(["diff", "--name-only", "indy-main...HEAD"], cwd))
    } else if (files.size === 0 && gitOk(["rev-parse", "--verify", "HEAD~1"], cwd)) {
      addAll(gitLines(["diff", "--name-only", "HEAD~1..HEAD"], cwd))
    }
  }

  return [...files].sort()
}
