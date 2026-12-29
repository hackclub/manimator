# Whether π may speak to someone right now, decided from a Nudge::Context's facts. The nudge path asks may_nudge?
# before composing a fixed nudge; the cheer path asks may_cheer? (and cheer_waits_until for when to try again).
class Nudge::Eligibility
  def initialize(context)
    @c = context
  end

  # Not quiet hours, π not stopped and not just heard from, under the caps, not in the editor this minute, and
  # today's goal isn't met already.
  def may_nudge?
    c = @c
    return false unless c.reachable?
    return false if c.quiet? || c.just_messaged? || c.sent_today.count >= Nudge::DAILY_CAP
    return false if c.user.nudges.issued.real.where.not(kind: "cheer").where(sent_at: c.now - 7.days..).count >= Nudge::WEEKLY_CAP
    !c.working_now? && !c.day(c.today).completed?
  end

  # A cheer for built_on is still owed: π not stopped, the day's still today or yesterday with its goal still met,
  # and no cheer for that day, or any today, yet.
  def cheer_due?
    c = @c
    return false unless c.built_on && c.reachable?
    return false if !(c.today - 1..c.today).cover?(c.built_on) || !c.day(c.built_on).completed?

    cheers = c.user.nudges.issued.cheers
    !cheers.where(built_on: c.built_on).or(cheers.where(sent_at: c.local_now.beginning_of_day..)).exists?
  end

  # Owed, and this is a moment π can speak: not quiet hours, nothing else just said.
  def may_cheer?
    cheer_due? && cheer_waits_until.nil?
  end

  # When a cheer owed now can go instead, if not now: once quiet hours end, or MESSAGE_GAP after whatever π last
  # sent them. Nil when now's fine.
  def cheer_waits_until
    c = @c
    return c.quiet_ends_at if c.quiet?
    c.last_messaged_at + Nudge::MESSAGE_GAP if c.just_messaged?
  end
end
