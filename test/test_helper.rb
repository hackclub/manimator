ENV["RAILS_ENV"] ||= "test"
require_relative "../config/environment"
require "rails/test_help"

class ActionDispatch::IntegrationTest
  # Signs in through Hack Club Auth (OmniAuth's test mode), as the story's sign step does.
  def sign_in(uid: "ident!ada", first_name: "Ada", origin: nil)
    OmniAuth.config.test_mode = true
    OmniAuth.config.mock_auth[:hackclub] = OmniAuth::AuthHash.new(provider: "hackclub", uid:, info: { first_name: }, extra: { raw_info: {} })
    post "/auth/hackclub", params: { origin: }.compact
    follow_redirect!
    User.find_by!(hca_id: uid)
  ensure
    OmniAuth.config.test_mode = false
  end
end
