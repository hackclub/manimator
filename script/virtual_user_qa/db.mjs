import fs from "node:fs"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { ROOT, railsEnv, resolveFfprobe } from "../transition_audit/env.mjs"
import { assertSafeVirtualUserIdentity } from "./prompts.mjs"

function runRailsJson(rubyBody) {
  const wrapped = `
    require "json"
    raise "virtual-user-qa DB helpers only run in development" unless Rails.env.development?
    result = begin
      ${rubyBody}
    end
    puts JSON.generate(result)
  `
  const out = execFileSync(path.join(ROOT, "bin/rails"), ["runner", wrapped], {
    cwd: ROOT,
    env: railsEnv(),
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim()
  const line = out
    .split("\n")
    .map(l => l.trim())
    .reverse()
    .find(l => l.startsWith("{"))
  if (!line) throw new Error(`Failed to parse JSON from rails runner:\n${out}`)
  return JSON.parse(line)
}

/**
 * Seeds real 60-second Heartbeat rows for a throwaway dev!vuser-* scene so it reaches
 * Scene::MIN_SHIP_SECONDS without weakening Scene#ship!.
 * Call this ONLY AFTER verifying that shipping is blocked before 3 hours.
 */
export function seedSceneHours({ hcaId, sceneId, targetSeconds = 10800 }) {
  assertSafeVirtualUserIdentity(hcaId)
  const sid = Number(sceneId)
  const target = Number(targetSeconds)
  if (!Number.isInteger(sid) || sid <= 0) throw new Error(`Invalid sceneId: ${sceneId}`)
  if (!Number.isInteger(target) || target <= 0) throw new Error(`Invalid targetSeconds: ${targetSeconds}`)

  return runRailsJson(`
    hca_id = ${JSON.stringify(hcaId)}
    raise "Refusing non-virtual-user hca_id" unless hca_id.start_with?("dev!vuser-")
    u = User.find_by!(hca_id: hca_id)
    scene = u.scenes.find(${sid})
    raise "Scene #{scene.id} is already shipped" if scene.shipped?
    prev = scene.seconds
    needed = [ ${target} - prev, 0 ].max
    added = 0
    now = Time.current
    i = 0
    while needed > 0
      chunk = [ needed, 60 ].min
      Heartbeat.create!(user: u, scene: scene, time: now - (i * 60).seconds, seconds: chunk)
      needed -= chunk
      added += chunk
      i += 1
    end
    if added > 0
      tz = u.timezone.presence || "UTC"
      date = Activity.date_for(now, tz)
      day = Activity.of(user: u).find_or_create_by!(activity_date: date)
      day.update!(seconds: day.seconds + added, last_beat_at: now)
    end
    total = scene.reload.seconds
    {
      userId: u.id,
      hcaId: u.hca_id,
      sceneId: scene.id,
      previousSeconds: prev,
      addedSeconds: added,
      totalSeconds: total,
      minShipSeconds: Scene::MIN_SHIP_SECONDS,
      shippable: scene.ship_blocker(total).nil?
    }
  `)
}

/**
 * Verifies a shipped virtual-user scene in PostgreSQL, checks ActiveStorage MP4 blob +
 * ffprobe stream metadata, checks model immutability, and reports style lock state.
 */
export function verifyShippedScene({ hcaId, sceneId }) {
  assertSafeVirtualUserIdentity(hcaId)
  const sid = Number(sceneId)
  if (!Number.isInteger(sid) || sid <= 0) throw new Error(`Invalid sceneId: ${sceneId}`)

  const dbInfo = runRailsJson(`
    hca_id = ${JSON.stringify(hcaId)}
    raise "Refusing non-virtual-user hca_id" unless hca_id.start_with?("dev!vuser-")
    u = User.find_by!(hca_id: hca_id)
    scene = u.scenes.find(${sid})
    blob = scene.video.attached? ? scene.video.blob : nil
    blob_path = nil
    if blob && ActiveStorage::Blob.service.respond_to?(:path_for)
      p = ActiveStorage::Blob.service.path_for(blob.key)
      blob_path = p if File.exist?(p)
    end
    probe = u.scenes.find(${sid})
    probe.code = probe.code + "\\n# immutability check"
    immutability_ok = !probe.valid? && probe.errors.full_messages.any? { |m| m.include?("shipped") }
    {
      userId: u.id,
      hcaId: u.hca_id,
      sceneId: scene.id,
      name: scene.name,
      status: scene.status,
      shipped: scene.shipped?,
      shippedAt: scene.shipped_at&.iso8601,
      shippedSeconds: scene.shipped_seconds,
      minShipSeconds: Scene::MIN_SHIP_SECONDS,
      shipNote: scene.ship_note,
      videoAttached: scene.video.attached?,
      contentType: blob&.content_type,
      byteSize: blob&.byte_size,
      blobKey: blob&.key,
      blobPath: blob_path,
      immutabilityOk: immutability_ok,
      styleId: scene.style_id,
      styleLocked: scene.style&.locked_by_ship? || false,
      pledgeSlug: u.latest_pledge&.question
    }
  `)

  let ffprobeResult = null
  const ffprobe = resolveFfprobe()
  if (ffprobe && dbInfo.blobPath && fs.existsSync(dbInfo.blobPath)) {
    try {
      const raw = execFileSync(
        ffprobe,
        [
          "-v",
          "error",
          "-select_streams",
          "v:0",
          "-show_entries",
          "stream=codec_name,width,height,nb_frames,duration",
          "-of",
          "json",
          dbInfo.blobPath,
        ],
        { encoding: "utf8" }
      )
      const stream = JSON.parse(raw).streams?.[0] || null
      ffprobeResult = stream
        ? {
            codec: stream.codec_name,
            width: Number(stream.width || 0),
            height: Number(stream.height || 0),
            nbFrames: Number(stream.nb_frames || 0),
            durationSec: Number(Number(stream.duration || 0).toFixed(2)),
            valid: stream.codec_name === "h264" && Number(stream.nb_frames || 0) > 0,
          }
        : { valid: false }
    } catch (err) {
      ffprobeResult = { valid: false, error: String(err?.message || err) }
    }
  }

  return {
    ...dbInfo,
    ffprobe: ffprobeResult,
    ok:
      dbInfo.shipped &&
      dbInfo.status === "in_review" &&
      dbInfo.shippedSeconds >= dbInfo.minShipSeconds &&
      dbInfo.videoAttached &&
      dbInfo.contentType === "video/mp4" &&
      dbInfo.byteSize > 0 &&
      dbInfo.immutabilityOk &&
      (!ffprobeResult || ffprobeResult.valid),
  }
}

export function getTakenQuestionSlugs() {
  return runRailsJson(`
    taken = Pledge.taken
    limit = Pledge::PER_QUESTION
    full = taken.select { |_, count| count >= limit }.keys.sort
    { perQuestion: limit, fullSlugs: full, taken: taken }
  `)
}

export function inspectUser({ hcaId }) {
  assertSafeVirtualUserIdentity(hcaId)
  return runRailsJson(`
    hca_id = ${JSON.stringify(hcaId)}
    raise "Refusing non-virtual-user hca_id" unless hca_id.start_with?("dev!vuser-")
    u = User.find_by(hca_id: hca_id)
    if u.nil?
      { found: false, hcaId: hca_id }
    else
      {
        found: true,
        userId: u.id,
        hcaId: u.hca_id,
        email: u.email,
        name: u.name,
        pledge: u.latest_pledge&.slice(:id, :idea, :question, :prize, :build_time, :days_per_week, :session_minutes),
        scenes: u.scenes.order(:id).map { |s| { id: s.id, name: s.name, status: s.status, seconds: s.seconds, example: s.example, style_id: s.style_id, video_attached: s.video.attached? } },
        customStyles: u.styles.where(built_in: false).map { |st| { id: st.id, name: st.name, font: st.font, locked: st.locked_by_ship? } }
      }
    end
  `)
}

/**
 * Deletes throwaway dev!vuser-*@example.test rows and synchronously purges their
 * ActiveStorage MP4 blobs so disk space is reclaimed immediately.
 */
export function cleanupVirtualUsers({ specificHcaId = null } = {}) {
  if (specificHcaId) assertSafeVirtualUserIdentity(specificHcaId)
  return runRailsJson(`
    specific = ${specificHcaId ? JSON.stringify(specificHcaId) : "nil"}
    users = if specific
      User.where(hca_id: specific)
    else
      User.where("hca_id LIKE ?", "dev!vuser-%@example.test")
    end

    users_deleted = 0
    scenes_deleted = 0
    blobs_purged = 0
    visitor_ids = []

    users.find_each do |u|
      raise "Safety abort: non-vuser #{u.hca_id}" unless u.hca_id.start_with?("dev!vuser-") && u.hca_id.end_with?("@example.test")
      visitor_ids.concat(u.onboarding_visits.pluck(:visitor_id))
      visitor_ids.concat(u.pledges.pluck(:visitor_id))

      # Purge videos synchronously and destroy scenes BEFORE styles (Style#prevent_destroy_if_shipped).
      u.scenes.find_each do |s|
        if s.video.attached?
          s.video.purge
          blobs_purged += 1
        end
        s.destroy!
        scenes_deleted += 1
      end
      u.styles.destroy_all
      u.heartbeats.delete_all
      u.activities.destroy_all
      u.pledges.destroy_all
      u.onboarding_visits.destroy_all
      u.nudges.destroy_all
      u.sticker&.destroy!
      u.destroy!
      users_deleted += 1
    end

    orphan_visits = if specific
      email = specific.delete_prefix("dev!")
      OnboardingVisit.where("LOWER(email) = ?", email.downcase)
    else
      OnboardingVisit.where("LOWER(email) LIKE ?", "vuser-%@example.test")
    end
    visitor_ids.concat(orphan_visits.pluck(:visitor_id))
    visitor_ids.uniq!

    pledges_deleted = visitor_ids.any? ? Pledge.where(visitor_id: visitor_ids, user_id: nil).delete_all : 0
    visits_deleted = orphan_visits.delete_all

    {
      usersDeleted: users_deleted,
      scenesDeleted: scenes_deleted,
      blobsPurged: blobs_purged,
      pledgesDeleted: pledges_deleted,
      visitsDeleted: visits_deleted
    }
  `)
}
