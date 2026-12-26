require "test_helper"

class KbTest < ActionDispatch::IntegrationTest
  test "KbController refuses requests outside development" do
    get "/kb"
    assert_response :not_found
  end

  test "safe_path rejects traversal and missing docs" do
    controller = KbController.new
    assert_nil controller.send(:safe_path, "../Gemfile")
    assert_nil controller.send(:safe_path, "../../etc/passwd")
    assert_nil controller.send(:safe_path, "does-not-exist")
    assert_equal "README.md", controller.send(:safe_path, "README")
    assert_equal "decisions/README.md", controller.send(:safe_path, "decisions/README.md")
  end
end
