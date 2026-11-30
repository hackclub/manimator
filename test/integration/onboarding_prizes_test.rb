require "test_helper"

class OnboardingPrizesTest < ActionDispatch::IntegrationTest
  test "the story's prize step gets prices in hours: the postcard at 1, made at 1, with every prize, and no video counts" do
    get onboarding_path

    assert_response :success
    prizes = JSON.parse(css_select(".story").first["data-story-prizes-value"])
    postcard = prizes.find { |prize| prize["id"] == "postcard" }
    assert_equal [ 1, 1, true ], postcard.values_at("made_at_hours", "hours", "with_every_prize")
    assert prizes.without(postcard).none? { |prize| prize["with_every_prize"] }
    assert prizes.all? { |prize| prize["hours"].positive? && !prize.key?("videos") }
  end

  test "the story is told how long a video needs to ship and about how long one takes, for its dates" do
    get onboarding_path

    story = css_select(".story").first
    assert_equal Pledge::MIN_HOURS_TO_SHIP.to_s, story["data-story-min-ship-hours-value"]
    assert_equal [ 3, 5 ], JSON.parse(story["data-story-video-hours-value"])
  end
end
