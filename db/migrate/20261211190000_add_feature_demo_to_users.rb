# Everyone who already has an account gets the feature demo among their scenes too (new accounts get it as they're
# made: User#add_feature_demo), dated when they joined so it sits under their own work. Anyone who already has a
# FeatureDemo scene is left alone.
class AddFeatureDemoToUsers < ActiveRecord::Migration[8.1]
  class User < ActiveRecord::Base; end
  class Scene < ActiveRecord::Base; end

  def up
    code = Rails.root.join("db/scenes/feature_demo.py").read
    have = Scene.where(name: "FeatureDemo").where.not(user_id: nil).pluck(:user_id)
    User.where.not(id: have).find_each do |user|
      at = user.created_at - 1.second
      Scene.create!(user_id: user.id, name: "FeatureDemo", code:, edited_at: at, created_at: at, updated_at: at)
    end
  end

  def down
    Scene.where(name: "FeatureDemo", code: Rails.root.join("db/scenes/feature_demo.py").read).delete_all
  end
end
