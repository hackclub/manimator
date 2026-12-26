import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { collectAuditOverview } from "../../script/audit_dashboard/collect.mjs"
import { createDashboardServer } from "../../script/audit_dashboard/server.mjs"

function makeFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "manimator-audit-dash-"))
  const slotsDir = path.join(root, "slots")

  // Transition audit fixtures
  const taDir = path.join(root, "tmp/transition-audit")
  fs.mkdirSync(path.join(taDir, "clips"), { recursive: true })
  fs.mkdirSync(path.join(taDir, "sheets"), { recursive: true })
  fs.writeFileSync(
    path.join(taDir, "shard-1.json"),
    JSON.stringify({
      generatedAt: "2026-12-26T01:00:00Z",
      failOn: "high",
      summary: { total: 2, counts: { high: 1, med: 0, low: 0 }, consoleErrors: 0, ok: false },
      results: [
        {
          id: "F01",
          title: "Drawer open",
          group: "chooser-drawer",
          vp: "desktop",
          findings: [{ severity: "high", kind: "JUMP", t: 120, msg: "Snap on open" }],
          consoleErrors: [],
        },
        {
          id: "F02",
          title: "Row hover",
          group: "chooser-drawer",
          vp: "desktop",
          findings: [],
          consoleErrors: [],
          error: "timeout",
        },
      ],
    })
  )
  fs.writeFileSync(path.join(taDir, "log.md"), "# Log\n\n## Open Questions\n\n1. Should drawer ease faster?\n")
  fs.writeFileSync(path.join(taDir, "log.html"), "<!doctype html><title>Gallery</title>")
  fs.writeFileSync(path.join(taDir, ".session.json"), JSON.stringify({ secret: "should-not-serve" }))
  fs.writeFileSync(path.join(taDir, "server.pid"), "12345\n")
  fs.writeFileSync(path.join(taDir, "clips/F01-before.mp4"), Buffer.from("0123456789abcdefghijklmnopqrstuvwxyz"))

  // Virtual-user QA fixtures
  const vuDir = path.join(root, "tmp/virtual-user-qa/baseline-1")
  fs.mkdirSync(path.join(vuDir, "users/vuser-1"), { recursive: true })
  fs.mkdirSync(path.join(vuDir, "issues"), { recursive: true })
  fs.mkdirSync(path.join(vuDir, "clips"), { recursive: true })
  fs.writeFileSync(
    path.join(vuDir, "run.json"),
    JSON.stringify({
      runId: "baseline-1",
      baseUrl: "http://127.0.0.1:3026",
      gitSha: "8b5d916",
      intensity: "full",
      requireShip: true,
      createdAt: "2026-12-26T01:10:00Z",
      personas: [
        {
          id: "vuser-1",
          viewport: "desktop",
          startPath: "/start",
          workflow: "author-and-ship",
          puzzle: { slug: "bayes", area: "probability", question: "Show Bayes visually" },
        },
      ],
    })
  )
  fs.writeFileSync(
    path.join(vuDir, "users/vuser-1/activity.json"),
    JSON.stringify({
      persona: { id: "vuser-1" },
      sceneId: 42,
      gateCheck: { uiBlocked: true, uiLabel: "3h to go", apiStatus: 422 },
      ship: { shipped: true, status: "in_review", videoAttached: true, videoBytes: 51200, durationSec: 9.2, immutableVerified: true },
      steps: [{ phase: "ship", action: "export", ok: true }],
      consoleErrors: [],
      pageErrors: [],
      failedRequests: [],
    })
  )
  fs.writeFileSync(path.join(vuDir, "users/vuser-1/activity.md"), "# Activity\n")
  fs.writeFileSync(path.join(vuDir, "clips/VU-01-before.mp4"), Buffer.from("abcdefghijklmnopqrstuvwxyz0123456789"))
  fs.writeFileSync(
    path.join(vuDir, "issues/issues.json"),
    JSON.stringify([
      {
        id: "VU-01",
        title: "Hint copy placement",
        severity: "med",
        category: "ux",
        status: "question",
        reporters: ["vuser-1"],
        beforeClip: "VU-01-before.mp4",
        question: "Keep hint above or below editor?",
        options: ["Above", "Below"],
      },
    ])
  )
  fs.writeFileSync(path.join(vuDir, "report.html"), "<!doctype html><title>QA</title>")

  // KB audit fixtures
  const kbDir = path.join(root, "tmp/kb-audit")
  fs.mkdirSync(path.join(kbDir, "baseline-1"), { recursive: true })
  fs.writeFileSync(
    path.join(kbDir, "report.json"),
    JSON.stringify({
      generatedAt: "2026-12-26T01:20:00Z",
      gitSha: "8b5d916",
      summary: {
        total: 0,
        counts: { high: 0, med: 0, low: 0 },
        directions: { "kb->code": 0, "code->kb": 0 },
        failOn: "med",
        failingCount: 0,
        ok: true,
      },
      findings: [],
    })
  )
  fs.writeFileSync(
    path.join(kbDir, "baseline-1/findings.json"),
    JSON.stringify([{ domain: "homepage-onboarding", type: "update-kb", msg: "Check wording" }])
  )
  fs.writeFileSync(
    path.join(kbDir, "baseline-1/questions.md"),
    "# KB Questions\n\n## Confirm ADR scope\nShould ADR-0091 document auth?\n"
  )
  fs.writeFileSync(
    path.join(root, "tmp/kb_comments.jsonl"),
    JSON.stringify({ id: "c1", path: "docs/ui/README.md", body: "Needs refresh", status: "open" }) + "\n"
  )
  fs.mkdirSync(path.join(root, "docs/ui"), { recursive: true })
  fs.writeFileSync(
    path.join(root, "docs/ui/screenshots.manifest.json"),
    JSON.stringify({ total_count: 2, captured_count: 1, shots: [{ img: "a.png", captured: true }, { img: "b.png", captured: false }] })
  )
  fs.mkdirSync(path.join(root, "docs/decisions"), { recursive: true })
  fs.writeFileSync(path.join(root, "docs/decisions/0001-test.md"), "# ADR-0001\n- **Status:** accepted\n")
  fs.writeFileSync(path.join(root, "docs/decisions/0002-old.md"), "# ADR-0002\n- **Status:** superseded by 0001\n")

  // Active browser slot + high waiter using current process pid
  fs.mkdirSync(path.join(slotsDir, "slot-0"), { recursive: true })
  fs.writeFileSync(path.join(slotsDir, "slot-0/pid"), String(process.pid))
  fs.mkdirSync(path.join(slotsDir, "high-waiters"), { recursive: true })
  fs.writeFileSync(path.join(slotsDir, "high-waiters", String(process.pid)), String(process.pid))

  return { root, slotsDir }
}

