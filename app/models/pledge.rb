# What someone signed at the end of onboarding (the story's last step): their idea, who it's for, the prize, and when and
# how long they'll work. Nudges read it: the time to send, the pace, the finish date, and the words to fill in.
class Pledge < ApplicationRecord
  # Who you're making it for: how the chip reads, how the pledge says it, and how π says it back to you.
  FOR = {
    "younger_me" => { label: "Younger me", pledge: "someone like me a few years ago", you: "younger you" },
    "friend" => { label: "A friend who’s stuck", pledge: "a friend who’s stuck", you: "your friend" },
    "class" => { label: "My class", pledge: "my class", you: "your class" },
    "internet" => { label: "Anyone on the internet", pledge: "someone on the internet", you: "the internet" }
  }.freeze

  # When you'll work, and the local time π messages you for each (wrong-tool's Nudge::SLOTS).
  SLOTS = { "after school" => "15:30", "evening" => "19:00", "late night" => "21:30", "weekends" => "11:00" }.freeze
  DAYS = [ 2, 3, 5, 7 ].freeze
  SESSIONS = { 30 => "half an hour", 60 => "an hour", 90 => "an hour and a half" }.freeze

  # How many people can take one question before the story stops dealing it, so videos don't all answer the same thing.
  # When every question has been taken this often, the story deals the least taken.
  PER_QUESTION = 2

  # A video needs this many hours of work before it can ship.
  MIN_HOURS_TO_SHIP = 3
  # About how long a good video takes, for picturing how far off a prize is. Never what a prize costs: that's in hours.
  HOURS_A_VIDEO = (3..5)

  include Owned # user_id/visitor_id ownership, the has_owner validation, and adopt_to!

  # How many pledges took each question (config/demo_questions.yml), by its slug. Your own idea has no question.
  def self.taken = where.not(question: nil).group(:question).count

  # Stricter than Owned's has_owner: a pledge is always made as a visitor first, so visitor_id
  # stays set even after sign-in adopts it to a user.
  validates :visitor_id, :idea, :signed_at, presence: true
  validates :for_whom, inclusion: { in: FOR.keys }, allow_nil: true
  validates :build_time, inclusion: { in: SLOTS.keys }
  validates :days_per_week, inclusion: { in: DAYS }
  validates :session_minutes, inclusion: { in: SESSIONS.keys }

  # Weekends are two days, so a weekends pledge is capped at two sessions a week whatever was posted. Here, not in the
  # controller, so every create path keeps the rule and ship_by (below) is computed from the capped value.
  before_validation :weekends_are_two_days
  before_validation :set_ship_by, on: :create

  # The day this many hours are done at a pace: a session of session_minutes on days_per_week days a week, the first
  # one on `from`. The story shows people the same sum as they pick (story_controller#shipBy).
  def self.ship_by(hours:, days_per_week:, session_minutes:, from: Date.current)
    sessions = (hours * 60.0 / session_minutes).ceil
    from + [ sessions - 1, (sessions * 7.0 / days_per_week).ceil ].max
  end

  # The hours of work before this pledge's prize can ship: the prize's price, and never less than a video needs
  # (the postcard is 1 hour, and so is having picked nothing).
  def hours_to_ship
    prize_hours = OnboardingHelper::PRIZES.find { |prize| prize[:id] == self.prize }&.dig(:hours)
    [ prize_hours.to_i, MIN_HOURS_TO_SHIP ].max
  end

  private
    def weekends_are_two_days
      self.days_per_week = 2 if build_time == "weekends"
    end

    # From the prize's hours and the schedule they picked, counted from today where they are.
    def set_ship_by
      return unless DAYS.include?(days_per_week) && SESSIONS.key?(session_minutes)

      from = (signed_at || Time.current).in_time_zone(Activity.zone_for(timezone)).to_date
      self.ship_by = self.class.ship_by(hours: hours_to_ship, days_per_week:, session_minutes:, from:)
    end
end
