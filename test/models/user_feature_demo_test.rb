require "test_helper"

class UserFeatureDemoTest < ActiveSupport::TestCase
  test "a new account has the feature demo as a regular scene of its own" do
    user = User.create!(hca_id: "ident!grace")
    demo = user.scenes.sole
    assert_equal "FeatureDemo", demo.name
    assert_equal Scene::FEATURE_DEMO, demo.code
    assert_equal "making", demo.status
    assert_equal "feature_demo", demo.example
  end

  test "the demo sits under what they make, so the editor opens their own scene" do
    user = User.create!(hca_id: "ident!grace")
    mine = user.scenes.create!(code: "class Mine(Scene):\n    pass\n")
    assert_equal mine, user.scenes.recent.first
  end

  test "ensure_feature_demo! is idempotent when open, and restores a deleted or shipped copy" do
    user = User.create!(hca_id: "ident!grace")
    demo = user.scenes.sole
    assert_no_difference -> { user.scenes.count } do
      user.ensure_feature_demo!
    end

    demo.destroy!
    user.ensure_feature_demo!
    restored = user.scenes.find_by!(example: "feature_demo")
    assert_equal Scene::FEATURE_DEMO, restored.code
    assert_equal "making", restored.status
    assert_operator restored.edited_at, :<, user.created_at

    restored.update_columns(shipped_at: Time.current, shipped_seconds: 1)
    assert_difference -> { user.scenes.making.where(example: "feature_demo").count }, 1 do
      user.ensure_feature_demo!
    end
  end
end
