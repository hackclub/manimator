import crypto from "node:crypto"
import fs from "node:fs"
import http from "node:http"
import os from "node:os"
import path from "node:path"
import { ROOT } from "../audit_scope.mjs"
import { SHARED_BROWSER_SLOTS_DIR } from "../transition_audit/env.mjs"
import { collectAuditOverview, discoverMainRepo } from "./collect.mjs"
import { renderDashboardHtml } from "./render.mjs"

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mp4": "video/mp4",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
}

const BLOCKED_EXTS = new Set([".pid", ".log"])
const RANGE_ABLE_EXTS = new Set([".mp4", ".jpg", ".jpeg", ".png", ".webp"])

function setSecurityHeaders(res) {
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.setHeader("Referrer-Policy", "no-referrer")
  res.setHeader("X-Frame-Options", "SAMEORIGIN")
}

function sendText(res, status, body, contentType = "text/plain; charset=utf-8", headOnly = false) {
  setSecurityHeaders(res)
  const buf = Buffer.from(body, "utf8")
  res.writeHead(status, {
    "Content-Type": contentType,
    "Content-Length": buf.length,
    "Cache-Control": "no-store",
  })
  res.end(headOnly ? undefined : buf)
}

function sendJson(res, status, obj, headOnly = false) {
  sendText(res, status, JSON.stringify(obj, null, 2) + "\n", "application/json; charset=utf-8", headOnly)
}

function verifyBasicAuth(authHeader, expected) {
  if (!expected) return true
  if (typeof authHeader !== "string" || !authHeader.startsWith("Basic ")) return false
  let decoded = ""
  try {
    decoded = Buffer.from(authHeader.slice(6).trim(), "base64").toString("utf8")
  } catch {
    return false
  }
  const a = Buffer.from(decoded, "utf8")
  const b = Buffer.from(expected, "utf8")
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

function resolveSafeStaticPath(baseDir, rawSubpath) {
  if (typeof rawSubpath !== "string" || !rawSubpath) return { error: 404 }
  let decoded
  try {
    decoded = decodeURIComponent(rawSubpath)
  } catch {
    return { error: 400 }
  }
  if (decoded.includes("\0") || decoded.includes("\\")) return { error: 400 }
  const segments = decoded.split("/").filter(s => s.length > 0)
  if (!segments.length) return { error: 404 }
  for (const seg of segments) {
    if (seg === "." || seg === ".." || seg.startsWith(".")) return { error: 403 }
  }

  const ext = path.extname(segments[segments.length - 1]).toLowerCase()
  if (BLOCKED_EXTS.has(ext) || !CONTENT_TYPES[ext]) return { error: 403 }

  if (!fs.existsSync(baseDir)) return { error: 404 }
  let realBase
  try {
    realBase = fs.realpathSync(baseDir)
  } catch {
    return { error: 404 }
  }

  const candidate = path.resolve(realBase, ...segments)
  let realTarget
  try {
    realTarget = fs.realpathSync(candidate)
  } catch {
    return { error: 404 }
  }
  if (!realTarget.startsWith(realBase + path.sep)) return { error: 403 }

  let stat
  try {
    stat = fs.statSync(realTarget)
  } catch {
    return { error: 404 }
  }
  if (!stat.isFile()) return { error: 404 }

  return { filePath: realTarget, ext, size: stat.size, contentType: CONTENT_TYPES[ext] }
}

function serveStaticFile(req, res, baseDir, rawSubpath, headOnly) {
  const resolved = resolveSafeStaticPath(baseDir, rawSubpath)
  if (resolved.error) {
    sendText(res, resolved.error, `${resolved.error === 404 ? "Not found" : "Forbidden"}\n`, "text/plain; charset=utf-8", headOnly)
    return
  }

  const { filePath, ext, size, contentType } = resolved
  setSecurityHeaders(res)
  res.setHeader("Content-Type", contentType)
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("Accept-Ranges", RANGE_ABLE_EXTS.has(ext) ? "bytes" : "none")

  const rangeHeader = req.headers.range
  if (RANGE_ABLE_EXTS.has(ext) && typeof rangeHeader === "string" && rangeHeader.startsWith("bytes=")) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim())
    if (!m) {
      res.writeHead(416, { "Content-Range": `bytes */${size}` })
      res.end()
      return
    }
    let start = m[1] === "" ? null : Number(m[1])
    let end = m[2] === "" ? null : Number(m[2])
    if (start === null && end !== null) {
      // Suffix byte range: last `end` bytes
      start = Math.max(0, size - end)
      end = size - 1
    } else {
      if (start === null) start = 0
      if (end === null || end >= size) end = size - 1
    }
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start > end || start >= size) {
      res.writeHead(416, { "Content-Range": `bytes */${size}` })
      res.end()
      return
    }
    res.writeHead(206, {
      "Content-Range": `bytes ${start}-${end}/${size}`,
      "Content-Length": end - start + 1,
    })
    if (headOnly) {
      res.end()
      return
    }
    const stream = fs.createReadStream(filePath, { start, end })
    stream.on("error", () => res.destroy())
    stream.pipe(res)
    return
  }

  res.writeHead(200, { "Content-Length": size })
  if (headOnly) {
    res.end()
    return
  }
  const stream = fs.createReadStream(filePath)
  stream.on("error", () => res.destroy())
  stream.pipe(res)
}

