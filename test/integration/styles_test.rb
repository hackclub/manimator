require "test_helper"

class StylesTest < ActionDispatch::IntegrationTest
  PALETTE = {
    background: "#000000", text: "#FFFFFF", accent1: "#58C4DD",
    accent2: "#83C167", accent3: "#FFFF00", accent4: "#FC6255", muted: "#888888"
  }.freeze

  test "signed out, style endpoints return 401" do
    post styles_path, params: { style: { name: "Anon", font: "inter", palette: PALETTE } }, as: :json
    assert_response :unauthorized
  end

  test "create, update, and destroy a custom style" do
    user = sign_in
    post styles_path, params: { style: { name: "Custom", font: "inter", palette: PALETTE } }, as: :json
    assert_response :created
    id = response.parsed_body["id"]

    patch style_path(id), params: { style: { name: "Custom 2", font: "nunito", palette: PALETTE } }, as: :json
    assert_response :ok
    assert_equal [ "Custom 2", "nunito" ], response.parsed_body.values_at("name", "font")

    delete style_path(id), as: :json
    assert_response :no_content
    assert_not user.styles.exists?(id)
  end

  test "built-in styles cannot be updated or deleted" do
    user = sign_in
    built_in = user.styles.find_by!(built_in: true)

    patch style_path(built_in), params: { style: { name: "Hacked", font: "inter", palette: PALETTE } }, as: :json
    assert_response :forbidden
    delete style_path(built_in), as: :json
    assert_response :forbidden
    assert Style.exists?(built_in.id)
  end

  test "styles worn by a shipped scene cannot be updated or deleted" do
    user = sign_in
    style = user.styles.create!(name: "Locked", font: "inter", palette: PALETTE.stringify_keys)
    user.scenes.create!(code: "class A(Scene): pass", style:, shipped_at: Time.current, shipped_seconds: 3.hours.to_i)

    patch style_path(style), params: { style: { name: "Edited", font: "nunito", palette: PALETTE } }, as: :json
    assert_response :forbidden
    assert_match(/shipped video/, response.parsed_body["error"])

    delete style_path(style), as: :json
    assert_response :forbidden
    assert_match(/shipped video/, response.parsed_body["error"])
    assert Style.exists?(style.id)
  end

  test "users cannot mutate another user's style or assign it to their scene" do
    theirs = User.create!(hca_id: "ident!other-style").styles.create!(name: "Theirs", font: "inter", palette: PALETTE.stringify_keys)
    mine = sign_in
    scene = mine.scenes.create!(code: "class Mine(Scene): pass")

    patch style_path(theirs), params: { style: { name: "Mine", font: "inter", palette: PALETTE } }, as: :json
    assert_response :not_found
    delete style_path(theirs), as: :json
    assert_response :not_found

    patch scene_path(scene), params: { scene: { style_id: theirs.id } }, as: :json
    assert_response :unprocessable_content
    assert_nil scene.reload.style_id
  end
end
