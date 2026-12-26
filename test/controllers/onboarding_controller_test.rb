require "test_helper"

class OnboardingControllerTest < ActionDispatch::IntegrationTest
  test "omits cross-origin whoami URL when dev_auth is enabled" do
    was = Rails.configuration.x.dev_auth
    Rails.configuration.x.dev_auth = true
    get onboarding_path
    assert_response :ok
    assert_select "[data-story-whoami-url-value='']"
  ensure
    Rails.configuration.x.dev_auth = was
  end

  test "includes whoami URL when dev_auth is disabled" do
    was = Rails.configuration.x.dev_auth
    Rails.configuration.x.dev_auth = false
    get onboarding_path
    assert_response :ok
    assert_select "[data-story-whoami-url-value='#{Rails.configuration.x.hack_club_auth_whoami_url}']"
  ensure
    Rails.configuration.x.dev_auth = was
  end
end
