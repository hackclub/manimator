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

  test "the story's scene remembers its question card and what-if, and the editor gets the plan" do
    Idea.create!(slug: "pizza", title: "Is one large pizza more than two smalls?", name: "Pizza Math", area: "food",
      concepts: [ "circles" ], explain: { "point" => "The large wins.", "steps" => %w[ask draw fill] },
      whatifs: [ { "mode" => "crust", "whatif" => "nobody eats the crust?" } ])
    sign_in
    post scenes_path, params: { scene: { code: CODE, idea: "pizza", whatif: "crust" } }, as: :json
    assert_response :created
    scene = Scene.find(response.parsed_body["id"])
    assert_equal [ "pizza", "crust" ], [ scene.idea.slug, scene.whatif ]

    get scene_path(scene), as: :json
    plan = response.parsed_body["plan"]
    assert_equal [ "The large wins.", %w[ask draw fill], "nobody eats the crust?" ], [ plan["point"], plan["steps"], plan["whatif"]["whatif"] ]

    post scenes_path, params: { scene: { code: CODE, idea: "pizza", whatif: "moon" } }, as: :json
    assert_response :unprocessable_content
  end

  test "an edit made on an older version, after another tab saved, is refused with the newer one, unless told to keep it" do
    sign_in
    post scenes_path, params: { scene: { code: CODE } }, as: :json
    id = response.parsed_body["id"]
    base = response.parsed_body["edited_at"]

    patch scene_path(id), params: { scene: { code: CODE.sub("wait", "wait(2)") }, base: }, as: :json
    assert_response :ok
    newer = response.parsed_body["edited_at"]
    assert_not_equal base, newer

    patch scene_path(id), params: { scene: { code: CODE.sub("wait", "wait(3)") }, base: }, as: :json
    assert_response :conflict
    assert_includes response.parsed_body["code"], "wait(2)"
    assert_includes Scene.find(id).code, "wait(2)"

    patch scene_path(id), params: { scene: { code: CODE.sub("wait", "wait(3)") }, base: newer }, as: :json
    assert_response :ok
    patch scene_path(id), params: { scene: { code: CODE.sub("wait", "wait(4)") } }, as: :json
    assert_response :ok
    assert_includes Scene.find(id).code, "wait(4)"
  end

  test "applying a style moves the scene's edit on, so a code save made before it is refused" do
    user = sign_in
    post scenes_path, params: { scene: { code: CODE } }, as: :json
    id = response.parsed_body["id"]
    base = response.parsed_body["edited_at"]
    style = user.styles.first

    # The Style tab writes the style with no base of its own — it goes in, and moves edited_at on.
    patch scene_path(id), params: { scene: { style_id: style.id } }, as: :json
    assert_response :ok
    assert_equal style.id, Scene.find(id).style_id
    assert_not_equal base, response.parsed_body["edited_at"]

    # A code save still carrying the pre-style base is now caught, not silently clobbering the style back.
    patch scene_path(id), params: { scene: { code: CODE.sub("wait", "wait(2)") }, base: }, as: :json
    assert_response :conflict
    assert_equal style.id, Scene.find(id).style_id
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

  test "an example's copy can be reset to the example's code, as an edit" do
    user = sign_in
    demo = user.scenes.find_by!(example: "feature_demo")
    patch scene_path(demo), params: { scene: { code: CODE, cursor_line: 3 } }, as: :json
    assert_equal "OrbitScene", demo.reload.name
    edited = demo.edited_at

    post reset_scene_path(demo), as: :json
    assert_response :ok
    assert_equal [ Scene::FEATURE_DEMO, "FeatureDemo", nil ], [ demo.reload.code, demo.name, demo.cursor_line ]
    assert_operator demo.edited_at, :>, edited
    assert_equal Scene::FEATURE_DEMO, response.parsed_body["code"]
    assert response.parsed_body["example"]
  end

  test "a scene that isn't an example, or someone else's, can't be reset" do
    user = sign_in
    mine = user.scenes.create!(code: CODE)
    post reset_scene_path(mine), as: :json
    assert_response :unprocessable_content
    assert_equal CODE, mine.reload.code

    theirs = User.create!(hca_id: "ident!someone").scenes.find_by!(example: "feature_demo")
    theirs.update!(code: CODE)
    post reset_scene_path(theirs), as: :json
    assert_response :not_found
    assert_equal CODE, theirs.reload.code
  end

  test "a shipped example can't be reset" do
    demo = sign_in.scenes.find_by!(example: "feature_demo")
    demo.update_columns(shipped_at: Time.current, shipped_seconds: 1)
    post reset_scene_path(demo), as: :json
    assert_response :unprocessable_content
  end

  test "signed out, the editor's scene calls are a 401 and make nothing" do
    scene = User.create!(hca_id: "ident!someone").scenes.create!(code: CODE)
    post scenes_path, params: { scene: { code: CODE } }, headers: json_headers, as: :json
    assert_response :unauthorized
    get scene_path(scene), headers: json_headers
    assert_response :unauthorized
    patch scene_path(scene), params: { scene: { code: "x" } }, as: :json
    assert_response :unauthorized
    assert_equal [ CODE ], Scene.where.not(name: "FeatureDemo").pluck(:code)
  end
end
