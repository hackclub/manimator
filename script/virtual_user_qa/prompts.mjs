import fs from "node:fs"
import path from "node:path"

export const VUSER_HCA_PREFIX = "dev!vuser-"
export const VUSER_IDENTITY_RE = /^dev!vuser-[a-z0-9][a-z0-9._-]*@example\.test$/i

export function assertSafeVirtualUserIdentity(hcaId) {
  if (typeof hcaId !== "string" || !VUSER_IDENTITY_RE.test(hcaId)) {
    throw new Error(
      `Refusing non-virtual-user identity "${String(hcaId)}". Expected format: dev!vuser-<id>@example.test`
    )
  }
  return hcaId
}

function unquoteYamlScalar(raw) {
  const s = raw.trim()
  if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) {
    return s.slice(1, -1).replace(/''/g, "'")
  }
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    return s
      .slice(1, -1)
      .replace(/\\"/g, '"')
      .replace(/\\n/g, "\n")
      .replace(/\\\\/g, "\\")
  }
  return s
}

/**
 * Dependency-free parser for config/demo_questions.yml.
 * Handles `- slug:` list entries with single-quoted, double-quoted, or bare scalar fields.
 */
export function parseDemoQuestionsYaml(yamlText) {
  const items = []
  let current = null

  for (const rawLine of String(yamlText || "").split(/\r?\n/)) {
    const trimmed = rawLine.trim()
    if (!trimmed || trimmed.startsWith("#")) continue

    const itemStart = /^-\s+([a-z_][a-z0-9_]*)\s*:\s*(.*)$/.exec(trimmed)
    if (itemStart && !rawLine.startsWith("  ")) {
      if (current) items.push(current)
      current = { [itemStart[1]]: unquoteYamlScalar(itemStart[2]) }
      continue
    }

    const field = /^([a-z_][a-z0-9_]*)\s*:\s*(.*)$/.exec(trimmed)
    if (field && current) {
      current[field[1]] = unquoteYamlScalar(field[2])
    }
  }
  if (current) items.push(current)
  return items.filter(it => it.slug && it.area && it.question)
}

/**
 * Extracts top-level slug keys from config/proofs.yml without a YAML dependency.
 */
export function parseProofSlugsYaml(yamlText) {
  const slugs = new Set()
  for (const rawLine of String(yamlText || "").split(/\r?\n/)) {
    const m = /^([a-z0-9-]+):\s*$/.exec(rawLine)
    if (m) slugs.add(m[1])
  }
  return slugs
}

export function loadRepoCatalog(rootDir) {
  const questionsPath = path.join(rootDir, "config/demo_questions.yml")
  const demosDir = path.join(rootDir, "config/demos")
  const proofsPath = path.join(rootDir, "config/proofs.yml")

  const questions = parseDemoQuestionsYaml(fs.readFileSync(questionsPath, "utf8"))
  const demoSlugs = new Set(
    fs.existsSync(demosDir)
      ? fs
          .readdirSync(demosDir)
          .filter(f => f.endsWith(".yml"))
          .map(f => f.slice(0, -4))
      : []
  )
  const proofSlugs = fs.existsSync(proofsPath)
    ? parseProofSlugsYaml(fs.readFileSync(proofsPath, "utf8"))
    : new Set()

  return { questions, demoSlugs, proofSlugs }
}

