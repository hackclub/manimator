import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import {
  assertSafeVirtualUserIdentity,
  parseDemoQuestionsYaml,
  parseProofSlugsYaml,
  loadRepoCatalog,
  selectPersonaPrompts,
} from "../../script/virtual_user_qa/prompts.mjs"
import {
  allocateIssueId,
  mergeIssue,
  evaluateExitCriteria,
  renderLogMarkdown,
  renderQuestionsMarkdown,
  renderActivityMarkdown,
} from "../../script/virtual_user_qa/store.mjs"
import { renderReportHtml } from "../../script/virtual_user_qa/gallery.mjs"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")

test("assertSafeVirtualUserIdentity allows only dev!vuser-*@example.test", () => {
  assert.equal(assertSafeVirtualUserIdentity("dev!vuser-1@example.test"), "dev!vuser-1@example.test")
  assert.equal(assertSafeVirtualUserIdentity("dev!vuser-6@example.test"), "dev!vuser-6@example.test")
  for (const bad of ["dev!local", "dev!ui-transitions", "ident!abc", "dev!vuser-1@gmail.com", "", null]) {
    assert.throws(() => assertSafeVirtualUserIdentity(bad))
  }
})

test("parseDemoQuestionsYaml decodes quotes and parses real config/demo_questions.yml", () => {
  const sample = `
# comment
- slug: alpha
  area: Numbers
  question: What's 1 + 1?
  shows: 'Two dots: ''1'' and ''1'''
  knob: "count \\"n\\""
  why: Because counting works.
`
  const parsed = parseDemoQuestionsYaml(sample)
  assert.equal(parsed.length, 1)
  assert.deepEqual(parsed[0], {
    slug: "alpha",
    area: "Numbers",
    question: "What's 1 + 1?",
    shows: "Two dots: '1' and '1'",
    knob: 'count "n"',
    why: "Because counting works.",
  })

  const catalog = loadRepoCatalog(ROOT)
  assert.ok(catalog.questions.length >= 90, `expected >=90 questions, got ${catalog.questions.length}`)
  assert.ok(catalog.demoSlugs.size >= 90)
  assert.ok(catalog.proofSlugs.size > 0)
  const rawProofs = fs.readFileSync(path.join(ROOT, "config/proofs.yml"), "utf8")
  assert.equal(parseProofSlugsYaml(rawProofs).size, catalog.proofSlugs.size)
})

test("selectPersonaPrompts assigns 6 distinct slugs across distinct areas and viewports", () => {
  const catalog = loadRepoCatalog(ROOT)
  const runA = selectPersonaPrompts(catalog.questions, {
    count: 6,
    demoSlugs: catalog.demoSlugs,
    proofSlugs: catalog.proofSlugs,
    seed: 0,
  })
  const runARepeat = selectPersonaPrompts(catalog.questions, {
    count: 6,
    demoSlugs: catalog.demoSlugs,
    proofSlugs: catalog.proofSlugs,
    seed: 0,
  })
  const runB = selectPersonaPrompts(catalog.questions, {
    count: 6,
    demoSlugs: catalog.demoSlugs,
    proofSlugs: catalog.proofSlugs,
    seed: 1,
  })

  assert.equal(runA.length, 6)
  assert.deepEqual(runA.map(p => p.puzzle.slug), runARepeat.map(p => p.puzzle.slug))
  assert.equal(new Set(runA.map(p => p.puzzle.slug)).size, 6)
  assert.equal(new Set(runA.map(p => p.puzzle.area)).size, 6)
  assert.notDeepEqual(runA.map(p => p.puzzle.slug), runB.map(p => p.puzzle.slug))
  assert.ok(runA.some(p => p.viewport === "desktop"))
  assert.ok(runA.some(p => p.viewport === "mobile"))
  for (const p of runA) assert.doesNotThrow(() => assertSafeVirtualUserIdentity(p.hcaId))

  const subset = selectPersonaPrompts(catalog.questions, {
    personaIds: ["vuser-3", "vuser-5"],
    demoSlugs: catalog.demoSlugs,
    proofSlugs: catalog.proofSlugs,
  })
  assert.deepEqual(subset.map(p => p.id), ["vuser-3", "vuser-5"])
})

test("allocateIssueId and mergeIssue track reporters and enforce question text", () => {
  assert.equal(allocateIssueId([]), "VU-01")
  const r1 = mergeIssue([], {
    title: "Mobile export button clips",
    severity: "high",
    category: "layout",
    status: "open",
    reporter: "vuser-5",
  })
  assert.equal(r1.created, true)
  assert.equal(r1.issue.id, "VU-01")
  assert.deepEqual(r1.issue.reporters, ["vuser-5"])

  const r2 = mergeIssue(r1.issues, {
    id: "VU-01",
    reporter: "vuser-6",
    status: "fixed",
    commitSha: "abc1234",
    beforeClip: "VU-01-before.mp4",
    afterClip: "VU-01-after.mp4",
  })
  assert.equal(r2.created, false)
  assert.deepEqual(r2.issue.reporters, ["vuser-5", "vuser-6"])
  assert.equal(r2.issue.status, "fixed")
  assert.equal(allocateIssueId(r2.issues), "VU-02")

  assert.throws(() =>
    mergeIssue(r2.issues, { title: "Ambiguous copy", status: "question" })
  )
})

