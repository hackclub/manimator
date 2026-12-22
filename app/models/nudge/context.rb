# Everything a nudge needs to know about someone right now: where they are in their local day, what they pledged,
# how much they've worked (Activity), and the values π's copy fills in. For a cheer, built_on is the day it's for.
class Nudge::Context
  # In the editor this recently means they're working right now, and π doesn't interrupt.
  WORKING_NOW = 5.minutes

  attr_reader :user, :pledge, :now, :local_now, :built_on

  def initialize(user, now = Time.current, built_on: nil)
    @user = user
    @pledge = user.pledges.order(:signed_at, :id).last
    @now = now
    @timezone = user.timezone.presence || pledge&.timezone.presence
    @local_now = now.in_time_zone(Activity.zone_for(@timezone))
    @built_on = built_on
  end

  # The day their work counts towards right now: days run 2am to 2am (Activity).
  def today
    Activity.date_for(now, @timezone)
  end

  # Within the 15 minutes after their slot, on a day they work. Nobody without a timezone has a slot.
  def in_slot?
    return false unless pledge && @timezone
    return false if pledge.build_time == "weekends" && !local_now.to_date.on_weekend?

    hour, min = Pledge::SLOTS.fetch(pledge.build_time).split(":").map(&:to_i)
    slot = local_now.change(hour:, min:)
    local_now >= slot && local_now < slot + 15.minutes
  end

  def quiet?
    local_now.hour >= Nudge::QUIET_FROM || local_now.hour < Nudge::QUIET_UNTIL
  end

  # The next morning π may speak: today's, or tomorrow's once it's late.
  def quiet_ends_at
    morning = local_now.change(hour: Nudge::QUIET_UNTIL, min: 0)
    local_now < morning ? morning : morning + 1.day
  end

  # π can reach them: there's a bot, they're on Slack, they haven't stopped it, and the DM hasn't failed.
  def reachable?
    Nudge.configured? && user.slack_id.present? && user.slack_muted_at.nil? && user.slack_dm_failed_at.nil?
  end

  # The last time π messaged them: anything it DMed (User#slack_dmed_at), or for someone held out, the last one it
  # would have.
  def last_messaged_at
    [ user.slack_dmed_at, user.nudges.issued.maximum(:sent_at) ].compact.max
  end

  def just_messaged?
    last_messaged_at.present? && last_messaged_at > now - Nudge::MESSAGE_GAP
  end

  def working_now?
    last_beat = user.activities.maximum(:last_beat_at)
    last_beat.present? && last_beat > now - WORKING_NOW
  end

  # Whether π may speak now, and when a held cheer can go instead: decided by Nudge::Eligibility from the facts here.
  def may_nudge? = eligibility.may_nudge?
  def cheer_due? = eligibility.cheer_due?
  def may_cheer? = eligibility.may_cheer?
  def cheer_waits_until = eligibility.cheer_waits_until

  def sent_today
    user.nudges.issued.real.where(sent_at: local_now.beginning_of_day..)
  end

  # Their row for a day, or an empty one that knows its goal.
  def day(date)
    @days ||= {}
    @days[date] ||= user.activities.find_or_initialize_by(activity_date: date)
  end

  # Counted afresh: the one kept on them goes stale if they haven't opened the editor since it lapsed.
  def streak = @streak ||= user.recalculate_streak!
  def seconds_total = @seconds_total ||= user.seconds_total
  def last_active_on = @last_active_on ||= user.activities.where(seconds: 1..).maximum(:activity_date)

  # Whether any day has reached its goal yet.
  def any_day_completed?
    user.activities.completed_dates.any?
  end

  # Whole days with nothing since they last worked (or since they pledged, if they never have).
  def days_idle
    since = last_active_on || Activity.date_for(pledge.signed_at, @timezone)
    [ (today - since).to_i - 1, 0 ].max
  end

  # How many days off are ordinary for the pace they pledged: every day leaves none to spare, twice a week leaves
  # a few, and weekend people are away all week. π only asks someone back after more than that (never under two).
  def idle_allowed
    return 7 if pledge.build_time == "weekends"
    [ 2, (7.0 / pledge.days_per_week).ceil ].max
  end

  def lapsed? = days_idle >= idle_allowed

  # The prize they picked, unless it's the postcard, which everyone gets at an hour anyway.
  def prize
    @prize ||= OnboardingHelper::PRIZES.find { |prize| prize[:id] == pledge&.prize && prize[:id] != "postcard" }
  end

  # The scene they edited last, and its latest frame as a picture Slack can fetch (FramesController), if it has one.
  def frame_url
    scene = user.scenes.recent.first
    return unless scene&.frame.present?

    Rails.configuration.x.app_url + Rails.application.routes.url_helpers.frame_path(scene.signed_id(purpose: :frame))
  end

  # What copy can fill in (Nudge::Vars). Anything missing or not worth saying (no streak, no prize picked) is left
  # out, and copy that needs it won't be picked.
  def vars = @vars ||= Nudge::Vars.new(self).to_h

  private
    def eligibility = @eligibility ||= Nudge::Eligibility.new(self)
end
