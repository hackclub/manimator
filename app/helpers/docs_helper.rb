# The docs (the pane in the editor's rail, and the public pages at /docs): their recipes and their live examples.
# What they say and the scenes they play are all in config/docs.yml.
module DocsHelper
  # Ways of laying out the pane in the editor, to compare: /editor?docs=2.
  PANES = {
    1 => "Every recipe open, with a filter at the top.",
    2 => "Titles only. A recipe opens when you pick it.",
    3 => "One scene built in six steps."
  }.freeze

  # config/docs.yml, read fresh each time while developing.
  def docs_scenes
    return DocsHelper.scenes unless Rails.env.development?
    YAML.load_file(Rails.root.join("config/docs.yml"))
  end

  def self.scenes
    @scenes ||= YAML.load_file(Rails.root.join("config/docs.yml")).freeze
  end

  # The recipes by task: [[group title, [recipe, ...]], ...], each recipe with its "id".
  def docs_groups
    docs_scenes["recipes"].map { |id, recipe| recipe.merge("id" => id) }.group_by { |recipe| recipe["group"] }.to_a
  end

  # The effects as recipes: the whole effect is the scene, and its parts are the variations.
  def docs_effects
    docs_scenes["effects"].map { |id, effect| effect.merge("id" => id, "code" => effect["whole"], "tries" => effect["parts"]) }
  end

  # A live example: the scene `code` (marked up as config/docs.yml says) playing beside its own code.
  #   chips:  [{ "say" =>, "code" => }] other versions of the scene to swap in, after `first`, the one it starts as
  #   full:   show the lines every scene starts with
  #   loop_new: play again from the marked lines rather than from the top
  #   insert: in the editor, the button adds the example to your scene under this name instead of opening a new one
  def docs_live(code:, name:, recipe:, chips: [], first: nil, chips_label: nil, full: false, loop_new: false, layout: "side", insert: nil, html: {})
    render "docs/live", code:, name:, recipe:, chips:, first:, chips_label:, full:, loop_new:, layout:, insert:, html:
  end

  # Copy with `backticks` round code, as HTML.
  def docs_copy(text)
    safe_join(text.split(/`([^`]+)`/).each_with_index.map { |part, i| i.odd? ? tag.code(part) : part })
  end
end
