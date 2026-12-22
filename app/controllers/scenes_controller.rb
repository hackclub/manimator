# The editor saving and opening your scenes (Scene). Everything's JSON: the editor switches scenes without reloading,
# so Python stays warm. Signed in only, like the editor; the story saves its scene once it has signed you in.
class ScenesController < ApplicationController
  before_action :require_sign_in

  def show
    render json: current_user.scenes.find(params[:id])
  end

  # The story's scene says which question card and what-if it's from: idea is the card's slug.
  def create
    scene = current_user.scenes.new(scene_params.merge(edited_at: Time.current))
    from = params.dig(:scene, :idea).presence
    scene.assign_attributes(idea: Idea.find_by(slug: from), whatif: params.dig(:scene, :whatif)) if from
    scene.save ? render(json: scene.as_json.except(:code), status: :created) : render(json: scene.errors, status: :unprocessable_content)
  end

  def update
    scene = current_user.scenes.find(params[:id])
    # base: the edit this one was made on. A substantive change since, made in another tab, isn't written over without
    # asking: the editor gets it back (409) and says so. No base (the editor asked to keep its own), it goes in.
    base = params[:base].presence
    scene.assign_attributes(scene_params)
    # Substantive = anything that changes the rendered video: its code or its style. (The style is written by its own
    # tab without a base, so it never conflicts itself, but it moves edited_at on — so a code save made against a base
    # from before the style changed is caught, not silently clobbering the newer style back.) Moving the cursor saves
    # where it is but isn't an edit; the postcard frame is a cosmetic thumbnail and is left out on purpose.
    substantive = scene.code_changed? || scene.style_id_changed?
    if base && substantive && scene.edited_at_was.iso8601(6) != base
      return render(json: scene.reload.as_json, status: :conflict)
    end
    scene.edited_at = Time.current if substantive
    scene.save ? render(json: scene.as_json.except(:code)) : render(json: scene.errors, status: :unprocessable_content)
  end

  # A copy of an example, back to the example's code (Scene#reset!): what the editor needs to show it again
  def reset
    scene = current_user.scenes.find(params[:id])
    return render(json: { error: "Only an example can be reset." }, status: :unprocessable_content) unless scene.resettable?
    scene.reset!
    render json: scene
  end

  private
    def scene_params
      params.expect(scene: [ :code, :cursor_line, :frame, :style_id ])
    end
end
