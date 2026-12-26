# A look a video can be rendered in: a font (one of FONTS, a key the editor maps to a real family) and a palette of
# named colour roles. The render applies it (app/assets/python/manim.py): the background, the default ink for text and
# shapes, the body font, and a remap of manim's colour names (BLUE, RED…) onto the palette. Math keeps its classic TeX
# letterforms — only its colour follows the style.
#
# Everyone gets their own copy of the BUILT_INS, seeded once (seed_for!) and read-only: a template to make their own
# from (StylesController refuses to change or delete one). Scenes point at a style (Scene#style); nil means manim's plain defaults.
class Style < ApplicationRecord
  belongs_to :user
  has_many :scenes, dependent: :nullify

  # The palette's roles. The first five are required; muted and accent4 round it out. background and text are the
  # background and the default ink; accent1–4 become the manim colour families (see manim.py's remap).
  ROLES = %w[background text accent1 accent2 accent3 accent4 muted].freeze
  REQUIRED_ROLES = %w[background text accent1 accent2 accent3].freeze
  HEX = /\A#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})\z/

  # Font keys the editor knows how to load and name (FONTS in app/javascript/editor/style_fonts.js). Uploading a
  # custom font is a future seam: the picker shows it disabled.
  FONTS = %w[serif-cmu garamond inter nunito archivo-narrow caveat shantell jetbrains-mono orbitron].freeze

  MAX_NAME = 60

  # The ten looks everyone starts with, grounded in real maths-video and design aesthetics. slug is a stable identity
  # so re-seeding never duplicates them; the order here is the order they appear.
  BUILT_INS = [
    { slug: "three-blue-one-brown", name: "3Blue1Brown", font: "serif-cmu",
      palette: { background: "#000000", text: "#FFFFFF", accent1: "#58C4DD", accent2: "#83C167", accent3: "#FFFF00", accent4: "#FC6255", muted: "#888888" } },
    { slug: "manim-default", name: "Manim Default", font: "serif-cmu",
      palette: { background: "#2A2A2A", text: "#FFFFFF", accent1: "#29ABCA", accent2: "#5CD0B3", accent3: "#F0AC5F", accent4: "#C55F73", muted: "#736357" } },
    { slug: "numberphile", name: "Numberphile", font: "caveat",
      palette: { background: "#C9A878", text: "#2B2118", accent1: "#1E5BA8", accent2: "#5C7A2E", accent3: "#B5761F", accent4: "#B33A28", muted: "#8A6F4E" } },
    { slug: "chalkboard", name: "Chalkboard", font: "shantell",
      palette: { background: "#2A3B30", text: "#F4F1E8", accent1: "#8FD6C4", accent2: "#A6D49F", accent3: "#FFE39B", accent4: "#F2A5A0", muted: "#8A9A8C" } },
    { slug: "blueprint", name: "Engineering Blueprint", font: "archivo-narrow",
      palette: { background: "#0B2A4A", text: "#DCEAF7", accent1: "#7FB3E0", accent2: "#5FD0E6", accent3: "#F4B14A", accent4: "#F58A7B", muted: "#3E5F82" } },
    { slug: "tufte", name: "Tufte Fine Print", font: "garamond",
      palette: { background: "#FBF6EC", text: "#2B2824", accent1: "#3E5C74", accent2: "#6B7E4C", accent3: "#B5761F", accent4: "#8C2E22", muted: "#9A9284" } },
    { slug: "terminal", name: "Phosphor Terminal", font: "jetbrains-mono",
      palette: { background: "#0A0F0A", text: "#33FF66", accent1: "#5FE0FF", accent2: "#1FBF4C", accent3: "#FFB000", accent4: "#FF5F56", muted: "#2A5A33" } },
    { slug: "swiss", name: "Swiss / Bauhaus", font: "inter",
      palette: { background: "#FFFFFF", text: "#111111", accent1: "#005BBB", accent2: "#009739", accent3: "#FFCC00", accent4: "#E4002B", muted: "#9B9B9B" } },
    { slug: "desmos", name: "Desmos Grid", font: "nunito",
      palette: { background: "#F7F9FC", text: "#2A3B4D", accent1: "#2D70B3", accent2: "#388C46", accent3: "#FA7E19", accent4: "#C74440", muted: "#6042A6" } },
    { slug: "synthwave", name: "Synthwave Grid", font: "orbitron",
      palette: { background: "#160A2B", text: "#F5E6FF", accent1: "#00E5FF", accent2: "#39FF9E", accent3: "#FFB347", accent4: "#FF2EC4", muted: "#5A3E8C" } }
  ].freeze

  validates :name, presence: true, length: { maximum: MAX_NAME }, uniqueness: { scope: :user_id, case_sensitive: false }
  validates :font, inclusion: { in: FONTS }
  validate :palette_is_well_formed
  validate :stays_as_shipped, on: :update

  before_destroy :prevent_destroy_if_shipped, prepend: true

  scope :ordered, -> { order(:built_in_rank, :created_at) }

  # Give a user their built-in styles if they don't have them yet. Idempotent: a style that's already there
  # (by slug) is left as it is. A seeded name that collides with a style the
  # user already named the same is skipped, not fatal.
  def self.seed_for!(user)
    BUILT_INS.each_with_index do |spec, i|
      next if user.styles.exists?(slug: spec[:slug])
      user.styles.create!(slug: spec[:slug], name: spec[:name], font: spec[:font],
                          palette: spec[:palette].stringify_keys, built_in: true, built_in_rank: i)
    rescue ActiveRecord::RecordInvalid, ActiveRecord::RecordNotUnique
      # A name clash with a style the user made themselves: leave theirs, skip the seed.
    end
  end

  # True if any shipped video wears this style (ADR-0052): editing or deleting it would alter a sealed video.
  def locked_by_ship? = scenes.where.not(shipped_at: nil).exists?

  # What the editor hands to the frontend.
  def as_json(*)
    { id:, name:, font:, palette: palette.slice(*ROLES), built_in: }
  end

  private
    def stays_as_shipped
      return unless (name_changed? || font_changed? || palette_changed?) && locked_by_ship?
      errors.add(:base, "is used by a shipped video, so it can't change")
    end

    def prevent_destroy_if_shipped
      return unless locked_by_ship?
      errors.add(:base, "is used by a shipped video, so it can't be deleted")
      throw(:abort)
    end
    # Every required role present and a hex; any role given must be a hex; no stray keys.
    def palette_is_well_formed
      p = palette.is_a?(Hash) ? palette.stringify_keys : {}
      REQUIRED_ROLES.each { |r| errors.add(:palette, "needs #{r}") unless p[r].to_s.match?(HEX) }
      p.each do |role, hex|
        errors.add(:palette, "has an unknown colour #{role}") unless ROLES.include?(role)
        errors.add(:palette, "#{role} isn't a hex colour") if ROLES.include?(role) && !hex.to_s.match?(HEX)
      end
    end
end
