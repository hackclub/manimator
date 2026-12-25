require "test_helper"

class SessionsTest < ActionDispatch::IntegrationTest
  setup do
    OmniAuth.config.test_mode = true
    OmniAuth.config.mock_auth[:hackclub] = OmniAuth::AuthHash.new(
      provider: "hackclub", uid: "ident!abc",
      info: { email: "ada@example.com", name: "Ada Lovelace", first_name: "Ada" },
      extra: { raw_info: { slack_id: "U123", verification_status: "verified", ysws_eligible: true } }
    )
  end

  teardown { OmniAuth.config.test_mode = false }

  test "signing in makes a user, takes along their pledge, and opens the editor" do
    get onboarding_path # gets a visitor id
    post pledge_path, params: { pledge: { name: "Ada", idea: "Why π", build_time: "evening", days_per_week: 3, session_minutes: 60 } }
    assert_response :created

    post "/auth/hackclub"
    follow_redirect!
    assert_redirected_to editor_path

    user = User.find_by!(hca_id: "ident!abc")
    assert_equal [ "Ada", "U123", true ], [ user.first_name, user.slack_id, user.ysws_eligible ]
    assert_equal user, Pledge.last.user

    follow_redirect!
    assert_select "form[action='/logout'] .avatar", "A"
    assert_select "form[action='/auth/hackclub']", count: 0
    assert_select ".avatar--muted", count: 0
  end

  test "signing in again updates the user, not a second one" do
    2.times { post "/auth/hackclub"; follow_redirect! }
    assert_equal 1, User.where(hca_id: "ident!abc").count
  end

  test "signing out" do
    post "/auth/hackclub"
    follow_redirect!
    delete logout_path
    assert_redirected_to root_path
    get editor_path
    assert_redirected_to onboarding_path
  end

  test "after you sign out, whoever's next on this browser doesn't get your email or your onboarding" do
    get onboarding_path
    patch visit_path, params: { visit: { email: "ada@example.com", email_source: "asked", step: "idea" } }, as: :json
    post "/auth/hackclub"
    follow_redirect!
    delete logout_path

    get onboarding_path
    assert_select("input[name=login_hint]") { |input| assert_predicate input.first["value"], :blank? }
    patch visit_path, params: { visit: { step: "prize" } }, as: :json
    assert_equal [ "idea", "prize" ], OnboardingVisit.order(:id).pluck(:last_step)
  end

  test "nor if you only closed the browser, which ends your session but keeps the visitor cookie" do
    get onboarding_path
    patch visit_path, params: { visit: { email: "ada@example.com", email_source: "asked" } }, as: :json
    post "/auth/hackclub"
    follow_redirect!
    cookies.delete(Rails.application.config.session_options[:key])

    get onboarding_path
    assert_select "[data-story-signed-in-value='false']"
    assert_select("input[name=login_hint]") { |input| assert_predicate input.first["value"], :blank? }
  end

  test "the story's pledge sends you to Hack Club Auth and back to /start" do
    get onboarding_path
    assert_select "form[action='/auth/hackclub'][data-story-target='signIn'] input[name='origin'][value='#{onboarding_path}']"
    assert_select "[data-story-signed-in-value='false']"

    post "/auth/hackclub", params: { origin: onboarding_path }
    follow_redirect!
    assert_redirected_to onboarding_path
    follow_redirect!
    assert_select "[data-story-signed-in-value='true'][data-story-name-value='Ada']"
  end

  test "a failed sign-in goes back where it started, saying why" do
    get "/auth/failure", params: { message: "access_denied", origin: "http://localhost#{onboarding_path}" }
    assert_redirected_to onboarding_path
    follow_redirect!
    assert_select "[data-story-alert-value*='access denied']"
  end

  test "a failed sign-in never sends you off the site" do
    get "/auth/failure", params: { message: "access_denied", origin: "https://evil.example/start" }
    assert_redirected_to onboarding_path # just the path, on this site
    get "/auth/failure", params: { message: "access_denied", origin: "javascript:alert(1)" }
    assert_redirected_to root_path
  end

  test "the email π has for you is sent to Hack Club Auth as login_hint, until you're signed in" do
    get onboarding_path
    assert_select("input[name=login_hint]") { |input| assert_predicate input.first["value"], :blank? }

    patch visit_path, params: { visit: { email: "ada@example.com", email_source: "asked" } }, as: :json
    get onboarding_path
    assert_select "input[name=login_hint][value='ada@example.com']"

    post "/auth/hackclub"
    follow_redirect!
    get onboarding_path
    assert_select("input[name=login_hint]") { |input| assert_predicate input.first["value"], :blank? }
  end
end
