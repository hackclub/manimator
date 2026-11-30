require "test_helper"

class ScenesTest < ActionDispatch::IntegrationTest
  CODE = "from manim import *\n\nclass OrbitScene(Scene):\n    def construct(self):\n        self.wait()\n"

  def json_headers = { "Accept" => "application/json" }

  test "signed out, the editor sends you to onboarding, whatever it was asked to open" do
    scene = User.create!(hca_id: "ident!someone").scenes.create!(code: CODE)
    [ editor_path, editor_path(scene: scene.id), editor_path(view: "code") ].each do |path|
      get path
      assert_redirected_to onboarding_path
    end
  end

  test "your first edit makes a scene, named after its class, and later edits save to it" do
    sign_in
    post scenes_path, params: { scene: { code: CODE } }, headers: json_headers, as: :json
    assert_response :created
    id = response.parsed_body["id"]
    assert_equal "OrbitScene", response.parsed_body["name"]

    patch scene_path(id), params: { scene: { code: CODE.sub("Orbit", "Spin"), cursor_line: 4 } }, as: :json
    assert_response :ok
    scene = Scene.find(id)
    assert_equal [ "SpinScene", 4 ], [ scene.name, scene.cursor_line ]
  end

  test "moving the cursor doesn't count as an edit" do
    sign_in
    post scenes_path, params: { scene: { code: CODE } }, as: :json
    scene = Scene.find(response.parsed_body["id"])
    scene.update_column(:edited_at, 1.day.ago)
    patch scene_path(scene), params: { scene: { code: CODE, cursor_line: 3 } }, as: :json
    assert_in_delta 1.day.ago, scene.reload.edited_at, 5
  end

  test "the editor opens your last edited scene, or the one asked for" do
    sign_in
    post scenes_path, params: { scene: { code: CODE } }, as: :json
    older = response.parsed_body["id"]
    post scenes_path, params: { scene: { code: CODE.sub("Orbit", "Newer") } }, as: :json

    get editor_path
    assert_includes response.body, "NewerScene"
    assert_match(/data-editor-scene-value="[^"]*NewerScene/, response.body)
    get editor_path(scene: older)
    assert_match(/data-editor-scene-value="[^"]*OrbitScene/, response.body)
  end

  test "you only see your own scenes, and someone else's is a not found" do
    other = User.create!(hca_id: "ident!someone").scenes.create!(code: CODE.sub("Orbit", "Theirs"))
    sign_in
    post scenes_path, params: { scene: { code: CODE } }, as: :json

    get editor_path
    assert_includes response.body, "OrbitScene"
    assert_not_includes response.body, "TheirsScene"
    get scene_path(other), headers: json_headers
    assert_response :not_found
    patch scene_path(other), params: { scene: { code: "x" } }, as: :json
    assert_response :not_found
    get editor_path(scene: other.id)
    assert_match(/data-editor-scene-value="[^"]*OrbitScene/, response.body)
    assert_equal CODE.sub("Orbit", "Theirs"), other.reload.code
  end

  # The real order (story_controller.js): the story runs signed out and keeps where you are (PATCH /visit); its sign
  # step sends you to Hack Club Auth with /start as the origin; back on /start, signed in, it signs the pledge and
  # saves your scene, then hands over to /editor?view=code&scene=<that scene>.
  test "onboarding signs you in, and the scene it saves opens in the editor" do
    get onboarding_path
    patch visit_path, params: { visit: { step: "sign", question_index: 5, answers: { idea: "Why π" } } }, as: :json
    user = sign_in(origin: onboarding_path)
    assert_redirected_to onboarding_path
    assert_equal user, OnboardingVisit.sole.user

    follow_redirect!
    assert_select "[data-story-signed-in-value='true'][data-story-editor-url-value='#{editor_path(view: "code")}']"
    post pledge_path, params: { pledge: { idea: "Why π", build_time: "evening", days_per_week: 3, session_minutes: 60 } }, as: :json
    assert_response :created
    post scenes_path, params: { scene: { code: CODE } }, as: :json
    assert_response :created
    id = response.parsed_body["id"]
    assert_equal user, Scene.find(id).user
    assert_equal user, Pledge.sole.user

    get editor_path(view: "code", scene: id)
    assert_response :ok
    assert_match(/data-editor-scene-value="[^"]*&quot;id&quot;:#{id},[^"]*OrbitScene/, response.body)
  end

  test "signing in takes a visitor's scenes along" do
    OmniAuth.config.test_mode = true
    OmniAuth.config.mock_auth[:hackclub] = OmniAuth::AuthHash.new(provider: "hackclub", uid: "ident!xyz", info: { first_name: "Emmy" }, extra: { raw_info: {} })
    post scenes_path, params: { scene: { code: CODE } }, as: :json
    post "/auth/hackclub"
    follow_redirect!
    assert_equal User.find_by!(hca_id: "ident!xyz"), Scene.last.user
    get scene_path(Scene.last), headers: json_headers
    assert_response :ok
  ensure
    OmniAuth.config.test_mode = false
  end
end
