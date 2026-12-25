# Local shortcuts, routed in development only: signing in without Hack Club Auth running, and approving a shipped
# video until review is built.
class DevController < ApplicationController
  before_action { head :not_found unless Rails.env.development? }
  before_action :require_sign_in, only: :approve

  # As user :id, or a local dev user (made the first time)
  def sign_in
    user = params[:id] ? User.find(params[:id]) : User.find_or_create_by!(hca_id: "dev!local") { |dev| dev.name = "Dev" }
    reset_session
    session[:user_id] = user.id
    redirect_to editor_path
  end

  # Onboarding's sign-in, without Hack Club Auth (Rails.configuration.x.dev_auth): what coming back from it does
  # (SessionsController#create), as a dev user for the email π was given (else the local one), named as you told π.
  def auth
    email = params[:login_hint].presence
    name = Pledge.where(visitor_id:).order(:created_at).last&.name.presence ||
      OnboardingVisit.find_by(visitor_id:)&.answers&.dig("name").presence || "Dev"
    user = User.find_or_initialize_by(hca_id: email ? "dev!#{email.downcase}" : "dev!local")
    user.update!(email: email || user.email, name:, first_name: name.split.first, verification_status: "verified", ysws_eligible: true)
    user.adopt!(visitor_id)
    reset_session
    session[:user_id] = user.id
    redirect_to safe_return_path(params[:origin]) || editor_path
  end

  def approve
    current_user.scenes.find(params[:id]).approve!
    redirect_to editor_path(scene: params[:id], view: "code")
  end
end
