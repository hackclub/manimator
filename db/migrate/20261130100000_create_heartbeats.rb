class CreateHeartbeats < ActiveRecord::Migration[8.0]
  def change
    create_table :heartbeats do |t|
      t.references :user, null: false, foreign_key: true
      t.references :scene, foreign_key: { on_delete: :nullify }
      t.datetime :time, null: false
      t.integer :seconds, null: false, default: 0
      t.timestamps
    end
    add_index :heartbeats, [ :user_id, :time ]
  end
end
