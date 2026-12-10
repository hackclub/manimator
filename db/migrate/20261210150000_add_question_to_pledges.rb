class AddQuestionToPledges < ActiveRecord::Migration[8.0]
  def change
    add_column :pledges, :question, :string
    add_index :pledges, :question
  end
end
