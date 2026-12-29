require "test_helper"
require "support/nudge_test_helper"

# Nudge::Eligibility decides whether π may speak, straight from a Nudge::Context's facts. These pin the predicates on
# their own, apart from the full delivery path exercised in nudge_test.
class Nudge::EligibilityTest < ActiveSupport::TestCase
  include NudgeTestHelper

  def eligibility(now = at(10), built_on: nil)
    Nudge::Eligibility.new(Nudge::Context.new(@user.reload, now, built_on:))
  end

  test "may_nudge? once reachable, awake, under the caps, not working, and today's goal unmet" do
    assert eligibility(at(10)).may_nudge?
  end

  test "may_nudge? is false in quiet hours" do
    # 3am her time is inside QUIET_FROM..QUIET_UNTIL.
    assert_not eligibility(at(10, hour: 3)).may_nudge?
  end

  test "may_nudge? is false once today's goal is met" do
    work(10, 60)
    assert_not eligibility(at(10, hour: 21)).may_nudge?
  end

  test "may_nudge? is false when π can't reach them" do
    @user.update!(slack_muted_at: Time.current)
    assert_not eligibility(at(10)).may_nudge?
  end

  test "cheer_due? needs a built_on whose day met its goal, and no cheer yet; may_cheer? also waits out quiet hours" do
    work(10, 60) # the goal's met on the 10th
    assert eligibility(at(10, hour: 21), built_on: Date.new(2026, 11, 10)).cheer_due?
    assert eligibility(at(10, hour: 21), built_on: Date.new(2026, 11, 10)).may_cheer?

    # In quiet hours the cheer is still due but held until morning.
    held = eligibility(at(11, hour: 3), built_on: Date.new(2026, 11, 10))
    assert held.cheer_due?
    assert_not held.may_cheer?
    assert_not_nil held.cheer_waits_until
  end

  test "cheer_due? is false for a day that never met its goal" do
    work(10, 5)
    assert_not eligibility(at(10, hour: 21), built_on: Date.new(2026, 11, 10)).cheer_due?
  end
end
