# A video: one manim file someone's working on in the editor, with every Scene class in it played in order. It's
# signed in only, so it's theirs by user. (Ones from when the editor worked signed out have a visitor id instead, until
# signing in takes them along: User#adopt!.)
#
# Making it, it's open: its time is what its heartbeats add up to. Once it has MIN_SHIP_SECONDS on it, it can be
# shipped with its MP4 and a line about it (#ship!). Shipped, it's locked: the code stays as shipped, no more time
# goes on it, and it waits for review. Approved, its shipped time counts toward your prize.
class Scene < ApplicationRecord
  include Owned # user_id/visitor_id ownership, the has_owner validation, and adopt_to!
  # The look it renders in (Style); nil is manim's plain defaults.
  belongs_to :style, optional: true
  has_many :heartbeats, dependent: :nullify
  has_one_attached :video

  # From the question cards, which are gone (ADR-0077). The columns go in a later release than the code did, since the
  # version before runs on the same database while a new one starts (ADR-0075).
  self.ignored_columns += %w[idea_id whatif]

  MIN_SHIP_SECONDS = Pledge::MIN_HOURS_TO_SHIP.hours.to_i
  MAX_VIDEO = 500.megabytes
  MAX_NOTE = 500

  # A whole file, but not a novel: keeps a runaway paste from filling the database.
  MAX_CODE = 200.kilobytes

  # The latest frame of it, as a JPEG data URL: the picture on your postcard and in π's messages (FramesController).
  FRAME_PREFIX = "data:image/jpeg;base64,"
  MAX_FRAME = 400.kilobytes

  # Everyone has a copy of this one among their scenes, a regular scene of their own (User#ensure_feature_demo!).
  FEATURE_DEMO = Rails.root.join("db/scenes/feature_demo.py").read.freeze

  # The examples a scene can be a copy of (its example), each by its key: a copy can be reset to it (#reset!).
  EXAMPLES = { "feature_demo" => FEATURE_DEMO }.freeze

  validates :code, length: { maximum: MAX_CODE }
  validates :ship_note, length: { maximum: MAX_NOTE }
  validate :stays_as_shipped, if: -> { shipped_at_was.present? }
  validate :frame_is_a_small_jpeg, if: :frame_changed?
  validate :style_is_the_owners, if: :style_id?
  validates :example, inclusion: { in: EXAMPLES.keys }, allow_nil: true

  before_validation { self.edited_at ||= Time.current }
  before_save :name_from_code, if: :code_changed?
  before_save { self.frame_at = frame.present? ? Time.current : nil if frame_changed? }

  scope :recent, -> { order(edited_at: :desc) }
  scope :making, -> { where(shipped_at: nil) }
  scope :approved, -> { where.not(approved_at: nil) }

  class NotShippable < StandardError; end

  # What the editor needs to switch to it.
  def as_json(*)
    { id:, name:, code:, cursor_line:, edited_at: edited_at.iso8601(6), seconds:, status:, min_ship_seconds: MIN_SHIP_SECONDS,
      ship_note:, example: resettable?, style_id: }
  end

  # A copy of an example that's still being made: it can go back to the example's code.
  def resettable? = example.present? && !shipped?

  # Back to the example's code, as an edit (so a tab with the old code open is told, not written over); the cursor to
  # the top. Raises ActiveRecord::RecordInvalid if it can't (not an example, or shipped).
  def reset!
    unless resettable?
      errors.add(:base, "isn't an example that can be reset")
      raise ActiveRecord::RecordInvalid, self
    end
    update!(code: EXAMPLES.fetch(example), cursor_line: nil, edited_at: Time.current)
  end

  # All the time worked on it: the seconds its heartbeats added, or what it had when it shipped.
  def seconds
    shipped_seconds || heartbeats.sum(:seconds)
  end

  def shipped? = shipped_at.present?
  def approved? = approved_at.present?

  # "making", "in_review" or "approved"
  def status
    return "approved" if approved?
    shipped? ? "in_review" : "making"
  end

  # Why it can't be shipped yet, or nil if it can.
  def ship_blocker(seconds = self.seconds)
    return "It's already shipped." if shipped?
    "A video needs #{Pledge::MIN_HOURS_TO_SHIP} hours on it to ship." if seconds < MIN_SHIP_SECONDS
  end

  # Ships it with its MP4 and a line about it, and locks it. Raises NotShippable when it can't go yet.
  #
  # The video is stored first, and only then is the scene locked: attached inside the transaction, it would upload after
  # the commit, so an upload that failed left a scene locked for good with no video.
  #
  # made_from is the version the video was made from: exporting and sending it take minutes, and another tab may save
  # meanwhile. Without one (a tab from before it was sent), it's the version there is now.
  def ship!(video:, note:, made_from: nil)
    made_from ||= version
    blocker = ship_blocker || video_problem(video) || version_problem(made_from)
    raise NotShippable, blocker if blocker
    blob = store(video)
    attached = false

    with_lock do
      total = seconds
      blocker = ship_blocker(total) || version_problem(made_from)
      raise NotShippable, blocker if blocker
      self.video.attach(blob)
      update!(shipped_at: Time.current, shipped_seconds: total, ship_note: note.to_s.strip.first(MAX_NOTE))
      attached = true
    end
  rescue StandardError
    blob&.purge_later unless attached
    raise
  end

  # Which edit of the code this is (edited_at moves with each), and the style it wears: what a video is made from.
  def self.version(edited_at, style_id) = [ edited_at, style_id.to_s ]
  def version = self.class.version(edited_at.iso8601(6), style_id)

  def approve!
    raise NotShippable, "It isn't shipped." unless shipped?
    update!(approved_at: Time.current)
  end

  # The frame as the bytes of a JPEG file.
  def frame_jpeg
    Base64.decode64(frame.delete_prefix(FRAME_PREFIX)) if frame.present?
  end

  private
    # The first Scene class in the file ("class OrbitScene(Scene):" is OrbitScene), as the worker names it.
    def name_from_code
      self.name = code[/^class\s+(\w+)\s*\([^)]*Scene[^)]*\)/, 1] || "scene"
    end

    # What the editor's canvas makes (toDataURL), and nothing else: JPEG files start FF D8 FF.
    def frame_is_a_small_jpeg
      return if frame.blank?
      return errors.add(:frame, "is too big") if frame.bytesize > MAX_FRAME
      jpeg = frame.start_with?(FRAME_PREFIX) && Base64.strict_decode64(frame.delete_prefix(FRAME_PREFIX))
      errors.add(:frame, "isn't a JPEG") unless jpeg && jpeg.start_with?("\xFF\xD8\xFF".b)
    rescue ArgumentError
      errors.add(:frame, "isn't a JPEG")
    end

    # The MP4, in storage (single-pass checksum + upload without re-unfurling). NotShippable if it can't be kept just now.
    def store(video)
      file = video.tempfile
      file.rewind
      blob = ActiveStorage::Blob.create_before_direct_upload!(filename: video.original_filename, byte_size: video.size,
        checksum: Digest::MD5.file(file.path).base64digest, content_type: "video/mp4")
      blob.upload_without_unfurling(file)
      blob.save!
      blob
    rescue StandardError => error
      Rails.error.report(error, context: { scene_id: id })
      blob&.purge_later
      raise NotShippable, "Your video couldn't be stored just now, so it hasn't shipped. Try again in a minute."
    end

    def video_problem(video)
      return "Export the video first: shipping needs its MP4." unless video.respond_to?(:content_type)
      # What the file is, by its bytes: the type it was sent as is only what the browser says
      return "That isn't an MP4." unless Marcel::MimeType.for(video.tempfile) == "video/mp4"
      "That video is too big." if video.size > MAX_VIDEO
    end

    def version_problem(made_from)
      "It changed while its video was being made. Reload the page, then ship it again." if version != made_from
    end

    # Shipped is final: code, frame, style, note, and ship timestamps stay as they were shipped.
    def stays_as_shipped
      if code_changed? || frame_changed? || style_id_changed? || ship_note_changed? || shipped_at_changed? || shipped_seconds_changed?
        errors.add(:base, "is shipped, so it can't change")
      end
    end

    # A scene can only wear one of its owner's styles, not someone else's.
    def style_is_the_owners
      errors.add(:style, "isn't yours") unless style && style.user_id == user_id
    end
end
