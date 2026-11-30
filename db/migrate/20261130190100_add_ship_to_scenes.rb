class AddShipToScenes < ActiveRecord::Migration[8.0]
  def change
    add_column :scenes, :shipped_at, :datetime
    add_column :scenes, :shipped_seconds, :integer
    add_column :scenes, :ship_note, :text
    add_column :scenes, :approved_at, :datetime
  end
end
