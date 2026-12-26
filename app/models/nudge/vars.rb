# The copy fill-ins for a nudge: the %{...} values a Nudge::Copy wording uses, built from a Nudge::Context. Anything
# missing or not worth saying (no streak, no prize picked) is left out, so a wording that needs it won't be picked.
class Nudge::Vars
  def initialize(context)
    @c = context
  end

  def to_h
    c = @c
    {
      idea: c.pledge&.idea.presence&.then { |idea| "“#{idea.squish.truncate(80)}”" } || "your video",
      local_time: c.local_now.strftime(c.local_now.min.zero? ? "%-l%P" : "%-l:%M%P"),
      goal: minutes(c.day(c.today).goal_seconds),
      left_today: minutes(c.day(c.today).goal_seconds - c.day(c.today).seconds),
      hours: (hours(c.seconds_total) if c.seconds_total >= 3600),
      prize: c.prize&.dig(:name),
      prize_hours: (hours(c.prize[:hours] * 3600) if c.prize),
      prize_left: (hours(c.prize[:hours] * 3600 - c.seconds_total, :ceil) if c.prize && c.seconds_total < c.prize[:hours] * 3600),
      streak: (c.streak if c.streak >= 2),
      streak_next: (c.streak + 1 if c.streak >= 2),
      **cheer_vars
    }.compact
  end

  private
    # For a cheer: how long they worked on the day it's for, and which day that is from where they are now ("today"
    # or "yesterday", so a cheer held for the morning still reads right). The total only once it's more than that day.
    def cheer_vars
      c = @c
      return {} unless c.built_on

      seconds = c.day(c.built_on).seconds
      { minutes: minutes(seconds, :floor), day: c.built_on == c.today ? "today" : "yesterday",
        next_day: c.built_on == c.today ? "tomorrow" : "today",
        total: (c.seconds_total >= 3600 ? hours(c.seconds_total) : minutes(c.seconds_total, :floor) if c.seconds_total >= seconds + 60) }
    end

    # "1 minute", "14 minutes". What's left to do is rounded up, so it's never "0 minutes"; what's done (:floor) is
    # rounded down, so π never says more than they did.
    def minutes(seconds, rounding = :ceil)
      count = [ (seconds / 60.0).public_send(rounding), 1 ].max
      "#{count} #{"minute".pluralize(count)}"
    end

    # "1 hour", "7 hours", "2h 10m": whole hours in words, hours and minutes when there are both. Rounded like
    # minutes are: down for what's done, up (:ceil) for what's left.
    def hours(seconds, rounding = :floor)
      whole, rest = (seconds / 60.0).public_send(rounding).divmod(60)
      rest.zero? ? "#{whole} #{"hour".pluralize(whole)}" : "#{whole}h #{rest}m"
    end
end
