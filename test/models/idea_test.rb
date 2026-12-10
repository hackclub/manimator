require "test_helper"

class IdeaTest < ActiveSupport::TestCase
  def card(slug, title = "a question")
    { "slug" => slug, "title" => title, "name" => "A Name", "area" => "food", "concepts" => [ "chance" ],
      "explain" => { "point" => "p", "steps" => %w[a b c] }, "whatifs" => [ { "mode" => "big" } ] }
  end

  def import(*cards)
    path = Rails.root.join("tmp/ideas_test.json")
    File.write(path, cards.to_json)
    Idea.import!(path)
  end

  test "importing adds cards, rewrites them, and unlists the ones gone from the file without deleting them" do
    assert_equal 2, import(card("pizza"), card("rain"))
    scene = User.create!(hca_id: "ident!ada").scenes.create!(code: "", idea: Idea.find_by!(slug: "rain"), whatif: "big")

    import(card("pizza", "Is one large pizza more than two smalls?"))
    assert_equal "Is one large pizza more than two smalls?", Idea.find_by!(slug: "pizza").title
    assert_equal [ "pizza" ], Idea.listed.pluck(:slug)
    assert_equal "rain", scene.reload.idea.slug
  end

  test "the seed file loads, and every card has a point, three steps and three what-ifs" do
    Idea.import!
    assert Idea.count > 0
    Idea.find_each do |idea|
      assert idea.explain["point"].present?, idea.slug
      assert_equal 3, idea.explain["steps"].size, idea.slug
      assert_equal 3, idea.whatifs.size, idea.slug
    end
  end
end
