import fs from "node:fs"
import path from "node:path"
import { AUDIT_DIR, CLIPS_DIR, currentGitSha } from "./env.mjs"
import { SCENARIOS } from "./scenarios.mjs"

const esc = s =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")

const mdInline = s => {
  let out = esc(s)
  out = out.replace(/`([^`]+)`/g, "<code>$1</code>")
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>')
  return out
}

function readManifestRefs(clipsDir, phase) {
  const map = new Map()
  const p = path.join(clipsDir, `manifest-${phase}.json`)
  if (!fs.existsSync(p)) return map
  try {
    const items = JSON.parse(fs.readFileSync(p, "utf8"))
    for (const it of items) {
      if (it?.id && it?.ref) map.set(it.id, it.ref)
    }
  } catch {}
  return map
}

function parseLogMd(logPath) {
  const md = fs.readFileSync(logPath, "utf8")
  const findings = []
  const openQuestions = []
  let section = null

  for (const line of md.split("\n")) {
    if (line.startsWith("## Findings")) { section = "findings"; continue }
    if (line.startsWith("## Open Questions")) { section = "questions"; continue }
    if (line.startsWith("## ")) { section = null; continue }

    if (section === "findings" && line.startsWith("|")) {
      if (/^\|\s*---/.test(line) || /^\|\s*ID\s*\|/.test(line)) continue
      const cells = line.split("|").slice(1, -1).map(c => c.trim())
      if (cells.length < 7) continue
      const id = cells[0].replace(/\*|`/g, "").trim()
      const severity = cells[1].replace(/\*|`/g, "").trim()
      const interaction = cells[2]
      const viewport = cells[3]
      const symptom = cells[4]
      const rootCause = cells[5]
      const status = cells[6]
      const commitRaw = cells[7] || ""
      const commits = [...commitRaw.matchAll(/`([0-9a-f]{7,12})`/g)].map(m => m[1])
      findings.push({ id, severity, interaction, viewport, symptom, rootCause, status, commits })
    } else if (section === "questions" && /^\d+\.\s+/.test(line)) {
      openQuestions.push(line.replace(/^\d+\.\s+/, ""))
    }
  }
  return { findings, openQuestions }
}

function synthesizeFromReport(reportPath, clipFiles) {
  let reportResults = new Map()
  if (reportPath && fs.existsSync(reportPath)) {
    try {
      const data = JSON.parse(fs.readFileSync(reportPath, "utf8"))
      for (const r of data.results || []) reportResults.set(r.id, r)
    } catch {}
  }

  const baseGroups = new Map()
  for (const s of SCENARIOS) {
    const base = s.id.split("-")[0]
    if (!baseGroups.has(base)) baseGroups.set(base, [])
    baseGroups.get(base).push(s)
  }

  const findings = []
  for (const [base, list] of baseGroups) {
    const rep = list.map(s => reportResults.get(s.id)).filter(Boolean)
    const allFindings = rep.flatMap(r => r.findings || [])
    const hasHigh = allFindings.some(f => f.severity === "high")
    const hasMed = allFindings.some(f => f.severity === "med")
    const hasClip = list.some(s => clipFiles.has(`${s.id}-before.mp4`) || clipFiles.has(`${s.id}-after.mp4`))
    if (!hasClip && rep.length === 0) continue
    const severity = hasHigh ? "HIGH" : hasMed ? "MED" : allFindings.length ? "LOW" : "LOW"
    const vps = [...new Set(list.map(s => s.vp))].join(", ")
    const status = rep.length === 0
      ? "recorded"
      : allFindings.length === 0 && rep.every(r => !r.error && !(r.consoleErrors?.length))
        ? "fixed"
        : "open"
    findings.push({
      id: base,
      severity,
      interaction: list[0].title,
      viewport: vps,
      symptom: allFindings.length
        ? allFindings.slice(0, 3).map(f => `[${f.kind}] ${f.msg}`).join("; ")
        : "Clean telemetry pass (0 anomalies detected).",
      rootCause: list[0].group,
      status,
      commits: [],
    })
  }
  return { findings, openQuestions: [] }
}

export function buildGallery({
  auditDir = AUDIT_DIR,
  logPath = path.join(auditDir, "log.md"),
  clipsDir = CLIPS_DIR,
  reportPath = path.join(auditDir, "report.json"),
  outHtml = path.join(auditDir, "log.html"),
} = {}) {
  fs.mkdirSync(path.dirname(outHtml), { recursive: true })
  const clipFiles = fs.existsSync(clipsDir)
    ? new Set(fs.readdirSync(clipsDir).filter(f => f.endsWith(".mp4")))
    : new Set()

  const beforeRefs = readManifestRefs(clipsDir, "before")
  const afterRefs = readManifestRefs(clipsDir, "after")
  const { findings, openQuestions } = fs.existsSync(logPath)
    ? parseLogMd(logPath)
    : synthesizeFromReport(reportPath, clipFiles)

  const variantsById = new Map()
  for (const f of clipFiles) {
    const m = /^([A-Z]\d+(?:-[a-z0-9]+)*)-(before|after)\.mp4$/.exec(f)
    if (!m) continue
    const fullId = m[1]
    const baseId = fullId.split("-")[0]
    if (!variantsById.has(baseId)) variantsById.set(baseId, new Set())
    variantsById.get(baseId).add(fullId)
  }

  const fileSizeLabel = name => {
    const p = path.join(clipsDir, name)
    if (!fs.existsSync(p)) return null
    return `${Math.round(fs.statSync(p).size / 1024)} KB`
  }

  const headSha = currentGitSha()
  let beforeCount = 0
  let afterCount = 0
  for (const f of clipFiles) {
    if (f.endsWith("-before.mp4")) beforeCount++
    if (f.endsWith("-after.mp4")) afterCount++
  }
  const fixedCount = findings.filter(f => /^fixed/i.test(f.status)).length
  const relClips = path.relative(path.dirname(outHtml), clipsDir).replace(/\\/g, "/") || "clips"

  const cardsHtml = findings
    .map(f => {
      const vars = [...(variantsById.get(f.id) ?? new Set([f.id]))].sort((a, b) => {
        if (a === f.id) return -1
        if (b === f.id) return 1
        return a.localeCompare(b)
      })
      const vpTags = f.viewport.split(",").map(s => s.trim()).filter(Boolean)
      const vpAttr = vpTags.join(" ").toLowerCase()
      const sevClass = f.severity.toLowerCase()
      const statusClass = /^fixed/i.test(f.status) ? "fixed" : /^investigating/i.test(f.status) ? "investigating" : "open"
      const shaPills = f.commits.map(c => `<span class="sha">${esc(c)}</span>`).join("")
      const vpPills = vpTags.map(v => `<span class="tag">${esc(v)}</span>`).join("")

      const pairsHtml = vars
        .map(vid => {
          const bName = `${vid}-before.mp4`
          const aName = `${vid}-after.mp4`
          const hasB = clipFiles.has(bName)
          const hasA = clipFiles.has(aName)
          const bSize = fileSizeLabel(bName)
          const aSize = fileSizeLabel(aName)
          const bRef = beforeRefs.get(vid) || (f.id === "F18" ? "fdffa64" : /^F4[3-9]$/.test(f.id) ? "22507bc" : "before")
          const aRef = afterRefs.get(vid) || headSha
          const label = vid === f.id ? "Primary" : vid.slice(f.id.length + 1)
          const isMobile = /mobile/i.test(vid)
          const mediaClass = isMobile ? "video-wrap video-wrap--mobile" : "video-wrap"
          return `
        <div class="pair" data-vid="${esc(vid)}">
          <div class="pair-head">
            <span class="pair-label">${esc(label)}</span>
            <div class="pair-actions">
              ${hasB && hasA ? `<button type="button" class="btn-sync" data-action="sync">▶ Sync Play</button><button type="button" class="btn-sync" data-action="pause">⏸ Pause</button><button type="button" class="btn-sync" data-action="restart">↺ 0s</button>` : ""}
            </div>
          </div>
          <div class="pair-grid">
            <div class="pane pane--before">
              <div class="pane-head">
                <span class="badge badge--before">BEFORE</span>
                <span class="meta">${hasB ? `${esc(bRef)} · ${bSize} · <a href="${esc(relClips)}/${esc(bName)}">${esc(bName)}</a>` : "not recorded yet"}</span>
              </div>
              <div class="${mediaClass}">
                ${hasB ? `<video controls loop muted playsinline preload="metadata" src="${esc(relClips)}/${esc(bName)}"></video>` : `<div class="placeholder">No before clip yet</div>`}
              </div>
            </div>
            <div class="pane pane--after">
              <div class="pane-head">
                <span class="badge badge--after">AFTER</span>
                <span class="meta">${hasA ? `${esc(aRef)} · ${aSize} · <a href="${esc(relClips)}/${esc(aName)}">${esc(aName)}</a>` : "pending after clip"}</span>
              </div>
              <div class="${mediaClass}">
                ${hasA ? `<video controls loop muted playsinline preload="metadata" src="${esc(relClips)}/${esc(aName)}"></video>` : `<div class="placeholder">Pending after clip…</div>`}
              </div>
            </div>
          </div>
        </div>`
        })
        .join("\n")

      return `
    <article class="card" id="${esc(f.id)}" data-sev="${esc(sevClass)}" data-vp="${esc(vpAttr)}" data-search="${esc((f.id + " " + f.interaction + " " + f.symptom + " " + f.rootCause + " " + f.commits.join(" ")).toLowerCase())}">
      <header class="card-head">
        <div class="card-title">
          <a class="fid" href="#${esc(f.id)}">${esc(f.id)}</a>
          <span class="sev sev--${esc(sevClass)}">${esc(f.severity)}</span>
          <span class="interaction">${mdInline(f.interaction)}</span>
        </div>
        <div class="card-meta">
          ${vpPills}
          <span class="status status--${statusClass}">${mdInline(f.status.replace(/\s*\(.*\)\s*$/, ""))}</span>
          ${shaPills}
        </div>
      </header>
      <div class="card-body">
        <div class="desc"><strong>Symptom:</strong> ${mdInline(f.symptom)}</div>
        <div class="desc"><strong>Root cause / group:</strong> ${mdInline(f.rootCause)}</div>
        ${pairsHtml}
      </div>
    </article>`
    })
    .join("\n")

  const questionsSection = openQuestions.length
    ? `<section class="questions" id="open-questions">
      <h2>Open Questions</h2>
      <ol>${openQuestions.map(q => `<li>${mdInline(q)}</li>`).join("\n")}</ol>
    </section>`
    : ""

  const sourceLabel = fs.existsSync(logPath)
    ? `<a href="${esc(path.basename(logPath))}">${esc(path.basename(logPath))}</a>`
    : `report.json + SCENARIOS`

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Manimator Transition Audit — Before / After Gallery</title>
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
  code { font: 12px var(--mono); background: #232730; padding: 1px 5px; border-radius: 4px; color: #d8e5f5; }
  .top { padding: 24px 28px 18px; border-bottom: 1px solid var(--line); background: linear-gradient(180deg, #13161b 0%, var(--bg) 100%); }
  .top h1 { margin: 0 0 6px; font-size: 22px; letter-spacing: -0.02em; }
  .subtitle { color: var(--muted); font-size: 13px; margin: 0 0 16px; }
  .stats { display: flex; flex-wrap: wrap; gap: 10px; }
  .stat { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 8px 12px; display: flex; flex-direction: column; min-width: 112px; }
  .stat-val { font: 700 18px/1.2 var(--mono); color: var(--ink); }
  .stat-val--blue { color: var(--blue); }
  .stat-val--green { color: var(--green); }
  .stat-lbl { font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
  .toolbar { position: sticky; top: 0; z-index: 20; display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 10px 28px; background: rgba(14, 15, 17, 0.92); backdrop-filter: blur(10px); border-bottom: 1px solid var(--line); }
  .group { display: flex; align-items: center; gap: 4px; }
  .group-lbl { font: 11px var(--mono); color: var(--muted); margin-right: 4px; text-transform: uppercase; }
  .pill { border: 1px solid var(--line); background: var(--panel); color: var(--muted); font: 12px var(--mono); padding: 4px 10px; border-radius: 999px; cursor: pointer; transition: border-color .15s, color .15s, background .15s; }
  .pill:hover { color: var(--ink); border-color: #414858; }
  .pill.is-on { background: color-mix(in srgb, var(--blue) 18%, var(--panel)); border-color: var(--blue); color: var(--ink); }
  .search { margin-left: auto; min-width: 220px; max-width: 340px; flex: 1; background: var(--panel); border: 1px solid var(--line); border-radius: 8px; color: var(--ink); font: 12.5px var(--mono); padding: 6px 10px; outline: none; }
  .search:focus { border-color: var(--blue); }
  .main { max-width: 1600px; margin: 0 auto; padding: 20px 28px 60px; display: flex; flex-direction: column; gap: 16px; }
  .card { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; overflow: hidden; scroll-margin-top: 72px; }
  .card.is-hidden { display: none; }
  .card-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; padding: 12px 16px; background: var(--panel-2); border-bottom: 1px solid var(--line); }
  .card-title { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .fid { font: 700 15px var(--mono); color: var(--blue); }
  .interaction { font-weight: 600; color: var(--ink); }
  .card-meta { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .sev { font: 700 10.5px var(--mono); padding: 2px 7px; border-radius: 4px; letter-spacing: .04em; }
  .sev--high { background: rgba(252, 98, 85, .18); color: var(--red); border: 1px solid rgba(252, 98, 85, .45); }
  .sev--med { background: rgba(244, 211, 69, .15); color: var(--yellow); border: 1px solid rgba(244, 211, 69, .4); }
  .sev--low { background: rgba(88, 196, 221, .14); color: var(--blue); border: 1px solid rgba(88, 196, 221, .35); }
  .tag { font: 11px var(--mono); color: var(--muted); border: 1px solid var(--line); border-radius: 4px; padding: 1px 6px; }
  .status { font: 11px var(--mono); padding: 2px 7px; border-radius: 4px; }
  .status--fixed { background: rgba(131, 193, 103, .16); color: var(--green); border: 1px solid rgba(131, 193, 103, .38); }
  .status--investigating { background: rgba(244, 211, 69, .14); color: var(--yellow); border: 1px solid rgba(244, 211, 69, .35); }
  .status--open { background: rgba(252, 98, 85, .14); color: var(--red); border: 1px solid rgba(252, 98, 85, .35); }
  .sha { font: 11px var(--mono); color: #cdd6e6; background: #262b36; padding: 2px 6px; border-radius: 4px; }
  .card-body { padding: 14px 16px; display: flex; flex-direction: column; gap: 10px; }
  .desc { font-size: 13px; color: #cfd5e0; }
  .desc strong { color: var(--ink); }
  .pair { border: 1px solid var(--line); border-radius: 10px; overflow: hidden; background: #101216; margin-top: 4px; }
  .pair-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 10px; background: #171a20; border-bottom: 1px solid var(--line); }
  .pair-label { font: 600 11px var(--mono); color: var(--muted); text-transform: uppercase; letter-spacing: .05em; }
  .pair-actions { display: flex; gap: 6px; }
  .btn-sync { font: 11.5px var(--mono); color: var(--ink); background: #232833; border: 1px solid #353c4c; border-radius: 6px; padding: 3px 8px; cursor: pointer; }
  .btn-sync:hover { border-color: var(--blue); color: var(--blue); }
  .pair-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 1px; background: var(--line); }
  @media (max-width: 900px) { .pair-grid { grid-template-columns: 1fr; } }
  .pane { background: #0c0e11; display: flex; flex-direction: column; min-width: 0; }
  .pane-head { display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-bottom: 1px solid #1e222a; font-size: 11.5px; }
  .badge { font: 700 10px var(--mono); padding: 2px 6px; border-radius: 4px; letter-spacing: .05em; }
  .badge--before { background: rgba(252, 98, 85, .2); color: var(--red); }
  .badge--after { background: rgba(131, 193, 103, .2); color: var(--green); }
  .meta { font: 11px var(--mono); color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .video-wrap { aspect-ratio: 16 / 10; background: #07080a; display: flex; align-items: center; justify-content: center; overflow: hidden; }
  .video-wrap--mobile { aspect-ratio: 9 / 12; max-height: 520px; }
  .video-wrap video { width: 100%; height: 100%; object-fit: contain; display: block; background: #000; }
  .placeholder { font: 12px var(--mono); color: #5c6578; padding: 24px; text-align: center; }
  .questions { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 16px 20px; margin-top: 8px; }
  .questions h2 { margin: 0 0 10px; font-size: 16px; }
  .questions ol { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 8px; color: #cfd5e0; font-size: 13px; }
  .empty { display: none; text-align: center; padding: 48px; color: var(--muted); font-family: var(--mono); }
</style>
</head>
<body>
  <header class="top">
    <h1>Manimator Transition Audit</h1>
    <p class="subtitle">Side-by-side 60fps H.264 before/after recordings (HEAD <code>${esc(headSha)}</code>) · Generated ${esc(new Date().toISOString().replace("T", " ").slice(0, 19))} UTC · Source: ${sourceLabel}</p>
    <div class="stats">
      <div class="stat"><span class="stat-val">${findings.length}</span><span class="stat-lbl">Items</span></div>
      <div class="stat"><span class="stat-val stat-val--green">${fixedCount}</span><span class="stat-lbl">Clean / Fixed</span></div>
      <div class="stat"><span class="stat-val stat-val--blue">${beforeCount}</span><span class="stat-lbl">Before Clips</span></div>
      <div class="stat"><span class="stat-val stat-val--blue">${afterCount}</span><span class="stat-lbl">After Clips</span></div>
    </div>
  </header>
  <nav class="toolbar">
    <div class="group" data-filter="sev">
      <span class="group-lbl">Severity</span>
      <button type="button" class="pill is-on" data-val="all">All</button>
      <button type="button" class="pill" data-val="high">HIGH</button>
      <button type="button" class="pill" data-val="med">MED</button>
      <button type="button" class="pill" data-val="low">LOW</button>
    </div>
    <div class="group" data-filter="vp">
      <span class="group-lbl">Viewport</span>
      <button type="button" class="pill is-on" data-val="all">All</button>
      <button type="button" class="pill" data-val="desktop">Desktop</button>
      <button type="button" class="pill" data-val="mobile">Mobile</button>
      <button type="button" class="pill" data-val="reduced">Reduced</button>
    </div>
    <div class="group" data-filter="speed">
      <span class="group-lbl">Speed</span>
      <button type="button" class="pill" data-speed="0.25">0.25×</button>
      <button type="button" class="pill" data-speed="0.5">0.5×</button>
      <button type="button" class="pill is-on" data-speed="1">1×</button>
    </div>
    <input class="search" type="search" id="q" placeholder="Filter by ID, symptom, SHA…">
  </nav>
  <main class="main">
    ${cardsHtml}
    <div class="empty" id="empty">No items match the current filter.</div>
    ${questionsSection}
  </main>
<script>
  let sev = "all", vp = "all", q = "", speed = 1
  const cards = [...document.querySelectorAll(".card")]
  const empty = document.getElementById("empty")
  const applyFilter = () => {
    let shown = 0
    for (const c of cards) {
      const okSev = sev === "all" || c.dataset.sev === sev
      const okVp = vp === "all" || c.dataset.vp.includes(vp)
      const okQ = !q || c.dataset.search.includes(q)
      const show = okSev && okVp && okQ
      c.classList.toggle("is-hidden", !show)
      if (show) shown++
    }
    empty.style.display = shown ? "none" : "block"
  }
  document.querySelectorAll('[data-filter="sev"] .pill').forEach(b =>
    b.addEventListener("click", () => {
      document.querySelectorAll('[data-filter="sev"] .pill').forEach(x => x.classList.remove("is-on"))
      b.classList.add("is-on"); sev = b.dataset.val; applyFilter()
    })
  )
  document.querySelectorAll('[data-filter="vp"] .pill').forEach(b =>
    b.addEventListener("click", () => {
      document.querySelectorAll('[data-filter="vp"] .pill').forEach(x => x.classList.remove("is-on"))
      b.classList.add("is-on"); vp = b.dataset.val; applyFilter()
    })
  )
  document.querySelectorAll('[data-filter="speed"] .pill').forEach(b =>
    b.addEventListener("click", () => {
      document.querySelectorAll('[data-filter="speed"] .pill').forEach(x => x.classList.remove("is-on"))
      b.classList.add("is-on"); speed = parseFloat(b.dataset.speed) || 1
      document.querySelectorAll("video").forEach(v => { v.playbackRate = speed })
    })
  )
  document.getElementById("q").addEventListener("input", e => { q = e.target.value.trim().toLowerCase(); applyFilter() })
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
  document.querySelectorAll("video").forEach(v => v.addEventListener("loadedmetadata", () => { v.playbackRate = speed }))
</script>
</body>
</html>`

  fs.writeFileSync(outHtml, html)
  return { outHtml, findings: findings.length, beforeCount, afterCount }
}
