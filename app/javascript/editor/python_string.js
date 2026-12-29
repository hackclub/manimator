// Python string literals, as the inspector's fields read and write them. No DOM here, so it's tested on its own
// (test/js/python_string_test.mjs).

// A Python string literal, read ("Hi", r'x^2', """…""") and written back the way it was quoted. Null if it isn't one.
export function stringValue(code) {
  const m = /^([rRuUbB]{0,2})("""|'''|"|')([\s\S]*)\2$/.exec(String(code ?? "").trim())
  if (!m) return null
  const quote = m[2], body = m[3], raw = /r/i.test(m[1])
  // Reject concatenated expressions like "a" + "b" where the opening quote closes before the end of the literal.
  for (let i = 0; i < body.length; i++) {
    if (!raw && body[i] === "\\") { i++; continue }
    if (body.startsWith(quote, i)) return null
  }
  return { prefix: m[1], quote, raw, text: raw ? body : body.replace(/\\(["'\\n])/g, (_, c) => c === "n" ? "\n" : c) }
}
export function stringCode(text, like = null) {
  let { prefix = "", quote = '"', raw = false } = like ?? {}
  // (what r"…" can't hold, its own quote, a line break or a last backslash, takes an ordinary string)
  if (raw && (text.includes(quote[0]) || (quote.length === 1 && text.includes("\n")) || text.endsWith("\\"))) { raw = false; prefix = prefix.replace(/r/i, "") }
  let body = text
  if (!raw) body = body.replace(/\\/g, "\\\\").replace(new RegExp(quote[0], "g"), `\\${quote[0]}`)
  if (quote.length === 1) body = body.replace(/\n/g, "\\n")
  return `${prefix}${quote}${body}${quote}`
}

// Words in a one-line field: a line break shows as ↵ there (an <input> would drop it), and is a break again in the code
export const oneLine = text => text.replace(/\n/g, "↵")
export const manyLines = text => text.replace(/↵/g, "\n")
