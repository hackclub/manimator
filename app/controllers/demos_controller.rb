# Demos of a video's start: a question made into a problem π sets up and leaves open, and the tools to answer
# it, each a live scene like a docs recipe. They're in config/demos/*.yml (script/docs/demos_brief.md).
class DemosController < ApplicationController
  def index
    @demos = Proof.demos
    built = @demos.map { _1["slug"] }
    @extra = @demos.reject { |demo| Proof.questions.any? { _1["slug"] == demo["slug"] } }
    @questions = Proof.questions.map { _1.merge("built" => built.include?(_1["slug"])) }
  end

  def show
    # Looked up among the ones there are, so what's asked for never makes a path
    @demo = Proof.demos.find { _1["_file"] == params[:slug] }
    raise ActionController::RoutingError, "No demo #{params[:slug]}" unless @demo
  end
end
