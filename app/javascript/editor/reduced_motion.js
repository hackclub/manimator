// Shared reduced-motion query safe to import under Node tests (no window/matchMedia).
const REDUCED_QUERY = "(prefers-reduced-motion: reduce)"

export function prefersReducedMotion() {
  return typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(REDUCED_QUERY).matches
}

export function still() {
  return prefersReducedMotion()
}
