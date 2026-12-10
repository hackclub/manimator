require "test_helper"

class DemosTest < ActionDispatch::IntegrationTest
  test "every demo lists, and plays its problem and each of its tools" do
    demos = Dir[Rails.root.join("config/demos/*.yml")].map { YAML.load_file(_1) }
    get demos_path
    assert_response :ok
    demos.each { assert_select "a[href=?]", demo_path(_1["slug"]) }
    demos.each do |demo|
      get demo_path(demo["slug"])
      assert_response :ok
      assert_select "h1", demo["question"]
      assert_select "[data-controller=docs-live]", 1 + demo["tools"].size
    end
  end

  test "a demo that isn't there is a 404" do
    get demo_path("nope")
    assert_response :not_found
  end
end
