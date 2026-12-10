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
    scene.assign_attributes(scene_params)
    # Moving the cursor saves where it is, but isn't an edit
    scene.edited_at = Time.current if scene.code_changed?
    scene.save ? render(json: scene.as_json.except(:code)) : render(json: scene.errors, status: :unprocessable_content)
  end

  private
    def scene_params
      params.expect(scene: [ :code, :cursor_line, :frame ])
    end
end
