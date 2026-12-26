# Shipping a video: the editor sends the MP4 it just exported, a line about the video, and which version it was made
# from (Scene#ship!). It needs Scene::MIN_SHIP_SECONDS on it, and then it's locked and waits for review.
class ShipsController < ApplicationController
  before_action :require_sign_in

  def create
    scene = current_user.scenes.find(params[:scene_id])
    made_from = Scene.version(params[:base], params[:style_id]) if params[:base].present?
    scene.ship!(video: params[:video], note: params[:note], made_from:)
    render json: scene.as_json.except(:code), status: :created
  rescue Scene::NotShippable => e
    render json: { error: e.message }, status: :unprocessable_content
  end
end
