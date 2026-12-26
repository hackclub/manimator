# The looks a video can be rendered in (Style), made and edited from the editor's Style tab. All JSON, scoped to the
# signed-in user, like scenes. Built-in styles are read-only templates: editing one in the tab forks it into a new user
# style ("Save as New Style"), so they can be neither updated nor deleted here.
class StylesController < ApplicationController
  before_action :require_sign_in

  def create
    style = current_user.styles.new(style_params)
    style.save ? render(json: style, status: :created) : render(json: style.errors, status: :unprocessable_content)
  end

  def update
    style = current_user.styles.find(params[:id])
    # A built-in is a template, not something you overwrite — the tab saves edits as a new style instead.
    return render(json: { error: "A built-in style can't be edited; save it as a new style." }, status: :forbidden) if style.built_in?
    return render(json: { error: "This style is used by a shipped video; save your changes as a new style instead." }, status: :forbidden) if style.locked_by_ship?
    style.update(style_params) ? render(json: style) : render(json: style.errors, status: :unprocessable_content)
  end

  def destroy
    style = current_user.styles.find(params[:id])
    return render(json: { error: "A built-in style can't be deleted." }, status: :forbidden) if style.built_in?
    return render(json: { error: "This style is used by a shipped video, so it can't be deleted." }, status: :forbidden) if style.locked_by_ship?
    # Scenes that wore it fall back to the plain default (Style has_many :scenes, dependent: :nullify).
    style.destroy
    head :no_content
  end

  private
    def style_params
      params.expect(style: [ :name, :font, palette: Style::ROLES ])
    end
end
