require "test_helper"

class DocsTest < ActionDispatch::IntegrationTest
  test "the public page lists every recipe, live, with a way into the editor" do
    get docs_path
    assert_response :ok
    recipes = DocsHelper.groups.sum { |group| group["recipes"].size }
    assert_select "details.docs__recipe [data-controller~=docs-live][data-docs-live-code-value]", count: recipes
    assert_select "[data-action~='docs-live#open']", count: recipes
    assert_select "meta[name=docs-worker]"
    assert_select "meta[name=docs-manim]"
  end

  test "the editor has the docs as a pane, with a way to add a recipe to your scene" do
    sign_in
    get editor_path
    assert_response :ok
    assert_select ".app__rail-item[data-view=docs]"
    assert_select ".app__pane--docs .docs--pane [data-action~='docs-live#insert']", minimum: 30
  end

  test "every recipe has an id of its own, a title and what it uses, and at most one sentence" do
    recipes = DocsHelper.groups.flat_map { |group| group["recipes"] }
    assert_equal recipes.size, recipes.map { |r| r["id"] }.uniq.size
    recipes.each do |recipe|
      assert recipe["title"].present? && recipe["uses"].present? && recipe["code"].present?, recipe["id"]
      assert_operator recipe["does"].to_s.scan(/[.?!](\s|\z)/).size, :<=, 1, recipe["id"]
    end
  end

  test "every scene names what you can change the same way" do
    codes = DocsHelper.groups.flat_map { |g| g["recipes"] }.flat_map { |r| [ r["code"], *r["tries"]&.map { |t| t["code"] } ] }
    assert_operator codes.size, :>, 100
    codes.each do |code|
      code.scan(/\[\[([^\[\]]+)\]\]/).flatten.each do |knob|
        next assert_operator(knob.split("|").size, :>, 1, knob) unless knob.include?(":")
        start, least, most = knob.split(":").map { |n| Float(n) }
        assert least <= start && start <= most, "#{knob} starts outside its range"
      end
    end
  end
end
