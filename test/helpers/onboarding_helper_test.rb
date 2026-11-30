require "test_helper"

class OnboardingHelperTest < ActionView::TestCase
  test "the postcard is made at 1 hour and costs 1 hour" do
    postcard = OnboardingHelper::PRIZES.find { |prize| prize[:id] == "postcard" }

    assert_equal OnboardingHelper::PRIZES.first, postcard
    assert_equal 1, postcard[:made_at_hours]
    assert_equal 1, postcard[:hours]
    assert postcard[:with_every_prize]
  end

  test "only the postcard comes with every prize, and no other prize is made early" do
    others = OnboardingHelper::PRIZES.reject { |prize| prize[:id] == "postcard" }

    assert others.none? { |prize| prize[:with_every_prize] || prize[:made_at_hours] }
    assert others.all? { |prize| prize[:hours] > OnboardingHelper::POSTCARD[:made_at_hours] }
  end

  test "every prize is priced in whole hours, and none in videos" do
    OnboardingHelper::PRIZES.each do |prize|
      assert prize.values_at(:id, :name, :hours, :image).all?(&:present?), prize[:id]
      assert_kind_of Integer, prize[:hours], prize[:id]
      assert_operator prize[:hours], :>=, 1, prize[:id]
      assert_not prize.key?(:videos), prize[:id]
    end
    assert_equal({ "postcard" => 1, "stickers" => 3, "fourier-socks" => 3, "pi-plushie" => 4, "hoodie" => 10, "calculator" => 20, "drawing-tablet" => 30, "ipad" => 75 },
      OnboardingHelper::PRIZES.select { |prize| prize[:featured] }.to_h { |prize| [ prize[:id], prize[:hours] ] })
    assert_equal OnboardingHelper::PRIZES.map { |prize| prize[:hours] }.sort, OnboardingHelper::PRIZES.map { |prize| prize[:hours] }
  end

  test "the rule is said whole: made at 1 hour, mailed with any prize, on its own once your video ships, never a count of videos" do
    rule = OnboardingHelper::POSTCARD_RULE

    assert_includes rule, "made at 1 hour"
    assert_includes rule, "whatever prize you earn"
    assert_includes rule, "mailed once your video ships"
    assert_no_match(/\d+ videos|one video/, rule)
  end
end
