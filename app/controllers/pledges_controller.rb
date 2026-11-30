# Keeps what someone signed at the end of onboarding (Pledge), for nudges.
class PledgesController < ApplicationController
  # Booking your next sit-down is the editor's (goal_controller.js), so it's signed in only, like the editor.
  before_action :require_sign_in, only: :update

  def create
    pledge = Pledge.new(pledge_params.merge(visitor_id:, user: current_user, signed_at: Time.current))
    pledge.days_per_week = 2 if pledge.build_time == "weekends"
    return render(json: pledge.errors, status: :unprocessable_content) unless pledge.save
    OnboardingVisit.find_by(visitor_id:)&.pledged!
    head :created
  end

  # When you'll next sit down, which ∞ asks once your first day's done (goal_controller.js). π messages you then.
  def update
    pledge = current_user.pledges.order(:signed_at).last
    return head(:not_found) unless pledge
    at = Time.zone.iso8601(params.expect(pledge: [ :next_session_at ])[:next_session_at].to_s)
    return head(:unprocessable_content) unless at.between?(Time.current, 2.weeks.from_now)
    pledge.update!(next_session_at: at)
    render json: { next_session_at: at.iso8601 }
  rescue ArgumentError
    head :unprocessable_content
  end

  private

  def pledge_params
    params.expect(pledge: [ :name, :idea, :idea_record_id, :for_whom, :prize, :build_time, :days_per_week, :session_minutes, :timezone, :ship_by ])
  end
end
