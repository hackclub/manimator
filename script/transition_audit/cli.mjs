import fs from "node:fs"
import path from "node:path"
import { execFileSync } from "node:child_process"
import {
  AUDIT_DIR,
  CLIPS_DIR,
  SHEETS_DIR,
  ensureAuditDirs,
  resolveBaseUrl,
  resolvePlaywrightPath,
  resolveChromiumPath,
  resolveFfmpeg,
  resolveFfprobe,
  defaultMaxSlots,
  isRemoteEnvironment,
  ensureAuditScene,
  cleanupShards,
  resetSceneDb,
  checkServerUp,
  withEphemeralServer,
  currentGitSha,
} from "./env.mjs"
import { classifyAuditScope, groupsForChangedFiles, listChangedStats } from "./changed.mjs"
import {
  launchBrowser,
  openEditorPage,
  waitForEditorReady,
  resetEditorClean,
  runProbedScenario,
  recordVideoClip,
  withBrowserSlot,
} from "./harness.mjs"
import { summarizeResults } from "./analyze.mjs"
import { GROUPS, selectScenarios } from "./scenarios.mjs"
import { buildGallery } from "./gallery.mjs"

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

const csv = v => (typeof v === "string" && v.trim() ? v.split(",").map(s => s.trim()).filter(Boolean) : null)

function printHelp() {
  console.log(`Usage: bin/transition-audit <command> [options]

Commands:
  setup    Ensure throwaway dev!ui-transitions user + FeatureDemo scene, reset it, verify server & tools
  scope    Classify changed files into focused groups, risk-scaled intensity tier, and shard count
  list     Print curated FeatureDemo transition scenarios
  check    Run real-pointer rAF telemetry checks across selected scenarios (writes report.json)
  record   Record 60fps H.264 before/after MP4 clips (updates manifest-<phase>.json)
  gallery  Build interactive side-by-side HTML video gallery (tmp/transition-audit/log.html)
  cleanup  Delete throwaway dev!ui-transitions-shard-*@example.test users, scenes, and cache files

Common options:
  --base-url=URL         Editor server URL (default: http://127.0.0.1:3022)
  --boot-server          Spawn a temporary Rails server on a free port and stop it on exit
  --changed[=REF]        Scope to groups affected by changed files (vs REF, indy-main, or HEAD~1)
  --intensity=TIER       auto|skip|smoke|targeted|full (default: auto when --changed is passed)
  --max-agents=1..6      Cap parallel subagent shards (tunable resource knob; default: 6)
  --focus=TEXT           Task/change focus hint surfaced in scope output
  --ids=F01,F22,...      Filter to specific scenario IDs
  --group=NAME,...       Filter by group (${GROUPS.join(", ")})
  --vp=NAME,...          Filter by viewport (desktop, laptop, mobile, reduced)
  --shard=k/n            Run deterministic shard k of n (use up to 6 shards; e.g., --shard=k/4 or k/6)

check options:
  --fail-on=LEVEL        Exit non-zero on findings >= high|med|low|none (default: high)
  --bursts               Save contact sheets (tmp/transition-audit/sheets/) for scenarios with findings
  --no-bursts            Disable contact sheets even when auto intensity enables them
  --max-slots=N          Concurrent browser semaphore slots (default: ${defaultMaxSlots()} on this host)
  --out=PATH             Output JSON path (default: tmp/transition-audit/report.json)

record options:
  --phase=before|after   Clip phase suffix (default: after)
  --ref=SHA              Git ref label recorded in manifest (default: current HEAD short SHA)
  --out-dir=PATH         Clips directory (default: tmp/transition-audit/clips)

gallery options:
  --open                 Open the generated log.html in the default browser
`)
}

function groupByViewport(scenarios) {
  const map = new Map()
  for (const s of scenarios) {
    if (!map.has(s.vp)) map.set(s.vp, [])
    map.get(s.vp).push(s)
  }
  return map
}

function resolveTargetGroups(flags) {
  const explicitGroups = csv(flags.group)
  const requestedIntensity = typeof flags.intensity === "string" ? flags.intensity : "auto"
  const maxAgents = flags["max-agents"] !== undefined ? Number(flags["max-agents"]) : 6
  if (!flags.changed) {
    return { skip: false, groups: explicitGroups, changedInfo: null, scope: null }
  }
  const base = typeof flags.changed === "string" ? flags.changed : null
  const stats = listChangedStats({ base })
  const fullScope = classifyAuditScope(stats, {
    intensity: requestedIntensity,
    maxAgents,
    focus: typeof flags.focus === "string" ? flags.focus : "",
    allTransitionGroups: GROUPS,
  })
  const tScope = fullScope.transition
  const changedInfo = groupsForChangedFiles(stats.map(s => s.file))
  if (tScope.intensity === "skip") {
    return { skip: true, groups: [], changedInfo, scope: tScope }
  }
  const groups = explicitGroups
    ? tScope.groups.filter(g => explicitGroups.includes(g))
    : tScope.groups
  if (groups.length === 0) {
    return { skip: true, groups: [], changedInfo, scope: tScope }
  }
  return { skip: false, groups, changedInfo, scope: tScope }
}