export const PERSONA_PROFILES = [
  {
    id: "vuser-1",
    displayName: "VUser 1",
    email: "vuser-1@example.test",
    hcaId: "dev!vuser-1@example.test",
    viewport: "desktop",
    startPath: "/",
    preferredArea: "Boards and tiles",
    fallbackArea: "Shapes",
    workflow: "homepage-inspector-scrub",
    focus:
      "Homepage hero/deck/scrub/FAQ -> /start -> code + timeline scrubbing & playback + playblock/clip inspector arg scrub + Proof tab -> 3h gate -> export & ship -> immutability",
  },
  {
    id: "vuser-2",
    displayName: "VUser 2",
    email: "vuser-2@example.test",
    hcaId: "dev!vuser-2@example.test",
    viewport: "desktop",
    startPath: "/start",
    preferredArea: "Numbers",
    fallbackArea: "Counting",
    workflow: "onboarding-back-chained-animate-undo",
    focus:
      "/start with back navigation & Show me 3 more -> chained .animate inline inspector edits (ADR-0083) + Cmd/Ctrl+Z undo/redo & toolbar buttons -> 3h gate -> export & ship -> immutability",
  },
  {
    id: "vuser-3",
    displayName: "VUser 3",
    email: "vuser-3@example.test",
    hcaId: "dev!vuser-3@example.test",
    viewport: "desktop",
    startPath: "/start",
    preferredArea: "Shapes",
    fallbackArea: "Boards and tiles",
    workflow: "style-custom-and-lock",
    focus:
      "/start -> Style tab: preview built-ins, create/edit custom style font & palette, toggle Demo vs Your video preview, scrub preview, apply to scene -> 3h gate -> export & ship -> verify style locked in UI & 403 on PATCH/DELETE",
  },
  {
    id: "vuser-4",
    displayName: "VUser 4",
    email: "vuser-4@example.test",
    hcaId: "dev!vuser-4@example.test",
    viewport: "laptop",
    startPath: "/",
    preferredArea: "Counting",
    fallbackArea: "Numbers",
    workflow: "docs-insert-zoom-fold-sound",
    focus:
      "/ -> /start -> Docs tab search/filter + Add to my scene, Proof tab, timeline zoom slider + Collapsed/Expanded fold toggle + ruler + pip play|wait switch + Sound options dialog -> 3h gate -> export & ship -> verify Docs Add button disabled",
  },
  {
    id: "vuser-5",
    displayName: "VUser 5",
    email: "vuser-5@example.test",
    hcaId: "dev!vuser-5@example.test",
    viewport: "mobile",
    startPath: "/",
    preferredArea: "Games and logic",
    fallbackArea: "Chance",
    workflow: "mobile-touch-bottombar-home",
    focus:
      "Mobile (390x844 touch) homepage menu drawer -> /start touch onboarding & touch hold-to-open-portal -> narrow layout bottombar relocation, touch play/scrub, Home tab resume scrubber & scene cards, Proof tab -> 3h gate -> export & ship -> immutability",
  },
  {
    id: "vuser-6",
    displayName: "VUser 6",
    email: "vuser-6@example.test",
    hcaId: "dev!vuser-6@example.test",
    viewport: "mobile",
    startPath: "/start",
    preferredArea: "Chance",
    fallbackArea: "Infinity",
    workflow: "mobile-multiscene-error-api-gate",
    focus:
      "Mobile (390x844 touch) /start -> Home tab New scene + FeatureDemo switch/reset + deliberate Python syntax/runtime error banner & recovery -> verify 3h gate via UI button AND direct POST /scenes/:id/ship HTTP 422 -> export & ship -> verify post-ship PATCH /scenes/:id rejected",
  },
]

function rotate(arr, offset) {
  if (!arr.length) return []
  const k = ((offset % arr.length) + arr.length) % arr.length
  return arr.slice(k).concat(arr.slice(0, k))
}

/**
 * Selects distinct puzzle prompts across distinct areas for the 6 virtual users.
 * Deterministic for a given `seed`. Prefers slugs that have written proofs in config/proofs.yml.
 */
export function selectPersonaPrompts(
  questions,
  { count = 6, personaIds = null, demoSlugs = null, proofSlugs = null, seed = 0, excludeSlugs = [] } = {}
) {
  const profiles = personaIds?.length
    ? PERSONA_PROFILES.filter(p => personaIds.includes(p.id))
    : PERSONA_PROFILES.slice(0, count)
  const needed = profiles.length
  if (needed === 0) return []

  const excluded = new Set(excludeSlugs)
  let pool = (questions || []).filter(q => {
    if (!q?.slug || excluded.has(q.slug)) return false
    if (demoSlugs && !demoSlugs.has(q.slug)) return false
    return true
  })

  if (pool.length < needed) {
    throw new Error(`Not enough eligible puzzle prompts (${pool.length} available, need ${needed})`)
  }

  // Prefer prompts with written proofs first while preserving deterministic ordering.
  if (proofSlugs && proofSlugs.size > 0) {
    const withProof = pool.filter(q => proofSlugs.has(q.slug))
    const withoutProof = pool.filter(q => !proofSlugs.has(q.slug))
    pool = [...withProof, ...withoutProof]
  }

  const byArea = new Map()
  for (const q of pool) {
    if (!byArea.has(q.area)) byArea.set(q.area, [])
    byArea.get(q.area).push(q)
  }

  const usedSlugs = new Set()
  const usedAreas = new Set()

  return profiles.map((profile, idx) => {
    assertSafeVirtualUserIdentity(profile.hcaId)
    const takeFromArea = area => {
      if (!area || !byArea.has(area)) return null
      const candidates = rotate(byArea.get(area), seed + idx)
      return candidates.find(q => !usedSlugs.has(q.slug)) || null
    }

    let picked = null
    if (!usedAreas.has(profile.preferredArea)) {
      picked = takeFromArea(profile.preferredArea)
    }
    if (!picked && profile.fallbackArea && !usedAreas.has(profile.fallbackArea)) {
      picked = takeFromArea(profile.fallbackArea)
    }
    if (!picked) {
      const allAreas = rotate([...byArea.keys()], seed + idx)
      for (const area of allAreas) {
        if (usedAreas.has(area)) continue
        picked = takeFromArea(area)
        if (picked) break
      }
    }
    if (!picked) {
      picked = rotate(pool, seed + idx).find(q => !usedSlugs.has(q.slug))
    }

    usedSlugs.add(picked.slug)
    usedAreas.add(picked.area)

    return {
      ...profile,
      puzzle: {
        slug: picked.slug,
        area: picked.area,
        question: picked.question,
        shows: picked.shows || "",
        knob: picked.knob || "",
        why: picked.why || "",
        hasProof: proofSlugs ? proofSlugs.has(picked.slug) : false,
      },
    }
  })
}
