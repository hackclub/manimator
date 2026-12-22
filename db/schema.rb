# This file is auto-generated from the current state of the database. Instead
# of editing this file, please use the migrations feature of Active Record to
# incrementally modify your database, and then regenerate this schema definition.
#
# This file is the source Rails uses to define your schema when running `bin/rails
# db:schema:load`. When creating a new database, `bin/rails db:schema:load` tends to
# be faster and is potentially less error prone than running all of your
# migrations from scratch. Old migrations may fail to apply correctly if those
# migrations use external dependencies or application code.
#
# It's strongly recommended that you check this file into your version control system.

ActiveRecord::Schema[8.1].define(version: 2026_12_22_120000) do
  # These are extensions that must be enabled in order to support this database
  enable_extension "pg_catalog.plpgsql"

  create_table "active_storage_attachments", force: :cascade do |t|
    t.string "name", null: false
    t.string "record_type", null: false
    t.bigint "record_id", null: false
    t.bigint "blob_id", null: false
    t.datetime "created_at", null: false
    t.index ["blob_id"], name: "index_active_storage_attachments_on_blob_id"
    t.index ["record_type", "record_id", "name", "blob_id"], name: "index_active_storage_attachments_uniqueness", unique: true
  end

  create_table "active_storage_blobs", force: :cascade do |t|
    t.string "key", null: false
    t.string "filename", null: false
    t.string "content_type"
    t.text "metadata"
    t.string "service_name", null: false
    t.bigint "byte_size", null: false
    t.string "checksum"
    t.datetime "created_at", null: false
    t.index ["key"], name: "index_active_storage_blobs_on_key", unique: true
  end

  create_table "active_storage_variant_records", force: :cascade do |t|
    t.bigint "blob_id", null: false
    t.string "variation_digest", null: false
    t.index ["blob_id", "variation_digest"], name: "index_active_storage_variant_records_uniqueness", unique: true
  end

  create_table "activities", force: :cascade do |t|
    t.bigint "user_id"
    t.string "visitor_id"
    t.date "activity_date", null: false
    t.integer "seconds", default: 0, null: false
    t.datetime "last_beat_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["user_id", "activity_date"], name: "index_activities_on_user_id_and_activity_date", unique: true, where: "(user_id IS NOT NULL)"
    t.index ["user_id"], name: "index_activities_on_user_id"
    t.index ["visitor_id", "activity_date"], name: "index_activities_on_visitor_id_and_activity_date", unique: true, where: "(user_id IS NULL)"
    t.check_constraint "user_id IS NOT NULL OR visitor_id IS NOT NULL", name: "activities_owner_present"
  end

  create_table "heartbeats", force: :cascade do |t|
    t.bigint "user_id", null: false
    t.bigint "scene_id"
    t.datetime "time", null: false
    t.integer "seconds", default: 0, null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["scene_id"], name: "index_heartbeats_on_scene_id"
    t.index ["user_id", "time"], name: "index_heartbeats_on_user_id_and_time"
    t.index ["user_id"], name: "index_heartbeats_on_user_id"
  end

  create_table "ideas", force: :cascade do |t|
    t.string "slug", null: false
    t.string "title", null: false
    t.string "name", null: false
    t.string "area", null: false
    t.jsonb "concepts", default: [], null: false
    t.jsonb "explain", default: {}, null: false
    t.jsonb "whatifs", default: [], null: false
    t.boolean "listed", default: true, null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["slug"], name: "index_ideas_on_slug", unique: true
  end

  create_table "nudges", force: :cascade do |t|
    t.bigint "user_id", null: false
    t.string "kind", null: false
    t.string "arm", null: false
    t.integer "variant"
    t.text "text"
    t.boolean "holdout", default: false, null: false
    t.string "token", null: false
    t.datetime "sent_at"
    t.boolean "delivered", default: false, null: false
    t.string "slack_channel"
    t.string "slack_ts"
    t.datetime "clicked_at"
    t.integer "clicks", default: 0, null: false
    t.datetime "opted_out_at"
    t.integer "reward"
    t.datetime "rewarded_at"
    t.date "built_on"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["token"], name: "index_nudges_on_token", unique: true
    t.index ["user_id", "sent_at"], name: "index_nudges_on_user_id_and_sent_at"
    t.index ["user_id"], name: "index_nudges_on_user_id"
  end

  create_table "onboarding_visits", force: :cascade do |t|
    t.string "visitor_id", null: false
    t.bigint "user_id"
    t.string "last_step"
    t.integer "question_index"
    t.jsonb "answers", default: {}, null: false
    t.float "k"
    t.string "referrer"
    t.jsonb "utm", default: {}, null: false
    t.datetime "last_seen_at", null: false
    t.datetime "pledged_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.string "email"
    t.string "email_source"
    t.string "first_name"
    t.datetime "email_skipped_at"
    t.string "followup_token"
    t.datetime "followup_at"
    t.string "followup_arm"
    t.datetime "followup_clicked_at"
    t.datetime "loops_synced_at"
    t.string "email_arm"
    t.index ["email"], name: "index_onboarding_visits_on_email"
    t.index ["followup_token"], name: "index_onboarding_visits_on_followup_token", unique: true
    t.index ["last_seen_at"], name: "index_onboarding_visits_on_last_seen_at"
    t.index ["user_id"], name: "index_onboarding_visits_on_user_id"
    t.index ["visitor_id"], name: "index_onboarding_visits_on_visitor_id", unique: true
  end

  create_table "pledges", force: :cascade do |t|
    t.string "visitor_id", null: false
    t.string "name"
    t.string "idea", null: false
    t.string "for_whom"
    t.string "prize"
    t.string "build_time", null: false
    t.integer "days_per_week", null: false
    t.integer "session_minutes", null: false
    t.string "timezone"
    t.date "ship_by"
    t.datetime "signed_at", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.bigint "user_id"
    t.datetime "next_session_at"
    t.string "question"
    t.index ["question"], name: "index_pledges_on_question"
    t.index ["user_id"], name: "index_pledges_on_user_id"
    t.index ["visitor_id"], name: "index_pledges_on_visitor_id"
  end

  create_table "scenes", force: :cascade do |t|
    t.bigint "user_id"
    t.string "visitor_id"
    t.string "name", default: "scene", null: false
    t.text "code", default: "", null: false
    t.integer "cursor_line"
    t.datetime "edited_at", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.text "frame"
    t.datetime "frame_at"
    t.datetime "shipped_at"
    t.integer "shipped_seconds"
    t.text "ship_note"
    t.datetime "approved_at"
    t.bigint "idea_id"
    t.string "whatif"
    t.string "example"
    t.bigint "style_id"
    t.index ["idea_id"], name: "index_scenes_on_idea_id"
    t.index ["style_id"], name: "index_scenes_on_style_id"
    t.index ["user_id", "edited_at"], name: "index_scenes_on_user_id_and_edited_at"
    t.index ["user_id"], name: "index_scenes_on_user_id"
    t.index ["visitor_id"], name: "index_scenes_on_visitor_id"
    t.check_constraint "user_id IS NOT NULL OR visitor_id IS NOT NULL", name: "scenes_owner_present"
  end

  create_table "solid_cache_entries", force: :cascade do |t|
    t.binary "key", null: false
    t.binary "value", null: false
    t.datetime "created_at", null: false
    t.bigint "key_hash", null: false
    t.integer "byte_size", null: false
    t.index ["byte_size"], name: "index_solid_cache_entries_on_byte_size"
    t.index ["key_hash", "byte_size"], name: "index_solid_cache_entries_on_key_hash_and_byte_size"
    t.index ["key_hash"], name: "index_solid_cache_entries_on_key_hash", unique: true
  end

  create_table "solid_queue_batch_executions", force: :cascade do |t|
    t.bigint "job_id", null: false
    t.bigint "batch_id", null: false
    t.datetime "created_at", null: false
    t.index ["batch_id"], name: "index_solid_queue_batch_executions_on_batch_id"
    t.index ["job_id"], name: "index_solid_queue_batch_executions_on_job_id", unique: true
  end

  create_table "solid_queue_batches", force: :cascade do |t|
    t.string "active_job_batch_id"
    t.string "description"
    t.text "on_finish"
    t.text "on_success"
    t.text "on_failure"
    t.text "metadata"
    t.integer "total_jobs", default: 0, null: false
    t.integer "completed_jobs", default: 0, null: false
    t.integer "failed_jobs", default: 0, null: false
    t.datetime "enqueued_at"
    t.datetime "finished_at"
    t.datetime "failed_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["active_job_batch_id"], name: "index_solid_queue_batches_on_active_job_batch_id", unique: true
    t.index ["finished_at"], name: "index_solid_queue_batches_on_finished_at"
  end

  create_table "solid_queue_blocked_executions", force: :cascade do |t|
    t.bigint "job_id", null: false
    t.string "queue_name", null: false
    t.integer "priority", default: 0, null: false
    t.string "concurrency_key", null: false
    t.datetime "expires_at", null: false
    t.datetime "created_at", null: false
    t.index ["concurrency_key", "priority", "job_id"], name: "index_solid_queue_blocked_executions_for_release"
    t.index ["expires_at", "concurrency_key"], name: "index_solid_queue_blocked_executions_for_maintenance"
    t.index ["job_id"], name: "index_solid_queue_blocked_executions_on_job_id", unique: true
  end

  create_table "solid_queue_claimed_executions", force: :cascade do |t|
    t.bigint "job_id", null: false
    t.bigint "process_id"
    t.datetime "created_at", null: false
    t.index ["job_id"], name: "index_solid_queue_claimed_executions_on_job_id", unique: true
    t.index ["process_id", "job_id"], name: "index_solid_queue_claimed_executions_on_process_id_and_job_id"
  end

  create_table "solid_queue_failed_executions", force: :cascade do |t|
    t.bigint "job_id", null: false
    t.text "error"
    t.datetime "created_at", null: false
    t.index ["job_id"], name: "index_solid_queue_failed_executions_on_job_id", unique: true
  end

  create_table "solid_queue_jobs", force: :cascade do |t|
    t.string "queue_name", null: false
    t.string "class_name", null: false
    t.text "arguments"
    t.integer "priority", default: 0, null: false
    t.string "active_job_id"
    t.datetime "scheduled_at"
    t.datetime "finished_at"
    t.string "concurrency_key"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.bigint "batch_id"
    t.index ["active_job_id"], name: "index_solid_queue_jobs_on_active_job_id"
    t.index ["batch_id"], name: "index_solid_queue_jobs_on_batch_id"
    t.index ["class_name"], name: "index_solid_queue_jobs_on_class_name"
    t.index ["finished_at"], name: "index_solid_queue_jobs_on_finished_at"
    t.index ["queue_name", "finished_at"], name: "index_solid_queue_jobs_for_filtering"
    t.index ["scheduled_at", "finished_at"], name: "index_solid_queue_jobs_for_alerting"
  end

  create_table "solid_queue_pauses", force: :cascade do |t|
    t.string "queue_name", null: false
    t.datetime "created_at", null: false
    t.index ["queue_name"], name: "index_solid_queue_pauses_on_queue_name", unique: true
  end

  create_table "solid_queue_processes", force: :cascade do |t|
    t.string "kind", null: false
    t.datetime "last_heartbeat_at", null: false
    t.bigint "supervisor_id"
    t.integer "pid", null: false
    t.string "hostname"
    t.text "metadata"
    t.datetime "created_at", null: false
    t.string "name", null: false
    t.index ["last_heartbeat_at"], name: "index_solid_queue_processes_on_last_heartbeat_at"
    t.index ["name", "supervisor_id"], name: "index_solid_queue_processes_on_name_and_supervisor_id", unique: true
    t.index ["supervisor_id"], name: "index_solid_queue_processes_on_supervisor_id"
  end

  create_table "solid_queue_ready_executions", force: :cascade do |t|
    t.bigint "job_id", null: false
    t.string "queue_name", null: false
    t.integer "priority", default: 0, null: false
    t.datetime "created_at", null: false
    t.index ["job_id"], name: "index_solid_queue_ready_executions_on_job_id", unique: true
    t.index ["priority", "job_id"], name: "index_solid_queue_poll_all"
    t.index ["queue_name", "priority", "job_id"], name: "index_solid_queue_poll_by_queue"
  end

  create_table "solid_queue_recurring_executions", force: :cascade do |t|
    t.bigint "job_id", null: false
    t.string "task_key", null: false
    t.datetime "run_at", null: false
    t.datetime "created_at", null: false
    t.index ["job_id"], name: "index_solid_queue_recurring_executions_on_job_id", unique: true
    t.index ["task_key", "run_at"], name: "index_solid_queue_recurring_executions_on_task_key_and_run_at", unique: true
  end

  create_table "solid_queue_recurring_tasks", force: :cascade do |t|
    t.string "key", null: false
    t.string "schedule", null: false
    t.string "command", limit: 2048
    t.string "class_name"
    t.text "arguments"
    t.string "queue_name"
    t.integer "priority", default: 0
    t.boolean "static", default: true, null: false
    t.text "description"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["key"], name: "index_solid_queue_recurring_tasks_on_key", unique: true
    t.index ["static"], name: "index_solid_queue_recurring_tasks_on_static"
  end

  create_table "solid_queue_scheduled_executions", force: :cascade do |t|
    t.bigint "job_id", null: false
    t.string "queue_name", null: false
    t.integer "priority", default: 0, null: false
    t.datetime "scheduled_at", null: false
    t.datetime "created_at", null: false
    t.index ["job_id"], name: "index_solid_queue_scheduled_executions_on_job_id", unique: true
    t.index ["scheduled_at", "priority", "job_id"], name: "index_solid_queue_dispatch_all"
  end

  create_table "solid_queue_semaphores", force: :cascade do |t|
    t.string "key", null: false
    t.integer "value", default: 1, null: false
    t.datetime "expires_at", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["expires_at"], name: "index_solid_queue_semaphores_on_expires_at"
    t.index ["key", "value"], name: "index_solid_queue_semaphores_on_key_and_value"
    t.index ["key"], name: "index_solid_queue_semaphores_on_key", unique: true
  end

  create_table "stickers", force: :cascade do |t|
    t.bigint "user_id", null: false
    t.datetime "earned_at", null: false
    t.datetime "sent_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["user_id"], name: "index_stickers_on_user_id", unique: true
  end

  create_table "styles", force: :cascade do |t|
    t.bigint "user_id", null: false
    t.string "name", null: false
    t.string "slug"
    t.string "font", default: "serif-cmu", null: false
    t.jsonb "palette", default: {}, null: false
    t.boolean "built_in", default: false, null: false
    t.integer "built_in_rank", default: 1000, null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["user_id", "built_in_rank"], name: "index_styles_on_user_id_and_built_in_rank"
    t.index ["user_id", "slug"], name: "index_styles_on_user_id_and_slug", unique: true, where: "(slug IS NOT NULL)"
    t.index ["user_id"], name: "index_styles_on_user_id"
  end

  create_table "users", force: :cascade do |t|
    t.string "hca_id", null: false
    t.string "email"
    t.string "name"
    t.string "first_name"
    t.string "slack_id"
    t.string "verification_status"
    t.boolean "ysws_eligible", default: false, null: false
    t.string "timezone"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.integer "current_streak", default: 0, null: false
    t.datetime "slack_muted_at"
    t.datetime "slack_dm_failed_at"
    t.datetime "slack_dmed_at"
    t.text "address"
    t.index ["hca_id"], name: "index_users_on_hca_id", unique: true
  end

  add_foreign_key "active_storage_attachments", "active_storage_blobs", column: "blob_id"
  add_foreign_key "active_storage_variant_records", "active_storage_blobs", column: "blob_id"
  add_foreign_key "activities", "users"
  add_foreign_key "heartbeats", "scenes", on_delete: :nullify
  add_foreign_key "heartbeats", "users"
  add_foreign_key "nudges", "users"
  add_foreign_key "onboarding_visits", "users"
  add_foreign_key "pledges", "users"
  add_foreign_key "scenes", "ideas"
  add_foreign_key "scenes", "styles"
  add_foreign_key "scenes", "users"
  add_foreign_key "solid_queue_batch_executions", "solid_queue_batches", column: "batch_id", on_delete: :cascade
  add_foreign_key "solid_queue_batch_executions", "solid_queue_jobs", column: "job_id", on_delete: :cascade
  add_foreign_key "solid_queue_blocked_executions", "solid_queue_jobs", column: "job_id", on_delete: :cascade
  add_foreign_key "solid_queue_claimed_executions", "solid_queue_jobs", column: "job_id", on_delete: :cascade
  add_foreign_key "solid_queue_failed_executions", "solid_queue_jobs", column: "job_id", on_delete: :cascade
  add_foreign_key "solid_queue_ready_executions", "solid_queue_jobs", column: "job_id", on_delete: :cascade
  add_foreign_key "solid_queue_recurring_executions", "solid_queue_jobs", column: "job_id", on_delete: :cascade
  add_foreign_key "solid_queue_scheduled_executions", "solid_queue_jobs", column: "job_id", on_delete: :cascade
  add_foreign_key "stickers", "users"
  add_foreign_key "styles", "users"
end
