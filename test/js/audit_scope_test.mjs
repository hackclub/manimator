import test from "node:test"
import assert from "node:assert/strict"
import { parseGitNumstat, classifyAuditScope } from "../../script/audit_scope.mjs"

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

  const capped = classifyAuditScope([{ file: "docs/engineering-principles.md", lines: 12 }], { maxAgents: 3 })
  assert.equal(capped.kb.recommendedAgents, 3)
})
