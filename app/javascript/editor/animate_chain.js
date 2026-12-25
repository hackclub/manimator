// Pure helpers for parsing, formatting, and minimally editing chained `.animate` calls in Manim Python source.
// Zero DOM or CodeMirror runtime dependencies so Node tests can exercise every edit plan directly (ADR-0073).

export const CHAIN_METHODS = [
  { label: "Move", method: "shift", arg: "vector", defaultCode: "RIGHT" },
  { label: "Move to", method: "move_to", arg: "point_or_mobject", defaultCode: "ORIGIN" },
  { label: "Rotate", method: "rotate", arg: "angle", defaultCode: "PI / 2" },
  { label: "Scale", method: "scale", arg: "scale_factor", defaultCode: "1.5" },
  { label: "Color", method: "set_color", arg: "color", defaultCode: "YELLOW" },
  { label: "Opacity", method: "set_opacity", arg: "opacity", defaultCode: "0.5" },
]

const CAMERA_METHODS = new Set(["shift", "move_to", "rotate", "scale"])
const GROUPS = ["LaggedStart", "AnimationGroup", "Succession"]

export function chainMethodsFor(target) {
  if (target === "self.camera.frame") return CHAIN_METHODS.filter(e => CAMERA_METHODS.has(e.method))
  return CHAIN_METHODS
}

export function chainMethodByName(name) {
  return CHAIN_METHODS.find(e => e.method === name) ?? null
}

export function chainMethodLabel(name) {
  return chainMethodByName(name)?.label ?? name
}

export function chainMethodCall(entry, valueCode = entry.defaultCode) {
  return `.${entry.method}(${valueCode})`
}

// Display label for a timeline clip: chained `.animate` labels split `.` into ` + ` while leaving call labels untouched.
export function formatClipChainLabel(rawLabel, isAnimate = true) {
  if (isAnimate && rawLabel && rawLabel.includes(".")) return rawLabel.split(".").join(" + ")
  return rawLabel
}

// Reads a call's ArgList syntax node into { open, close, items: [{ name, nameFrom, from, to, text, node? }] }.
export function argListOf(sliceDoc, node) {
  const text = n => sliceDoc(n.from, n.to)
  const close = node.lastChild?.name === ")" ? node.lastChild.from : node.to
  const items = []
  for (let c = node.firstChild; c; c = c.nextSibling) {
    if (["(", ")", ","].includes(c.name)) continue
    if (c.name === "VariableName" && c.nextSibling?.name === "AssignOp") {
      const value = c.nextSibling.nextSibling
      if (!value) break
      items.push({ name: text(c), nameFrom: c.from, from: value.from, to: value.to, text: text(value) })
      c = value
      continue
    }
    items.push({ name: null, nameFrom: c.from, from: c.from, to: c.to, text: text(c), node: c })
  }
  return { open: node.from + 1, close, items }
}

// Parses a `self.play(...)` ExpressionStatement node into { anims, groups, play }, or null if stmt isn't a play call.
// Each `.animate` method records { name, from, dotFrom, to, args }:
//   - `from..to` includes any whitespace/newline/backslash before `.` (for clean removal)
//   - `dotFrom..to` starts at `.` (for in-place replacement preserving indentation and range highlighting)
export function parsePlayCall(stmt, sliceDoc) {
  const call = stmt?.firstChild
  const callee = call?.name === "CallExpression" ? call.firstChild : null
  if (!callee || sliceDoc(callee.from, callee.to).replace(/\s/g, "") !== "self.play") return null
  const text = n => sliceDoc(n.from, n.to)
  const argList = node => argListOf(sliceDoc, node)
  const member = n => {
    if (n?.name !== "MemberExpression") return null
    const prop = n.lastChild?.name === "PropertyName" ? text(n.lastChild) : null
    const dot = n.getChild(".")
    return { object: n.firstChild, prop, dotFrom: dot ? dot.from : n.firstChild.to }
  }
  const parse = node => {
    const base = { from: node.from, to: node.to, text: text(node) }
    if (node.name !== "CallExpression") return { ...base, kind: "other" }
    const head = node.firstChild, args = node.getChild("ArgList")
    if (!args) return { ...base, kind: "other" }
    if (head.name === "VariableName") {
      const list = argList(args)
      return { ...base, kind: "call", fn: text(head), target: list.items.find(i => !i.name)?.text ?? null, args: list }
    }
    // x.animate....method(...): the methods, from the last back to .animate
    const methods = []
    for (let cur = node; ;) {
      const m = member(cur.firstChild)
      if (!m || !m.prop) return { ...base, kind: "other" }
      methods.unshift({ name: m.prop, from: m.object.to, dotFrom: m.dotFrom, to: cur.to, args: argList(cur.getChild("ArgList")) })
      const obj = m.object
      const om = member(obj)
      if (om?.prop === "animate") return { ...base, kind: "animate", target: text(om.object), methods, animateEnd: obj.to }
      if (obj?.name === "CallExpression") {
        const im = member(obj.firstChild)
        if (im?.prop === "animate" && obj.getChild("ArgList")) return { ...base, kind: "animate", target: text(im.object), methods, animateArgs: argList(obj.getChild("ArgList")) }
        cur = obj
        continue
      }
      return { ...base, kind: "other" }
    }
  }
  // A group (LaggedStart(Create(a), Create(b), lag_ratio=0.3)) stands for the animations in it, each its own,
  // with group: the group's call ({ from, to, fn, args }) it sits in
  const groups = []
  const flat = (node, group = null) => {
    const head = node.name === "CallExpression" ? node.firstChild : null, args = node.getChild?.("ArgList")
    if (head?.name === "VariableName" && GROUPS.includes(text(head)) && args) {
      const g = { from: node.from, to: node.to, fn: text(head), args: argList(args), group, index: groups.length }
      groups.push(g)
      return g.args.items.filter(i => !i.name).flatMap(i => flat(i.node, g))
    }
    if (head?.name === "VariableName" && text(head) === "LaggedStartMap" && args) {
      const g = { from: node.from, to: node.to, fn: "LaggedStartMap", args: argList(args), group, index: groups.length, map: true }
      groups.push(g)
      return [{ from: node.from, to: node.to, text: text(node), kind: "other", group: g }]
    }
    const a = parse(node)
    return [group ? { ...a, group } : a]
  }
  const play = argList(call.getChild("ArgList"))
  const anims = play.items.filter(i => !i.name).flatMap(i => flat(i.node))
  return { anims, groups, play }
}

