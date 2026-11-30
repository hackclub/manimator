// TeX to outlines for the Python checkers (script/tex/node_tex.py): one JSON string of TeX a line in, one line of
// JSON out, either the shapes or { "error": message }. The same module the Python worker loads in the browser.
import { createInterface } from "node:readline"
import { texToPaths } from "../../vendor/javascript/tex_paths.js"

for await (const line of createInterface({ input: process.stdin })) {
  let out
  try { out = texToPaths(JSON.parse(line)) } catch (e) { out = { error: String(e.message ?? e) } }
  process.stdout.write(JSON.stringify(out) + "\n")
}
