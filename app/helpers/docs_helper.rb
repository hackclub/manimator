# The docs (the √ pane in the editor, and the public page at /docs): their recipes and their live examples.
# What they say and the scenes they play are all in config/docs.yml.
module DocsHelper
  # The recipes in their groups: [{ "title" =>, "recipes" => [...] }], read fresh each time while developing.
  def docs_groups
    return DocsHelper.groups unless Rails.env.development?
    YAML.load_file(Rails.root.join("config/docs.yml"))["groups"]
  end

  def self.groups
    @groups ||= YAML.load_file(Rails.root.join("config/docs.yml"))["groups"].freeze
  end

  # What a recipe's scene class is called when it's baked or opened in the editor: "number-line" is NumberLineScene.
  def docs_scene_name(recipe)
    "#{recipe["id"].underscore.camelize}Scene"
  end

  # A live example: a recipe's scene playing beside its own code, with its other versions as chips.
  #   insert: in the editor, the button adds the example to your scene instead of opening a new one
  def docs_live(recipe, layout:, insert: false)
    render "docs/live", recipe:, layout:, insert:
  end

  # Copy with `backticks` round code, as HTML.
  def docs_copy(text)
    safe_join(text.split(/`([^`]+)`/).each_with_index.map { |part, i| i.odd? ? tag.code(part) : part })
  end
end
