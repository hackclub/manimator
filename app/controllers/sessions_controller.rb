# Hack Club Auth sends people back here. Signing in starts a fresh session, takes along what you did before signing
# in (your pledge and scenes), and returns you to where you came from.
class SessionsController < ApplicationController
  def create
    user = User.from_omniauth(request.env["omniauth.auth"])
    return_to = safe_return_path(request.env["omniauth.origin"])
    user.adopt!(visitor_id)
    reset_session
    session[:user_id] = user.id
    redirect_to return_to || editor_path
  end

  # Back where you were (OmniAuth passes the origin along): from the story's pledge, that's /start, which picks up at
  # the signing again and says what went wrong.
  def failure
    redirect_to safe_return_path(params[:origin]) || root_path, alert: "Couldn't sign you in with Hack Club (#{params[:message].to_s.humanize.downcase})."
  end

  # Whoever uses this browser next isn't you: they start as a new visitor, not on your onboarding.
  def destroy
    reset_session
    cookies.delete(:visitor_id)
    redirect_to root_path
  end
end
