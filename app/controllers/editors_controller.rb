class EditorsController < ApplicationController
  # Everyone starts with onboarding, which signs them in with Hack Club and hands them over here, so signed out you're
  # sent there. Someone who's done it already gets the story back where they left off (OnboardingVisit#progress).
  before_action { redirect_to onboarding_path unless signed_in? }

  # Cross-origin isolation enables SharedArrayBuffer, which lets the page interrupt
  # a running Python bake the instant the code changes.
  before_action do
    response.set_header "Cross-Origin-Opener-Policy", "same-origin"
    response.set_header "Cross-Origin-Embedder-Policy", "require-corp"
  end

  # Opens ?scene= if it's yours, or the one you edited last. Someone who's never typed anything has none yet: the
  # editor makes one on their first edit.
  def show
    current_user.ensure_feature_demo!
    scenes = current_user.scenes
    @scenes = scenes.recent.select(:id, :name, :edited_at, :example, :shipped_at).to_a
    @scene = (scenes.find_by(id: params[:scene]) if params[:scene]) || scenes.recent.first
    @proof = Proof.for(current_user)
    # The Style tab's looks: their own copies of the built-ins (backfilled for anyone from before styles existed).
    Style.seed_for!(current_user) unless current_user.styles.where(built_in: true).exists?
    @styles = current_user.styles.ordered.to_a
    @locked_style_ids = current_user.scenes.where.not(shipped_at: nil).distinct.pluck(:style_id).compact.to_set
  end
end
