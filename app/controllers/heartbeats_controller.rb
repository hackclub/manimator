# The editor's heartbeat: while you're working it beats every 30 seconds, and each beat adds to your time today
# (Activity.beat!). Asking (GET) says where you stand without counting anything. Signed in only, like the editor.
class HeartbeatsController < ApplicationController
  before_action :require_sign_in

  def show
    render json: standing(person_days.find_by(activity_date: today))
  end

  def create
    current_user.remember_timezone(params[:timezone])
    render json: standing(Activity.beat!(user: current_user, scene:, timezone:))
  end

  private
    # The video open in the editor, if it's yours and still being made (a shipped one gets no more time).
    def scene
      current_user.scenes.making.find_by(id: params[:scene_id]) if params[:scene_id].present?
    end

    def person_days
      Activity.of(user: current_user)
    end

    # Yours as we remember it, otherwise whatever the browser says.
    def timezone
      current_user.timezone.presence || params[:timezone]
    end

    def today
      Activity.date_for(Time.current, timezone)
    end

    # The last seven days, today last: each day's first letter and whether it reached its goal.
    def week
      done = person_days.completed_dates.to_set
      (today - 6..today).map { |date| { day: date.strftime("%a").first.downcase, done: done.include?(date) } }
    end

    # What the editor shows: today against its goal, your streak, all your time, and the time on the video asked about. Today with nothing on it yet
    # still has a goal.
    def standing(day)
      day ||= person_days.new(activity_date: today)
      {
        today_seconds: day.seconds,
        goal_seconds: day.goal_seconds,
        completed: day.completed?,
        first_day: day.first_day?,
        # Counted again each time, so a streak that lapsed while you were away doesn't linger.
        streak: current_user.recalculate_streak!,
        total_seconds: person_days.total_seconds,
        week: week,
        postcard_seconds: Activity::POSTCARD_SECONDS,
        scene_seconds: scene&.seconds
      }
    end
end
