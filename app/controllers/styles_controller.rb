# The looks a video can be rendered in (Style), made and edited from the editor's Style tab. All JSON, scoped to the
# signed-in user, like scenes. Built-in styles can be edited (they're the user's own copies) but not deleted.
class StylesController < ApplicationController
  before_action :require_sign_in

  def index
    render json: current_user.styles.ordered.map(&:as_json)
  end

  def create
    style = current_user.styles.new(style_params)
    style.save ? render(json: style, status: :created) : render(json: style.errors, status: :unprocessable_content)
  end

  def update
    style = current_user.styles.find(params[:id])
    style.update(style_params) ? render(json: style) : render(json: style.errors, status: :unprocessable_content)
  end

  def destroy
    style = current_user.styles.find(params[:id])
    return render(json: { error: "A built-in style can't be deleted." }, status: :forbidden) if style.built_in?
    # Scenes that wore it fall back to the plain default (belongs_to :style, dependent: :nullify).
    style.destroy
    head :no_content
  end

  private
    def style_params
      params.expect(style: [ :name, :font, palette: Style::ROLES ])
    end
end
