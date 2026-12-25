import path from "node:path"
import { currentGitSha } from "../transition_audit/env.mjs"
import {
  atomicWriteFile,
  evaluateExitCriteria,
  listClipFiles,
  loadActivities,
  loadIssues,
  loadRun,
  renderLogMarkdown,
  renderQuestionsMarkdown,
} from "./store.mjs"

const esc = s =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")

const fmtKB = bytes => (bytes ? `${Math.round(bytes / 1024)} KB` : "—")

export function renderReportHtml({
  run,
  activities = [],
  issues = [],
  clipSizes = new Map(),
  exitStatus = null,
  relClips = "clips",
  headSha = "",
} = {}) {
  const byUser = new Map(activities.map(a => [a?.persona?.id || a?.userId, a]))
  const status = exitStatus || evaluateExitCriteria({
    run,
    activities,
    issues,
    existingClips: new Set(clipSizes.keys()),
  })

  let beforeCount = 0
  let afterCount = 0
  for (const name of clipSizes.keys()) {
    if (name.endsWith("-before.mp4")) beforeCount++
    if (name.endsWith("-after.mp4")) afterCount++
  }

  const usersHtml = (run?.personas || [])
    .map(p => {
      const a = byUser.get(p.id)
      const ship = a?.ship || {}
      const gate = a?.gateCheck || {}
      const errs = (a?.consoleErrors?.length || 0) + (a?.pageErrors?.length || 0)
      const netFails = a?.failedRequests?.length || 0
      const shipBadge = ship.shipped
        ? `<span class="badge badge--green">${esc(ship.status || "in_review")}</span>`
        : `<span class="badge badge--red">pending</span>`
      const gateBadge = gate.uiBlocked
        ? `<span class="badge badge--blue">3h gate OK</span>`
        : `<span class="badge badge--yellow">gate pending</span>`
      const immBadge = ship.immutableVerified
        ? `<span class="badge badge--green">immutable</span>`
        : ""
      const stepsRows = (a?.steps || [])
        .map(
          ev =>
            `<tr><td class="mono">${esc(ev.phase || "")}</td><td>${esc(ev.action || "")}</td><td class="mono">${ev.ok === false ? "FAIL" : "OK"}</td><td class="mono">${ev.durationMs != null ? `${ev.durationMs}ms` : "—"}</td><td>${esc(ev.notes || "")}</td></tr>`
        )
        .join("")

      return `
      <article class="user-card">
        <div class="user-card__head">
          <div>
            <span class="uid">${esc(p.id)}</span>
            <span class="tag">${esc(p.viewport)}</span>
          </div>
          <div class="chips">${gateBadge}${shipBadge}${immBadge}</div>
        </div>
        <div class="user-card__puzzle">
          <div class="mono-sm">${esc(p.puzzle?.area || "")} · <code>${esc(p.puzzle?.slug || "")}</code></div>
          <p>${esc(p.puzzle?.question || "")}</p>
        </div>
        <div class="user-card__meta">
          <span><strong>Workflow:</strong> ${esc(p.workflow || "")}</span>
          <span><strong>MP4:</strong> ${fmtKB(ship.videoBytes)}${ship.durationSec != null ? ` (${esc(ship.durationSec)}s)` : ""}</span>
          <span><strong>Errors:</strong> ${errs} · <strong>HTTP≥400:</strong> ${netFails}</span>
        </div>
        ${a?.steps?.length ? `<details class="steps"><summary>Activity timeline (${a.steps.length} steps)</summary><table><thead><tr><th>Phase</th><th>Action</th><th>Status</th><th>Time</th><th>Notes</th></tr></thead><tbody>${stepsRows}</tbody></table></details>` : `<div class="muted-sm">No activity log recorded yet.</div>`}
      </article>`
    })
    .join("\n")

  const issuesHtml = issues
    .map(it => {
      const bFile = it.beforeClip ? path.basename(it.beforeClip) : ""
      const aFile = it.afterClip ? path.basename(it.afterClip) : ""
      const hasB = bFile && clipSizes.has(bFile)
      const hasA = aFile && clipSizes.has(aFile)
      const isMobile = /mobile/i.test(it.viewport || "")
      const wrapCls = isMobile ? "video-wrap video-wrap--mobile" : "video-wrap"
      const vpAttr = String(it.viewport || "desktop").toLowerCase()
      const search = `${it.id} ${it.title} ${it.symptom} ${it.rootCause} ${it.category} ${it.commitSha} ${it.question}`.toLowerCase()

      return `
      <article class="card" id="${esc(it.id)}" data-sev="${esc(it.severity)}" data-status="${esc(it.status)}" data-vp="${esc(vpAttr)}" data-search="${esc(search)}">
        <header class="card-head">
          <div class="card-title">
            <a class="fid" href="#${esc(it.id)}">${esc(it.id)}</a>
            <span class="sev sev--${esc(it.severity)}">${esc(it.severity.toUpperCase())}</span>
            <span class="tag">${esc(it.category)}</span>
            <span class="interaction">${esc(it.title)}</span>
          </div>
          <div class="card-meta">
            ${(it.reporters || []).map(r => `<span class="tag">${esc(r)}</span>`).join("")}
            <span class="status status--${esc(it.status)}">${esc(it.status)}</span>
            ${it.commitSha ? `<span class="sha">${esc(it.commitSha)}</span>` : ""}
          </div>
        </header>
        <div class="card-body">
          ${it.symptom ? `<div class="desc"><strong>Symptom:</strong> ${esc(it.symptom)}</div>` : ""}
          ${it.repro ? `<div class="desc"><strong>Repro:</strong> ${esc(it.repro)}</div>` : ""}
          ${it.expected ? `<div class="desc"><strong>Expected:</strong> ${esc(it.expected)}</div>` : ""}
          ${it.rootCause ? `<div class="desc"><strong>Root cause:</strong> ${esc(it.rootCause)}</div>` : ""}
          ${it.status === "question" ? `<div class="q-box"><strong>Open question:</strong> ${esc(it.question)}${it.options?.length ? `<ul>${it.options.map(o => `<li>${esc(o)}</li>`).join("")}</ul>` : ""}</div>` : ""}
          <div class="pair">
            <div class="pair-head">
              <span class="pair-label">Evidence clips</span>
              <div class="pair-actions">
                ${hasB && hasA ? `<button type="button" class="btn-sync" data-action="sync">▶ Sync Play</button><button type="button" class="btn-sync" data-action="pause">⏸ Pause</button><button type="button" class="btn-sync" data-action="restart">↺ 0s</button>` : ""}
              </div>
            </div>
            <div class="pair-grid">
              <div class="pane">
                <div class="pane-head">
                  <span class="badge badge--red">BEFORE</span>
                  <span class="meta">${hasB ? `${fmtKB(clipSizes.get(bFile))} · <a href="${esc(relClips)}/${esc(bFile)}">${esc(bFile)}</a>` : "not recorded"}</span>
                </div>
                <div class="${wrapCls}">
                  ${hasB ? `<video controls loop muted playsinline preload="metadata" src="${esc(relClips)}/${esc(bFile)}"></video>` : `<div class="placeholder">No before clip yet</div>`}
                </div>
              </div>
              <div class="pane">
                <div class="pane-head">
                  <span class="badge badge--green">AFTER</span>
                  <span class="meta">${hasA ? `${fmtKB(clipSizes.get(aFile))} · <a href="${esc(relClips)}/${esc(aFile)}">${esc(aFile)}</a>` : it.status === "question" ? "awaiting user answer" : "pending after clip"}</span>
                </div>
                <div class="${wrapCls}">
                  ${hasA ? `<video controls loop muted playsinline preload="metadata" src="${esc(relClips)}/${esc(aFile)}"></video>` : `<div class="placeholder">${it.status === "question" ? "Paused pending user decision" : "Pending after clip"}</div>`}
                </div>
              </div>
            </div>
          </div>
        </div>
      </article>`
    })
    .join("\n")

  const questionItems = issues.filter(i => i.status === "question")
  const questionsHtml = questionItems.length
    ? `<section class="questions" id="open-questions">
      <h2>Open Questions (${questionItems.length})</h2>
      ${questionItems
        .map(q => {
          const bFile = q.beforeClip ? path.basename(q.beforeClip) : ""
          const hasB = bFile && clipSizes.has(bFile)
          return `<div class="q-item">
            <h3><a href="#${esc(q.id)}">${esc(q.id)}</a>: ${esc(q.title)}</h3>
            <p>${esc(q.question)}</p>
            ${q.options?.length ? `<ul>${q.options.map(o => `<li>${esc(o)}</li>`).join("")}</ul>` : ""}
            ${hasB ? `<div class="meta">Before clip: <a href="${esc(relClips)}/${esc(bFile)}">${esc(bFile)}</a></div>` : ""}
          </div>`
        })
        .join("\n")}
    </section>`
    : ""

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Manimator Virtual-User QA — ${esc(run?.runId || "run")}</title>
<style>
  :root {
    --bg: #0e0f11; --panel: #16181d; --panel-2: #1d2027; --line: #2a2e38;
    --ink: #eceef2; --muted: #98a0b0; --blue: #58c4dd; --green: #83c167;
    --yellow: #f4d345; --red: #fc6255;
    --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; background: var(--bg); color: var(--ink); font: 14px/1.5 var(--sans); }
  a { color: var(--blue); text-decoration: none; }
  a:hover { text-decoration: underline; }
  code, .mono { font: 12px var(--mono); }
  code { background: #232730; padding: 1px 5px; border-radius: 4px; color: #d8e5f5; }
  .top { padding: 24px 28px 18px; border-bottom: 1px solid var(--line); background: linear-gradient(180deg, #13161b 0%, var(--bg) 100%); }
  .top h1 { margin: 0 0 6px; font-size: 22px; letter-spacing: -0.02em; }
  .subtitle { color: var(--muted); font-size: 13px; margin: 0 0 16px; }
  .stats { display: flex; flex-wrap: wrap; gap: 10px; }
  .stat { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 8px 12px; min-width: 112px; }
  .stat-val { display: block; font: 700 18px/1.2 var(--mono); }
  .stat-val--blue { color: var(--blue); }
  .stat-val--green { color: var(--green); }
  .stat-val--yellow { color: var(--yellow); }
  .stat-val--red { color: var(--red); }
  .stat-lbl { font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
  .main { max-width: 1600px; margin: 0 auto; padding: 20px 28px 60px; display: flex; flex-direction: column; gap: 22px; }
  h2 { margin: 0 0 10px; font-size: 17px; }
  .users-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(360px, 1fr)); gap: 12px; }
  .user-card { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 12px 14px; display: flex; flex-direction: column; gap: 8px; }
  .user-card__head { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
  .uid { font: 700 14px var(--mono); color: var(--blue); margin-right: 6px; }
  .chips { display: flex; gap: 4px; flex-wrap: wrap; }
  .user-card__puzzle p { margin: 4px 0 0; font-size: 13px; color: #d5dbe6; }
  .user-card__meta { display: flex; flex-direction: column; gap: 2px; font-size: 12px; color: var(--muted); }
  .mono-sm { font: 11.5px var(--mono); color: var(--muted); }
  .muted-sm { font-size: 12px; color: var(--muted); }
  .steps summary { cursor: pointer; font: 12px var(--mono); color: var(--blue); }
  .steps table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 11.5px; }
  .steps th, .steps td { border-top: 1px solid var(--line); padding: 4px 6px; text-align: left; vertical-align: top; }
  .toolbar { position: sticky; top: 0; z-index: 20; display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 10px 0; background: rgba(14, 15, 17, 0.94); backdrop-filter: blur(8px); border-bottom: 1px solid var(--line); }
  .group { display: flex; align-items: center; gap: 4px; }
  .group-lbl { font: 11px var(--mono); color: var(--muted); margin-right: 4px; text-transform: uppercase; }
  .pill { border: 1px solid var(--line); background: var(--panel); color: var(--muted); font: 12px var(--mono); padding: 4px 10px; border-radius: 999px; cursor: pointer; }
  .pill.is-on { background: color-mix(in srgb, var(--blue) 18%, var(--panel)); border-color: var(--blue); color: var(--ink); }
  .search { margin-left: auto; min-width: 220px; background: var(--panel); border: 1px solid var(--line); border-radius: 8px; color: var(--ink); font: 12.5px var(--mono); padding: 6px 10px; }
  .card { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; overflow: hidden; margin-top: 12px; }
  .card.is-hidden { display: none; }
  .card-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; padding: 12px 16px; background: var(--panel-2); border-bottom: 1px solid var(--line); }
  .card-title, .card-meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .fid { font: 700 15px var(--mono); color: var(--blue); }
  .interaction { font-weight: 600; }
  .sev, .badge, .status, .tag, .sha { font: 11px var(--mono); padding: 2px 7px; border-radius: 4px; }
  .sev--high, .status--open, .badge--red { background: rgba(252,98,85,.18); color: var(--red); border: 1px solid rgba(252,98,85,.4); }
  .sev--med, .status--question, .badge--yellow { background: rgba(244,211,69,.15); color: var(--yellow); border: 1px solid rgba(244,211,69,.4); }
  .sev--low, .badge--blue { background: rgba(88,196,221,.15); color: var(--blue); border: 1px solid rgba(88,196,221,.35); }
  .status--fixed, .badge--green { background: rgba(131,193,103,.16); color: var(--green); border: 1px solid rgba(131,193,103,.38); }
  .tag { color: var(--muted); border: 1px solid var(--line); }
  .sha { background: #262b36; color: #d8e5f5; }
  .card-body { padding: 14px 16px; display: flex; flex-direction: column; gap: 8px; }
  .desc { font-size: 13px; color: #cfd5e0; }
  .q-box { background: rgba(244,211,69,.08); border: 1px solid rgba(244,211,69,.32); border-radius: 8px; padding: 10px 12px; font-size: 13px; }
  .q-box ul { margin: 6px 0 0; padding-left: 18px; }
  .pair { border: 1px solid var(--line); border-radius: 10px; overflow: hidden; background: #101216; margin-top: 4px; }
  .pair-head { display: flex; align-items: center; justify-content: space-between; padding: 6px 10px; background: #171a20; border-bottom: 1px solid var(--line); }
  .pair-label { font: 600 11px var(--mono); color: var(--muted); text-transform: uppercase; }
  .pair-actions { display: flex; gap: 6px; }
  .btn-sync { font: 11.5px var(--mono); color: var(--ink); background: #232833; border: 1px solid #353c4c; border-radius: 6px; padding: 3px 8px; cursor: pointer; }
  .pair-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 1px; background: var(--line); }
  @media (max-width: 900px) { .pair-grid { grid-template-columns: 1fr; } }
  .pane { background: #0c0e11; display: flex; flex-direction: column; min-width: 0; }
  .pane-head { display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-bottom: 1px solid #1e222a; font-size: 11.5px; }
  .meta { font: 11px var(--mono); color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .video-wrap { aspect-ratio: 16 / 10; background: #07080a; display: flex; align-items: center; justify-content: center; }
  .video-wrap--mobile { aspect-ratio: 9 / 12; max-height: 520px; }
  .video-wrap video { width: 100%; height: 100%; object-fit: contain; display: block; background: #000; }
  .placeholder { font: 12px var(--mono); color: #5c6578; padding: 24px; text-align: center; }
  .questions { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 16px 20px; }
  .q-item + .q-item { border-top: 1px solid var(--line); margin-top: 12px; padding-top: 12px; }
  .q-item h3 { margin: 0 0 6px; font-size: 15px; }
  .empty { display: none; padding: 24px; text-align: center; color: var(--muted); font-family: var(--mono); }
</style>
</head>
<body>
  <header class="top">
    <h1>Manimator Virtual-User QA Report — ${esc(run?.runId || "run")}</h1>
    <p class="subtitle">6 independent virtual users · Base URL <code>${esc(run?.baseUrl || "")}</code> · HEAD <code>${esc(headSha || run?.gitSha || "unknown")}</code> · <a href="log.md">log.md</a> · <a href="questions.md">questions.md</a></p>
    <div class="stats">
      <div class="stat"><span class="stat-val ${status.complete ? "stat-val--green" : "stat-val--red"}">${status.complete ? "PASS" : "OPEN"}</span><span class="stat-lbl">Exit Gate</span></div>
      <div class="stat"><span class="stat-val stat-val--green">${status.shippedCount}/${status.totalUsers}</span><span class="stat-lbl">Shipped</span></div>
      <div class="stat"><span class="stat-val stat-val--green">${status.fixedIssues}</span><span class="stat-lbl">Fixed</span></div>
      <div class="stat"><span class="stat-val stat-val--yellow">${status.questionIssues}</span><span class="stat-lbl">Questions</span></div>
      <div class="stat"><span class="stat-val stat-val--red">${status.openIssues}</span><span class="stat-lbl">Open</span></div>
      <div class="stat"><span class="stat-val stat-val--blue">${beforeCount}/${afterCount}</span><span class="stat-lbl">Before/After Clips</span></div>
    </div>
  </header>
  <main class="main">
    <section>
      <h2>Virtual Users</h2>
      <div class="users-grid">${usersHtml}</div>
    </section>
    <section>
      <h2>Issues &amp; Before / After Clips (${issues.length})</h2>
      <nav class="toolbar">
        <div class="group" data-filter="sev">
          <span class="group-lbl">Severity</span>
          <button type="button" class="pill is-on" data-val="all">All</button>
          <button type="button" class="pill" data-val="high">HIGH</button>
          <button type="button" class="pill" data-val="med">MED</button>
          <button type="button" class="pill" data-val="low">LOW</button>
        </div>
        <div class="group" data-filter="status">
          <span class="group-lbl">Status</span>
          <button type="button" class="pill is-on" data-val="all">All</button>
          <button type="button" class="pill" data-val="fixed">Fixed</button>
          <button type="button" class="pill" data-val="question">Question</button>
          <button type="button" class="pill" data-val="open">Open</button>
        </div>
        <div class="group" data-filter="speed">
          <span class="group-lbl">Speed</span>
          <button type="button" class="pill" data-speed="0.25">0.25×</button>
          <button type="button" class="pill" data-speed="0.5">0.5×</button>
          <button type="button" class="pill is-on" data-speed="1">1×</button>
        </div>
        <input class="search" type="search" id="q" placeholder="Filter issues…">
      </nav>
      ${issuesHtml || `<div class="muted-sm" style="padding:16px 0">No issues logged.</div>`}
      <div class="empty" id="empty">No issues match the current filter.</div>
    </section>
    ${questionsHtml}
  </main>
<script>
  let sev = "all", st = "all", q = "", speed = 1
  const cards = [...document.querySelectorAll(".card")]
  const empty = document.getElementById("empty")
  const apply = () => {
    let shown = 0
    for (const c of cards) {
      const ok = (sev === "all" || c.dataset.sev === sev) && (st === "all" || c.dataset.status === st) && (!q || c.dataset.search.includes(q))
      c.classList.toggle("is-hidden", !ok)
      if (ok) shown++
    }
    if (empty) empty.style.display = cards.length && !shown ? "block" : "none"
  }
  for (const [key, set] of [["sev", v => { sev = v }], ["status", v => { st = v }]]) {
    document.querySelectorAll('[data-filter="' + key + '"] .pill').forEach(b => b.addEventListener("click", () => {
      document.querySelectorAll('[data-filter="' + key + '"] .pill').forEach(x => x.classList.remove("is-on"))
      b.classList.add("is-on"); set(b.dataset.val); apply()
    }))
  }
  document.querySelectorAll('[data-filter="speed"] .pill').forEach(b => b.addEventListener("click", () => {
    document.querySelectorAll('[data-filter="speed"] .pill').forEach(x => x.classList.remove("is-on"))
    b.classList.add("is-on"); speed = parseFloat(b.dataset.speed) || 1
    document.querySelectorAll("video").forEach(v => { v.playbackRate = speed })
  }))
  document.getElementById("q")?.addEventListener("input", e => { q = e.target.value.trim().toLowerCase(); apply() })
  document.addEventListener("click", e => {
    const btn = e.target.closest("[data-action]")
    if (!btn) return
    const vids = [...btn.closest(".pair").querySelectorAll("video")]
    const act = btn.dataset.action
    if (act === "sync") {
      vids.forEach(v => { v.pause(); v.currentTime = 0; v.playbackRate = speed })
      requestAnimationFrame(() => vids.forEach(v => v.play().catch(() => {})))
    } else if (act === "pause") vids.forEach(v => v.pause())
    else if (act === "restart") vids.forEach(v => { v.currentTime = 0 })
  })
</script>
</body>
</html>
`
}

export function syncRunReports(runDir) {
  const run = loadRun(runDir)
  const activities = loadActivities(runDir)
  const issues = loadIssues(runDir)
  const clipSizes = listClipFiles(runDir)
  const headSha = currentGitSha()
  const exitStatus = evaluateExitCriteria({
    run,
    activities,
    issues,
    existingClips: new Set(clipSizes.keys()),
  })

  const logPath = path.join(runDir, "log.md")
  const questionsPath = path.join(runDir, "questions.md")
  const reportPath = path.join(runDir, "report.html")

  atomicWriteFile(logPath, renderLogMarkdown({ run, activities, issues, exitStatus, headSha }))
  atomicWriteFile(questionsPath, renderQuestionsMarkdown({ run, issues }))
  atomicWriteFile(reportPath, renderReportHtml({ run, activities, issues, clipSizes, exitStatus, headSha }))

  return { logPath, questionsPath, reportPath, exitStatus }
}
