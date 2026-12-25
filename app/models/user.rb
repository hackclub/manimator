# Someone signed in with Hack Club Auth. hca_id is their HCA subject (ident!…); everything else is copied from HCA's
# claims each time they sign in, so it stays current. (hackclub/wrong-tool's User, cut down to what manimator uses.)
class User < ApplicationRecord
  has_many :pledges, dependent: :nullify
  has_many :scenes, dependent: :destroy
  has_many :activities, dependent: :destroy
  has_many :heartbeats, dependent: :delete_all
  has_many :nudges, dependent: :destroy
  has_many :onboarding_visits, dependent: :nullify
  # The look of a video: everyone starts with their own copy of the built-in styles (Style.seed_for!), and makes more from them.
  has_many :styles, dependent: :destroy

  has_one :sticker, dependent: :destroy

  validates :hca_id, presence: true, uniqueness: true

  # Another Slack account: that the bot couldn't DM the last one says nothing about this one
  before_update { self.slack_dm_failed_at = nil if slack_id_changed? }

  after_create :ensure_feature_demo!
  after_create { Style.seed_for!(self) }

  # Where to post things, from Hack Club Auth (its address claim), as wrong tool keeps it: street_address, locality,
  # region, postal_code and country. Encrypted.
  ADDRESS_FIELDS = %w[street_address locality region postal_code country].freeze
  serialize :address, coder: JSON
  encrypts :address

  # Colours the editor's avatars come in (app.css .avatar--*), picked from your Hack Club ID so it's always the same.
  AVATAR_COLORS = %w[yellow blue teal green purple red].freeze

  def self.from_omniauth(auth)
    claims = auth.extra.raw_info.to_h.with_indifferent_access
    find_or_initialize_by(hca_id: auth.uid).tap do |user|
      user.update!(
        email: auth.info.email,
        name: auth.info.name,
        first_name: auth.info.first_name,
        slack_id: claims[:slack_id],
        verification_status: claims[:verification_status],
        ysws_eligible: claims[:ysws_eligible] || false,
        # Kept if this sign-in didn't share one.
        address: address_from(claims[:address]) || user.address
      )
    end
  end

  # The address claim as we keep it: its fields, as strings, blanks dropped. Nil if there's nothing to it.
  def self.address_from(claim)
    claim = JSON.parse(claim) if claim.is_a?(String)
    claim.to_h.stringify_keys.slice(*ADDRESS_FIELDS).transform_values { |value| value.to_s.strip }.compact_blank.presence
  rescue JSON::ParserError
    nil
  end

  # We don't have their address (they didn't share it when signing in): posting them anything waits for it.
  def needs_address?
    address.blank?
  end

  # What a visitor did before signing in (keyed by ApplicationController#visitor_id) becomes theirs: their pledge,
  # their scenes and their time in the editor. Every Owned model hands its visitor rows over (Owned#adopt_to!, which
  # Activity overrides to merge a day already worked), so a new owned model is adopted the moment it includes Owned —
  # no edit here to remember, which is how pre-sign-in rows used to orphan. In dev/test the registry isn't complete
  # until the models load, so load them before iterating; production eager-loads, so they're already all present.
  def adopt!(visitor_id)
    Rails.application.eager_load! unless Rails.application.config.eager_load
    Owned.models.each { |model| model.adopt_to!(self, visitor_id) }
    # A first session finished before signing in earns its sticker now that we know who they are
    Sticker.earn(self)
  end

  # Your streak: days in a row you reached the day's goal in the editor (Activity), ending today or yesterday, since
  # today doesn't break it until it's over.
  def recalculate_streak!
    streak = activities.streak(Activity.date_for(Time.current, timezone))
    update_columns(current_streak: streak) unless current_streak == streak
    streak
  end

  # The pledge you signed last, which is the one everything goes by (the goal, the proof, nudges). Nil if you never have.
  def latest_pledge = pledges.order(:signed_at, :id).last

  # All your time in the editor.
  def seconds_total
    activities.total_seconds
  end

  def hours
    (seconds_total / 3600.0).round(1)
  end

  # Stops π's Slack messages, and counts it against the nudge whose link they stopped them from.
  def mute_slack!(nudge)
    transaction do
      update!(slack_muted_at: Time.current) unless slack_muted_at
      nudge.update!(opted_out_at: Time.current) unless nudge.opted_out_at
    end
  end

  def unmute_slack!(nudge)
    transaction do
      update!(slack_muted_at: nil)
      nudge.update!(opted_out_at: nil)
    end
  end

  # π DMed you just now. Everything it sends keeps this, so its messages are spaced out (Nudge::MESSAGE_GAP).
  def slack_dmed!(at = Time.current)
    update_column(:slack_dmed_at, at) if slack_dmed_at.nil? || at > slack_dmed_at
  end

  # Who you are in PostHog: your Hack Club ID, which is the same in every Hack Club program sharing a project. Outside
  # production it's prefixed, since development's people aren't real.
  def posthog_distinct_id
    Rails.env.production? ? hca_id : "#{Rails.env}-#{hca_id}"
  end

  def display_name
    first_name.presence || name.presence || "you"
  end

  def initial
    display_name.first.upcase
  end

  def avatar_color
    Experiment.bucket("avatar-color", hca_id, into: AVATAR_COLORS)
  end

  # Your timezone (IANA, like "America/New_York"), from your browser whenever it says something different, so it
  # follows you when you travel. Anything that isn't a real timezone is ignored.
  def remember_timezone(name)
    name = TZInfo::Timezone.get(name.to_s).identifier
    update!(timezone: name) unless timezone == name
  rescue TZInfo::InvalidTimezoneIdentifier
    nil
  end

  # Everyone always has an open copy of FeatureDemo among their scenes, dated when they joined so it sits under
  # anything they make and the editor never opens it in place of their own work.
  def ensure_feature_demo!
    return if scenes.making.where(example: "feature_demo").exists?
    scenes.create!(code: Scene::FEATURE_DEMO, example: "feature_demo", edited_at: created_at - 1.second)
  end

  private
end
