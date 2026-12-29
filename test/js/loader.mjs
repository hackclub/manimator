// A Node module-resolution hook that resolves the way config/importmap.rb's pin and pin_all_from lines do, so tests
// can import the editor's modules by the same bare names the browser uses ("editor/frames", "controllers/…",
// "docs/…", "onboarding/…", "workers/…", and vendored packages like "@codemirror/state").
import { readFileSync, existsSync } from "node:fs"
import { pathToFileURL, fileURLToPath } from "node:url"
import { resolve as resolvePath, dirname } from "node:path"

const ROOT = resolvePath(dirname(fileURLToPath(import.meta.url)), "../..")
const JS_ROOT = `${ROOT}/app/javascript`
const VENDOR_ROOT = `${ROOT}/vendor/javascript`
const MAPPED = ["editor/", "controllers/", "docs/", "onboarding/", "workers/"]

const PINS = new Map()
for (const line of readFileSync(`${ROOT}/config/importmap.rb`, "utf8").split("\n")) {
  const m = /^pin\s+"([^"]+)"(?:\s*,\s*to:\s*"([^"]+)")?/.exec(line.trim())
  if (!m) continue
  const name = m[1], target = m[2] ?? `${name}.js`
  const vendor = `${VENDOR_ROOT}/${target}`, app = `${JS_ROOT}/${target}`
  if (existsSync(vendor)) PINS.set(name, pathToFileURL(vendor).href)
  else if (existsSync(app)) PINS.set(name, pathToFileURL(app).href)
}

export function resolve(specifier, context, next) {
  if (PINS.has(specifier)) {
    return { url: PINS.get(specifier), shortCircuit: true }
  }
  if (MAPPED.some((p) => specifier.startsWith(p))) {
    const file = specifier.endsWith(".js") ? specifier : `${specifier}.js`
    return { url: pathToFileURL(`${JS_ROOT}/${file}`).href, shortCircuit: true }
  }
  return next(specifier, context)
}
