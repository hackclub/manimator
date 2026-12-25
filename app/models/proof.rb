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
    find(user.latest_pledge&.question)
  end

  def self.questions = load("demo_questions.yml") || []
  def self.proofs = load("proofs.yml") || {}

  # All demo YAML files in config/demos/, sorted by filename. Memoized in production (ADR-0009), fresh in dev/test.
  def self.demos
    return load_demos unless Rails.env.production?
    @demos ||= load_demos
  end

  def self.demo(slug)
    demos.find { _1["slug"] == slug }
  end

  # Proof questions with their problem scenes, for the onboarding story's idea step. Memoized in production.
  def self.proof_questions
    return load_proof_questions unless Rails.env.production?
    @proof_questions ||= load_proof_questions
  end

  # (read again each time in development, so an edit to a proof shows on a reload)
  def self.load(name)
    path = Rails.root.join("config", name)
    return unless path.exist?
    return YAML.load_file(path) unless Rails.env.production?
    @loaded ||= {}
    @loaded[name] ||= YAML.load_file(path)
  end
  private_class_method :load

  def self.load_demos
    Dir[Rails.root.join("config/demos/*.yml")].sort.map { |file| YAML.load_file(file).merge("_file" => File.basename(file, ".yml")) }
  end
  private_class_method :load_demos

  def self.load_proof_questions
    questions.filter_map do |q|
      demo_data = demo(q["slug"])
      next unless demo_data
      problem = demo_data["problem"]
      { slug: q["slug"], area: q["area"], title: q["slug"].tr("-", " ").capitalize, question: q["question"], code: problem["code"], name: "#{problem["id"].underscore.camelize}Scene" }
    end
  end
  private_class_method :load_proof_questions

  def title = slug.tr("-", " ").capitalize
end
