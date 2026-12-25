require "test_helper"

class StyleTest < ActiveSupport::TestCase
  VALID_PALETTE = {
    "background" => "#000000", "text" => "#FFFFFF", "accent1" => "#58C4DD",
    "accent2" => "#83C167", "accent3" => "#FFFF00", "accent4" => "#FC6255", "muted" => "#888888"
  }.freeze

  test "validates required roles, hex colours, and rejects unknown keys" do
    user = User.create!(hca_id: "ident!style-val")

    missing = user.styles.new(name: "No Accent", font: "inter", palette: VALID_PALETTE.except("accent3"))
    assert_not missing.valid?
    assert_includes missing.errors[:palette], "needs accent3"

    bad_hex = user.styles.new(name: "Bad Hex", font: "inter", palette: VALID_PALETTE.merge("accent1" => "blue"))
    assert_not bad_hex.valid?
    assert_includes bad_hex.errors[:palette], "accent1 isn't a hex colour"

    stray = user.styles.new(name: "Stray Key", font: "inter", palette: VALID_PALETTE.merge("neon" => "#123456"))
    assert_not stray.valid?
    assert_includes stray.errors[:palette], "has an unknown colour neon"

    ok = user.styles.new(name: "Short Hex", font: "inter", palette: VALID_PALETTE.merge("background" => "#000"))
    assert ok.valid?
  end

  test "seed_for! is idempotent and skips a built-in name clash without failing" do
    user = User.create!(hca_id: "ident!seed")
    count = user.styles.count
    assert_equal Style::BUILT_INS.size, count

    assert_no_difference(-> { user.styles.count }) { Style.seed_for!(user) }

    other = User.create!(hca_id: "ident!clash")
    other.styles.destroy_all
    other.styles.create!(name: Style::BUILT_INS.first[:name], font: "inter", palette: VALID_PALETTE)
    Style.seed_for!(other)
    assert_equal Style::BUILT_INS.size, other.styles.count
    assert_not other.styles.find_by!(name: Style::BUILT_INS.first[:name]).built_in?
  end

  test "a style worn by a shipped scene cannot be edited or destroyed" do
    user = User.create!(hca_id: "ident!ship-style")
    style = user.styles.create!(name: "Sealed Look", font: "inter", palette: VALID_PALETTE)
    scene = user.scenes.create!(code: "class A(Scene): pass", style:)
    assert_not style.locked_by_ship?

    scene.update_columns(shipped_at: Time.current, shipped_seconds: 3.hours.to_i)
    assert style.locked_by_ship?

    assert_not style.update(name: "Renamed")
    assert_includes style.errors[:base], "is used by a shipped video, so it can't change"

    assert_not style.destroy
    assert_includes style.errors[:base], "is used by a shipped video, so it can't be deleted"
    assert Style.exists?(style.id)
    assert_equal style.id, scene.reload.style_id
  end

  test "a user with a shipped scene wearing a custom style can still be destroyed cleanly" do
    user = User.create!(hca_id: "ident!destroy-user")
    style = user.styles.create!(name: "User Look", font: "inter", palette: VALID_PALETTE)
    user.scenes.create!(code: "class A(Scene): pass", style:, shipped_at: Time.current, shipped_seconds: 3.hours.to_i)

    # User has_many :scenes, dependent: :destroy runs before :styles, so scenes are gone before styles destroy.
    assert_nothing_raised { user.destroy! }
    assert_not Style.exists?(style.id)
  end

  test "a scene can only wear one of its owner's styles" do
    owner = User.create!(hca_id: "ident!owner")
    other = User.create!(hca_id: "ident!other")
    scene = owner.scenes.new(code: "class A(Scene): pass", style: other.styles.first)
    assert_not scene.valid?
    assert_includes scene.errors[:style], "isn't yours"
  end
end
