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
end