export function createDashboardServer({
  repoRoot = ROOT,
  mainRepoRoot = null,
  slotsDir = SHARED_BROWSER_SLOTS_DIR,
  auth = process.env.AUDIT_DASHBOARD_AUTH || "",
} = {}) {
  const resolvedRepo = path.resolve(repoRoot)
  const resolvedMain = path.resolve(mainRepoRoot || discoverMainRepo(resolvedRepo))
  const resolvedSlots = path.resolve(slotsDir || SHARED_BROWSER_SLOTS_DIR)
  const startedAtMs = Date.now()

  const staticMounts = [
    { prefix: "/transition-audit/", dir: path.join(resolvedRepo, "tmp/transition-audit") },
    { prefix: "/virtual-user-qa/", dir: path.join(resolvedRepo, "tmp/virtual-user-qa") },
    { prefix: "/kb-audit/", dir: path.join(resolvedRepo, "tmp/kb-audit") },
  ]

  return http.createServer((req, res) => {
    const method = req.method || "GET"
    if (method !== "GET" && method !== "HEAD") {
      setSecurityHeaders(res)
      res.writeHead(405, { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" })
      res.end("Method Not Allowed\n")
      return
    }
    const headOnly = method === "HEAD"

    if (auth && !verifyBasicAuth(req.headers.authorization, auth)) {
      setSecurityHeaders(res)
      res.writeHead(401, {
        "WWW-Authenticate": 'Basic realm="Manimator Audit Dashboard"',
        "Content-Type": "text/plain; charset=utf-8",
      })
      res.end(headOnly ? undefined : "Unauthorized\n")
      return
    }

    let pathname = "/"
    try {
      const url = new URL(req.url || "/", "http://127.0.0.1")
      pathname = url.pathname
    } catch {
      sendText(res, 400, "Bad Request\n", "text/plain; charset=utf-8", headOnly)
      return
    }

    if (pathname === "/health") {
      sendJson(res, 200, {
        ok: true,
        hostname: os.hostname(),
        uptimeSec: Math.round((Date.now() - startedAtMs) / 1000),
        generatedAt: new Date().toISOString(),
      }, headOnly)
      return
    }

    if (pathname === "/api/overview") {
      try {
        const overview = collectAuditOverview({
          repoRoot: resolvedRepo,
          mainRepoRoot: resolvedMain,
          slotsDir: resolvedSlots,
        })
        sendJson(res, 200, overview, headOnly)
      } catch (err) {
        sendJson(res, 500, { ok: false, error: String(err?.message || err) }, headOnly)
      }
      return
    }

    if (pathname === "/") {
      try {
        const overview = collectAuditOverview({
          repoRoot: resolvedRepo,
          mainRepoRoot: resolvedMain,
          slotsDir: resolvedSlots,
        })
        sendText(res, 200, renderDashboardHtml(overview), "text/html; charset=utf-8", headOnly)
      } catch (err) {
        sendText(res, 500, `Dashboard error: ${err?.message || err}\n`, "text/plain; charset=utf-8", headOnly)
      }
      return
    }

    if (pathname === "/transition-audit" || pathname === "/transition-audit/") {
      const galleryPath = path.join(resolvedRepo, "tmp/transition-audit/log.html")
      if (fs.existsSync(galleryPath)) {
        setSecurityHeaders(res)
        res.writeHead(302, { Location: "/transition-audit/log.html" })
        res.end()
      } else {
        sendText(res, 404, "Transition audit gallery has not been generated yet.\n", "text/plain; charset=utf-8", headOnly)
      }
      return
    }

    // Use raw path before URL normalization so /transition-audit/../../etc/passwd is explicitly caught.
    const rawPath = (req.url || "/").split("?")[0]
    for (const mount of staticMounts) {
      if (rawPath.startsWith(mount.prefix)) {
        serveStaticFile(req, res, mount.dir, rawPath.slice(mount.prefix.length), headOnly)
        return
      }
    }
    if (/%(?:2e|2f|5c)/i.test(rawPath) || rawPath.includes("..")) {
      sendText(res, 403, "Forbidden\n", "text/plain; charset=utf-8", headOnly)
      return
    }

    sendText(res, 404, "Not found\n", "text/plain; charset=utf-8", headOnly)
  })
}
