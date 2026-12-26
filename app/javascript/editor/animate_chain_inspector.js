// Inline chained `.animate` inspector view (ADR-0083), extracted from editor_controller#openEditMenu.
// Also exports shared inspector SVG builders (plusSvg, trashSvg) so menuDelete doesn't duplicate markup.

import { el } from "editor/el"
import { defaultOf, METHOD_ARG, summary } from "editor/args"
import { play as sound } from "editor/sounds"
import {
  chainMethodByName,
  chainMethodsFor,
  chainSigOf,
  formatClipChainLabel,
  appendChainMethod,
  replaceChainMethod,
  removeChainMethod,
  methodArgSpecs,
  methodArgChange,
} from "editor/animate_chain"

export function plusSvg() {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg")
  s.setAttribute("viewBox", "0 0 12 12")
  s.setAttribute("width", "11")
  s.setAttribute("height", "11")
  s.setAttribute("aria-hidden", "true")
  s.setAttribute("fill", "none")
  s.setAttribute("stroke", "currentColor")
  s.setAttribute("stroke-width", "1.7")
  s.setAttribute("stroke-linecap", "round")
  s.innerHTML = `<path d="M6 2.2v7.6M2.2 6h7.6"/>`
  return s
}

export function trashSvg() {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg")
  s.setAttribute("viewBox", "0 0 12 12")
  s.setAttribute("width", "11")
  s.setAttribute("height", "11")
  s.setAttribute("aria-hidden", "true")
  s.setAttribute("fill", "none")
  s.setAttribute("stroke", "currentColor")
  s.setAttribute("stroke-width", "1.35")
  s.setAttribute("stroke-linecap", "round")
  s.setAttribute("stroke-linejoin", "round")
  s.innerHTML = `<path d="M2 3.2h8M4.5 3.2V2.1a.6.6 0 0 1 .6-.6h1.8a.6.6 0 0 1 .6.6v1.1M3.2 3.2l.5 6.8a.8.8 0 0 0 .8.7h3a.8.8 0 0 0 .8-.7l.5-6.8M5 5.4v3.4M7 5.4v3.4"/>`
  return s
}

