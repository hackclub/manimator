import fs from "node:fs"
import net from "node:net"
import os from "node:os"
import path from "node:path"
import { execFileSync, spawn } from "node:child_process"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const ROOT = path.resolve(HERE, "../..")
export const AUDIT_DIR = path.resolve(process.env.AUDIT_DIR || path.join(ROOT, "tmp/transition-audit"))
export const SHEETS_DIR = process.env.AUDIT_SHEETS_DIR || path.join(AUDIT_DIR, "sheets")
export const CLIPS_DIR = process.env.AUDIT_CLIPS_DIR || path.join(AUDIT_DIR, "clips")
export const SLOTS_DIR = path.join(AUDIT_DIR, "slots")
export const SESSION_FILE = path.join(AUDIT_DIR, ".session.json")
export const DEFAULT_BASE_URL = "http://127.0.0.1:3022"
export const DEFAULT_HCA_ID = "dev!ui-transitions"
export const DEFAULT_USER_NAME = "UI Transitions"

export function ensureAuditDirs() {
  fs.mkdirSync(AUDIT_DIR, { recursive: true })
  fs.mkdirSync(SHEETS_DIR, { recursive: true })
  fs.mkdirSync(CLIPS_DIR, { recursive: true })
  fs.mkdirSync(SLOTS_DIR, { recursive: true })
}

export function resolveBaseUrl(override = null) {
  return (override || process.env.AUDIT_BASE_URL || process.env.BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, "")
}

export function railsEnv() {
  const home = os.homedir()
  const extra = [
    path.join(home, ".rbenv/shims"),
    path.join(home, ".asdf/shims"),
    path.join(home, ".local/share/mise/shims"),
  ].filter(p => fs.existsSync(p))
  const cur = process.env.PATH || ""
  const joined = [...extra, ...cur.split(path.delimiter).filter(Boolean)]
  return { ...process.env, PATH: [...new Set(joined)].join(path.delimiter) }
}

function newestMatch(dir, filterFn) {
  if (!fs.existsSync(dir)) return null
  const hits = []
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name)
    const candidate = filterFn(full, name)
    if (!candidate || !fs.existsSync(candidate)) continue
    let mtimeMs = 0
    try { mtimeMs = fs.statSync(candidate).mtimeMs } catch {}
    hits.push({ candidate, mtimeMs })
  }
  hits.sort((a, b) => b.mtimeMs - a.mtimeMs)
  return hits[0]?.candidate || null
}

export function resolvePlaywrightPath() {
  if (process.env.PLAYWRIGHT_PATH && fs.existsSync(process.env.PLAYWRIGHT_PATH)) {
    return process.env.PLAYWRIGHT_PATH
  }
  const candidates = []
  if (process.env.NODE_PATH) {
    for (const dir of process.env.NODE_PATH.split(path.delimiter).filter(Boolean)) {
      candidates.push(path.join(dir, "playwright/index.mjs"))
      candidates.push(path.join(dir, "playwright"))
    }
  }
  candidates.push(path.join(ROOT, "node_modules/playwright/index.mjs"))
  candidates.push(path.join(ROOT, "node_modules/playwright"))
  for (const c of candidates) {
    if (fs.existsSync(c)) {
      return c.endsWith(".mjs") || c.endsWith(".js") ? c : path.join(c, "index.mjs")
    }
  }
  const npxRoot = path.join(os.homedir(), ".npm/_npx")
  const found = newestMatch(npxRoot, full => path.join(full, "node_modules/playwright/index.mjs"))
  if (found) return found
  throw new Error(
    "Could not locate Playwright. Set PLAYWRIGHT_PATH=/path/to/playwright/index.mjs or NODE_PATH=/path/to/node_modules."
  )
}

export function isRemoteEnvironment() {
  return (
    process.env.CODESPACES === "true" ||
    process.env.AUDIT_REMOTE === "1" ||
    os.totalmem() >= 32 * 1024 ** 3
  )
}

export function defaultMaxSlots() {
  return isRemoteEnvironment() ? 6 : 2
}

