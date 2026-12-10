# A question card: a question from real life, the math it runs on, what a video about it explains, and three what-ifs
# that each send it somewhere different. A video (Scene) remembers the one it was started from, and which what-if.
# Written in script/ideas and loaded from db/seeds/ideas.json (script/ideas/build.py).
class Idea < ApplicationRecord
  has_many :scenes, dependent: :nullify

  scope :listed, -> { where(listed: true) }

  # Loads db/seeds/ideas.json: adds new cards and rewrites the ones there. A card no longer in the file stops being
  # listed but stays, so videos started from it keep it.
  def self.import!(path = Rails.root.join("db/seeds/ideas.json"))
    now = Time.current
    rows = JSON.parse(File.read(path)).map do |card|
      card.slice(*%w[slug title name area concepts explain whatifs]).merge("listed" => true, "created_at" => now, "updated_at" => now)
    end
    transaction do
      upsert_all(rows, unique_by: :slug, update_only: %w[title name area concepts explain whatifs listed]) if rows.any?
      where.not(slug: rows.map { _1["slug"] }).update_all(listed: false)
    end
    rows.size
  end

  def whatif(mode) = whatifs.find { _1["mode"] == mode }

  # What the editor shows beside a video started from it: what to explain, step by step, with the what-if last.
  def plan(mode)
    { slug:, title:, name:, concepts:, point: explain["point"], steps: explain["steps"], whatif: whatif(mode) }
  end
end
