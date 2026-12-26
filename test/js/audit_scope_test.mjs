import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { parseGitNumstat, classifyAuditScope } from "../../script/audit_scope.mjs"
import { buildAuditPlan } from "../../script/audit_all.mjs"
import {
  readAuditConfig,
  writeAuditConfig,
  readAuditState,
  installHooks,
  resolveThreadIds,
  runTrigger,
} from "../../script/audit_indy_main.mjs"

test("parseGitNumstat parses normal, binary, and nested paths", () => {
  const sample = `
12\t4\tapp/javascript/editor/picking.js
-\t-\tapp/assets/images/logo.png
100\t20\tapp/views/editors/show.html.erb
`
  assert.deepEqual(parseGitNumstat(sample), [
    { file: "app/javascript/editor/picking.js", added: 12, deleted: 4, lines: 16, binary: false },
    { file: "app/assets/images/logo.png", added: 0, deleted: 0, lines: 0, binary: true },
    { file: "app/views/editors/show.html.erb", added: 100, deleted: 20, lines: 120, binary: false },
  ])
})

test("classifyAuditScope skips unrelated docs/config diffs", () => {
  const s = classifyAuditScope([
    { file: "README.md", lines: 20 },
    { file: "docs/engineering-principles.md", lines: 40 },
  ])
  assert.equal(s.transition.intensity, "skip")
  assert.equal(s.transition.recommendedShards, 0)
  assert.equal(s.virtualUser.intensity, "skip")
  assert.equal(s.virtualUser.recommendedAgents, 0)
})

test("classifyAuditScope runs fast smoke tier for small localized edits", () => {
  const s = classifyAuditScope(
    [{ file: "app/javascript/editor/picking.js", lines: 18 }],
    { focus: "chooser hover tint" }
  )
  assert.equal(s.transition.intensity, "smoke")
  assert.deepEqual(s.transition.groups, ["chooser-drawer"])
  assert.equal(s.transition.recommendedShards, 1)
  assert.equal(s.transition.bursts, false)
  assert.equal(s.transition.focusHints[0], "Task focus: chooser hover tint")

  assert.equal(s.virtualUser.intensity, "smoke")
  assert.ok(s.virtualUser.recommendedAgents >= 1 && s.virtualUser.recommendedAgents <= 2)
  assert.equal(s.virtualUser.requireShip, false)
})

test("classifyAuditScope matches plural app/views/editors/ and scales to targeted tier", () => {
  const s = classifyAuditScope([{ file: "app/views/editors/show.html.erb", lines: 45 }])
  assert.equal(s.transition.intensity, "targeted")
  assert.equal(s.transition.bursts, true)
  assert.equal(s.transition.groups.length, 6)
  assert.equal(s.transition.recommendedShards, 6)

  assert.equal(s.virtualUser.intensity, "targeted")
  assert.ok(s.virtualUser.recommendedAgents >= 2 && s.virtualUser.recommendedAgents <= 4)
  assert.equal(s.virtualUser.requireShip, true)
})

test("classifyAuditScope escalates broad or multi-file diffs to full 6-subagent runs", () => {
  const s = classifyAuditScope([
    { file: "app/javascript/controllers/editor_controller.js", lines: 150 },
    { file: "app/assets/stylesheets/app.css", lines: 80 },
  ])
  assert.equal(s.transition.intensity, "full")
  assert.equal(s.transition.recommendedShards, 6)
  assert.equal(s.transition.bursts, true)

  assert.equal(s.virtualUser.intensity, "full")
  assert.equal(s.virtualUser.recommendedAgents, 6)
  assert.equal(s.virtualUser.requireShip, true)

  // Override down or up explicitly.
  const forced = classifyAuditScope(
    [{ file: "app/javascript/controllers/style_controller.js", lines: 10 }],
    { intensity: "full" }
  )
  assert.equal(forced.virtualUser.intensity, "full")
  assert.equal(forced.virtualUser.recommendedAgents, 6)
  assert.equal(forced.virtualUser.requireShip, true)
})

test("classifyAuditScope routes ship/style-lock/engine changes to ship-sensitive virtual users", () => {
  const styleLock = classifyAuditScope([{ file: "app/models/style.rb", lines: 12 }])
  assert.equal(styleLock.virtualUser.intensity, "smoke")
  assert.deepEqual(styleLock.virtualUser.personaIds, ["vuser-3"])
  assert.equal(styleLock.virtualUser.requireShip, true)

  const shipModel = classifyAuditScope([{ file: "app/models/scene.rb", lines: 30 }])
  assert.equal(shipModel.virtualUser.intensity, "targeted")
  assert.equal(shipModel.virtualUser.requireShip, true)

  const harness = classifyAuditScope([{ file: "script/virtual_user_qa/cli.mjs", lines: 5 }])
  assert.equal(harness.virtualUser.intensity, "full")
  assert.equal(harness.virtualUser.recommendedAgents, 6)
})

