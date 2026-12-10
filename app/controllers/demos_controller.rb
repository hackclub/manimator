# Demos of a video's start: a question card made into a problem π sets up and leaves open, and the tools to answer
# it, each a live scene like a docs recipe. They're in config/demos/*.yml (script/ideas/demos_brief.md).
class DemosController < ApplicationController
  def index
    @demos = Dir[Rails.root.join("config/demos/*.yml")].sort.map { YAML.load_file(_1) }
    built = @demos.map { _1["slug"] }
    @questions = YAML.load_file(Rails.root.join("config/demo_questions.yml"))
    @extra = @demos.reject { |demo| @questions.any? { _1["slug"] == demo["slug"] } }
    @questions.each { _1["built"] = built.include?(_1["slug"]) }
  end

  def show
    path = Rails.root.join("config/demos", "#{params[:slug]}.yml")
    raise ActionController::RoutingError, "No demo #{params[:slug]}" unless params[:slug].match?(/\A[a-z0-9-]+\z/) && path.exist?
    @demo = YAML.load_file(path)
  end
end
