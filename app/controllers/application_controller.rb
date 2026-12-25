class ApplicationController < ActionController::Base
  # Only allow modern browsers supporting webp images, web push, badges, import maps, CSS nesting, and CSS :has.
  allow_browser versions: :modern

  # Changes to the importmap will invalidate the etag for HTML responses
  stale_when_importmap_changes

  helper_method :current_user, :signed_in?, :known_email

  private
    def current_user
      return @current_user if defined?(@current_user)
      @current_user = User.find_by(id: session[:user_id])
    end

    def signed_in?
      current_user.present?
    end

    # For what only the editor asks for, all JSON: signed out, a 401. (The editor itself sends you to onboarding,
    # which signs you in.)
    def require_sign_in
      head :unauthorized unless signed_in?
    end

    # The email we already have for someone not signed in yet (π asked for it, or Hack Club Auth's whoami told us),
    # sent along as login_hint when they sign in so Hack Club Auth's email box is already filled in. Not once that visit
    # is someone's: closing the browser ends their session too, and on a shared computer this may be somebody else.
    def known_email
      return if signed_in?
      return @known_email if defined?(@known_email)
      @known_email = OnboardingVisit.find_by(visitor_id:, user_id: nil)&.email
    end

    # Only paths on this site, so a return path (Hack Club Auth's origin) can't send people somewhere else.
    def safe_return_path(origin)
      path = URI.parse(origin.to_s).path.presence
      path if path&.start_with?("/") && !path.start_with?("//")
    rescue URI::InvalidURIError
      nil
    end

    # Whoever this is before they sign in: a random id kept in a cookie. Signing in takes along what's kept under it
    # (User#adopt!).
    def visitor_id
      cookies.permanent.signed[:visitor_id] ||= SecureRandom.uuid
    end
end
