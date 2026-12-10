require "test_helper"

class OnboardingQuestionsTest < ActionDispatch::IntegrationTest
  PLEDGE = { idea: "Chessboard", build_time: "evening", days_per_week: 3, session_minutes: 60 }

  test "every question comes with its scene and how many people have taken it" do
    get onboarding_questions_path, as: :json
    assert_response :ok
    body = response.parsed_body
    assert_equal Pledge::PER_QUESTION, body["per_question"]
    chessboard = body["questions"].find { _1["slug"] == "chessboard" }
    assert_includes chessboard["code"], "[["
    assert_equal 0, chessboard["taken"]
  end

  test "a pledge keeps the question it took, and the questions count it" do
    2.times { post pledge_path, params: { pledge: PLEDGE.merge(question: "chessboard") }, as: :json }
    post pledge_path, params: { pledge: PLEDGE.merge(idea: "Why bubbles are round") }, as: :json
    assert_equal [ "chessboard", "chessboard", nil ], Pledge.order(:id).last(3).map(&:question)

    get onboarding_questions_path, as: :json
    taken = response.parsed_body["questions"].to_h { [ _1["slug"], _1["taken"] ] }
    assert_equal 2, taken["chessboard"]
    assert_equal 0, taken["seven-bridges"]
  end
end