async function startServer(opts) {
  const server = createDashboardServer(opts)
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve))
  const addr = server.address()
  return { server, baseUrl: `http://127.0.0.1:${addr.port}` }
}

test("collectAuditOverview aggregates transition shards, virtual-user QA, kb-audit, slots, and open questions", t => {
  const { root, slotsDir } = makeFixture()
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))

  const overview = collectAuditOverview({ repoRoot: root, mainRepoRoot: root, slotsDir })
  assert.equal(overview.transitionAudit.source, "shards")
  assert.equal(overview.transitionAudit.summary.total, 2)
  assert.equal(overview.transitionAudit.summary.high, 1)
  assert.equal(overview.transitionAudit.summary.errors, 1)
  assert.equal(overview.transitionAudit.shards[0].errors, 1)
  assert.equal(overview.transitionAudit.shards.length, 1)
  assert.equal(overview.transitionAudit.clips.before, 1)
  assert.equal(overview.transitionAudit.openQuestions.length, 1)

  assert.equal(overview.virtualUserQa.latestRun.runId, "baseline-1")
  assert.equal(overview.virtualUserQa.latestRun.exitStatus.shippedCount, 1)
  assert.equal(overview.virtualUserQa.latestRun.exitStatus.questionIssues, 1)
  assert.equal(overview.virtualUserQa.latestRun.issues[0].beforeClipUrl, "/virtual-user-qa/baseline-1/clips/VU-01-before.mp4")

  assert.equal(overview.kbAudit.present, true)
  assert.equal(overview.kbAudit.adrs.accepted, 1)
  assert.equal(overview.kbAudit.adrs.superseded, 1)
  assert.equal(overview.kbAudit.screenshots.capturedCount, 1)
  assert.equal(overview.kbAudit.screenshots.totalCount, 2)
  assert.equal(overview.kbAudit.openComments.length, 1)
  assert.equal(overview.kbAudit.domains.find(d => d.domain === "homepage-onboarding").updateKb, 1)

  assert.equal(overview.runtime.activeSlots, 1)
  assert.equal(overview.runtime.highWaiters, 1)

  // 1 VU question + 1 TA question + 1 KB semantic question + 1 KB comment
  assert.equal(overview.openQuestions.length, 4)
})

