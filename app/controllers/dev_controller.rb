# Local shortcuts, routed in development only: signing in without Hack Club Auth running, and approving a shipped
# video until review is built.
class DevController < ApplicationController
  before_action { head :not_found unless Rails.env.development? }

  # As user :id, or a local dev user (made the first time)
  def sign_in
    user = params[:id] ? User.find(params[:id]) : User.find_or_create_by!(hca_id: "dev!local") { |dev| dev.name = "Dev" }
    reset_session
    session[:user_id] = user.id
    redirect_to editor_path
  end

  def approve
    current_user.scenes.find(params[:id]).approve!
    redirect_to editor_path(scene: params[:id], view: "code")
  end
end
