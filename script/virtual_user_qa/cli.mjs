import fs from "node:fs"
import path from "node:path"
import { execFileSync } from "node:child_process"
import {
  ROOT,
  resolveBaseUrl,
  resolvePlaywrightPath,
  resolveChromiumPath,
  resolveFfmpeg,
  resolveFfprobe,
  checkServerUp,
  currentGitSha,
} from "../transition_audit/env.mjs"
import { loadRepoCatalog, selectPersonaPrompts, assertSafeVirtualUserIdentity } from "./prompts.mjs"
import {
  QA_ROOT,
  resolveRunDir,
  initRun,
  loadRun,
  loadActivities,
  loadIssues,
  upsertIssue,
  listClipFiles,
  evaluateExitCriteria,
} from "./store.mjs"
import { syncRunReports } from "./gallery.mjs"
import { seedSceneHours, verifyShippedScene, inspectUser, cleanupVirtualUsers } from "./db.mjs"

function parseArgs(argv) {
  const cmd = argv[0] || "help"
  const flags = {}
  for (const a of argv.slice(1)) {
    if (!a.startsWith("--")) continue
    const eq = a.indexOf("=")
    if (eq === -1) flags[a.slice(2)] = true
    else flags[a.slice(2, eq)] = a.slice(eq + 1)
  }
  return { cmd, flags }
}

function printHelp() {
  console.log(`Usage: bin/virtual-user-qa <command> [options]

Commands:
  check-env    Verify Playwright, Chromium, ffmpeg, ffprobe, and optional server URL
  init         Create a new 6-persona QA run with distinct puzzle prompts (tmp/virtual-user-qa/<run-id>/)
  plan         Print the 6 virtual users, viewports, workflows, and assigned puzzle prompts for a run
  seed-hours   Seed real 60s Heartbeat rows for a throwaway dev!vuser-* scene (dev only, after gate check)
  verify-ship  Verify shipped scene in DB, ActiveStorage MP4 via ffprobe, and immutability
  inspect-user Print summary of a throwaway dev!vuser-* user, pledge, scenes, and styles
  log-issue    Add or update a canonical issue (VU-01, ...) and rebuild log.md/questions.md/report.html
  gallery      Rebuild log.md, questions.md, and report.html for a run (--open to view)
  status       Show run status and exit criteria (--strict exits non-zero until all criteria pass)
  prune        Delete stray raw frame directories/JPEGs under a run while keeping MP4 clips & reports
  cleanup      Delete throwaway dev!vuser-*@example.test DB rows and synchronously purge MP4 blobs

Common options:
  --run-id=ID          Run identifier under tmp/virtual-user-qa/ (default: latest or dogfood-1)
  --base-url=URL       Target server URL (default: http://127.0.0.1:3026; never use localhost)
  --seed=N             Deterministic prompt rotation seed (default: 0)
  --json               Print machine-readable JSON output
`)
}

function validateClipWithFfprobe(filePath) {
  const ffprobe = resolveFfprobe()
  if (!ffprobe) return { validated: false }
  const out = execFileSync(
    ffprobe,
    ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name,nb_frames,duration", "-of", "json", filePath],
    { encoding: "utf8" }
  )
  const stream = JSON.parse(out).streams?.[0]
  if (!stream || stream.codec_name !== "h264" || Number(stream.nb_frames || 0) < 1) {
    throw new Error(`Invalid H.264 clip: ${filePath} (${JSON.stringify(stream)})`)
  }
  return { validated: true, codec: stream.codec_name, nbFrames: Number(stream.nb_frames) }
}

function ingestClip(runDir, issueId, phase, srcPath) {
  if (!srcPath) return ""
  const resolved = path.resolve(srcPath)
  if (!fs.existsSync(resolved)) throw new Error(`Clip file not found: ${resolved}`)
  const clipsDir = path.join(runDir, "clips")
  fs.mkdirSync(clipsDir, { recursive: true })
  const destName = `${issueId}-${phase}.mp4`
  const destPath = path.join(clipsDir, destName)
  if (path.resolve(resolved) !== path.resolve(destPath)) {
    fs.copyFileSync(resolved, destPath)
  }
  validateClipWithFfprobe(destPath)
  return destName
}

function pruneRawFrames(runDir) {
  let removed = 0
  const walk = dir => {
    if (!fs.existsSync(dir)) return
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name)
      if (ent.isDirectory()) {
        if (ent.name.startsWith("tmp-frames-")) {
          fs.rmSync(full, { recursive: true, force: true })
          removed++
        } else {
          walk(full)
        }
      }
    }
  }
  walk(runDir)
  walk(QA_ROOT)
  return removed
}

