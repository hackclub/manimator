class OnboardingController < ApplicationController
  # Onboarding is a story: π and its friends walk you through it while the editor assembles itself around you, and
  # signing keeps a Pledge.
  # Come back without having signed and the story picks up at the question you left (OnboardingVisit#progress). π's
  # follow-up email links here with ?v=, which makes this browser that visit's, so the link works on any device.
  def show
    return follow_back(params[:v]) if params[:v].present?
    visit = OnboardingVisit.for(visitor_id)
    @progress = visit.progress
    @email_arm = visit.email_arm
    render :story
  end

  # Hack Club Auth's build line, for the copy of its sign-in page in the portal (HackClubAuthBuild).
  def auth_build
    render json: HackClubAuthBuild.current
  end

  # The story's questions and their scenes, fetched once the page is up so it isn't all in the first response. Each
  # says how many people have taken it, so the story deals the ones fewest have (Pledge::PER_QUESTION).
  def questions
    taken = Pledge.taken
    render json: { per_question: Pledge::PER_QUESTION, questions: proof_questions.map { _1.merge(taken: taken[_1[:slug]].to_i) } }
  end

  private
    # The proof questions with their problem scenes (config/demos/<slug>.yml), for the story's idea step.
    def proof_questions
      YAML.load_file(Rails.root.join("config/demo_questions.yml")).filter_map do |q|
        path = Rails.root.join("config/demos", "#{q["slug"]}.yml")
        next unless path.exist?
        problem = YAML.load_file(path)["problem"]
        { slug: q["slug"], area: q["area"], title: q["slug"].tr("-", " ").capitalize, question: q["question"], code: problem["code"], name: "#{problem["id"].underscore.camelize}Scene" }
      end
    end

    def follow_back(token)
      if (visit = OnboardingVisit.find_by(followup_token: token.to_s))
        visit.followup_clicked!
        cookies.permanent.signed[:visitor_id] = visit.visitor_id unless signed_in?
      end
      redirect_to onboarding_path
    end
end