test("classifyAuditScope enforces tunable maxAgents cap (1..6)", () => {
  const fullDiff = [
    { file: "app/javascript/controllers/editor_controller.js", lines: 180 },
    { file: "app/assets/stylesheets/app.css", lines: 90 },
  ]
  const capped = classifyAuditScope(fullDiff, { maxAgents: 2 })
  assert.equal(capped.transition.intensity, "full")
  assert.equal(capped.transition.maxAgents, 2)
  assert.equal(capped.transition.recommendedShards, 2)
  assert.equal(capped.virtualUser.intensity, "full")
  assert.equal(capped.virtualUser.maxAgents, 2)
  assert.equal(capped.virtualUser.recommendedAgents, 2)
  assert.equal(capped.virtualUser.personaIds.length, 2)

  assert.throws(() => classifyAuditScope(fullDiff, { maxAgents: 0 }))
  assert.throws(() => classifyAuditScope(fullDiff, { maxAgents: 9 }))
})

test("classifyAuditScope computes risk-scaled bidirectional kb audit domains", () => {
  const skip = classifyAuditScope([{ file: "test/models/scene_test.rb", lines: 20 }])
  assert.equal(skip.kb.intensity, "skip")
  assert.equal(skip.kb.recommendedAgents, 0)
  assert.equal(skip.kb.needsScreenshots, false)

  const smoke = classifyAuditScope([{ file: "app/models/pledge.rb", lines: 15 }])
  assert.equal(smoke.kb.intensity, "smoke")
  assert.deepEqual(smoke.kb.domains, ["platform-growth-backend"])
  assert.equal(smoke.kb.needsScreenshots, false)

  const targeted = classifyAuditScope([
    { file: "app/javascript/controllers/style_controller.js", lines: 85 },
    { file: "app/views/editors/_style.html.erb", lines: 20 },
  ])
  assert.equal(targeted.kb.intensity, "targeted")
  assert.ok(targeted.kb.domains.includes("style-docs-sound-ship"))
  assert.equal(targeted.kb.needsScreenshots, true)

  const full = classifyAuditScope([{ file: "docs/engineering-principles.md", lines: 12 }])
  assert.equal(full.kb.intensity, "full")
  assert.equal(full.kb.recommendedAgents, 6)

  const dash = classifyAuditScope([
    { file: "docs/decisions/0091-audit-dashboard.md", lines: 10 },
    { file: "script/audit_dashboard/collect.mjs", lines: 10 },
    { file: "test/js/audit_dashboard_test.mjs", lines: 10 },
  ])
  assert.deepEqual(dash.kb.domains, ["engine-tooling-meta"])

  const capped = classifyAuditScope([{ file: "docs/engineering-principles.md", lines: 12 }], { maxAgents: 3 })
  assert.equal(capped.kb.recommendedAgents, 3)
})

test("buildAuditPlan emits sinkOnly for docs-only diffs and Wave 1/Wave 2 plans for code diffs", () => {
  const docsOnly = buildAuditPlan(
    [{ file: "docs/decisions/0088-virtual-user-qa-skill.md", lines: 25 }],
    { baseRef: "5ce9cda", baseSha: "5ce9cda", headSha: "abc1234", remote: true }
  )
  assert.equal(docsOnly.sinkOnly, true)
  assert.equal(docsOnly.allSkipped, false)
  assert.equal(docsOnly.convergenceReady, true)
  assert.equal(docsOnly.audits.transition.intensity, "skip")
  assert.equal(docsOnly.audits.virtualUser.intensity, "skip")
  assert.notEqual(docsOnly.audits.kb.intensity, "skip")
  assert.equal(docsOnly.waves.length, 1)
  assert.equal(docsOnly.waves[0].name, "docs-sink-seal")

  const codeDiff = buildAuditPlan(
    [
      { file: "app/javascript/controllers/editor_controller.js", lines: 140 },
      { file: "app/assets/stylesheets/app.css", lines: 60 },
    ],
    { baseRef: "5ce9cda", baseSha: "5ce9cda", headSha: "def5678", maxAgents: 6, remote: true, wave: 1 }
  )
  assert.equal(codeDiff.sinkOnly, false)
  assert.equal(codeDiff.allSkipped, false)
  assert.equal(codeDiff.maxParallelBrowsers, 6)
  assert.equal(codeDiff.waves.length, 2)
  assert.equal(codeDiff.waves[0].parallel, true)
  assert.equal(codeDiff.waves[0].audits.length, 3)
  assert.equal(codeDiff.waves[0].audits[0].priority, "high")
  assert.equal(codeDiff.waves[0].audits[1].priority, "normal")

  const wave2 = buildAuditPlan(
    [{ file: "app/javascript/editor/picking.js", lines: 10 }],
    { baseRef: "5ce9cda", baseSha: "5ce9cda", headSha: "def9999", wave: 2, remote: true }
  )
  assert.equal(wave2.wave, 2)
  assert.equal(wave2.waves[0].name, "delta-cross-check")
})