export function resolveChromiumPath(playwright) {
  if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) {
    return process.env.CHROMIUM_PATH
  }
  try {
    const exe = playwright?.chromium?.executablePath?.()
    if (exe && fs.existsSync(exe)) return exe
  } catch {}

  for (const sysChrome of [
    "/opt/google/chrome/chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
  ]) {
    if (fs.existsSync(sysChrome)) return sysChrome
  }

  const cacheRoots = [
    path.join(os.homedir(), "Library/Caches/ms-playwright"),
    path.join(os.homedir(), ".cache/ms-playwright"),
  ]
  for (const root of cacheRoots) {
    const fullBrowser = newestMatch(root, (full, name) => {
      if (!/^chromium-\d+$/.test(name)) return null
      for (const rel of [
        "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
        "chrome-mac/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
        "chrome-linux/chrome",
      ]) {
        const p = path.join(full, rel)
        if (fs.existsSync(p)) return p
      }
      return null
    })
    if (fullBrowser) return fullBrowser

    const shell = newestMatch(root, (full, name) => {
      if (!/^chromium_headless_shell-\d+$/.test(name)) return null
      for (const rel of [
        "chrome-headless-shell-mac-arm64/chrome-headless-shell",
        "chrome-headless-shell-mac/chrome-headless-shell",
        "chrome-headless-shell-linux64/chrome-headless-shell",
      ]) {
        const p = path.join(full, rel)
        if (fs.existsSync(p)) return p
      }
      return null
    })
    if (shell) return shell
  }
  throw new Error(
    "Could not locate cached Chromium. Set CHROMIUM_PATH=/path/to/chromium or install Playwright's Chromium binary."
  )
}

export function resolveBinary(name, envKey = null, fallbacks = []) {
  if (envKey && process.env[envKey] && fs.existsSync(process.env[envKey])) {
    return process.env[envKey]
  }
  try {
    const out = execFileSync("which", [name], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()
    if (out && fs.existsSync(out)) return out
  } catch {}
  for (const fb of fallbacks) {
    if (fs.existsSync(fb)) return fb
  }
  return null
}

export function resolveFfmpeg() {
  return resolveBinary("ffmpeg", "FFMPEG_PATH", ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg"])
}

export function resolveFfprobe() {
  return resolveBinary("ffprobe", "FFPROBE_PATH", ["/opt/homebrew/bin/ffprobe", "/usr/local/bin/ffprobe"])
}

export function currentGitSha() {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim()
  } catch {
    return "unknown"
  }
}

let cachedSession = null

export function ensureAuditScene({
  hcaId = process.env.AUDIT_HCA_ID || DEFAULT_HCA_ID,
  name = DEFAULT_USER_NAME,
  refresh = false,
} = {}) {
  const envUser = Number(process.env.AUDIT_USER_ID)
  const envScene = Number(process.env.AUDIT_SCENE_ID)
  if (!refresh && Number.isInteger(envUser) && envUser > 0 && Number.isInteger(envScene) && envScene > 0) {
    return { userId: envUser, sceneId: envScene, source: "env" }
  }
  if (!refresh && cachedSession) return cachedSession
  if (!refresh && fs.existsSync(SESSION_FILE)) {
    try {
      const saved = JSON.parse(fs.readFileSync(SESSION_FILE, "utf8"))
      if (saved?.hcaId === hcaId && saved.userId > 0 && saved.sceneId > 0) {
        cachedSession = { userId: saved.userId, sceneId: saved.sceneId, source: "cache" }
        return cachedSession
      }
    } catch {}
  }

  ensureAuditDirs()
  const ruby = `
    require "json"
    u = User.find_or_create_by!(hca_id: ${JSON.stringify(hcaId)}) { |x| x.name = ${JSON.stringify(name)} }
    u.ensure_feature_demo!
    s = u.scenes.find_by!(name: "FeatureDemo")
    puts JSON.generate({ userId: u.id, sceneId: s.id })
  `
  const out = execFileSync(path.join(ROOT, "bin/rails"), ["runner", ruby], {
    cwd: ROOT,
    env: railsEnv(),
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim()
  const line = out.split("\n").map(l => l.trim()).reverse().find(l => l.startsWith("{"))
  if (!line) throw new Error(`Failed to resolve FeatureDemo audit scene from rails runner output:\n${out}`)
  const parsed = JSON.parse(line)
  cachedSession = { userId: parsed.userId, sceneId: parsed.sceneId, source: "rails" }
  fs.writeFileSync(SESSION_FILE, JSON.stringify({ hcaId, ...parsed, updatedAt: new Date().toISOString() }, null, 2))
  return cachedSession
}

export function resetSceneDb({ userId, sceneId } = {}) {
  const target = userId && sceneId ? { userId, sceneId } : ensureAuditScene()
  execFileSync(
    path.join(ROOT, "bin/rails"),
    [
      "runner",
      `u = User.find(${Number(target.userId)}); s = u.scenes.find(${Number(target.sceneId)}); s.update!(code: Scene::FEATURE_DEMO, edited_at: Time.current)`,
    ],
    {
      cwd: ROOT,
      env: railsEnv(),
      stdio: "pipe",
    }
  )
}

export async function checkServerUp(baseUrl) {
  const res = await fetch(`${baseUrl}/up`)
  if (!res.ok) throw new Error(`Dev server health check failed at ${baseUrl}/up (HTTP ${res.status})`)
  return res.status
}

export function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.unref()
    srv.on("error", reject)
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address()
      const port = typeof addr === "object" && addr ? addr.port : null
      srv.close(err => {
        if (err) return reject(err)
        if (!port) return reject(new Error("Could not allocate a free ephemeral port"))
        resolve(port)
      })
    })
  })
}

