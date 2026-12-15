# Which style a scene renders in (nil = manim's plain defaults, the look it had before styles existed).
class AddStyleToScenes < ActiveRecord::Migration[8.1]
  def change
    add_reference :scenes, :style, null: true, foreign_key: true
  end
end
