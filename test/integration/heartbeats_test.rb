require "test_helper"
require "support/goal_test_helper"

class HeartbeatsTest < ActionDispatch::IntegrationTest
  include GoalTestHelper

  KEYS = %w[today_seconds goal_seconds completed first_day streak total_seconds week postcard_seconds scene_seconds].freeze
  NOON = Time.utc(2026, 11, 10, 12)

  setup { travel_to NOON }

  # The seven days up to Tuesday the 10th, with the ones that reached their goal
  def week(*done)
    %w[w t f s s m t].each_with_index.map { |day, i| { "day" => day, "done" => done.include?(Date.new(2026, 11, 4 + i)) } }
  end

  def beat(timezone: "UTC", **params)
    post heartbeat_path, params: { timezone:, **params }, as: :json
    assert_response :ok
    response.parsed_body
  end

  test "signed out, there's no heartbeat: asking or beating is a 401 and counts nothing" do
    get heartbeat_path, params: { timezone: "UTC" }, headers: { "Accept" => "application/json" }
    assert_response :unauthorized
    post heartbeat_path, params: { timezone: "UTC" }, as: :json
    assert_response :unauthorized
    assert_equal 0, Activity.count
  end

  test "your beats add up, and asking counts nothing" do
    user = sign_in
    get heartbeat_path, params: { timezone: "UTC" }
    assert_response :ok
    assert_equal KEYS, response.parsed_body.keys
    assert_equal({ "today_seconds" => 0, "goal_seconds" => first_day_goal, "completed" => false, "first_day" => true, "streak" => 0,
                   "total_seconds" => 0, "week" => week, "postcard_seconds" => 3600, "scene_seconds" => nil }, response.parsed_body)
    assert_equal 0, Activity.count

    beat
    travel 30.seconds
    assert_equal KEYS, beat.keys
    travel 30.seconds
    assert_equal 60, beat["today_seconds"]

    travel 30.seconds
    get heartbeat_path, params: { timezone: "UTC" }
    assert_equal [ 60, 60 ], response.parsed_body.values_at("today_seconds", "total_seconds")
    assert_equal [ user.id, 60 ], Activity.sole.then { |day| [ day.user_id, day.seconds ] }
  end

  test "each beat is kept on the video you had open, and a video's time is what its beats added" do
    user = sign_in
    video = user.scenes.create!(code: "class Orbit(Scene):\n  pass")
    other = user.scenes.create!(code: "class Other(Scene):\n  pass")

    assert_equal 0, beat(scene_id: video.id)["scene_seconds"]
    travel 30.seconds
    assert_equal 30, beat(scene_id: video.id)["scene_seconds"]
    travel 30.seconds
    body = beat(scene_id: other.id)
    assert_equal [ 30, 60 ], body.values_at("scene_seconds", "today_seconds")
    travel 30.seconds
    assert_nil beat["scene_seconds"]

    assert_equal [ 30, 30 ], [ video.seconds, other.seconds ]
    assert_equal 90, Activity.sole.seconds
    assert_equal [ 0, 30, 30, 30 ], user.heartbeats.order(:time).pluck(:seconds)
    get heartbeat_path, params: { timezone: "UTC", scene_id: video.id }
    assert_equal 30, response.parsed_body["scene_seconds"]
  end

  test "someone else's video gets none of your time" do
    theirs = User.create!(hca_id: "ident!them").scenes.create!(code: "class Theirs(Scene):\n  pass")
    sign_in
    beat(scene_id: theirs.id)
    travel 30.seconds
    assert_nil beat(scene_id: theirs.id)["scene_seconds"]
    assert_equal 0, theirs.seconds
    assert_equal [ nil ], Heartbeat.distinct.pluck(:scene_id)
  end

  test "a duration from the browser is ignored" do
    sign_in
    beat
    travel 30.seconds
    post heartbeat_path, params: { timezone: "UTC", seconds: 5000, today_seconds: 5000, heartbeat: { seconds: 5000 } }, as: :json
    assert_equal 30, response.parsed_body["today_seconds"]
  end

  test "someone signed in: the goal, the streak and all their time" do
    user = sign_in
    # Yesterday was a first day, done. Today is ten seconds short until the next beat adds its thirty.
    almost = daily_goal - 10
    Activity.create!(user:, activity_date: Date.new(2026, 11, 9), seconds: first_day_goal)
    Activity.create!(user:, activity_date: Date.new(2026, 11, 10), seconds: almost, last_beat_at: NOON - 30.seconds)

    get heartbeat_path
    assert_equal({ "today_seconds" => almost, "goal_seconds" => daily_goal, "completed" => false, "first_day" => false, "streak" => 1,
                   "total_seconds" => first_day_goal + almost, "week" => week(Date.new(2026, 11, 9)),
                   "postcard_seconds" => 3600, "scene_seconds" => nil }, response.parsed_body)

    assert_equal({ "today_seconds" => almost + 30, "goal_seconds" => daily_goal, "completed" => true, "first_day" => false, "streak" => 2,
                   "total_seconds" => first_day_goal + almost + 30,
                   "week" => week(Date.new(2026, 11, 9), Date.new(2026, 11, 10)), "postcard_seconds" => 3600,
                   "scene_seconds" => nil }, beat)
    assert_equal 2, user.reload.current_streak
  end

  test "a beat remembers your timezone, and your day follows it" do
    user = sign_in
    travel_to Time.utc(2026, 11, 10, 6, 30) # 01:30 in New York
    beat(timezone: "America/New_York")
    assert_equal "America/New_York", user.reload.timezone
    assert_equal Date.new(2026, 11, 9), user.activities.sole.activity_date
    beat(timezone: "Nowhere/Real")
    assert_equal "America/New_York", user.reload.timezone
  end

  test "a timezone that isn't one, with none remembered, counts as UTC" do
    user = sign_in
    beat(timezone: "Nowhere/Real")
    assert_nil user.reload.timezone
    assert_equal Date.new(2026, 11, 10), Activity.sole.activity_date
  end

  test "the editor carries the heartbeat" do
    sign_in
    get editor_path
    assert_select "[data-controller~=heartbeat][data-heartbeat-url-value='/heartbeat']"
  end
end