function readLogTail(logFile, maxChars = 2000) {
  try {
    const txt = fs.readFileSync(logFile, "utf8")
    return txt.length > maxChars ? txt.slice(-maxChars) : txt
  } catch {
    return ""
  }
}

export async function withEphemeralServer(fn, { timeoutMs = 45000 } = {}) {
  ensureAuditDirs()
  const port = await findFreePort()
  const baseUrl = `http://127.0.0.1:${port}`
  const pidFile = path.join(AUDIT_DIR, `server-${process.pid}-${port}.pid`)
  const logFile = path.join(AUDIT_DIR, `server-${process.pid}-${port}.log`)
  const logFd = fs.openSync(logFile, "w")

  const child = spawn(
    path.join(ROOT, "bin/rails"),
    ["server", "-b", "127.0.0.1", "-p", String(port), "-P", pidFile],
    {
      cwd: ROOT,
      env: railsEnv(),
      stdio: ["ignore", logFd, logFd],
    }
  )

  let exited = false
  let exitCode = null
  let exitSignal = null
  let exitResolve = null
  const exitPromise = new Promise(resolve => { exitResolve = resolve })
  child.once("exit", (code, signal) => {
    exited = true
    exitCode = code
    exitSignal = signal
    exitResolve?.()
  })

  let stopping = false
  const stopServer = async () => {
    if (stopping) return
    stopping = true
    if (!exited && child.exitCode === null) {
      try { child.kill("SIGTERM") } catch {}
      await Promise.race([
        exitPromise,
        new Promise(r => setTimeout(r, 2500)),
      ])
      if (!exited && child.exitCode === null) {
        try { child.kill("SIGKILL") } catch {}
        await Promise.race([
          exitPromise,
          new Promise(r => setTimeout(r, 1000)),
        ])
      }
    }
    try { fs.closeSync(logFd) } catch {}
    try { fs.unlinkSync(pidFile) } catch {}
  }

  const onSig = sig => {
    stopServer().finally(() => process.exit(sig === "SIGINT" ? 130 : 143))
  }
  const onSigInt = () => onSig("SIGINT")
  const onSigTerm = () => onSig("SIGTERM")
  process.once("SIGINT", onSigInt)
  process.once("SIGTERM", onSigTerm)

  let succeeded = false
  try {
    const deadline = Date.now() + timeoutMs
    while (true) {
      if (exited) {
        throw new Error(
          `Ephemeral Rails server exited early (code=${exitCode}, signal=${exitSignal}):\n${readLogTail(logFile)}`
        )
      }
      try {
        const res = await fetch(`${baseUrl}/up`)
        if (res.ok) break
      } catch {}
      if (Date.now() >= deadline) {
        throw new Error(
          `Timed out waiting for ephemeral Rails server at ${baseUrl}/up after ${timeoutMs}ms:\n${readLogTail(logFile)}`
        )
      }
      await new Promise(r => setTimeout(r, 250))
    }
    const result = await fn(baseUrl)
    succeeded = true
    return result
  } finally {
    process.removeListener("SIGINT", onSigInt)
    process.removeListener("SIGTERM", onSigTerm)
    await stopServer()
    if (succeeded) {
      try { fs.unlinkSync(logFile) } catch {}
    }
  }
}
