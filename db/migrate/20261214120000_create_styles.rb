# A look for a video: a font and a palette (background, ink and a few accents), applied to the render so scenes don't
# all come out in manim's defaults. Built-in styles are seeded per user and stay editable; people can make their own.
class CreateStyles < ActiveRecord::Migration[8.1]
  def change
    create_table :styles do |t|
      t.references :user, null: false, foreign_key: true
      t.string :name, null: false
      # Only the seeded built-ins carry a slug: it's their stable identity, so re-seeding never duplicates them.
      t.string :slug
      t.string :font, null: false, default: "serif-cmu"
      t.jsonb :palette, null: false, default: {}
      t.boolean :built_in, null: false, default: false
      t.integer :built_in_rank, null: false, default: 1000
      t.timestamps
    end
    add_index :styles, [ :user_id, :slug ], unique: true, where: "slug IS NOT NULL"
    add_index :styles, [ :user_id, :built_in_rank ]
  end
end
