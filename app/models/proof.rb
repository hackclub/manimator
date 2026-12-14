# The proof a video is about: the question you picked in the story onboarding (your pledge's), what your video answers
# and shows, and the proof it walks through, step by step in plain words. The editor's Proof tab shows it.
# The questions are config/demo_questions.yml; their proofs are config/proofs.yml, by slug.
class Proof
  attr_reader :slug, :area, :question, :shows, :ask, :steps

  def initialize(question, proof)
    @slug = question["slug"]
    @area = question["area"]
    @question = question["question"]
    @shows = question["shows"]
    @ask = proof["ask"]
    @steps = Array(proof["steps"])
  end

  # The proof for a question, by its slug (nil for no such question). One with no proof written yet still has its
  # question, and no steps.
  def self.find(slug)
    return if slug.blank?
    question = questions.find { _1["slug"] == slug }
    new(question, proofs[slug] || {}) if question
  end

  # Yours: the question of the pledge you signed last. Nil if you made your own idea (it has no question) or haven't
  # pledged.
  def self.for(user)
    find(user.pledges.order(:signed_at).last&.question)
  end

  def self.questions = load("demo_questions.yml") || []
  def self.proofs = load("proofs.yml") || {}

  # (read again each time in development, so an edit to a proof shows on a reload)
  def self.load(name)
    path = Rails.root.join("config", name)
    return unless path.exist?
    return YAML.load_file(path) unless Rails.env.production?
    @loaded ||= {}
    @loaded[name] ||= YAML.load_file(path)
  end
  private_class_method :load

  def title = slug.tr("-", " ").capitalize
end
