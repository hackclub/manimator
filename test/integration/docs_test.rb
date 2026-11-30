require "test_helper"

class DocsTest < ActionDispatch::IntegrationTest
  test "every take is its own page, and /docs is the newest" do
    DocsController::TAKES.each_key do |take|
      get docs_path(take:)
      assert_response :ok
      assert_select "a.docs__take[aria-current=page]", text: take.to_s
    end
    get docs_path
    assert_select "a.docs__take[aria-current=page]", text: DocsController::TAKES.keys.max.to_s
    get docs_path(take: 99)
    assert_response :not_found
  end

  test "every take plays live examples from config/docs.yml and has a way into the editor" do
    DocsController::TAKES.each_key do |take|
      get docs_path(take:)
      assert_select "[data-controller~=docs-live][data-docs-live-code-value]", minimum: 1
      assert_select "[data-action~='docs-live#open']", minimum: 1
      assert_select "meta[name=docs-worker]"
      assert_select "meta[name=docs-manim]"
    end
  end

  test "the editor has the docs as a pane, in each of its layouts, with a way to add a recipe to your scene" do
    DocsHelper::PANES.each_key do |pane|
      get editor_path(docs: pane)
      assert_response :ok
      assert_select ".app__rail-item[data-view=docs]"
      assert_select ".app__pane--docs .docs--pane#{pane} [data-action~='docs-live#insert']", minimum: 1
    end
  end

  test "every scene names what you can change the same way" do
    scenes = DocsHelper.scenes
    codes = scenes["recipes"].values.flat_map { |r| [ r["code"], *r["tries"].map { |t| t["code"] } ] } +
      scenes["ladder"]["rungs"].map { |r| r["code"] } + scenes["effects"].values.flat_map { |e| [ e["whole"], *e["parts"].map { |p| p["code"] } ] }
    assert_operator codes.size, :>, 30
    codes.each do |code|
      code.scan(/\[\[(.+?)\]\]/).flatten.each do |knob|
        next assert_operator(knob.split("|").size, :>, 1, knob) unless knob.include?(":")
        start, least, most = knob.split(":").map { |n| Float(n) }
        assert least <= start && start <= most, "#{knob} starts outside its range"
      end
    end
  end
end
