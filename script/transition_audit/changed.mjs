import {
  ROOT,
  TRANSITION_RULES,
  classifyAuditScope,
  listChangedStats,
} from "../audit_scope.mjs"
import { GROUPS } from "./scenarios.mjs"

export { classifyAuditScope, listChangedStats }
export const CHANGED_RULES = TRANSITION_RULES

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

export function listChangedFiles({ base = null, cwd = ROOT } = {}) {
  return listChangedStats({ base, cwd }).map(s => s.file)
}
