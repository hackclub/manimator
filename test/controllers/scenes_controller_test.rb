require "test_helper"

class ScenesControllerTest < ActionDispatch::IntegrationTest
  CODE = "from manim import *\n\nclass OrbitScene(Scene):\n    def construct(self):\n        self.wait()\n"

  test "returns JSON 400 Bad Request when scene parameter is missing or empty" do
    user = sign_in
    scene = user.scenes.create!(code: CODE)

    patch scene_path(scene), params: {}, as: :json
    assert_response :bad_request
    assert_equal "application/json", response.media_type
    assert_predicate response.parsed_body["error"], :present?

    patch scene_path(scene), params: { scene: {} }, as: :json
    assert_response :bad_request
    assert_equal "application/json", response.media_type
    assert_predicate response.parsed_body["error"], :present?

    post scenes_path, params: {}, as: :json
    assert_response :bad_request
    assert_equal "application/json", response.media_type
    assert_predicate response.parsed_body["error"], :present?
  end
end