function makeTempGitRepo(branch = "indy-main") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "audit-indy-main-test-"))
  const git = (...args) =>
    execFileSync("git", args, {
      cwd: dir,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "Test",
        GIT_AUTHOR_EMAIL: "test@example.test",
        GIT_COMMITTER_NAME: "Test",
        GIT_COMMITTER_EMAIL: "test@example.test",
      },
      stdio: "pipe",
    })
  git("init", "-b", branch)
  fs.writeFileSync(path.join(dir, "README.md"), "# initial\n")
  git("add", "README.md")
  git("commit", "-m", "Initial commit")
  return {
    dir,
    gitDir: path.join(dir, ".git"),
    git,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  }
}

test("audit_indy_main manages config/state, hooks, skip guards, thread discovery, and dry-run prompts", () => {
  const repo = makeTempGitRepo("indy-main")
  try {
    // Install hooks with existing hook chaining
    const hooksDir = path.join(repo.gitDir, "hooks")
    fs.mkdirSync(hooksDir, { recursive: true })
    fs.writeFileSync(path.join(hooksDir, "post-commit"), "#!/usr/bin/env bash\necho custom\n", { mode: 0o755 })

    const installed = installHooks({
      repoRoot: repo.dir,
      gitDir: repo.gitDir,
      configPatch: { remoteEnvironmentId: "env-123" },
    })
    assert.equal(installed.hooks.length, 3)
    assert.ok(fs.existsSync(path.join(hooksDir, "post-commit.local")))
    assert.equal(readAuditConfig(repo.gitDir).remoteEnvironmentId, "env-123")

    // Thread ID auto-discovery
    const discovered = resolveThreadIds({
      repoRoot: repo.dir,
      config: readAuditConfig(repo.gitDir),
      listThreads: () => [
        { id: "thr-main", title: "Main Thread" },
        { id: "thr-audit", title: "Audit Thread: indy-audit" },
      ],
    })
    assert.equal(discovered.mainThreadId, "thr-main")
    assert.equal(discovered.auditThreadId, "thr-audit")

    // MANIMATOR_SKIP_AUTO_AUDIT skips immediately
    const skipEnv = runTrigger({
      repoRoot: repo.dir,
      gitDir: repo.gitDir,
      env: { MANIMATOR_SKIP_AUTO_AUDIT: "1" },
    })
    assert.equal(skipEnv.action, "skipped")

    // Add a non-audited file commit -> auto-advances lastAuditedSha
    fs.mkdirSync(path.join(repo.dir, "test/models"), { recursive: true })
    fs.writeFileSync(path.join(repo.dir, "test/models/noop_test.rb"), "# noop\n")
    repo.git("add", "test/models/noop_test.rb")
    repo.git("commit", "-m", "Add noop test")
    const autoAdv = runTrigger({ repoRoot: repo.dir, gitDir: repo.gitDir, env: {} })
    assert.equal(autoAdv.action, "auto-advanced")
    assert.ok(readAuditState(repo.gitDir).lastAuditedSha)

    // Add a real editor change -> dry-run emits prompt without mutating state
    const beforeState = readAuditState(repo.gitDir)
    fs.mkdirSync(path.join(repo.dir, "app/javascript/editor"), { recursive: true })
    fs.writeFileSync(path.join(repo.dir, "app/javascript/editor/picking.js"), "export const x = 1\n")
    repo.git("add", "app/javascript/editor/picking.js")
    repo.git("commit", "-m", "Touch picking.js")

    const dryRemote = runTrigger({
      repoRoot: repo.dir,
      gitDir: repo.gitDir,
      dryRun: true,
      env: {},
      remote: true,
      listThreads: () => [
        { id: "thr-main", title: "Main Thread" },
        { id: "thr-audit", title: "Audit Thread: indy-audit" },
      ],
    })
    assert.equal(dryRemote.action, "dry-run")
    assert.match(dryRemote.prompt, /git merge indy-main/)
    assert.match(dryRemote.prompt, /thr-audit/)
    assert.deepEqual(readAuditState(repo.gitDir), beforeState)

    const dryLocal = runTrigger({
      repoRoot: repo.dir,
      gitDir: repo.gitDir,
      dryRun: true,
      env: {},
      remote: false,
      listThreads: () => [
        { id: "thr-main", title: "Main Thread" },
        { id: "thr-audit", title: "Audit Thread: indy-audit" },
      ],
    })
    assert.match(dryLocal.prompt, /\/tmp\/manimator-indy-main-.*\.patch/)

    // Wrong branch skips cleanly
    writeAuditConfig(repo.gitDir, { branch: "other-branch" })
    const wrongBranch = runTrigger({ repoRoot: repo.dir, gitDir: repo.gitDir, env: {} })
    assert.equal(wrongBranch.action, "skipped")
  } finally {
    repo.cleanup()
  }
})
