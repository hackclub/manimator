# How long someone worked in the editor on one day, counted from the editor's heartbeats. Only a signed-in
# person beats now (HeartbeatsController); days kept by visitor id are from when the editor opened without signing in,
# and User#adopt! still takes them along. A day counts towards the streak at
# its goal: twenty minutes, or fifteen on your very first day. Days run 2am to 2am in their timezone, so working past
# midnight still counts for the night before. (hackclub/wrong-tool's StreakActivity, counting heartbeats rather than
# Hackatime.)
class Activity < ApplicationRecord
  DAILY_GOAL_SECONDS = 20 * 60
  FIRST_DAY_GOAL_SECONDS = 15 * 60
  # An hour in the editor is the first prize, a postcard.
  POSTCARD_SECONDS = 60 * 60

  # Days run 2am to 2am in their timezone, so working past midnight still counts for the night
  # before. This single constant is the day boundary everything measures against — date_for,
  # day_start, and a cheer's reward window all read it, so the boundary can only move in one
  # place (ADR-0007). Don't re-encode the literal 2 elsewhere.
  DAY_BOUNDARY_HOUR = 2

  # The editor beats every 30 seconds while you're working. The time between two beats counts, up to MAX_GAP (so a
  # dropped beat isn't lost time); after STOPPED_AFTER without one you'd stopped, and the gap counts for nothing.
  MAX_GAP = 60.seconds
  STOPPED_AFTER = 2.minutes

  include Owned # user_id/visitor_id ownership, the has_owner validation, and `of`

  validates :activity_date, presence: true
  validates :seconds, numericality: { greater_than_or_equal_to: 0 }

  scope :for_range, ->(range) { where(activity_date: range) }

  def first_day?
    !person_days.where(activity_date: ...activity_date, seconds: 1..).exists?
  end

  def goal_seconds
    first_day? ? FIRST_DAY_GOAL_SECONDS : DAILY_GOAL_SECONDS
  end

  def completed?
    seconds >= goal_seconds
  end

  class << self
    # A visitor's days become the user's when they sign in. A day they'd already worked on signed
    # in gets the visitor day's time added, not a second row (the unique index forbids it). This
    # is Owned#adopt_to! with a merge instead of a plain update_all.
    def adopt_to!(user, visitor_id)
      transaction do
        where(visitor_id:, user_id: nil).lock.each do |theirs|
          if (mine = user.activities.lock.find_by(activity_date: theirs.activity_date))
            mine.update!(seconds: mine.seconds + theirs.seconds, last_beat_at: [ mine.last_beat_at, theirs.last_beat_at ].compact.max)
            theirs.destroy!
          else
            theirs.update!(user_id: user.id)
          end
        end
      end
      user.recalculate_streak!
    end

    # A real timezone for whatever is stored, always a TimeZone (never a bare string), so every
    # caller can rely on zone methods like #local. Anything that isn't a real timezone is UTC.
    def zone_for(timezone)
      ActiveSupport::TimeZone[timezone.to_s] || ActiveSupport::TimeZone["UTC"]
    end

    # Which day a moment belongs to. Days run DAY_BOUNDARY_HOUR to DAY_BOUNDARY_HOUR (2am-2am).
    def date_for(time, timezone)
      (time.in_time_zone(zone_for(timezone)) - DAY_BOUNDARY_HOUR.hours).to_date
    end

    # The instant a given local day begins: that date at the day boundary (2am) in their
    # timezone. The boundary date_for measures against and the start of a cheer's reward
    # window are by construction the same moment, so cheer scoring can't desync from the
    # activity day it scores against.
    def day_start(date, timezone)
      zone_for(timezone).local(date.year, date.month, date.day, DAY_BOUNDARY_HOUR)
    end

    # One heartbeat from the editor: adds the time since their last one to today (see MAX_GAP and STOPPED_AFTER) and
    # returns today's row. The time is counted here, never taken from the browser. A signed-in person's beat is kept
    # too (Heartbeat), on the video they had open, which is how a video's time adds up. When it carries their day past
    # its goal, their streak is counted again and π hears about it (Nudge.day_completed).
    def beat!(user: nil, visitor_id: nil, scene: nil, timezone: nil, now: Time.current)
      days = of(user:, visitor_id:)
      date = date_for(now, timezone)
      day = days.find_by(activity_date: date) || days.create_or_find_by!(activity_date: date)

      just_completed = false
      # Two beats at once wait their turn here, so neither counts the same gap twice.
      day.with_lock do
        # Their last beat might be on yesterday's row, if they're working across 2am.
        last = [ day.last_beat_at, days.where.not(id: day.id).maximum(:last_beat_at) ].compact.max
        gap = last ? now - last : 0
        next if gap.negative?

        completed_before = day.completed?
        counted = gap <= STOPPED_AFTER ? [ gap, MAX_GAP ].min.round : 0
        day.seconds += counted
        day.last_beat_at = now
        day.save!
        Heartbeat.create!(user:, scene:, time: now, seconds: counted) if user
        just_completed = day.completed? && !completed_before
      end

      if user && just_completed
        user.recalculate_streak!
        Sticker.earn(user)
        Nudge.day_completed(user, day.activity_date)
      end
      day
    end

    def total_seconds
      sum(:seconds)
    end

    # The days that reached their goal, oldest first. Call it on one person's days (Activity.of): the first of them
    # with any time is the one that only needs fifteen minutes.
    def completed_dates
      where(seconds: 1..).order(:activity_date).pluck(:activity_date, :seconds).each_with_index.filter_map do |(date, seconds), i|
        date if seconds >= (i.zero? ? FIRST_DAY_GOAL_SECONDS : DAILY_GOAL_SECONDS)
      end
    end

    # Completed days in a row, up to today. Today doesn't break it until it's over. (Also for one person's days.)
    def streak(today)
      dates = completed_dates.to_set
      day = dates.include?(today) ? today : today - 1
      count = 0
      while dates.include?(day)
        count += 1
        day -= 1
      end
      count
    end
  end

  private
    def person_days
      user_id ? Activity.where(user_id:) : Activity.where(user_id: nil, visitor_id:)
    end
end
