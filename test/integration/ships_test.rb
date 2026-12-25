require "test_helper"

class ShipsTest < ActionDispatch::IntegrationTest
  NOON = Time.utc(2026, 11, 10, 12)

  setup { travel_to NOON }

  def video_file = fixture_file_upload("video.mp4", "video/mp4")

  # Seconds of work on a video, as its heartbeats
  def worked(scene, seconds)
    scene.heartbeats.create!(user: scene.user, time: Time.current, seconds:)
  end

  # Runs something as the video's being stored, in place of nothing going wrong
  def while_uploading(happens)
    service = ActiveStorage::Blob.service
    service.define_singleton_method(:upload) { |*args, **options| happens.call; super(*args, **options) }
    yield
  ensure
    service.singleton_class.remove_method(:upload)
  end

  # What a save from another tab does, a moment later
  def edit(scene, **changes)
    changes[:edited_at] = 1.second.from_now if changes.key?(:code)
    Scene.find(scene.id).update!(changes)
  end

  def ship(scene, **params)
    post scene_ship_path(scene), params: { video: video_file, note: "How a Fourier series draws a square", **params }
    response.parsed_body
  end

  test "under three hours, a video can't ship" do
    user = sign_in
    scene = user.scenes.create!(code: "class Orbit(Scene):\n  pass")
    worked(scene, 3.hours - 1)

    assert_equal "A video needs 3 hours on it to ship.", ship(scene)["error"]
    assert_response :unprocessable_content
    assert_not scene.reload.shipped?
    assert_not scene.video.attached?
  end

  test "at three hours it ships with its MP4 and a line, and waits for review" do
    user = sign_in
    scene = user.scenes.create!(code: "class Orbit(Scene):\n  pass")
    worked(scene, 3.hours + 125)

    body = ship(scene)
    assert_response :created
    assert_equal [ "in_review", 3.hours + 125 ], body.values_at("status", "seconds")
    scene.reload
    assert_equal [ NOON, "How a Fourier series draws a square" ], [ scene.shipped_at, scene.ship_note ]
    assert_equal "video/mp4", scene.video.content_type
    assert_equal file_fixture("video.mp4").binread, scene.video.download
  end

  test "shipping needs the MP4" do
    user = sign_in
    scene = user.scenes.create!(code: "class Orbit(Scene):\n  pass")
    worked(scene, 3.hours)

    post scene_ship_path(scene), params: { note: "no video" }
    assert_equal "Export the video first: shipping needs its MP4.", response.parsed_body["error"]
    # By its bytes, whatever it says it is
    fake = Rack::Test::UploadedFile.new(StringIO.new(+"<h1>not a video</h1>"), "video/mp4", original_filename: "video.mp4")
    post scene_ship_path(scene), params: { video: fake, note: "not a video" }
    assert_equal "That isn't an MP4.", response.parsed_body["error"]
    assert_not scene.reload.shipped?
  end

  test "a video that can't be stored doesn't ship, leaves nothing behind, and can go again" do
    user = sign_in
    scene = user.scenes.create!(code: "class Orbit(Scene):\n  pass")
    worked(scene, 3.hours)

    perform_enqueued_jobs do
      while_uploading(-> { raise Errno::ECONNREFUSED }) { assert_match(/couldn't be stored/, ship(scene)["error"]) }
    end
    assert_response :unprocessable_content
    assert_not scene.reload.shipped?
    assert_equal 0, ActiveStorage::Blob.count

    ship(scene)
    assert_response :created
    assert_equal file_fixture("video.mp4").binread, scene.reload.video.download
  end

  test "a scene edited in another tab while its video uploads doesn't ship with the old video" do
    user = sign_in
    scene = user.scenes.create!(code: "class Orbit(Scene):\n  pass")
    worked(scene, 3.hours)

    perform_enqueued_jobs do
      while_uploading(-> { edit(scene, code: "class Moved(Scene):\n  pass") }) do
        assert_match(/changed while its video was being made/, ship(scene)["error"])
      end
    end
    assert_not scene.reload.shipped?
    assert_equal "class Moved(Scene):\n  pass", scene.code
    assert_equal 0, ActiveStorage::Blob.count
  end

  test "nor one edited, or given another style, while its video was being exported" do
    user = sign_in
    scene = user.scenes.create!(code: "class Orbit(Scene):\n  pass")
    worked(scene, 3.hours)
    was = { base: scene.reload.as_json[:edited_at], style_id: "" }

    edit(scene, style_id: user.styles.first.id)
    assert_match(/changed while its video was being made/, ship(scene, **was)["error"])

    edit(scene, style_id: nil)
    edit(scene, code: "class Moved(Scene):\n  pass")
    assert_match(/changed while its video was being made/, ship(scene, **was)["error"])
    assert_not scene.reload.shipped?
    assert_equal 0, ActiveStorage::Blob.count

    # Reloaded, it's the version its video is made from
    ship(scene, base: scene.as_json[:edited_at], style_id: "")
    assert_response :created
  end

  test "a shipped video is locked: its code and style stay, it gets no more time, and it can't ship again" do
    user = sign_in
    style = user.styles.create!(name: "Shipped Look", font: "inter", palette: {
      "background" => "#000000", "text" => "#FFFFFF", "accent1" => "#58C4DD", "accent2" => "#83C167", "accent3" => "#FFFF00"
    })
    other_style = user.styles.first
    scene = user.scenes.create!(code: "class Orbit(Scene):\n  pass", style:)
    worked(scene, 3.hours)
    ship(scene)

    patch scene_path(scene), params: { scene: { code: "class Changed(Scene):\n  pass" } }, as: :json
    assert_response :unprocessable_content
    assert_equal "class Orbit(Scene):\n  pass", scene.reload.code

    patch scene_path(scene), params: { scene: { style_id: other_style.id } }, as: :json
    assert_response :unprocessable_content
    assert_equal style.id, scene.reload.style_id

    delete style_path(style), as: :json
    assert_response :forbidden
    assert_equal style.id, scene.reload.style_id

    patch style_path(style), params: { style: { name: "Altered", font: "nunito", palette: style.palette } }, as: :json
    assert_response :forbidden
    assert_equal "Shipped Look", style.reload.name

    post heartbeat_path, params: { timezone: "UTC", scene_id: scene.id }, as: :json
    travel 30.seconds
    post heartbeat_path, params: { timezone: "UTC", scene_id: scene.id }, as: :json
    assert_nil response.parsed_body["scene_seconds"]
    assert_equal 3.hours, scene.reload.seconds

    assert_equal "It's already shipped.", ship(scene)["error"]
  end

  test "someone else's video can't be shipped" do
    theirs = User.create!(hca_id: "ident!them").scenes.create!(code: "class Theirs(Scene):\n  pass")
    sign_in
    post scene_ship_path(theirs), params: { video: video_file, note: "mine now" }
    assert_response :not_found
  end

  test "signed out, shipping is a 401" do
    scene = User.create!(hca_id: "ident!them").scenes.create!(code: "class Theirs(Scene):\n  pass")
    post scene_ship_path(scene), params: { video: video_file }, as: :json
    assert_response :unauthorized
  end
end
