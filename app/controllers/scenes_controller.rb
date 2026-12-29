# The editor saving and opening your scenes (Scene). Everything's JSON: the editor switches scenes without reloading,
# so Python stays warm. Signed in only, like the editor; the story saves its scene once it has signed you in.
class ScenesController < ApplicationController
  before_action :require_sign_in

  rescue_from ActionController::ParameterMissing do |e|
    render json: { error: e.message }, status: :bad_request
  end

  def show
    render json: current_user.scenes.find(params[:id])
  end

  def create
    scene = current_user.scenes.new(scene_params.merge(edited_at: Time.current))
    scene.save ? render(json: scene.as_json.except(:code), status: :created) : render(json: scene.errors, status: :unprocessable_content)
  end

  def update
    scene = current_user.scenes.find(params[:id])
    # Locked, so two saves at once can't both pass the check below, nor one land on a video as it ships (Scene#ship!)
    scene.with_lock { save_edit(scene) }
  end

  # A copy of an example, back to the example's code (Scene#reset!): what the editor needs to show it again
  def reset
    scene = current_user.scenes.find(params[:id])
    scene.with_lock do # (not one that's shipping this moment)
      next render(json: { error: "Only an example can be reset." }, status: :unprocessable_content) unless scene.resettable?
      scene.reset!
      render json: scene
    end
  end

  private
    # base: the edit this one was made on. Code edited since in another tab isn't written over without asking: the
    # editor gets it back (409) and says so. No base (the editor asked to keep its own), it goes in.
    def save_edit(scene)
      base = params[:base].presence
      scene.assign_attributes(scene_params)
      if base && scene.code_changed? && scene.edited_at_was.iso8601(6) != base
        return render(json: scene.reload.as_json, status: :conflict)
      end
      # Moving the cursor saves where it is, but isn't an edit
      scene.edited_at = Time.current if scene.code_changed?
      scene.save ? render(json: scene.as_json.except(:code)) : render(json: scene.errors, status: :unprocessable_content)
    end

    def scene_params
      params.expect(scene: [ :code, :cursor_line, :frame, :style_id ])
    end
end