async function withResolvedServer(flags, fn) {
  if (flags["boot-server"]) {
    return withEphemeralServer(baseUrl => fn(baseUrl))
  }
  const baseUrl = resolveBaseUrl(flags["base-url"])
  await checkServerUp(baseUrl)
  return fn(baseUrl)
}

function validateClipWithFfprobe(outMp4) {
  const ffprobe = resolveFfprobe()
  if (!ffprobe) return { validated: false }
  const out = execFileSync(
    ffprobe,
    ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name,nb_frames,duration", "-of", "json", outMp4],
    { encoding: "utf8" }
  )
  const stream = JSON.parse(out).streams?.[0]
  if (!stream || stream.codec_name !== "h264" || Number(stream.nb_frames || 0) < 1) {
    throw new Error(`Invalid H.264 clip produced: ${outMp4} (${JSON.stringify(stream)})`)
  }
  return { validated: true, codec: stream.codec_name, nbFrames: Number(stream.nb_frames) }
}

async function main() {
  const { cmd, flags } = parseArgs(process.argv.slice(2))

  if (cmd === "help" || cmd === "--help" || flags.help) {
    printHelp()
    return
  }

  if (cmd === "scope") {
    const base = typeof flags.changed === "string" ? flags.changed : null
    const stats = listChangedStats({ base })
    const maxAgents = flags["max-agents"] !== undefined ? Number(flags["max-agents"]) : 6
    const scope = classifyAuditScope(stats, {
      intensity: typeof flags.intensity === "string" ? flags.intensity : "auto",
      maxAgents,
      focus: typeof flags.focus === "string" ? flags.focus : "",
      allTransitionGroups: GROUPS,
    })
    const out = {
      remoteRecommended: !isRemoteEnvironment(),
      defaultMaxSlots: defaultMaxSlots(),
      changedFiles: scope.changedFiles,
      totalLines: scope.totalLines,
      ...scope.transition,
    }
    if (flags.json) {
      console.log(JSON.stringify(out, null, 2))
    } else {
      console.log(`[transition-audit] intensity=${out.intensity} shards=${out.recommendedShards}/${out.maxAgents} bursts=${out.bursts} slots=${out.defaultMaxSlots} remoteRecommended=${out.remoteRecommended}`)
      console.log(`  reason: ${out.reason}`)
      if (out.groups.length) console.log(`  groups: ${out.groups.join(", ")}`)
      for (const h of out.focusHints) console.log(`  focus:  ${h}`)
    }
    return
  }

  if (cmd === "list") {
    const target = resolveTargetGroups(flags)
    if (target.skip) {
      console.log("[transition-audit] No UI transition files changed — skipping.")
      return
    }
    if (target.changedInfo) {
      console.log(`[transition-audit] Changed UI files (${target.changedInfo.matchedFiles.length}) -> groups: ${target.groups.join(", ")}`)
    }
    const selected = selectScenarios({
      ids: csv(flags.ids),
      groups: target.groups,
      viewports: csv(flags.vp),
      shard: flags.shard || null,
    })
    for (const g of GROUPS) {
      const items = selected.filter(s => s.group === g)
      if (!items.length) continue
      console.log(`\n[${g}] (${items.length})`)
      for (const s of items) {
        console.log(`  ${s.id.padEnd(12)} ${s.vp.padEnd(8)} ${s.mutate ? "mutate" : "read  "}  ${s.title}`)
      }
    }
    console.log(`\nTotal: ${selected.length} scenario(s)`)
    return
  }

  if (cmd === "gallery") {
    const res = buildGallery()
    console.log(`Built ${res.outHtml} (${res.findings} items, ${res.beforeCount} before, ${res.afterCount} after)`)
    if (flags.open) {
      const opener = process.platform === "darwin" ? "open" : "xdg-open"
      execFileSync(opener, [res.outHtml], { stdio: "ignore" })
    }
    return
  }

  if (cmd === "cleanup") {
    const res = cleanupShards()
    console.log(JSON.stringify({ ok: true, ...res }, null, 2))
    return
  }

  if (cmd === "setup") {
    ensureAuditDirs()
    const shard = flags.shard || process.env.AUDIT_SHARD || null
    await withResolvedServer(flags, async baseUrl => {
      const status = await checkServerUp(baseUrl)
      const session = ensureAuditScene({ shard, refresh: !!flags.refresh })
      resetSceneDb(session)
      const pwPath = resolvePlaywrightPath()
      const pwMod = await import(new URL(`file://${pwPath}`).href)
      const pw = pwMod.chromium ? pwMod : pwMod.default
      const chromiumPath = resolveChromiumPath(pw)
      const ffmpeg = resolveFfmpeg()
      const ffprobe = resolveFfprobe()
      console.log(JSON.stringify({
        ok: true,
        baseUrl,
        serverStatus: status,
        userId: session.userId,
        sceneId: session.sceneId,
        hcaId: session.hcaId,
        shardIndex: session.shardIndex,
        sessionSource: session.source,
        gitSha: currentGitSha(),
        playwright: pwPath,
        chromium: chromiumPath,
        ffmpeg: ffmpeg || "(missing)",
        ffprobe: ffprobe || "(missing)",
      }, null, 2))
    })
    return
  }

  if (cmd === "check") {
    const target = resolveTargetGroups(flags)
    if (target.skip) {
      console.log("[transition-audit] No UI transition files changed — skipping.")
      return
    }
    if (target.changedInfo) {
      console.log(`[transition-audit] Changed UI files (${target.changedInfo.matchedFiles.length}) -> groups: ${target.groups.join(", ")}`)
    }
    const selected = selectScenarios({
      ids: csv(flags.ids),
      groups: target.groups,
      viewports: csv(flags.vp),
      shard: flags.shard || null,
    })
    if (!selected.length) throw new Error("No scenarios matched selection flags")

    ensureAuditDirs()
    const failOn = flags["fail-on"] || "high"
    const bursts = flags["no-bursts"] ? false : (flags.bursts != null ? !!flags.bursts : !!target.scope?.bursts)
    const maxSlots = Number(flags["max-slots"] || defaultMaxSlots())
    const outPath = flags.out ? path.resolve(flags.out) : path.join(AUDIT_DIR, "report.json")
    const byVp = groupByViewport(selected)

    await withResolvedServer(flags, async baseUrl => {
      const session = ensureAuditScene({ shard: flags.shard || process.env.AUDIT_SHARD || null })
      const results = await withBrowserSlot(async () => {
        const list = []
        const browser = await launchBrowser()
        try {
          for (const [vp, scenarios] of byVp) {
            const { context, page, consoleErrors } = await openEditorPage(browser, vp, { baseUrl, ...session })
            const cdp = await context.newCDPSession(page)
            try {
              for (const s of scenarios) {
                try {
                  const r = await runProbedScenario(page, cdp, s, {
                    baseUrl,
                    ...session,
                    bursts,
                    sheetsDir: SHEETS_DIR,
                    consoleErrors,
                  })
                  list.push(r)
                  const high = r.findings.filter(f => f.severity === "high").length
                  const med = r.findings.filter(f => f.severity === "med").length
                  const low = r.findings.filter(f => f.severity === "low").length
                  const tag = high || r.consoleErrors.length ? "FAIL" : med ? "WARN" : "OK  "
                  console.log(`[${tag}] ${r.id.padEnd(12)} (${vp.padEnd(7)}) ${String(r.frames).padStart(3)}f  high=${high} med=${med} low=${low} err=${r.consoleErrors.length}`)
                  for (const f of r.findings) {
                    if (f.severity === "high" || (failOn === "med" && f.severity === "med") || failOn === "low") {
                      console.log(`       - [${f.severity.toUpperCase()} ${f.kind}] @+${f.t}ms: ${f.msg}`)
                    }
                  }
                  for (const e of r.consoleErrors) console.log(`       - [CONSOLE] ${e}`)
                } catch (err) {
                  list.push({ id: s.id, title: s.title, group: s.group, vp, frames: 0, findings: [], consoleErrors: [], error: String(err?.message || err) })
                  console.error(`[ERR ] ${s.id.padEnd(12)} (${vp.padEnd(7)}) ${err?.message || err}`)
                }
                if (s.mutate) {
                  try {
                    resetSceneDb(session)
                    await page.goto(`${baseUrl}/editor?scene=${session.sceneId}&view=code`, { waitUntil: "domcontentloaded" })
                    await waitForEditorReady(page, 60000)
                  } catch {}
                }
              }
            } finally {
              await context.close()
            }
          }
        } finally {
          await browser.close()
        }
        return list
      }, { maxSlots, priority: "high" })

      const summary = summarizeResults(results, failOn)
      const report = {
        generatedAt: new Date().toISOString(),
        gitSha: currentGitSha(),
        baseUrl,
        failOn,
        summary,
        results,
      }
      fs.mkdirSync(path.dirname(outPath), { recursive: true })
      fs.writeFileSync(outPath, JSON.stringify(report, null, 2))
      console.log(`\nReport: ${outPath}`)
      console.log(`Summary: ${summary.total} scenarios, high=${summary.counts.high} med=${summary.counts.med} low=${summary.counts.low} consoleErrors=${summary.consoleErrors} (fail-on=${failOn})`)
      if (!summary.ok) process.exitCode = 1
    })
    return
  }

  if (cmd === "record") {
    const target = resolveTargetGroups(flags)
    if (target.skip) {
      console.log("[transition-audit] No UI transition files changed — skipping.")
      return
    }
    if (target.changedInfo) {
      console.log(`[transition-audit] Changed UI files (${target.changedInfo.matchedFiles.length}) -> groups: ${target.groups.join(", ")}`)
    }
    const phase = flags.phase || "after"
    if (phase !== "before" && phase !== "after") {
      throw new Error(`Invalid --phase=${phase} (expected before or after)`)
    }
    const selected = selectScenarios({
      ids: csv(flags.ids),
      groups: target.groups,
      viewports: csv(flags.vp),
      shard: flags.shard || null,
    })
    if (!selected.length) throw new Error("No scenarios matched selection flags")

    ensureAuditDirs()
    const ref = flags.ref || currentGitSha()
    const outDir = flags["out-dir"] ? path.resolve(flags["out-dir"]) : CLIPS_DIR
    fs.mkdirSync(outDir, { recursive: true })
    const manifestPath = path.join(outDir, `manifest-${phase}.json`)
    const maxSlots = Number(flags["max-slots"] || defaultMaxSlots())
    const byVp = groupByViewport(selected)

    await withResolvedServer(flags, async baseUrl => {
      const session = ensureAuditScene({ shard: flags.shard || process.env.AUDIT_SHARD || null })
      const results = await withBrowserSlot(async () => {
        const list = []
        const browser = await launchBrowser()
        try {
          for (const [vp, scenarios] of byVp) {
            const { context, page } = await openEditorPage(browser, vp, { baseUrl, ...session })
            const cdp = await context.newCDPSession(page)
            try {
              for (const s of scenarios) {
                const outMp4 = path.join(outDir, `${s.id}-${phase}.mp4`)
                let entry = { id: s.id, phase, ref, vp, ok: false, error: null, outMp4 }
                try {
                  await resetEditorClean(page, { baseUrl, ...session })
                  const view = await page.evaluate(() => document.querySelector(".app")?.dataset?.view)
                  if (view !== "code") {
                    await page.evaluate(() => document.querySelector('.app__rail-item[data-view="code"]')?.click())
                    await page.waitForTimeout(450)
                  }
                  if (s.setup) await s.setup(page, cdp)
                  const info = await recordVideoClip(page, cdp, outMp4, () => s.action(page, cdp), {
                    preMs: s.preMs ?? 200,
                    postMs: s.postMs ?? 800,
                  })
                  const probe = validateClipWithFfprobe(outMp4)
                  entry = {
                    ...entry,
                    ok: true,
                    sizeKB: Math.round(info.sizeBytes / 1024),
                    frames: info.frames,
                    durationSec: info.durationSec,
                    ffprobeValidated: probe.validated,
                  }
                  console.log(`[OK] ${s.id}-${phase} (${vp}, ${ref}): ${entry.sizeKB}KB, ${info.frames}f, ${info.durationSec}s`)
                } catch (err) {
                  entry.error = String(err?.message || err)
                  console.error(`[FAIL] ${s.id}-${phase} (${vp}): ${entry.error}`)
                }
                list.push(entry)
                if (s.mutate) {
                  try {
                    resetSceneDb(session)
                    await page.goto(`${baseUrl}/editor?scene=${session.sceneId}&view=code`, { waitUntil: "domcontentloaded" })
                    await waitForEditorReady(page, 60000)
                  } catch {}
                }
              }
            } finally {
              await context.close()
            }
          }
        } finally {
          await browser.close()
        }
        return list
      }, { maxSlots, priority: "high" })

      let existing = []
      try {
        existing = JSON.parse(fs.readFileSync(manifestPath, "utf8"))
      } catch (err) {
        if (err?.code !== "ENOENT") throw err
      }
      const merged = new Map(existing.map(x => [x.id, x]))
      for (const r of results) merged.set(r.id, r)
      const tmpManifest = `${manifestPath}.${process.pid}.tmp`
      fs.writeFileSync(tmpManifest, JSON.stringify([...merged.values()], null, 2))
      fs.renameSync(tmpManifest, manifestPath)
      console.log(`\nManifest: ${manifestPath} (${results.filter(r => r.ok).length}/${results.length} OK)`)
      if (results.some(r => !r.ok)) process.exitCode = 1
    })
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
