# Shipping a video: the editor sends the MP4 it just exported and a line about the video (Scene#ship!). It needs
# Scene::MIN_SHIP_SECONDS on it, and then it's locked and waits for review.
class ShipsController < ApplicationController
  before_action :require_sign_in

  def create
    scene = current_user.scenes.find(params[:scene_id])
    scene.ship!(video: params[:video], note: params[:note])
    render json: scene.as_json.except(:code), status: :created
  rescue Scene::NotShippable => e
    render json: { error: e.message }, status: :unprocessable_content
  end
end