// The change to an argument list ({ open, close, items: [{ name, nameFrom, from, to }] }, positions in the code)
// that sets name=code, or takes it out (code null). Null if there's nothing to change.
export function kwargChange(list, name, code) {
  const items = list.items, i = items.findIndex(a => a.name === name)
  const it = items[i]
  if (it && code != null) return { from: it.from, to: it.to, insert: code }
  if (it) {
    if (i > 0) return { from: items[i - 1].to, to: it.to, insert: "" }
    if (items.length > 1) return { from: it.nameFrom, to: items[1].nameFrom, insert: "" }
    return { from: list.open, to: list.close, insert: "" }
  }
  if (code == null) return null
  return items.length ? { from: items.at(-1).to, to: items.at(-1).to, insert: `, ${name}=${code}` } : { from: list.open, to: list.open, insert: `${name}=${code}` }
}

export function appendChainMethod(anim, methodName, valueCode) {
  if (anim?.kind !== "animate" || !anim.methods?.length) return null
  return { from: anim.to, to: anim.to, insert: `.${methodName}(${valueCode})` }
}

export function replaceChainMethod(anim, methodIndex, methodName, valueCode) {
  if (anim?.kind !== "animate") return null
  const m = anim.methods?.[methodIndex]
  if (!m || m.name === methodName) return null
  const from = m.dotFrom ?? m.from
  return { from, to: m.to, insert: `.${methodName}(${valueCode})` }
}

export function removeChainMethod(anim, methodIndex) {
  if (anim?.kind !== "animate" || !anim.methods || anim.methods.length < 2) return null
  const m = anim.methods[methodIndex]
  if (!m) return null
  return { from: m.from, to: m.to, insert: "" }
}

export function animateRunTimeChange(anim, code) {
  if (anim?.kind !== "animate") return null
  if (anim.animateArgs) {
    if (code == null && anim.animateArgs.items.length === 1 && anim.animateArgs.items[0].name === "run_time") {
      return { from: anim.animateArgs.open - 1, to: anim.animateArgs.close + 1, insert: "" }
    }
    return kwargChange(anim.animateArgs, "run_time", code)
  }
  return code == null ? null : { from: anim.animateEnd, to: anim.animateEnd, insert: `(run_time=${code})` }
}

// Describes the editable arguments on one `.animate` method link, handling primary positional/named args,
// extra kwargs (e.g. `set_fill(RED, opacity=0.5)`), custom single-arg methods (`set_value(2 * PI)`), and zero-arg methods.
export function methodArgSpecs(method, methodArgMap) {
  const items = method?.args?.items ?? []
  const kwItems = items.filter(i => i.name)
  const posItems = items.filter(i => !i.name)
  const specs = []
  if (method && method.name in methodArgMap) {
    const argName = methodArgMap[method.name]
    const existing = kwItems.find(i => i.name === argName) ?? posItems[0] ?? null
    specs.push({ argName, positional: !existing?.name, clearable: false, item: existing })
    for (const it of kwItems) {
      if (it === existing) continue
      specs.push({ argName: it.name, positional: false, clearable: true, item: it })
    }
  } else if (method) {
    if (posItems.length > 0) specs.push({ argName: method.name, positional: true, clearable: false, item: posItems[0] })
    for (const it of kwItems) {
      specs.push({ argName: it.name, positional: false, clearable: true, item: it })
    }
  }
  return specs
}

export function methodArgChange(method, spec, code) {
  if (!method || !spec) return null
  if (spec.positional) {
    if (code == null) return null
    const it = spec.item ?? method.args.items.find(i => !i.name)
    if (it) return { from: it.from, to: it.to, insert: code }
    return { from: method.args.open, to: method.args.open, insert: method.args.items.length ? `${code}, ` : code }
  }
  return kwargChange(method.args, spec.argName, code)
}

export function applyTextChange(src, change) {
  return src.slice(0, change.from) + change.insert + src.slice(change.to)
}