async function main() {
  const { cmd, flags } = parseArgs(process.argv.slice(2))

  if (cmd === "help" || cmd === "--help" || flags.help) {
    printHelp()
    return
  }

  if (cmd === "check-env") {
    const pwPath = resolvePlaywrightPath()
    const pwMod = await import(new URL(`file://${pwPath}`).href)
    const pw = pwMod.chromium ? pwMod : pwMod.default
    const chromiumPath = resolveChromiumPath(pw)
    const ffmpeg = resolveFfmpeg()
    const ffprobe = resolveFfprobe()
    let serverStatus = null
    const baseUrl = flags["base-url"] ? resolveBaseUrl(flags["base-url"]) : null
    if (baseUrl) {
      if (/\/\/localhost(?::|\/|$)/i.test(baseUrl)) {
        throw new Error(`Refusing localhost URL "${baseUrl}". Always use http://127.0.0.1:<port>.`)
      }
      serverStatus = await checkServerUp(baseUrl)
    }
    console.log(
      JSON.stringify(
        {
          ok: true,
          gitSha: currentGitSha(),
          baseUrl,
          serverStatus,
          playwright: pwPath,
          chromium: chromiumPath,
          ffmpeg: ffmpeg || "(missing)",
          ffprobe: ffprobe || "(missing)",
        },
        null,
        2
      )
    )
    return
  }

  if (cmd === "init") {
    const runId = flags["run-id"] || `run-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}`
    const baseUrl = resolveBaseUrl(flags["base-url"] || "http://127.0.0.1:3026")
    if (/\/\/localhost(?::|\/|$)/i.test(baseUrl)) {
      throw new Error(`Refusing localhost URL "${baseUrl}". Always use http://127.0.0.1:<port>.`)
    }
    const seed = Number(flags.seed || 0)
    const { questions, demoSlugs, proofSlugs } = loadRepoCatalog(ROOT)
    const personas = selectPersonaPrompts(questions, { count: 6, demoSlugs, proofSlugs, seed })
    const { runDir, run } = initRun({ runId, baseUrl, personas, gitSha: currentGitSha() })
    syncRunReports(runDir)
    if (flags.json) {
      console.log(JSON.stringify({ ok: true, runDir, run }, null, 2))
    } else {
      console.log(`Initialized virtual-user QA run: ${runId} (${runDir})`)
      for (const p of personas) {
        console.log(`  ${p.id.padEnd(8)} ${p.viewport.padEnd(8)} ${p.puzzle.slug.padEnd(22)} (${p.puzzle.area})`)
      }
    }
    return
  }

  if (cmd === "plan") {
    const runDir = resolveRunDir(flags["run-id"])
    const run = loadRun(runDir)
    if (flags.json) console.log(JSON.stringify(run, null, 2))
    else {
      console.log(`Run ${run.runId} · ${run.baseUrl} · SHA ${run.gitSha}`)
      for (const p of run.personas) {
        console.log(`  ${p.id} (${p.viewport}, ${p.startPath}) -> ${p.puzzle.slug} [${p.puzzle.area}]`)
        console.log(`    Q: ${p.puzzle.question}`)
        console.log(`    Focus: ${p.focus}`)
      }
    }
    return
  }

  if (cmd === "seed-hours") {
    const hcaId = assertSafeVirtualUserIdentity(flags["hca-id"])
    const sceneId = Number(flags["scene-id"])
    const targetSeconds = Number(flags.seconds || 10800)
    const res = seedSceneHours({ hcaId, sceneId, targetSeconds })
    console.log(JSON.stringify(res, null, 2))
    return
  }

  if (cmd === "verify-ship") {
    const hcaId = assertSafeVirtualUserIdentity(flags["hca-id"])
    const sceneId = Number(flags["scene-id"])
    const res = verifyShippedScene({ hcaId, sceneId })
    console.log(JSON.stringify(res, null, 2))
    if (!res.ok) process.exitCode = 1
    return
  }

  if (cmd === "inspect-user") {
    const hcaId = assertSafeVirtualUserIdentity(flags["hca-id"])
    console.log(JSON.stringify(inspectUser({ hcaId }), null, 2))
    return
  }

  if (cmd === "log-issue") {
    const runDir = resolveRunDir(flags["run-id"])
    let payload = {}
    if (flags.file) payload = JSON.parse(fs.readFileSync(path.resolve(flags.file), "utf8"))
    else if (flags.json) payload = JSON.parse(flags.json)

    const mapFlag = (flag, key = flag) => {
      if (flags[flag] !== undefined && flags[flag] !== true) payload[key] = flags[flag]
    }
    mapFlag("id")
    mapFlag("title")
    mapFlag("severity")
    mapFlag("category")
    mapFlag("status")
    mapFlag("reporter")
    mapFlag("viewport")
    mapFlag("surface")
    mapFlag("symptom")
    mapFlag("repro")
    mapFlag("expected")
    mapFlag("root-cause", "rootCause")
    mapFlag("commit", "commitSha")
    mapFlag("question")
    mapFlag("options")

    // Allocate/upsert once to get canonical ID, then copy/validate any attached clips.
    const provisional = upsertIssue(runDir, payload)
    const id = provisional.issue.id
    const clipPatch = { id }
    if (flags.before && flags.before !== true) {
      clipPatch.beforeClip = ingestClip(runDir, id, "before", flags.before)
    } else if (payload.beforeClip && payload.beforeClip !== `${id}-before.mp4`) {
      if (fs.existsSync(path.resolve(payload.beforeClip))) {
        clipPatch.beforeClip = ingestClip(runDir, id, "before", payload.beforeClip)
      }
    }
    if (flags.after && flags.after !== true) {
      clipPatch.afterClip = ingestClip(runDir, id, "after", flags.after)
    } else if (payload.afterClip && payload.afterClip !== `${id}-after.mp4`) {
      if (fs.existsSync(path.resolve(payload.afterClip))) {
        clipPatch.afterClip = ingestClip(runDir, id, "after", payload.afterClip)
      }
    }
    const finalRes = Object.keys(clipPatch).length > 1 ? upsertIssue(runDir, clipPatch) : provisional
    const reports = syncRunReports(runDir)
    console.log(JSON.stringify({ ok: true, created: provisional.created, issue: finalRes.issue, reportPath: reports.reportPath }, null, 2))
    return
  }

  if (cmd === "gallery") {
    const runDir = resolveRunDir(flags["run-id"])
    const res = syncRunReports(runDir)
    console.log(`Built ${res.reportPath} (${res.exitStatus.shippedCount}/${res.exitStatus.totalUsers} shipped, ${res.exitStatus.fixedIssues} fixed, ${res.exitStatus.questionIssues} questions, ${res.exitStatus.openIssues} open)`)
    if (flags.open) {
      const opener = process.platform === "darwin" ? "open" : "xdg-open"
      execFileSync(opener, [res.reportPath], { stdio: "ignore" })
    }
    return
  }

  if (cmd === "status") {
    const runDir = resolveRunDir(flags["run-id"])
    const run = loadRun(runDir)
    const activities = loadActivities(runDir)
    const issues = loadIssues(runDir)
    const clipSizes = listClipFiles(runDir)
    const status = evaluateExitCriteria({
      run,
      activities,
      issues,
      existingClips: new Set(clipSizes.keys()),
    })
    if (flags.json) console.log(JSON.stringify(status, null, 2))
    else {
      console.log(`Run ${run.runId}: ${status.complete ? "PASS" : "INCOMPLETE"}`)
      console.log(`  Shipped: ${status.shippedCount}/${status.totalUsers}`)
      console.log(`  Issues:  fixed=${status.fixedIssues}, questions=${status.questionIssues}, open=${status.openIssues}`)
      for (const r of status.reasons) console.log(`  - ${r}`)
    }
    if (flags.strict && !status.complete) process.exitCode = 1
    return
  }

  if (cmd === "prune") {
    const runDir = resolveRunDir(flags["run-id"])
    const removed = pruneRawFrames(runDir)
    console.log(JSON.stringify({ ok: true, runDir, removedFrameDirs: removed }))
    return
  }

  if (cmd === "cleanup") {
    const specificHcaId = flags["hca-id"] ? assertSafeVirtualUserIdentity(flags["hca-id"]) : null
    const res = cleanupVirtualUsers({ specificHcaId })
    console.log(JSON.stringify({ ok: true, ...res }, null, 2))
    return
  }

  console.error(`Unknown command: ${cmd}\n`)
  printHelp()
  process.exitCode = 1
}

main().catch(err => {
  console.error(err?.stack || err)
  process.exitCode = 1
})
