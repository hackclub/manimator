// Pure telemetry anomaly analyzer for timeline & UI transitions (zero DOM / Playwright deps).
// Tested directly on Node in test/js/transition_audit_test.mjs.

export const SEVERITY_RANK = { high: 3, med: 2, low: 1 }

export function analyzeTelemetry(frames, opts = {}) {
  const findings = []
  const seen = new Set()
  const add = (kind, severity, t, msg) => {
    const key = `${kind}:${msg.replace(/\d+(\.\d+)?/g, "#")}`
    if (seen.has(key)) return
    seen.add(key)
    findings.push({ kind, severity, t, msg })
  }

  const allowUserScroll = !!opts.allowUserScroll
  const allowInstant = !!opts.reducedMotion
  const allowViewSwitch = !!opts.viewSwitch
  const allowZoom = !!opts.zoom
  const allowInterrupt = !!opts.allowInterruptReversal
  const overRevs = new Map()
  const pillRevs = new Map()

  for (let i = 0; i < frames.length; i++) {
    const f = frames[i]
    const prev = i > 0 ? frames[i - 1] : null
    const inspectors = f.inspectors || []
    const catsels = f.catsels || []
    const portals = f.portals || []
    const rows = f.rows || []
    const clips = f.clips || []
    const groups = f.groups || []
    const overlays = f.overlays || {}
    const gaps = f.gaps || { vis: 0, moving: false }
    const pips = f.pips || { near: 0, nearTf: null }

    // 1. DESYNC: ruler vs body scrollLeft
    if (f.body && f.ruler && Math.abs(f.ruler.sl - f.body.sl) > 0.5) {
      add("DESYNC", "high", f.t, `rulerBox.scrollLeft (${f.ruler.sl}) != tlBody.scrollLeft (${f.body.sl})`)
    }

    // 2. DESYNC: playhead pieces
    if (f.head && f.rhead && !f.headJump && f.head.op > 0.9 && f.rhead.op > 0.9 && Math.abs(f.head.l - f.rhead.l) > 0.5) {
      add("DESYNC", "high", f.t, `head.left (${f.head.l}) != rulerHead.left (${f.rhead.l})`)
    }

    // 3. OVERLAP: inspector/catsel/drawer crossing left rail (desktop only where rail is on left)
    const railRight = f.rail && f.frame && f.rail.r <= f.frame.l + 2 ? f.rail.r : null
    if (railRight != null && !allowViewSwitch) {
      const clipL = f.bandClip?.l ?? 0
      for (const ins of inspectors) {
        if (ins.inside || ins.op < 0.05 || ins.vis === "hidden") continue
        const effL = Math.max(ins.vr.l, clipL)
        if (ins.vr.r > railRight && effL < railRight - 0.5) {
          add("OVERLAP", "high", f.t, `inspector overlaps .app__rail (effLeft=${effL}, railRight=${railRight})`)
        }
      }
      for (const cs of catsels) {
        if (cs.op < 0.05 || cs.vis === "hidden") continue
        const effL = Math.max(cs.l, clipL)
        if (cs.r > railRight && effL < railRight - 0.5) {
          add("OVERLAP", "high", f.t, `catsel overlaps .app__rail (effLeft=${effL}, railRight=${railRight})`)
        }
      }
      for (const pt of portals) {
        if (pt.op < 0.05) continue
        const effL = Math.max(pt.l, clipL)
        if (pt.r > railRight && effL < railRight - 0.5) {
          add("OVERLAP", "high", f.t, `drawer portal overlaps .app__rail (effLeft=${effL}, railRight=${railRight})`)
        }
      }
    }

    // 4. CLIP: under/top inspector bleeding outside tl__body vertical bounds (desktop)
    if (f.body && !allowViewSwitch) {
      for (const ins of inspectors) {
        if (ins.inside || ins.isOver || ins.op < 0.1 || ins.vis === "hidden") continue
        if (ins.vr.b <= ins.vr.t + 0.5 || ins.vr.r <= ins.vr.l + 0.5) continue
        if (ins.anchorAt === "under") {
          const botLimit = ins.isPill ? f.body.b + 1.5 : f.body.b - 8.5
          if (ins.vr.t < f.body.t - 1.5 || ins.vr.b > botLimit) {
            if (ins.tf !== "none" && ins.vr.t < f.body.t - 1.5) {
              add("CLIP", "high", f.t, `under inspector bleeds above .tl__body during transform (visTop=${ins.vr.t}, bodyTop=${f.body.t}, cp=${ins.cp})`)
            } else if (ins.vr.b > botLimit) {
              add("CLIP", "med", f.t, `under inspector bleeds past .tl__body bottom (visBot=${ins.vr.b}, bodyBot=${f.body.b}, cp=${ins.cp})`)
            }
          }
        }
      }
    }

    // 5. DESYNC: active inspector style.top vs anchor row
    if (f.body && f.frame) {
      for (const ins of inspectors) {
        if (ins.inert || ins.inside || !ins.anchorAt) continue
        const stop = parseFloat(ins.stop)
        if (!Number.isFinite(stop)) continue
        if (ins.anchorAt === "top") {
          const want = ins.isPill ? f.frame.t + 48 : f.frame.t + 42
          if (Math.abs(stop - want) > 1.5) {
            add("DESYNC", "high", f.t, `top inspector style.top=${stop} != playsBarBottom=${want}`)
          }
        } else if (ins.anchorName) {
          const row = rows.find(r => r.name === ins.anchorName)
          if (row) {
            const want = ins.anchorAt === "under" ? row.lb + (ins.isPill ? 7 : 4) : row.lt
            if (Math.abs(stop - want) > 1.5) {
              add("DESYNC", "med", f.t, `${ins.anchorAt} inspector trails row "${ins.anchorName}" (stop=${stop}, want=${want}, diff=${(stop - want).toFixed(1)}px)`)
            }
          }
        }
      }
    }

    // 6. OVERLAP: undo toast vs open inspector
    if (overlays.undo) {
      const u = overlays.undo
      for (const ins of inspectors) {
        if (ins.op < 0.1 || ins.vis === "hidden") continue
        if (u.b > ins.vr.t + 1 && u.t < ins.vr.b - 1 && u.r > ins.vr.l && u.l < ins.vr.r) {
          add("OVERLAP", "med", f.t, `undo toast overlaps inspector (undo=[${u.t},${u.b}], ins=[${ins.vr.t},${ins.vr.b}])`)
        }
      }
    }

    // 7. OVERLAP: colliding sibling pills inside inspector
    for (const ins of inspectors) {
      const pills = (ins.menu?.pills || []).filter(p => p.op > 0.3 && p.vis !== "hidden" && p.w > 2)
      for (let a = 0; a < pills.length; a++) {
        for (let b = a + 1; b < pills.length; b++) {
          const p = pills[a], q = pills[b]
          if (p.cls === "segswitch" || q.cls === "segswitch") continue
          if (p.cls === "tl__arg" && q.cls === "tl__arg") {
            if (p.r > q.l + 2 && q.r > p.l + 2) add("OVERLAP", "med", f.t, `inspector args collide: "${p.txt}" & "${q.txt}"`)
          } else if (p.r > q.l + 3 && q.r > p.l + 3 && Math.abs(p.t - q.t) < 6) {
            if (p.l <= q.l && p.r >= q.r) continue
            if (q.l <= p.l && q.r >= p.r) continue
            add("OVERLAP", "med", f.t, `inspector pills collide: "${p.txt}" (${p.cls}) & "${q.txt}" (${q.cls})`)
          }
        }
      }
    }

    if (!prev) continue
    const prevInspectors = prev.inspectors || []
    const prevCatsels = prev.catsels || []
    const prevRows = prev.rows || []
    const prevClips = prev.clips || []
    const prevGroups = prev.groups || []
    const prevOverlays = prev.overlays || {}
    const prevGaps = prev.gaps || { vis: 0, moving: false }
    const prevPips = prev.pips || { near: 0, nearTf: null }

    // 8. JUMP: unprompted single-frame scroll jumps
    if (f.body && prev.body && !allowUserScroll && !allowZoom) {
      const dTop = f.body.st - prev.body.st
      const dLeft = f.body.sl - prev.body.sl
      const dSh = f.body.sh - prev.body.sh
      const smoothBottomClamp =
        !f.rebuiltNow &&
        dTop < 0 &&
        dSh < 0 &&
        Math.abs(dTop - dSh) <= 1.5 &&
        Math.abs(dSh) <= 12 &&
        Number.isFinite(f.body.ch) &&
        Number.isFinite(prev.body.ch) &&
        f.body.st >= Math.max(0, f.body.sh - f.body.ch - 1.5) &&
        prev.body.st >= Math.max(0, prev.body.sh - prev.body.ch - 1.5)
      const dtMs = Math.max(16, (f.t ?? 0) - (prev.t ?? 0))
      const smoothGlideTop = !!(f.gliding || prev.gliding) && Math.abs(dTop) <= Math.max(32, dtMs * 1.6)
      const smoothGlideLeft = !!(f.gliding || prev.gliding) && Math.abs(dLeft) <= Math.max(48, dtMs * 2.5)
      if (Math.abs(dTop) > 4 && !allowInstant && !smoothBottomClamp && !smoothGlideTop) {
        add("JUMP", "high", f.t, `tlBody.scrollTop jumped ${dTop > 0 ? "+" : ""}${dTop.toFixed(1)}px in 1 frame (${prev.body.st} -> ${f.body.st})`)
      }
      if (Math.abs(dLeft) > 4 && !allowInstant && !f.headJump && !smoothGlideLeft) {
        add("JUMP", "med", f.t, `tlBody.scrollLeft jumped ${dLeft > 0 ? "+" : ""}${dLeft.toFixed(1)}px in 1 frame (${prev.body.sl} -> ${f.body.sl})`)
      }
      if (Math.abs(dSh) > 4 && !f.rebuiltNow && !allowInstant && prev.leavingCount > 0 && f.leavingCount === 0) {
        add("JUMP", "high", f.t, `tlBody.scrollHeight jumped ${dSh > 0 ? "+" : ""}${dSh.toFixed(1)}px when leaving band finished`)
      }
    }

    // 9. FLICKER: gaps hard-hiding
    if (prevGaps.vis > 0 && gaps.vis === 0 && !allowInstant && !f.picking) {
      add("FLICKER", "low", f.t, `.tl__gap "+" buttons hard-hidden (${prevGaps.vis} -> 0, moving=${gaps.moving})`)
    }
    if (prevGaps.vis === 0 && gaps.vis > 0 && !allowInstant && !prev.picking && prevGaps.moving && !gaps.moving) {
      add("FLICKER", "low", f.t, `.tl__gap "+" buttons popped back in (0 -> ${gaps.vis})`)
    }

    // 10. FLICKER: pip--near rebuild bounce (flag resets to scale(1) or abrupt snaps, not smooth hover transitions)
    if (f.rebuiltNow && pips.near > 0 && prevPips.near > 0) {
      if (pips.nearTf && pips.nearTf !== prevPips.nearTf && /matrix/.test(pips.nearTf)) {
        const s0 = /^matrix\(([-\d.eE]+)/.exec(prevPips.nearTf || "")
        const s1 = /^matrix\(([-\d.eE]+)/.exec(pips.nearTf || "")
        const v0 = s0 ? Number(s0[1]) : null
        const v1 = s1 ? Number(s1[1]) : null
        const isSnap = v0 == null || v1 == null || Math.abs(v1 - v0) > 0.08 || (v1 === 1 && Math.abs(v0 - 1) > 0.02)
        if (isSnap) {
          add("FLICKER", "med", f.t, `.tl__pip--near reset transform on rebuild (${prevPips.nearTf} -> ${pips.nearTf})`)
        }
      }
    }

    // 11. JUMP: post-rebuild snap (compare prev frame to current frame)
    if (f.rebuiltNow && !allowZoom && !allowInstant) {
      if (prev.body && f.body && Math.abs(f.body.st - prev.body.st) > 1.5) {
        add("JUMP", "high", f.t, `post-rebuild scrollTop snap ${prev.body.st} -> ${f.body.st}`)
      }
      if (prevRows.length && rows.length) {
        for (const r of rows) {
          const pr = prevRows.find(x => x.name === r.name)
          if (pr && Math.abs(r.lt - pr.lt) > 1.5 && r.lroom === pr.lroom && r.lunder === pr.lunder) {
            add("JUMP", "high", f.t, `post-rebuild row "${r.name}" top snapped ${pr.lt} -> ${r.lt}`)
          }
          if (pr && Math.abs(r.lh - pr.lh) > 1.5) {
            add("FLICKER", "high", f.t, `post-rebuild row "${r.name}" height flashed ${pr.lh} -> ${r.lh}`)
          }
        }
      }
      if (prev.activeInsTop != null && f.activeInsTop != null && Math.abs(f.activeInsTop - prev.activeInsTop) > 1.5) {
        add("JUMP", "high", f.t, `post-rebuild inspector top snapped ${prev.activeInsTop} -> ${f.activeInsTop}`)
      }
      if (f.leavingCount > 0 && prev.body && f.body && Math.abs(f.body.sh - prev.body.sh) > 4) {
        add("JUMP", "high", f.t, `post-rebuild leaving-band scrollHeight collapsed ${prev.body.sh} -> ${f.body.sh}`)
      }
      if (f.frameIdx === prev.frameIdx) {
        for (const c of clips) {
          const pc = prevClips.find(x => x.line === c.line && Math.abs(x.l - c.l) < 2)
          if (pc && (pc.on !== c.on || pc.past !== c.past)) {
            add("FLICKER", "med", f.t, `clip line ${c.line} progress state flickered on rebuild (on:${pc.on}->${c.on}, past:${pc.past}->${c.past})`)
          }
        }
      }
    }

    // 12. CUT: instant appear / disappear of overlays without transition
    for (const [key, label] of [["why", ".tl__why tooltip"], ["nameWhy", ".tl__name-why"], ["undo", ".tl__undo toast"]]) {
      if (prevOverlays[key] && !overlays[key] && !allowInstant) {
        if (prevOverlays[key].op >= 0.99) add("CUT", "low", f.t, `${label} vanished instantly at opacity=1`)
      }
      if (!prevOverlays[key] && overlays[key] && !allowInstant) {
        if (overlays[key].op >= 0.99) add("CUT", "low", f.t, `${label} appeared instantly at opacity=1`)
      }
    }

    // 13. CUT: instant inspector menu left=0 flash & non-sliding mount
    for (const ins of inspectors) {
      const pins = prevInspectors.find(x => x.id === ins.id)
      if (!pins && ins.menu && ins.op > 0.5 && ins.menu.op > 0.5 && !allowInstant && i > 1) {
        const next = frames[i + 1]?.inspectors?.find(x => x.id === ins.id)
        if (next?.menu && Math.abs(next.menu.l - ins.menu.l) > 8 && Math.abs(ins.menu.l - (f.frame?.l ?? 0)) < 16) {
          add("FLICKER", "high", f.t, `inspector menu flashed at left=${ins.menu.l} before aligning to ${next.menu.l}`)
        }
      }
      const hasAnim = ins.op < 0.99 || ins.tf !== "none" || ins.cp !== "none"
        || (ins.isPill && ((ins.shellOp != null && ins.shellOp < 0.99) || (ins.shellTf && ins.shellTf !== "none") || (ins.bodyCp && ins.bodyCp !== "none")))
      if (!pins && !hasAnim && !allowInstant && !allowViewSwitch) {
        add("CUT", "med", f.t, `inspector appeared without transform/clip/opacity transition`)
      }
    }

    // 14. JUDDER: menu horizontal / inspector vertical / row height reversals & spikes
    if (i >= 2) {
      const p2 = frames[i - 2]
      const p2Inspectors = p2.inspectors || []
      const p2Catsels = p2.catsels || []
      for (const ins of inspectors) {
        const p1 = prevInspectors.find(x => x.id === ins.id)
        const p0 = p2Inspectors.find(x => x.id === ins.id)
        if (ins.menu && p1?.menu && p0?.menu && !ins.inert) {
          const v1 = p1.menu.l - p0.menu.l
          const v2 = ins.menu.l - p1.menu.l
          if (Math.abs(v1) > 1 && Math.abs(v2) > 1 && Math.sign(v1) !== Math.sign(v2)) {
            add("JUDDER", "med", f.t, `inspector menu.left reversed direction (${v1.toFixed(1)} -> ${v2.toFixed(1)})`)
          }
          if (Math.abs(v2 - v1) > Math.max(12, 3 * Math.max(Math.abs(v1), 2)) && !f.rebuiltNow) {
            const scrolledNow = f.body && prev.body ? Math.abs(f.body.sl - prev.body.sl) : 0
            if (!(allowUserScroll && scrolledNow > 2)) {
              add("JUDDER", "med", f.t, `inspector menu.left velocity spike (${v1.toFixed(1)} -> ${v2.toFixed(1)})`)
            }
          }
        }
        if (p1 && p0 && ins.isOver && p1.isOver && p0.isOver) {
          const v1 = p1.r - p0.r
          const v2 = ins.r - p1.r
          if (Math.abs(v1) > 1 && Math.abs(v2) > 1 && Math.sign(v1) !== Math.sign(v2)) {
            const count = (overRevs.get(ins.id) || 0) + 1
            overRevs.set(ins.id, count)
            if (!allowInterrupt || count > 1) {
              add("JUDDER", "med", f.t, `over inspector edge reversed (${v1.toFixed(1)} -> ${v2.toFixed(1)})`)
            }
          }
        }
      }

      for (const cs of catsels) {
        const p1 = prevCatsels.find(x => x.id === cs.id)
        const p0 = p2Catsels.find(x => x.id === cs.id)
        if (!p1 || !p0) continue
        for (const pill of cs.pills || []) {
          const q1 = (p1.pills || []).find(x => x.cat === pill.cat)
          const q0 = (p0.pills || []).find(x => x.cat === pill.cat)
          if (!q1 || !q0) continue
          const v1 = q1.l - q0.l
          const v2 = pill.l - q1.l
          if (Math.abs(v1) > 1.2 && Math.abs(v2) > 1.2 && Math.sign(v1) !== Math.sign(v2)) {
            const key = `${cs.id}:${pill.cat}`
            const count = (pillRevs.get(key) || 0) + 1
            pillRevs.set(key, count)
            if (!allowInterrupt || count > 1) {
              add("JUDDER", "med", f.t, `catsel "${pill.cat}" reversed (${v1.toFixed(1)} -> ${v2.toFixed(1)})`)
            }
          }
        }
      }

      if (!allowUserScroll && f.body && prev.body && p2.body) {
        const s1 = prev.body.st - p2.body.st
        const s2 = f.body.st - prev.body.st
        if (Math.abs(s1) > 0.8 && Math.abs(s2) > 0.8 && Math.sign(s1) !== Math.sign(s2)) {
          add("JUDDER", "high", f.t, `tlBody.scrollTop reversed (${s1.toFixed(1)} -> ${s2.toFixed(1)})`)
        }
        const x1 = prev.body.sl - p2.body.sl
        const x2 = f.body.sl - prev.body.sl
        if (Math.abs(x1) > 0.8 && Math.abs(x2) > 0.8 && Math.sign(x1) !== Math.sign(x2)) {
          add("JUDDER", "med", f.t, `tlBody.scrollLeft reversed (${x1.toFixed(1)} -> ${x2.toFixed(1)})`)
        }
      }
    }

    // 15. FLICKER: row height jumps outside easing / fold
    for (const r of rows) {
      const pr = prevRows.find(x => x.name === r.name)
      if (!pr) continue
      if (Math.abs(r.lt - pr.lt) > 12 && !allowUserScroll && !allowInstant && !allowZoom) {
        const dSt = f.body && prev.body ? f.body.st - prev.body.st : 0
        if (Math.abs((r.lt - pr.lt) + dSt) > 8) {
          add("JUMP", "high", f.t, `row "${r.name}" jumped ${(r.lt - pr.lt).toFixed(1)}px (scrollDelta=${dSt.toFixed(1)})`)
        }
      }
    }

    // 16. View-switch check: inspector band clipping/ghosting over sliding screen
    if (allowViewSwitch && prev.screens?.length >= 2 && f.screens?.length >= 2) {
      const codeMoved = Math.abs(f.screens[1].l - prev.screens[1].l) > 2
      if (codeMoved && inspectors.some(ins => !ins.inside && ins.op > 0.5 && ins.vis === "visible")) {
        add("OVERLAP", "med", f.t, `fixed inspector remained visible while code screen slid away`)
      }
    }

    // 17. Group bracket desync vs rows
    if (groups.length && rows.length) {
      for (const g of groups) {
        const pr = prevGroups.find(x => x.line === g.line && x.idx === g.idx)
        if (pr && Math.abs(g.h - pr.h) > 6 && !allowInstant && !allowZoom) {
          add("JUMP", "med", f.t, `group ${g.line}:${g.idx} height jumped ${pr.h} -> ${g.h}`)
        }
      }
    }
  }

  // Row height oscillation check across whole trace
  const rowHist = new Map()
  for (const f of frames) {
    for (const r of f.rows || []) {
      if (!rowHist.has(r.name)) rowHist.set(r.name, [])
      rowHist.get(r.name).push(r.lh)
    }
  }
  for (const [name, hs] of rowHist) {
    let flips = 0, lastDir = 0
    for (let i = 1; i < hs.length; i++) {
      const d = hs[i] - hs[i - 1]
      if (Math.abs(d) < 0.8) continue
      const dir = Math.sign(d)
      if (lastDir && dir !== lastDir) flips++
      lastDir = dir
    }
    if (flips >= 2) {
      add("FLICKER", "med", 0, `row "${name}" height oscillated (${flips} reversals)`)
    }
  }

  return findings
}

export function filterBySeverity(findings, minSeverity = "high") {
  if (!minSeverity || minSeverity === "none") return []
  const minRank = SEVERITY_RANK[minSeverity] ?? SEVERITY_RANK.high
  return (findings || []).filter(f => (SEVERITY_RANK[f.severity] ?? 0) >= minRank)
}

export function summarizeResults(results, failOn = "high") {
  const counts = { high: 0, med: 0, low: 0 }
  let consoleErrors = 0
  let errors = 0
  const failing = []
  for (const r of results || []) {
    consoleErrors += r.consoleErrors?.length || 0
    if (r.error) errors++
    for (const f of r.findings || []) {
      if (f.severity in counts) counts[f.severity]++
    }
    const hits = filterBySeverity(r.findings, failOn)
    if (r.error || (r.consoleErrors?.length || 0) > 0 || hits.length > 0) {
      failing.push(r.id)
    }
  }
  return {
    total: (results || []).length,
    counts,
    consoleErrors,
    errors,
    failing,
    ok: failing.length === 0,
  }
}
