require "test_helper"

# The Owned concern is what keeps "owned by a user, or a visitor until sign-in" (ADR-0012) in one place and makes
# User#adopt! hand over *every* owned model's pre-sign-in rows by iterating the registry instead of a hardcoded list.
# These tests guard the two ways that can regress: a new owned model that forgets `include Owned` (so adopt! never
# touches it and its rows orphan), and the adopt path itself skipping a registered model.
class OwnedTest < ActiveSupport::TestCase
  # A row that belongs to a user *or* a visitor has both a user_id and a visitor_id column; that pairing is the shape
  # of an owned record. Every model with that shape must include Owned, or its pre-sign-in rows orphan at sign-in.
  test "every model shaped like an owned record is registered in Owned.models" do
    Rails.application.eager_load!
    owned_shaped = ApplicationRecord.descendants.select do |model|
      model.table_exists? && (%w[user_id visitor_id] - model.column_names).empty?
    end
    assert_includes owned_shaped, Scene, "sanity: the structural signature should catch the known owned models"
    assert_equal owned_shaped.to_set, Owned.models.to_set,
      "a model with user_id + visitor_id must `include Owned` so User#adopt! takes its rows along"
  end

  # Build one visitor-owned row in each registered model, sign in, and assert the registry drove adoption for all of
  # them — not just the four adopt! used to name by hand.
  test "adopt! hands over a visitor row in every registered owned model" do
    Rails.application.eager_load!
    visitor = "v-owned-test"
    rows = {
      Activity => Activity.create!(visitor_id: visitor, activity_date: Date.new(2026, 11, 10), seconds: 100),
      Scene => Scene.create!(visitor_id: visitor, code: "x = 1", edited_at: Time.current),
      Pledge => Pledge.create!(visitor_id: visitor, idea: "a thing", build_time: "evening", days_per_week: 5,
        session_minutes: 60, signed_at: Time.current),
      OnboardingVisit => OnboardingVisit.create!(visitor_id: visitor, last_seen_at: Time.current)
    }
    assert_equal Owned.models.to_set, rows.keys.to_set, "build a row for each registered model so none is silently skipped"

    user = User.create!(hca_id: "ident!owned", timezone: "UTC")
    user.adopt!(visitor)

    rows.each_value { |row| assert_equal user.id, row.reload.user_id, "#{row.class} was not adopted" }
  end

  # The owner invariant is now enforced at the database on activities and scenes, not only by the model validation,
  # so a path that bypasses validation (update_all, raw SQL) still can't leave an ownerless row.
  test "activities and scenes reject a row with neither owner at the database" do
    [ Activity.new(activity_date: Date.current, seconds: 0), Scene.new(code: "", edited_at: Time.current) ].each do |row|
      assert_raises(ActiveRecord::StatementInvalid, "#{row.class} should hit its owner CHECK constraint") do
        row.save!(validate: false)
      end
    end
  end
end
