require "test_helper"

class PledgeTest < ActiveSupport::TestCase
  def pledge(**attributes)
    Pledge.new(visitor_id: "v", idea: "Fourier series", build_time: "evening", days_per_week: 3, session_minutes: 60,
      signed_at: Time.current, **attributes)
  end

  test "valid with what the pledge page sends" do
    assert pledge(for_whom: "friend", prize: "hoodie", timezone: "America/New_York").valid?
  end

  test "a video needs 3 hours to ship, and takes about 3 to 5" do
    assert_equal 3, Pledge::MIN_HOURS_TO_SHIP
    assert_equal 3..5, Pledge::HOURS_A_VIDEO
  end

  test "ship-by is the day the hours are done at their pace: sessions spread over the days they work each week" do
    monday = Date.new(2026, 11, 30)
    ship_by = ->(hours, days, minutes) { Pledge.ship_by(hours:, days_per_week: days, session_minutes: minutes, from: monday) }

    assert_equal monday + 17, ship_by.(7, 3, 60)   # 7 sessions, 3 a week
    assert_equal monday + 33, ship_by.(7, 3, 30)   # 14 sessions, 3 a week
    assert_equal monday + 7, ship_by.(7, 7, 60)    # 7 sessions, every day
    assert_equal monday + 35, ship_by.(10, 2, 60)  # 10 sessions, 2 a week
    assert_equal monday + 14, ship_by.(14, 5, 90)  # 10 sessions (9h 20m rounds up), 5 a week
    assert_equal monday + 6, ship_by.(3, 7, 30)    # 6 sessions, every day
  end

  test "the hours a pledge ships at are its prize's price in hours, never a count of videos" do
    assert_equal 4, pledge(prize: "pi-plushie").hours_to_ship
    assert_equal 7, pledge(prize: "mystery-shirt").hours_to_ship
    assert_equal 10, pledge(prize: "hoodie").hours_to_ship
    assert_equal 14, pledge(prize: "logo-hoodie").hours_to_ship
  end

  test "the postcard is 1 hour, but nothing ships before the 3 hours a video needs" do
    assert_equal 1, OnboardingHelper::POSTCARD[:hours]
    assert_equal 3, pledge(prize: "postcard").hours_to_ship
    assert_equal 3, pledge(prize: nil).hours_to_ship
  end

  test "signing works out ship-by from the prize's hours and the schedule, from today where they are" do
    travel_to Time.utc(2026, 12, 1, 3, 0) do # still Nov 30 in New York
      signed = pledge(prize: "mystery-shirt", timezone: "America/New_York")
      signed.save!
      assert_equal Date.new(2026, 11, 30) + 17, signed.ship_by

      slower = pledge(prize: "hoodie", days_per_week: 2, session_minutes: 30, timezone: "UTC")
      slower.save!
      assert_equal Date.new(2026, 12, 1) + 70, slower.ship_by # 20 sessions, 2 a week
    end
  end

  test "a weekends pledge is capped at two days a week whatever was posted, and ship-by follows" do
    travel_to Time.utc(2026, 12, 1) do
      weekends = pledge(build_time: "weekends", days_per_week: 5, session_minutes: 60, prize: "hoodie", timezone: "UTC")
      weekends.save!
      assert_equal 2, weekends.days_per_week
      # 10 sessions at 2 a week — the same as an explicit 2-day pledge, not the posted 5.
      assert_equal Date.new(2026, 12, 1) + 35, weekends.ship_by
    end
  end

  test "only the choices the page offers" do
    assert_not pledge(for_whom: "my cat").valid?
    assert_not pledge(build_time: "3am").valid?
    assert_not pledge(session_minutes: 45).valid?
    assert_not pledge(days_per_week: 4).valid?
  end
end
