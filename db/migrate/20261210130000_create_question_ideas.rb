# Question cards (script/ideas, loaded from db/seeds/ideas.json), and the one each video was started from.
class CreateQuestionIdeas < ActiveRecord::Migration[8.0]
  def change
    create_table :ideas do |t|
      t.string :slug, null: false, index: { unique: true }
      t.string :title, null: false
      t.string :name, null: false
      t.string :area, null: false
      t.jsonb :concepts, null: false, default: []
      t.jsonb :explain, null: false, default: {}
      t.jsonb :whatifs, null: false, default: []
      t.boolean :listed, null: false, default: true
      t.timestamps
    end
    add_reference :scenes, :idea, foreign_key: true
    add_column :scenes, :whatif, :string
  end
end