test("evaluateExitCriteria enforces 6 shipped users, 0 open issues, and clip evidence", () => {
  const catalog = loadRepoCatalog(ROOT)
  const personas = selectPersonaPrompts(catalog.questions, { demoSlugs: catalog.demoSlugs, proofSlugs: catalog.proofSlugs })
  const run = { runId: "t1", baseUrl: "http://127.0.0.1:3026", gitSha: "abc1234", personas }
  const fullActivity = p => ({
    persona: p,
    userId: p.id,
    sceneId: 100,
    gateCheck: { uiBlocked: true, uiLabel: "Ship · 3h 00m to go", apiStatus: 422 },
    ship: { shipped: true, status: "in_review", videoAttached: true, videoBytes: 120000, durationSec: 10, immutableVerified: true },
    steps: [{ at: "2026-12-25T10:00:00Z", phase: "ship", action: "shipped", ok: true, durationMs: 5000, notes: "ok" }],
    consoleErrors: [],
    pageErrors: [],
    failedRequests: [],
  })

  const activities = personas.map(fullActivity)
  const issues = [
    {
      id: "VU-01",
      title: "Fix A",
      severity: "high",
      category: "functional",
      status: "fixed",
      reporters: ["vuser-1"],
      commitSha: "deadbeef",
      beforeClip: "VU-01-before.mp4",
      afterClip: "VU-01-after.mp4",
    },
    {
      id: "VU-02",
      title: "Design Q",
      severity: "med",
      category: "ux",
      status: "question",
      reporters: ["vuser-3"],
      beforeClip: "VU-02-before.mp4",
      question: "Should this button stay hidden on mobile?",
      options: ["Keep hidden", "Show compact icon"],
    },
  ]
  const clips = new Set(["VU-01-before.mp4", "VU-01-after.mp4", "VU-02-before.mp4"])

  const pass = evaluateExitCriteria({ run, activities, issues, existingClips: clips })
  assert.equal(pass.complete, true)
  assert.equal(pass.shippedCount, 6)

  const missingAfter = evaluateExitCriteria({ run, activities, issues, existingClips: new Set(["VU-01-before.mp4", "VU-02-before.mp4"]) })
  assert.equal(missingAfter.complete, false)
  assert.ok(missingAfter.reasons.some(r => r.includes("afterClip")))

  const openAct = activities.map((a, i) => (i === 5 ? { ...a, ship: { ...a.ship, shipped: false } } : a))
  const unshipped = evaluateExitCriteria({ run, activities: openAct, issues, existingClips: clips })
  assert.equal(unshipped.complete, false)
  assert.equal(unshipped.shippedCount, 5)

  const openIssue = evaluateExitCriteria({ run, activities, issues: [...issues, { id: "VU-03", status: "open", title: "x" }], existingClips: clips })
  assert.equal(openIssue.complete, false)
  assert.equal(openIssue.openIssues, 1)

  const md = renderLogMarkdown({ run, activities, issues, exitStatus: pass, headSha: "deadbeef" })
  assert.ok(md.includes("PASS"))
  assert.ok(md.includes("VU-01-after.mp4"))
  const qmd = renderQuestionsMarkdown({ run, issues })
  assert.ok(qmd.includes("Should this button stay hidden on mobile?"))
  const amd = renderActivityMarkdown(activities[0])
  assert.ok(amd.includes("Activity Log — vuser-1"))

  const clipSizes = new Map([["VU-01-before.mp4", 40000], ["VU-01-after.mp4", 35000], ["VU-02-before.mp4", 20000]])
  const xssIssues = [{ ...issues[0], title: "<script>alert(1)</script>" }, issues[1]]
  const html = renderReportHtml({ run, activities, issues: xssIssues, clipSizes, exitStatus: pass, headSha: "deadbeef" })
  assert.ok(!html.includes("<script>alert(1)</script>"))
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"))
  assert.ok(html.includes("Sync Play"))
  assert.ok(html.includes("Open Questions (1)"))
  assert.equal((html.match(/class="user-card"/g) || []).length, 6)

  // Smoke tier (requireShip: false) passes on clean workflow steps with 0 page errors without shipping an MP4.
  const smokeRun = { ...run, intensity: "smoke", requireShip: false, personas: personas.slice(0, 1) }
  const smokePass = evaluateExitCriteria({
    run: smokeRun,
    activities: [{ persona: personas[0], userId: personas[0].id, steps: [{ action: "checked picker", ok: true }], pageErrors: [] }],
    issues: [],
  })
  assert.equal(smokePass.complete, true)
  const smokeFail = evaluateExitCriteria({
    run: smokeRun,
    activities: [{ persona: personas[0], userId: personas[0].id, steps: [{ action: "checked picker", ok: true }], pageErrors: ["boom"] }],
    issues: [],
  })
  assert.equal(smokeFail.complete, false)
  const smokeEmpty = evaluateExitCriteria({
    run: smokeRun,
    activities: [{ persona: personas[0], userId: personas[0].id, steps: [], pageErrors: [] }],
    issues: [],
  })
  assert.equal(smokeEmpty.complete, false)
})
