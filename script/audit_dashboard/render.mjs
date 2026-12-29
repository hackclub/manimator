const esc = s =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")

function safeJsonForScript(obj) {
  return JSON.stringify(obj)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029")
}

export function renderDashboardHtml(overview) {
  const initialJson = safeJsonForScript(overview)
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<title>Manimator Audit Dashboard</title>
<style>
  :root {
    --bg: #0e0f11;
    --panel: #16181d;
    --panel-2: #1d2027;
    --line: #2a2e38;
    --ink: #eceef2;
    --muted: #98a0b0;
    --blue: #58c4dd;
    --green: #83c167;
    --yellow: #f4d345;
    --red: #fc6255;
    --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    background: var(--bg);
    color: var(--ink);
    font: 14px/1.5 var(--sans);
  }
  a { color: var(--blue); text-decoration: none; }
  a:hover { text-decoration: underline; }
  code, .mono { font: 12px var(--mono); }
  code {
    background: #232730;
    padding: 1px 5px;
    border-radius: 4px;
    color: #d8e5f5;
  }
  .top {
    padding: 20px 28px 16px;
    border-bottom: 1px solid var(--line);
    background: linear-gradient(180deg, #13161b 0%, var(--bg) 100%);
  }
  .top-row {
    max-width: 1560px;
    margin: 0 auto;
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
  }
  .brand h1 {
    margin: 0;
    font-size: 21px;
    letter-spacing: -0.02em;
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }
  .subtitle {
    margin: 4px 0 0;
    font-size: 12.5px;
    color: var(--muted);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  .controls {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .btn {
    font: 12px var(--mono);
    color: var(--ink);
    background: var(--panel-2);
    border: 1px solid #353c4c;
    border-radius: 7px;
    padding: 6px 11px;
    cursor: pointer;
    transition: border-color 160ms ease, color 160ms ease, background 160ms ease;
  }
  .btn:hover { border-color: var(--blue); color: var(--blue); }
  .btn--link { display: inline-flex; align-items: center; gap: 5px; text-decoration: none; }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font: 11px var(--mono);
    padding: 3px 8px;
    border-radius: 999px;
    border: 1px solid var(--line);
    background: var(--panel);
    color: var(--muted);
    white-space: nowrap;
    transition: background 180ms ease, border-color 180ms ease, color 180ms ease;
  }
  .pill--blue { background: rgba(88, 196, 221, .14); border-color: rgba(88, 196, 221, .4); color: var(--blue); }
  .pill--green { background: rgba(131, 193, 103, .14); border-color: rgba(131, 193, 103, .4); color: var(--green); }
  .pill--yellow { background: rgba(244, 211, 69, .14); border-color: rgba(244, 211, 69, .4); color: var(--yellow); }
  .pill--red { background: rgba(252, 98, 85, .15); border-color: rgba(252, 98, 85, .42); color: var(--red); }
  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: currentColor;
  }
  .dot--pulse { animation: pulse 2s ease-in-out infinite; }
  @keyframes pulse {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.4; }
  }
  .main {
    max-width: 1560px;
    margin: 0 auto;
    padding: 18px 28px 64px;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }
  .grid-2 {
    display: grid;
    grid-template-columns: 1.15fr 0.85fr;
    gap: 16px;
  }
  @media (max-width: 1020px) {
    .grid-2 { grid-template-columns: 1fr; }
    .top, .main { padding-left: 16px; padding-right: 16px; }
  }
  .panel {
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 12px;
    overflow: hidden;
  }
  .panel-head {
    padding: 12px 16px;
    background: var(--panel-2);
    border-bottom: 1px solid var(--line);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }
  .panel-head h2 {
    margin: 0;
    font-size: 15px;
    letter-spacing: -0.01em;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .panel-body {
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .stats {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }
  .stat {
    background: #121419;
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 8px 12px;
    min-width: 106px;
  }
  .stat-val {
    display: block;
    font: 700 18px/1.2 var(--mono);
  }
  .stat-lbl {
    font-size: 10.5px;
    color: var(--muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .c-blue { color: var(--blue); }
  .c-green { color: var(--green); }
  .c-yellow { color: var(--yellow); }
  .c-red { color: var(--red); }
  .c-muted { color: var(--muted); }
  .row-wrap {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  .slots {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
    gap: 8px;
  }
  .slot {
    border: 1px solid var(--line);
    background: #121419;
    border-radius: 8px;
    padding: 8px 10px;
    font: 11.5px var(--mono);
    transition: border-color 180ms ease, background 180ms ease, box-shadow 180ms ease;
  }
  .slot--active {
    border-color: rgba(88, 196, 221, .6);
    background: rgba(88, 196, 221, .09);
    box-shadow: 0 0 0 1px rgba(88, 196, 221, .16) inset;
  }
  .slot--stale {
    border-color: rgba(244, 211, 69, .45);
    background: rgba(244, 211, 69, .08);
  }
  .slot-top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 3px; }
  .bar {
    height: 8px;
    border-radius: 999px;
    background: #232730;
    overflow: hidden;
  }
  .bar > span {
    display: block;
    height: 100%;
    background: linear-gradient(90deg, var(--blue), var(--green));
    border-radius: 999px;
    transition: width 260ms ease;
  }
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
    gap: 10px;
  }
  .card {
    background: #121419;
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 11px 12px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .card-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }
  .card p { margin: 0; font-size: 12.5px; color: #cfd5e0; }
  .q-card {
    background: rgba(244, 211, 69, .06);
    border: 1px solid rgba(244, 211, 69, .3);
    border-radius: 10px;
    padding: 11px 13px;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .q-card ul { margin: 4px 0 0; padding-left: 18px; font-size: 12.5px; color: #d5dbe6; }
  .table-wrap { overflow-x: auto; }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12.5px;
  }
  th, td {
    border-top: 1px solid var(--line);
    padding: 7px 9px;
    text-align: left;
    vertical-align: top;
  }
  th {
    border-top: none;
    color: var(--muted);
    font: 600 11px var(--mono);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .empty {
    font: 12px var(--mono);
    color: var(--muted);
    padding: 8px 0;
  }
  .shards {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .shard {
    border: 1px solid var(--line);
    background: #121419;
    border-radius: 8px;
    padding: 6px 10px;
    font: 11.5px var(--mono);
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .shard--ok { border-color: rgba(131, 193, 103, .42); }
  .shard--fail { border-color: rgba(252, 98, 85, .5); }
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after {
      animation: none !important;
      transition: none !important;
    }
  }
</style>
</head>
<body>
  <header class="top">
    <div class="top-row">
      <div class="brand">
        <h1>Manimator Audit Dashboard <span id="overall-badge" class="pill pill--blue"><span class="dot"></span>Loading</span></h1>
        <p class="subtitle" id="header-sub"></p>
      </div>
      <div class="controls">
        <span id="poll-badge" class="pill pill--green"><span class="dot dot--pulse"></span>Live 4s</span>
        <button type="button" class="btn" id="btn-toggle-poll">Pause</button>
        <button type="button" class="btn" id="btn-refresh">Refresh now</button>
      </div>
    </div>
  </header>

  <main class="main" id="app"></main>

<script>
const INITIAL = ${initialJson};
let state = INITIAL;
let polling = true;
let timer = null;

function esc(v) {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fmtBytes(bytes) {
  if (!bytes) return "0 B";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

function fmtTime(iso) {
  if (!iso) return "—";
  return String(iso).replace("T", " ").slice(0, 19) + " UTC";
}

function pill(label, tone = "") {
  return '<span class="pill' + (tone ? ' pill--' + tone : '') + '">' + esc(label) + '</span>';
}

function renderPipeline(p) {
  const hooks = Object.entries(p.hooks || {})
    .map(([k, on]) => pill(k + "=" + (on ? "on" : "off"), on ? "green" : "red"))
    .join("");
  const preview = p.planPreview;
  const previewHtml = preview
    ? '<div class="row-wrap">' +
        pill(preview.scopeMode + " " + preview.baseSha + ".." + preview.headSha, "blue") +
        pill(preview.changedFileCount + " files · " + preview.totalLines + " lines") +
        pill("transition: " + preview.transition.intensity + " (" + preview.transition.recommendedShards + ")", preview.transition.intensity === "skip" ? "" : "blue") +
        pill("virtual-user: " + preview.virtualUser.intensity + " (" + preview.virtualUser.recommendedAgents + ")", preview.virtualUser.intensity === "skip" ? "" : "blue") +
        pill("kb: " + preview.kb.intensity + " (" + preview.kb.recommendedAgents + ")", preview.kb.intensity === "skip" ? "" : "blue") +
      '</div>'
    : '<div class="empty">No diff plan preview available.</div>';

  return (
    '<section class="panel">' +
      '<div class="panel-head">' +
        '<h2>Pipeline &amp; Auto-Audit Hooks</h2>' +
        '<div class="row-wrap">' +
          pill("indy-main: " + (p.indyMain?.sha || "—"), "blue") +
          pill("indy-audit: " + (p.indyAudit?.sha || "—"), "blue") +
          pill("+" + p.auditAhead + " / -" + p.mainAhead + " vs indy-main", p.mainAhead > 0 ? "yellow" : "green") +
        '</div>' +
      '</div>' +
      '<div class="panel-body">' +
        '<div class="stats">' +
          '<div class="stat"><span class="stat-val c-blue">' + esc(p.lastAuditedSha || "none") + '</span><span class="stat-lbl">Last Audited</span></div>' +
          '<div class="stat"><span class="stat-val ' + (p.unauditedCommits > 0 ? "c-yellow" : "c-green") + '">' + esc(p.unauditedCommits) + '</span><span class="stat-lbl">Unaudited Commits</span></div>' +
          '<div class="stat"><span class="stat-val">' + esc(p.lastQueuedSha || "—") + '</span><span class="stat-lbl">Last Queued</span></div>' +
          '<div class="stat"><span class="stat-val">' + esc(p.aheadOfOriginMain ?? "—") + '</span><span class="stat-lbl">Ahead of origin/main</span></div>' +
        '</div>' +
        '<div class="row-wrap">' + hooks + '</div>' +
        previewHtml +
        '<div class="mono c-muted">Last triggered: ' + esc(fmtTime(p.lastTriggeredAt)) +
        (p.auditThreadId ? ' · Audit thread: <code>' + esc(p.auditThreadId) + '</code>' : '') + '</div>' +
      '</div>' +
    '</section>'
  );
}

function renderRuntime(r) {
  const memUsed = r.host.totalMemBytes - r.host.freeMemBytes;
  const memPct = r.host.totalMemBytes ? Math.round((memUsed / r.host.totalMemBytes) * 100) : 0;
  const slotsHtml = (r.slots || []).map(s => {
    const cls = s.state === "active" ? "slot slot--active" : s.state === "stale" ? "slot slot--stale" : "slot";
    const badge = s.state === "active" ? pill(s.owner || "busy", "blue") : s.state === "stale" ? pill("stale", "yellow") : pill("idle");
    const detail = s.state === "active" ? ("pid " + s.pid + " · " + s.ageSec + "s") : s.state === "stale" ? "stale lock" : "available";
    return '<div class="' + cls + '"><div class="slot-top"><strong>slot-' + esc(s.index) + '</strong>' + badge + '</div><div class="c-muted">' + esc(detail) + '</div></div>';
  }).join("");

  const tools = Object.entries(r.host.tools || {})
    .map(([k, ok]) => pill(k, ok ? "green" : "red"))
    .join("");

  return (
    '<section class="panel">' +
      '<div class="panel-head">' +
        '<h2>Browser Pool &amp; Host</h2>' +
        '<div class="row-wrap">' +
          pill(r.activeSlots + "/" + r.maxSlots + " active", r.activeSlots > 0 ? "blue" : "green") +
          pill("high-waiters: " + r.highWaiters, r.highWaiters > 0 ? "yellow" : "") +
        '</div>' +
      '</div>' +
      '<div class="panel-body">' +
        '<div class="slots">' + slotsHtml + '</div>' +
        '<div class="row-wrap">' +
          pill(r.host.cpus + " CPUs") +
          pill("load " + (r.host.loadAvg || []).join(" / ")) +
          pill("RAM " + fmtBytes(memUsed) + " / " + fmtBytes(r.host.totalMemBytes) + " (" + memPct + "%)") +
          pill(r.host.isRemote ? "remote mode" : "local mode", r.host.isRemote ? "green" : "") +
        '</div>' +
        '<div class="row-wrap">' + tools + '</div>' +
      '</div>' +
    '</section>'
  );
}

function renderOpenQuestions(qs) {
  const body = !qs.length
    ? '<div class="empty">No open questions across transition-audit, virtual-user-qa, kb-audit, or kb_comments.jsonl.</div>'
    : qs.map(q => {
        const opts = (q.options || []).length
          ? '<ul>' + q.options.map(o => '<li>' + esc(o) + '</li>').join("") + '</ul>'
          : '';
        const links = [];
        if (q.clipUrl) links.push('<a href="' + esc(q.clipUrl) + '" target="_blank" rel="noopener">Before clip</a>');
        if (q.linkUrl) links.push('<a href="' + esc(q.linkUrl) + '" target="_blank" rel="noopener">Open in report</a>');
        return (
          '<article class="q-card">' +
            '<div class="card-head">' +
              '<div class="row-wrap">' + pill(q.badge || q.source, "yellow") + pill(q.source) + '<strong>' + esc(q.title) + '</strong></div>' +
              '<div class="row-wrap mono">' + links.join(" · ") + '</div>' +
            '</div>' +
            '<p>' + esc(q.question) + '</p>' +
            opts +
          '</article>'
        );
      }).join("");

  return (
    '<section class="panel">' +
      '<div class="panel-head">' +
        '<h2>Open Questions Inbox</h2>' +
        pill(qs.length + " pending", qs.length > 0 ? "yellow" : "green") +
      '</div>' +
      '<div class="panel-body">' + body + '</div>' +
    '</section>'
  );
}

function renderTransitionAudit(ta) {
  const s = ta.summary || {};
  const tone = !ta.present ? "" : s.high > 0 || s.consoleErrors > 0 || s.errors > 0 ? "red" : s.med > 0 ? "yellow" : "green";
  const statusText = !ta.present ? "No run yet" : s.ok && s.errors === 0 && s.consoleErrors === 0 ? "PASS" : "ATTENTION";

  const shardsHtml = (ta.shards || []).length
    ? '<div class="shards">' + ta.shards.map(sh => {
        const cls = sh.ok && sh.consoleErrors === 0 && sh.errors === 0 ? "shard shard--ok" : "shard shard--fail";
        return '<div class="' + cls + '"><strong>S' + esc(sh.shard) + '</strong> ' +
          esc(sh.total) + 'f · H:' + esc(sh.high) + ' M:' + esc(sh.med) + ' L:' + esc(sh.low) +
          (sh.consoleErrors ? ' · E:' + esc(sh.consoleErrors) : '') + '</div>';
      }).join("") + '</div>'
    : '<div class="empty">No shard reports found in <code>tmp/transition-audit/</code> yet.</div>';

  const flaggedHtml = (ta.flagged || []).length
    ? '<div class="table-wrap"><table><thead><tr><th>ID</th><th>Viewport</th><th>Group</th><th>Findings / Errors</th></tr></thead><tbody>' +
      ta.flagged.map(f => {
        const notes = [
          ...(f.error ? ['ERROR: ' + f.error] : []),
          ...(f.consoleErrors || []).map(e => 'CONSOLE: ' + e),
          ...(f.findings || []).map(x => '[' + String(x.severity).toUpperCase() + ' ' + x.kind + '] @+' + x.t + 'ms: ' + x.msg),
        ].join(" | ");
        return '<tr><td class="mono"><strong>' + esc(f.id) + '</strong></td><td class="mono">' + esc(f.vp) +
          '</td><td class="mono">' + esc(f.group) + '</td><td>' + esc(notes) + '</td></tr>';
      }).join("") + '</tbody></table></div>'
    : (ta.present ? '<div class="empty c-green">0 flagged scenarios (all reported scenarios passed telemetry).</div>' : '');

  const actions = [];
  if (ta.galleryUrl) actions.push('<a class="btn btn--link" href="' + esc(ta.galleryUrl) + '" target="_blank" rel="noopener">Open Gallery</a>');
  if (ta.logMdUrl) actions.push('<a class="btn btn--link" href="' + esc(ta.logMdUrl) + '" target="_blank" rel="noopener">log.md</a>');

  return (
    '<section class="panel">' +
      '<div class="panel-head">' +
        '<h2>Transition Integrity Audit ' + pill(statusText, tone) + '</h2>' +
        '<div class="row-wrap">' + (ta.gitSha ? pill("SHA " + ta.gitSha) : "") + actions.join("") + '</div>' +
      '</div>' +
      '<div class="panel-body">' +
        '<div class="stats">' +
          '<div class="stat"><span class="stat-val">' + esc(s.total || 0) + '</span><span class="stat-lbl">Scenarios</span></div>' +
          '<div class="stat"><span class="stat-val c-green">' + esc(s.clean || 0) + '</span><span class="stat-lbl">Clean</span></div>' +
          '<div class="stat"><span class="stat-val ' + (s.high > 0 ? "c-red" : "c-green") + '">' + esc(s.high || 0) + '</span><span class="stat-lbl">High</span></div>' +
          '<div class="stat"><span class="stat-val ' + (s.med > 0 ? "c-yellow" : "") + '">' + esc(s.med || 0) + '</span><span class="stat-lbl">Med</span></div>' +
          '<div class="stat"><span class="stat-val c-blue">' + esc(s.low || 0) + '</span><span class="stat-lbl">Low</span></div>' +
          '<div class="stat"><span class="stat-val ' + (s.consoleErrors > 0 ? "c-red" : "") + '">' + esc(s.consoleErrors || 0) + '</span><span class="stat-lbl">Console Err</span></div>' +
          '<div class="stat"><span class="stat-val c-blue">' + esc(ta.clips.before) + ' / ' + esc(ta.clips.after) + '</span><span class="stat-lbl">Before / After</span></div>' +
          '<div class="stat"><span class="stat-val">' + esc(ta.sheetCount) + '</span><span class="stat-lbl">Sheets</span></div>' +
        '</div>' +
        shardsHtml +
        flaggedHtml +
        '<div class="mono c-muted">Source: ' + esc(ta.source) + ' · Updated: ' + esc(fmtTime(ta.generatedAt)) + ' · Clips size: ' + esc(fmtBytes(ta.clips.totalBytes)) + '</div>' +
      '</div>' +
    '</section>'
  );
}

function renderVirtualUserQa(vu) {
  const run = vu.latestRun;
  if (!run) {
    return (
      '<section class="panel">' +
        '<div class="panel-head"><h2>Virtual-User End-to-End QA ' + pill("No run yet") + '</h2></div>' +
        '<div class="panel-body"><div class="empty">No runs found under <code>tmp/virtual-user-qa/</code> yet.</div></div>' +
      '</section>'
    );
  }
  const ex = run.exitStatus || {};
  const tone = ex.complete ? "green" : ex.openIssues > 0 ? "red" : "yellow";
  const actions = [];
  if (run.reportUrl) actions.push('<a class="btn btn--link" href="' + esc(run.reportUrl) + '" target="_blank" rel="noopener">Open Report</a>');
  if (run.logMdUrl) actions.push('<a class="btn btn--link" href="' + esc(run.logMdUrl) + '" target="_blank" rel="noopener">log.md</a>');
  if (run.questionsMdUrl) actions.push('<a class="btn btn--link" href="' + esc(run.questionsMdUrl) + '" target="_blank" rel="noopener">questions.md</a>');

  const personasHtml = (run.personas || []).map(p => {
    const gateOk = Boolean(p.gateCheck?.uiBlocked);
    const shipOk = Boolean(p.ship?.shipped);
    const immOk = Boolean(p.ship?.immutableVerified);
    const mp4 = p.ship?.videoBytes ? fmtBytes(p.ship.videoBytes) + (p.ship.durationSec != null ? " (" + p.ship.durationSec + "s)" : "") : "—";
    const errs = (p.consoleErrorsCount || 0) + (p.pageErrorsCount || 0);
    return (
      '<article class="card">' +
        '<div class="card-head">' +
          '<div class="row-wrap"><strong class="mono c-blue">' + esc(p.id) + '</strong>' + pill(p.viewport) + '</div>' +
          '<div class="row-wrap">' +
            pill(gateOk ? "3h gate OK" : "gate pending", gateOk ? "blue" : "yellow") +
            pill(shipOk ? (p.ship.status || "in_review") : "pending", shipOk ? "green" : "") +
            (immOk ? pill("immutable", "green") : "") +
          '</div>' +
        '</div>' +
        '<div class="mono c-muted">' + esc(p.puzzle?.area || "") + ' · <code>' + esc(p.puzzle?.slug || "") + '</code></div>' +
        '<p>' + esc(p.puzzle?.question || "") + '</p>' +
        '<div class="mono c-muted">MP4: ' + esc(mp4) + ' · Steps: ' + esc(p.stepsCount) + ' · Err: ' + esc(errs) +
          (p.activityMdUrl ? ' · <a href="' + esc(p.activityMdUrl) + '" target="_blank" rel="noopener">activity.md</a>' : '') +
        '</div>' +
      '</article>'
    );
  }).join("");

  const issuesHtml = (run.issues || []).length
    ? '<div class="table-wrap"><table><thead><tr><th>ID</th><th>Severity</th><th>Status</th><th>Title</th><th>Commit</th><th>Clips</th></tr></thead><tbody>' +
      run.issues.map(it => {
        const links = [];
        if (it.beforeClipUrl) links.push('<a href="' + esc(it.beforeClipUrl) + '" target="_blank" rel="noopener">before</a>');
        if (it.afterClipUrl) links.push('<a href="' + esc(it.afterClipUrl) + '" target="_blank" rel="noopener">after</a>');
        const stTone = it.status === "fixed" ? "green" : it.status === "question" ? "yellow" : "red";
        const sevTone = it.severity === "high" ? "red" : it.severity === "med" ? "yellow" : "blue";
        return '<tr><td class="mono"><strong>' + esc(it.id) + '</strong></td>' +
          '<td>' + pill(it.severity, sevTone) + '</td>' +
          '<td>' + pill(it.status, stTone) + '</td>' +
          '<td>' + esc(it.title) + '</td>' +
          '<td class="mono">' + (it.commitSha ? '<code>' + esc(it.commitSha) + '</code>' : '—') + '</td>' +
          '<td class="mono">' + (links.join(" / ") || '—') + '</td></tr>';
      }).join("") + '</tbody></table></div>'
    : '<div class="empty">No issues logged in ' + esc(run.runId) + '.</div>';

  const runsNote = vu.runs.length > 1
    ? '<div class="mono c-muted">All runs: ' + vu.runs.map(r => r.reportUrl ? '<a href="' + esc(r.reportUrl) + '" target="_blank" rel="noopener">' + esc(r.runId) + '</a>' : esc(r.runId)).join(" · ") + '</div>'
    : '';

  return (
    '<section class="panel">' +
      '<div class="panel-head">' +
        '<h2>Virtual-User End-to-End QA ' + pill(run.runId, "blue") + ' ' + pill(ex.complete ? "PASS" : "INCOMPLETE", tone) + '</h2>' +
        '<div class="row-wrap">' + pill(run.intensity) + (run.gitSha ? pill("SHA " + run.gitSha) : "") + actions.join("") + '</div>' +
      '</div>' +
      '<div class="panel-body">' +
        '<div class="stats">' +
          '<div class="stat"><span class="stat-val ' + (ex.shippedCount === ex.totalUsers && ex.totalUsers > 0 ? "c-green" : "c-yellow") + '">' + esc(ex.shippedCount || 0) + '/' + esc(ex.totalUsers || 0) + '</span><span class="stat-lbl">Shipped</span></div>' +
          '<div class="stat"><span class="stat-val c-green">' + esc(ex.fixedIssues || 0) + '</span><span class="stat-lbl">Fixed</span></div>' +
          '<div class="stat"><span class="stat-val c-yellow">' + esc(ex.questionIssues || 0) + '</span><span class="stat-lbl">Questions</span></div>' +
          '<div class="stat"><span class="stat-val ' + (ex.openIssues > 0 ? "c-red" : "") + '">' + esc(ex.openIssues || 0) + '</span><span class="stat-lbl">Open</span></div>' +
          '<div class="stat"><span class="stat-val c-blue">' + esc(run.clipStats.before) + ' / ' + esc(run.clipStats.after) + '</span><span class="stat-lbl">Before / After</span></div>' +
          '<div class="stat"><span class="stat-val">' + esc(fmtBytes(run.clipStats.totalBytes)) + '</span><span class="stat-lbl">Clips Size</span></div>' +
        '</div>' +
        '<div class="cards">' + personasHtml + '</div>' +
        issuesHtml +
        runsNote +
      '</div>' +
    '</section>'
  );
}

function renderKbAudit(kb) {
  const s = kb.summary || {};
  const counts = s.counts || { high: 0, med: 0, low: 0 };
  const dirs = s.directions || { "kb->code": 0, "code->kb": 0 };
  const shotPct = kb.screenshots.totalCount ? Math.round((kb.screenshots.capturedCount / kb.screenshots.totalCount) * 100) : 0;
  const tone = !kb.present ? "" : counts.high > 0 ? "red" : counts.med > 0 ? "yellow" : "green";
  const actions = [];
  if (kb.reportUrl) actions.push('<a class="btn btn--link" href="' + esc(kb.reportUrl) + '" target="_blank" rel="noopener">report.json</a>');
  for (const sr of kb.semanticRuns || []) {
    if (sr.findingsUrl) actions.push('<a class="btn btn--link" href="' + esc(sr.findingsUrl) + '" target="_blank" rel="noopener">' + esc(sr.runId) + ' findings</a>');
    if (sr.questionsUrl) actions.push('<a class="btn btn--link" href="' + esc(sr.questionsUrl) + '" target="_blank" rel="noopener">' + esc(sr.runId) + ' questions</a>');
  }

  const domainsHtml = (kb.domains || []).map(d => {
    const dtone = d.status === "checked" ? (d.questions > 0 ? "yellow" : "green") : "";
    return (
      '<article class="card">' +
        '<div class="card-head"><strong class="mono">' + esc(d.domain) + '</strong>' + pill(d.status, dtone) + '</div>' +
        '<div class="mono c-muted">fix-code: ' + esc(d.fixCode) + ' · update-kb: ' + esc(d.updateKb) + ' · questions: ' + esc(d.questions) + '</div>' +
      '</article>'
    );
  }).join("");

  const findingsHtml = (kb.findings || []).length
    ? '<div class="table-wrap"><table><thead><tr><th>Dir</th><th>Severity</th><th>Kind</th><th>File</th><th>Message</th></tr></thead><tbody>' +
      kb.findings.slice(0, 60).map(f =>
        '<tr><td class="mono">' + esc(f.direction) + '</td><td>' +
        pill(f.severity, f.severity === "high" ? "red" : f.severity === "med" ? "yellow" : "blue") +
        '</td><td class="mono">' + esc(f.kind) + '</td><td class="mono"><code>' + esc(f.file) +
        '</code></td><td>' + esc(f.msg) + '</td></tr>'
      ).join("") + '</tbody></table></div>'
    : (kb.present ? '<div class="empty c-green">0 static drift findings (kb->code=0, code->kb=0).</div>' : '<div class="empty">No static KB report written yet.</div>');

  return (
    '<section class="panel">' +
      '<div class="panel-head">' +
        '<h2>KB &harr; Codebase Alignment ' + pill(kb.present ? (counts.high === 0 && counts.med === 0 ? "SEALED" : "DRIFT") : "No run yet", tone) + '</h2>' +
        '<div class="row-wrap">' + (kb.gitSha ? pill("SHA " + kb.gitSha) : "") + actions.join("") + '</div>' +
      '</div>' +
      '<div class="panel-body">' +
        '<div class="stats">' +
          '<div class="stat"><span class="stat-val ' + (counts.high > 0 ? "c-red" : "c-green") + '">' + esc(counts.high || 0) + '</span><span class="stat-lbl">High</span></div>' +
          '<div class="stat"><span class="stat-val ' + (counts.med > 0 ? "c-yellow" : "c-green") + '">' + esc(counts.med || 0) + '</span><span class="stat-lbl">Med</span></div>' +
          '<div class="stat"><span class="stat-val c-blue">' + esc(counts.low || 0) + '</span><span class="stat-lbl">Low</span></div>' +
          '<div class="stat"><span class="stat-val">' + esc(dirs["kb->code"] || 0) + ' / ' + esc(dirs["code->kb"] || 0) + '</span><span class="stat-lbl">KB→Code / Code→KB</span></div>' +
          '<div class="stat"><span class="stat-val">' + esc(kb.adrs.total) + '</span><span class="stat-lbl">ADRs (' + esc(kb.adrs.accepted) + ' acc · ' + esc(kb.adrs.evolving) + ' evo · ' + esc(kb.adrs.superseded) + ' sup)</span></div>' +
          '<div class="stat"><span class="stat-val ' + (kb.openComments.length > 0 ? "c-yellow" : "c-green") + '">' + esc(kb.openComments.length) + '</span><span class="stat-lbl">Open KB Notes</span></div>' +
        '</div>' +
        '<div>' +
          '<div class="row-wrap mono c-muted" style="justify-content:space-between;margin-bottom:5px">' +
            '<span>UI Screenshots Manifest</span>' +
            '<span>' + esc(kb.screenshots.capturedCount) + ' / ' + esc(kb.screenshots.totalCount) + ' (' + shotPct + '%)</span>' +
          '</div>' +
          '<div class="bar"><span style="width:' + shotPct + '%"></span></div>' +
        '</div>' +
        '<div class="cards">' + domainsHtml + '</div>' +
        findingsHtml +
      '</div>' +
    '</section>'
  );
}

function renderCommits(commits) {
  const rows = (commits || []).map(c =>
    '<tr><td class="mono"><code>' + esc(c.sha) + '</code></td><td>' + esc(c.subject) +
    '</td><td class="mono c-muted">' + esc(fmtTime(c.authorDate)) + '</td></tr>'
  ).join("");
  return (
    '<section class="panel">' +
      '<div class="panel-head"><h2>Recent <code>indy-audit</code> Commits</h2></div>' +
      '<div class="panel-body">' +
        (rows ? '<div class="table-wrap"><table><thead><tr><th>SHA</th><th>Subject</th><th>Date</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '<div class="empty">No commits available.</div>') +
      '</div>' +
    '</section>'
  );
}

function renderAll(data) {
  const ta = data.transitionAudit;
  const vu = data.virtualUserQa.latestRun;
  const kb = data.kbAudit;
  const anyFail =
    (ta.present && (ta.summary.high > 0 || ta.summary.consoleErrors > 0 || ta.summary.errors > 0)) ||
    (vu && vu.exitStatus.openIssues > 0) ||
    (kb.present && (kb.summary.counts?.high || 0) > 0);
  const anyWarn =
    (data.openQuestions || []).length > 0 ||
    (ta.present && ta.summary.med > 0) ||
    (kb.present && (kb.summary.counts?.med || 0) > 0) ||
    (vu && !vu.exitStatus.complete);

  const badge = document.getElementById("overall-badge");
  if (badge) {
    badge.className = "pill pill--" + (anyFail ? "red" : anyWarn ? "yellow" : "green");
    badge.innerHTML = '<span class="dot"></span>' + (anyFail ? "Issues Open" : anyWarn ? "In Progress / Review" : "Healthy");
  }
  const sub = document.getElementById("header-sub");
  if (sub) {
    sub.innerHTML =
      '<span>Host: <code>' + esc(data.runtime.host.hostname) + '</code></span>' +
      '<span>·</span><span>Updated: <code>' + esc(fmtTime(data.generatedAt)) + '</code></span>' +
      '<span>·</span><span>Read-only · Hack Club / manimator</span>';
  }
  const app = document.getElementById("app");
  if (app) {
    app.innerHTML =
      '<div class="grid-2">' + renderPipeline(data.pipeline) + renderRuntime(data.runtime) + '</div>' +
      renderOpenQuestions(data.openQuestions || []) +
      renderTransitionAudit(ta) +
      renderVirtualUserQa(data.virtualUserQa) +
      renderKbAudit(kb) +
      renderCommits(data.recentCommits);
  }
}

async function refresh() {
  const pollBadge = document.getElementById("poll-badge");
  try {
    const res = await fetch("/api/overview", { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    state = await res.json();
    renderAll(state);
    if (pollBadge && polling) {
      pollBadge.className = "pill pill--green";
      pollBadge.innerHTML = '<span class="dot dot--pulse"></span>Live 4s';
    }
  } catch (err) {
    if (pollBadge) {
      pollBadge.className = "pill pill--red";
      pollBadge.innerHTML = '<span class="dot"></span>Offline (' + esc(err.message) + ')';
    }
  }
}

function schedule() {
  if (timer) clearInterval(timer);
  timer = setInterval(() => {
    if (polling) refresh();
  }, 4000);
}

document.getElementById("btn-toggle-poll").addEventListener("click", () => {
  polling = !polling;
  document.getElementById("btn-toggle-poll").textContent = polling ? "Pause" : "Resume";
  const pollBadge = document.getElementById("poll-badge");
  if (pollBadge) {
    pollBadge.className = polling ? "pill pill--green" : "pill pill--yellow";
    pollBadge.innerHTML = polling ? '<span class="dot dot--pulse"></span>Live 4s' : '<span class="dot"></span>Paused';
  }
});

document.getElementById("btn-refresh").addEventListener("click", () => refresh());

renderAll(state);
schedule();
</script>
</body>
</html>
`
}
