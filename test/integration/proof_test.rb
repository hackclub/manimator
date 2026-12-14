require "test_helper"

# The editor's Proof tab: the question your pledge picked, what your video shows, and its proof step by step
# (Proof, config/proofs.yml).
class ProofTest < ActionDispatch::IntegrationTest
  def pledge(user, question)
    Pledge.create!(user:, visitor_id: "v-#{user.id}", idea: "an idea", question:, build_time: "evening", days_per_week: 3,
      session_minutes: 60, signed_at: Time.current)
  end

  test "every question has a proof: what the video shows, and 3 to 7 steps in plain words" do
    slugs = Proof.questions.map { _1["slug"] }
    assert_equal slugs.sort, Proof.proofs.keys.sort, "config/proofs.yml has a proof for each question, and no others"
    slugs.each do |slug|
      proof = Proof.find(slug)
      assert proof.ask.present?, "#{slug} says what its video shows"
      assert_includes 3..7, proof.steps.size, "#{slug} has 3 to 7 steps"
      (proof.steps + [ proof.ask ]).each { refute_match(/[\\$^_{}]/, _1, "#{slug} is plain words, no LaTeX") }
    end
  end

  test "the Proof tab shows the question you pledged to explain, and its steps" do
    user = sign_in
    pledge(user, "chessboard")
    get editor_path(view: "proof")
    assert_response :success
    assert_select ".app__rail-item[data-view=proof]"
    assert_select ".proof__question", text: /chessboard/i
    assert_select ".proof__step", Proof.find("chessboard").steps.size
  end

  test "with your own idea there's no set proof: Δ says so and points to the questions" do
    user = sign_in
    pledge(user, nil)
    get editor_path
    assert_select ".proof__step", 0
    assert_select ".proof a[href=?]", demos_path
  end
end
