# The Euclid and Purplemath idea pool, handed out by the old pledge page, is gone; question cards replace it.
class DropLessonIdeas < ActiveRecord::Migration[8.0]
  def up
    remove_reference :pledges, :idea_record, foreign_key: { to_table: :ideas }, index: true, type: :integer
    drop_table :ideas
  end

  def down
    raise ActiveRecord::IrreversibleMigration
  end
end
