# The docs: how to build things with manim in manimator, for people who have been through onboarding. Every example
# is live (docs_live_controller). Takes are different ways of organising the same material, each its own page so they
# can be compared side by side: /docs is the newest, /docs/1 the first. Their scenes are in config/docs.yml.
class DocsController < ApplicationController
  TAKES = {
    1 => "Recipes grouped by task, with a contents list at the side.",
    2 => "One scene built in six steps, each adding a line or two.",
    3 => "Three effects from 3Blue1Brown videos, each split into its parts."
  }.freeze

  def show
    @take = (params[:take] || TAKES.keys.max).to_i
    return head :not_found unless TAKES.key?(@take)
    render "take#{@take}"
  end
end
