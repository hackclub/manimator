require "test_helper"

# Safari runs the Python worker on the editor's cross-origin-isolated page only if its script has this header (ADR-0078).
class WorkerEmbedderPolicyTest < ActionDispatch::IntegrationTest
  test "the Python worker's script has the embedder policy the editor's page asks for" do
    get ActionController::Base.helpers.asset_path("workers/python_worker.js")

    assert_response :success
    assert_equal "require-corp", response.headers["cross-origin-embedder-policy"]
  end

  test "other assets are left as they are" do
    get ActionController::Base.helpers.asset_path("application.js")

    assert_response :success
    assert_nil response.headers["cross-origin-embedder-policy"]
  end
end
