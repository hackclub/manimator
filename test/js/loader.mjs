// A Node module-resolution hook that mirrors config/importmap.rb's pin_all_from lines, so tests
// can import the editor's modules by the same bare names the browser uses ("editor/frames",
// "controllers/…", "docs/…", "onboarding/…", "workers/…"). Only these prefixes are intercepted;
// everything else (node: builtins, relative paths) falls through to the default resolver.
import { pathToFileURL } from "node:url"
import { resolve as resolvePath, dirname } from "node:path"
import { fileURLToPath } from "node:url"

const JS_ROOT = resolvePath(dirname(fileURLToPath(import.meta.url)), "../../app/javascript")
const MAPPED = ["editor/", "controllers/", "docs/", "onboarding/", "workers/"]

export function resolve(specifier, context, next) {
  if (MAPPED.some((p) => specifier.startsWith(p))) {
    const file = specifier.endsWith(".js") ? specifier : `${specifier}.js`
    return { url: pathToFileURL(`${JS_ROOT}/${file}`).href, shortCircuit: true }
  }
  return next(specifier, context)
}