export function mountAnimateChainInspector({ ctl, menu, clip, line, index, editor, now, anim, playsTime, get, set, said, methodLabel, isStill }) {
  const syncClipLabel = (cur = anim()) => {
    if (!cur || cur.kind !== "animate") return
    const newChain = cur.methods.map(m => m.name).join(".")
    const fps = ctl.store?.fps ?? 30
    // Invalidate timelineSig so an undo before the bake lands (or re-bake back to the prior signature) still redraws.
    ctl.timelineSig = null
    const matches = ctl.clipEls?.filter(c => c.lane === clip.lane && c.line === line && c.section === clip.section)
    for (const live of (matches?.length ? matches : [clip])) {
      live.name = newChain
      live.displayName = formatClipChainLabel(newChain, true)
      if (live.label?.firstChild?.nodeType === 3) live.label.firstChild.data = live.displayName
      const props = ctl.clipProps({ ...live, label: newChain }, clip.lane)
      live.parts = props ? props.split(" · ") : []
      if (props) {
        if (!live.propsEl) {
          live.propsEl = el("span", "clip__props", ` ${props}`)
          live.label?.append(live.propsEl)
        } else {
          live.propsEl.textContent = ` ${props}`
          live.propsEl.hidden = false
        }
      } else if (live.propsEl) {
        live.propsEl.textContent = ""
        live.propsEl.hidden = true
      }
      if (live.el) {
        live.el.title = `line ${live.line}: ${live.displayName}${props ? ` ${props}` : ""}`
        live.el.setAttribute("aria-label", `${live.displayName} ${clip.lane}${props ? ` ${props}` : ""}, line ${live.line}, ${(live.start / fps).toFixed(1)} to ${(live.end / fps).toFixed(1)} seconds`)
        ctl.sizeClip(live, live.end - live.start)
      }
    }
  }
  const bakeNow = () => {
    clearTimeout(ctl.debounce)
    ctl.requestRun(editor.code)
    if (!ctl.playing) ctl.requestSeek(editor.code, ctl.frame)
  }
  const previewPlan = plan => {
    if (!plan) return ctl.endPreview()
    ctl.previewChange({ ...plan, line }, { section: clip.section })
  }
  const restorePreview = () => {
    ctl.endPreview()
    ctl.editor?.showRange(null)
  }
  let unshowChain = null
  let renderedSig = ""
  const renderChain = ({ animateIndex = null, animateKind = null, initial = false } = {}) => {
    const cur = anim()
    if (!cur || cur.kind !== "animate") return
    if (!initial) ctl.closeMenuDrawer(true)
    unshowChain?.()
    renderedSig = chainSigOf(cur, METHOD_ARG)
    const row = el("div", "tl__menu-items tl__args tl__chain")
    const state = { chips: new Map(), labels: new Map(), pointed: null, held: null, show: null }
    const whereByKey = new Map()
    state.show = () => ctl.editor?.showRange(state.held ?? state.pointed ? whereByKey.get(state.held ?? state.pointed)?.() ?? null : null)
    unshowChain = () => { state.pointed = state.held = null; ctl.editor?.showRange(null) }
    menu.unshowArgs = unshowChain
    const isCamera = cur.target === "self.camera.frame"
    const isValue = !!ctl.store?.values?.[clip.lane]
    const isLocked = !!ctl.sceneShipped
    const multi = cur.methods.length >= 2

    cur.methods.forEach((m, mi) => {
      if (mi > 0) {
        const sep = el("span", "tl__chain-sep", "+")
        sep.dataset.flipKey = `chain-sep:${m.name}:${mi}`
        row.append(sep)
      }
      const step = el("span", "tl__chain-step")
      step.dataset.methodIndex = String(mi)
      const label = methodLabel(m)
      const linkRange = () => {
        const lm = anim()?.methods?.[mi]
        return lm ? { from: lm.dotFrom ?? lm.from, to: lm.to } : null
      }
      let chip
      if (isValue || isLocked) {
        chip = el("span", "tl__menu-chip tl__menu-chip--fixed")
        chip.title = isLocked ? "Shipped video — read-only." : `${cur.target}.animate.${m.name}(…)`
        chip.append(el("span", "tl__menu-chip-label", label))
      } else if (!multi && !isCamera) {
        chip = el("button", "tl__menu-chip")
        chip.type = "button"
        chip.setAttribute("aria-haspopup", "menu")
        chip.title = `Change ${label}`
        chip.setAttribute("aria-label", `Change ${label}`)
        chip.append(el("span", "tl__menu-chip-label", label))
        chip.addEventListener("click", () => { sound("whisper", s => s.tick(0)); ctl.openAnimChooser(menu, clip) })
      } else {
        const matched = chainMethodByName(m.name)
        chip = ctl.menuDrawerButton(menu, {
          label,
          headLabel: matched ? "Change It" : m.name,
          title: multi ? `Change or remove ${label}` : `Change ${label}`,
          className: "tl__menu-chip",
          onRestore: restorePreview,
          options: () => {
            const liveAnim = anim()
            const liveMethod = liveAnim?.methods?.[mi]
            if (!liveAnim || !liveMethod) return []
            const opts = chainMethodsFor(liveAnim.target).map(entry => ({
              label: entry.label,
              title: `.${entry.method}(${entry.defaultCode})`,
              current: entry.method === liveMethod.name,
              onPreview: entry.method === liveMethod.name ? null : () => previewPlan(replaceChainMethod(anim(), mi, entry.method, entry.defaultCode)),
              act: () => {
                if (ctl.sceneShipped) return
                const y = anim()
                const change = replaceChainMethod(y, mi, entry.method, entry.defaultCode)
                if (!change) return
                const sel = ctl.captureSelection()
                editor.change(change, { isolate: true, historySel: { before: sel, after: sel } })
                sound("soft", s => s.arrive())
                syncClipLabel()
                menu.say(said())
                bakeNow()
                renderChain({ animateIndex: mi, animateKind: "swap" })
                const nextChip = menu.querySelector(`.tl__chain-step[data-method-index="${mi}"] .tl__menu-chip`)
                nextChip?.focus({ preventScroll: true })
              },
            }))
            if (liveAnim.methods.length >= 2) {
              opts.push({
                label: "Remove",
                title: `Remove .${liveMethod.name}(…) from this chain`,
                danger: true,
                icon: trashSvg(),
                onPreview: () => previewPlan(removeChainMethod(anim(), mi)),
                act: () => {
                  if (ctl.sceneShipped) return
                  const y = anim()
                  const change = removeChainMethod(y, mi)
                  if (!change) return
                  const sel = ctl.captureSelection()
                  editor.change(change, { isolate: true, historySel: { before: sel, after: sel } })
                  sound("soft", s => s.drop([4, 2]))
                  syncClipLabel()
                  menu.say(said())
                  bakeNow()
                  renderChain()
                  const focusMi = Math.max(0, Math.min(mi, (anim()?.methods?.length ?? 1) - 1))
                  menu.querySelector(`.tl__chain-step[data-method-index="${focusMi}"] .tl__menu-chip`)?.focus({ preventScroll: true })
                },
              })
            }
            return opts
          },
        })
      }
      chip.dataset.flipKey = `chain-chip:${m.name}:${mi}`
      chip.addEventListener("pointerenter", () => { if (!ctl.menuDrawer && ctl.drawerOpenTimer == null) ctl.editor?.showRange(linkRange()) })
      chip.addEventListener("pointerleave", () => { if (!ctl.menuDrawer && ctl.drawerOpenTimer == null && !state.held && !state.pointed) ctl.editor?.showRange(null) })
      chip.addEventListener("focus", () => { if (!ctl.menuDrawer && ctl.drawerOpenTimer == null) ctl.editor?.showRange(linkRange()) })
      chip.addEventListener("blur", () => { if (!ctl.menuDrawer && ctl.drawerOpenTimer == null && !state.held && !state.pointed) ctl.editor?.showRange(null) })
      step.append(chip)

      const specs = methodArgSpecs(m, METHOD_ARG)
      for (const spec of specs) {
        const key = `m:${mi}:${spec.argName}:${spec.positional ? "p" : "k"}`
        const whereFn = () => {
          const lm = anim()?.methods?.[mi]
          if (!lm) return null
          const it = spec.positional ? lm.args.items.find(i => !i.name) : lm.args.items.find(i => i.name === spec.argName)
          return it ? { from: it.from, to: it.to } : { from: lm.dotFrom ?? lm.from, to: lm.to }
        }
        whereByKey.set(key, whereFn)
        const argChip = ctl.buildArgChip(menu, {
          key,
          name: spec.argName,
          get: () => {
            const lm = anim()?.methods?.[mi]
            if (!lm) return null
            return (spec.positional ? lm.args.items.find(i => !i.name) : lm.args.items.find(i => i.name === spec.argName))?.text ?? null
          },
          set: (code, live = false) => {
            if (ctl.sceneShipped) return
            const lm = anim()?.methods?.[mi]
            if (!lm) return
            const liveSpec = spec.positional ? { ...spec, item: lm.args.items.find(i => !i.name) ?? null } : spec
            const change = methodArgChange(lm, liveSpec, code)
            if (!change) return
            if (code == null && spec.clearable) {
              const sel = ctl.captureSelection()
              editor.change(change, { isolate: true, historySel: { before: sel, after: sel } })
              syncClipLabel()
              menu.say(said())
              bakeNow()
              renderChain()
              menu.querySelector(`.tl__chain-step[data-method-index="${mi}"] .tl__menu-chip`)?.focus({ preventScroll: true })
              return
            }
            editor.change(change)
            syncClipLabel()
            if (!ctl.playing) ctl.requestSeek(editor.code, ctl.frame)
            else if (!ctl.busy) { clearTimeout(ctl.debounce); ctl.requestRun(editor.code) }
            ctl.editing.tag = `${spec.argName} → ${summary(spec.argName, code) ?? "default"}`
            ctl.focusOn(menu.focusLine, ctl.editing.tag)
            menu.say(said())
          },
          base: () => {
            const lm = anim()?.methods?.[mi]
            if (!lm) return null
            return spec.argName === (METHOD_ARG[lm.name] ?? lm.name)
              ? chainMethodByName(lm.name)?.defaultCode ?? defaultOf(null, spec.argName)
              : defaultOf(null, spec.argName)
          },
          fallback: () => {
            const lm = anim()?.methods?.[mi]
            if (!lm) return null
            return spec.argName === (METHOD_ARG[lm.name] ?? lm.name)
              ? chainMethodByName(lm.name)?.defaultCode ?? defaultOf(null, spec.argName)
              : defaultOf(null, spec.argName)
          },
          note: () => null,
          settle: () => {},
          where: whereFn,
          clearable: () => spec.clearable,
        }, state)
        argChip.dataset.flipKey = `chain-arg:${m.name}:${mi}:${spec.argName}`
        step.append(argChip)
      }
      row.append(step)
    })

    if (!isValue && !isLocked) {
      const addBtn = ctl.menuDrawerButton(menu, {
        label: "Add change",
        headLabel: "Add change",
        ariaLabel: "Add chained change",
        title: "Also change another property at the same time",
        className: "tl__drawer-btn tl__chain-add",
        content: [plusSvg()],
        onRestore: restorePreview,
        options: () => chainMethodsFor(anim()?.target).map((entry, idx) => ({
          label: entry.label,
          title: `Chain .${entry.method}(${entry.defaultCode})`,
          onPreview: () => previewPlan(appendChainMethod(anim(), entry.method, entry.defaultCode)),
          act: () => {
            if (ctl.sceneShipped) return
            const y = anim()
            const change = appendChainMethod(y, entry.method, entry.defaultCode)
            if (!change) return
            const newIdx = y.methods.length
            const sel = ctl.captureSelection()
            editor.change(change, { isolate: true, historySel: { before: sel, after: sel } })
            sound("soft", s => s.plink(idx % 3))
            syncClipLabel()
            menu.say(said())
            bakeNow()
            renderChain({ animateIndex: newIdx, animateKind: "add" })
            const newStep = menu.querySelector(`.tl__chain-step[data-method-index="${newIdx}"]`)
            if (newStep) ctl.showInBand(newStep)
            newStep?.querySelector(".tl__menu-chip")?.focus({ preventScroll: true })
          },
        })),
      })
      addBtn.dataset.flipKey = "chain-add"
      row.append(addBtn)
    }

    const rtWhere = () => {
      const x = now(), y = x?.anims[index]
      if (!y) return null
      if (playsTime()) {
        const it = x.play.items.find(i => i.name === "run_time")
        return { from: it.from, to: it.to }
      }
      const it = y.animateArgs?.items.find(i => i.name === "run_time")
      return it ? { from: it.from, to: it.to } : { from: y.from, to: y.to }
    }
    whereByKey.set("run_time", rtWhere)
    const rtChip = ctl.buildArgChip(menu, {
      key: "run_time",
      name: "run_time",
      className: "tl__chain-time",
      get: () => get("run_time"),
      set: (c, live) => set("run_time", c, live),
      base: () => "1",
      fallback: () => "1",
      note: () => (playsTime() ? "This is the whole play's run_time, which sets every animation in it." : null),
      settle: () => { if (ctl.retiming?.dragging) { ctl.retiming.dragging = false; ctl.endRetime() } },
      where: rtWhere,
      clearable: () => true,
    }, state)
    row.append(rtChip)

    menu.refreshArgs = () => {
      const next = anim()
      if (!next) return
      if (next.kind !== "animate") return ctl.openEditMenu(clip, { again: true, enter: "none", forceIndex: index })
      if (chainSigOf(next, METHOD_ARG) !== renderedSig) {
        if (!ctl.menuDrawer && ctl.drawerOpenTimer == null && !ctl.hasClosingDrawers && !ctl.picking) renderChain()
        return
      }
      for (const [k, labelFn] of state.labels) if (k !== state.held) labelFn()
    }

    if (initial) {
      ctl.menuStage(menu, [row])
    } else if (animateIndex == null) {
      ctl.flipMenuArgs(menu, () => menu.stage.replaceChildren(row))
    } else {
      menu.stage.replaceChildren(row)
    }

    if (!isStill() && animateIndex != null) {
      const stepEl = row.querySelector(`.tl__chain-step[data-method-index="${animateIndex}"]`)
      if (animateKind === "add" && stepEl) {
        const prevSep = stepEl.previousElementSibling?.classList.contains("tl__chain-sep") ? stepEl.previousElementSibling : null
        const items = [prevSep, ...stepEl.children].filter(Boolean)
        items.forEach((target, i) => {
          target.animate([{ opacity: 0, transform: "translateX(-6px) scale(.95)" }, { opacity: 1, transform: "none" }], { duration: 200, delay: i * 32, easing: "cubic-bezier(.2, .7, .3, 1)", fill: "backwards" })
        })
      } else if (animateKind === "swap" && stepEl) {
        const args = [...stepEl.querySelectorAll(".tl__arg")]
        args.forEach((argEl, i) => {
          argEl.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 170, delay: i * 32, easing: "ease-out", fill: "backwards" })
        })
      }
    }
  }
  renderChain({ initial: true })
}