test("createDashboardServer serves HTML, JSON, blocks traversal/dotfiles/non-GET, and supports MP4 byte ranges", async t => {
  const { root, slotsDir } = makeFixture()
  const { server, baseUrl } = await startServer({ repoRoot: root, mainRepoRoot: root, slotsDir, auth: "" })
  t.after(async () => {
    await new Promise(resolve => server.close(resolve))
    fs.rmSync(root, { recursive: true, force: true })
  })

  const health = await fetch(`${baseUrl}/health`)
  assert.equal(health.status, 200)
  const hJson = await health.json()
  assert.equal(hJson.ok, true)

  const html = await fetch(`${baseUrl}/`)
  assert.equal(html.status, 200)
  assert.match(html.headers.get("content-type") || "", /text\/html/)
  assert.match(await html.text(), /Manimator Audit Dashboard/)

  const api = await fetch(`${baseUrl}/api/overview`)
  assert.equal(api.status, 200)
  const aJson = await api.json()
  assert.equal(aJson.virtualUserQa.latestRun.runId, "baseline-1")

  const post = await fetch(`${baseUrl}/api/overview`, { method: "POST" })
  assert.equal(post.status, 405)

  const trav1 = await fetch(`${baseUrl}/transition-audit/../../etc/passwd`)
  assert.ok([400, 403, 404].includes(trav1.status))

  const trav2 = await fetch(`${baseUrl}/transition-audit/%2e%2e/foo`)
  assert.ok([400, 403, 404].includes(trav2.status))

  const dotfile = await fetch(`${baseUrl}/transition-audit/.session.json`)
  assert.equal(dotfile.status, 403)

  const pidfile = await fetch(`${baseUrl}/transition-audit/server.pid`)
  assert.equal(pidfile.status, 403)

  const rangeRes = await fetch(`${baseUrl}/transition-audit/clips/F01-before.mp4`, {
    headers: { Range: "bytes=0-15" },
  })
  assert.equal(rangeRes.status, 206)
  assert.equal(rangeRes.headers.get("content-range"), "bytes 0-15/36")
  const slice = await rangeRes.text()
  assert.equal(slice, "0123456789abcdef")

  const mdRes = await fetch(`${baseUrl}/transition-audit/log.md`)
  assert.equal(mdRes.status, 200)
  assert.match(mdRes.headers.get("content-type") || "", /text\/plain/)
})

test("createDashboardServer enforces optional Basic Auth", async t => {
  const { root, slotsDir } = makeFixture()
  const { server, baseUrl } = await startServer({
    repoRoot: root,
    mainRepoRoot: root,
    slotsDir,
    auth: "admin:s3cret",
  })
  t.after(async () => {
    await new Promise(resolve => server.close(resolve))
    fs.rmSync(root, { recursive: true, force: true })
  })

  const noAuth = await fetch(`${baseUrl}/health`)
  assert.equal(noAuth.status, 401)
  assert.match(noAuth.headers.get("www-authenticate") || "", /^Basic /)

  const badAuth = await fetch(`${baseUrl}/health`, {
    headers: { Authorization: `Basic ${Buffer.from("admin:wrong").toString("base64")}` },
  })
  assert.equal(badAuth.status, 401)

  const okAuth = await fetch(`${baseUrl}/health`, {
    headers: { Authorization: `Basic ${Buffer.from("admin:s3cret").toString("base64")}` },
  })
  assert.equal(okAuth.status, 200)
})
