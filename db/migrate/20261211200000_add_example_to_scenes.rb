# Which example a scene is a copy of (Scene::EXAMPLES), if it is one: such a scene can be reset to the example's code
# from home. Everyone's copy of the feature demo is one.
class AddExampleToScenes < ActiveRecord::Migration[8.1]
  def up
    add_column :scenes, :example, :string
    execute "UPDATE scenes SET example = 'feature_demo' WHERE name = 'FeatureDemo' AND user_id IS NOT NULL"
  end

  def down
    remove_column :scenes, :example
  end
end
