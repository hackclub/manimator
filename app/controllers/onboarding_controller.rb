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

  # Generations of the idea step, each its own page (ideas_genN_controller.js) so they can be compared side by side:
  # what it tries, and what the personas who played it scored it (out of 10; nil until they have).
  IDEA_GENS = {
    1 => { tries: "Pick a question π plays for you, or type your own. π says what you're building.", scores: nil },
    2 => { tries: "Questions you could settle with your hands. π deals each person a catch, so videos differ. You leave with research notes.", scores: { clear: 6.3, want: 6.3, start: 5.3 } },
    3 => { tries: "The catch is now a twist, dealt on the stage with cards. Notes are written for your twist. Your own question gets its own path.", scores: { clear: 5.5, want: 6.5, start: 4.8 } },
    4 => { tries: "Sixteen questions. π plays a finished 20-second video. Your own question is dealt cards too. Notes: what to draw first, look up and crack. No filming.", scores: { clear: 6.5, want: 6.5, start: 5.8 } },
    5 => { tries: "No dealt twist. Questions from your own life; π asks one thing about you and the sketch redraws as you drag. You leave with a title, a drawn first scene and one mystery.", scores: { clear: 6.5, want: 6.5, start: 5.0 } },
    6 => { tries: "The twist is back as a what-if you pull yourself: π says it is coming, you turn over one of three cards, the sketch redraws. No slider. Same ticket to leave with.", scores: { clear: 7.0, want: 6.8, start: 5.3 } },
    7 => { tries: "Two clicks. You pick; π says \"ooh, wait, what if…\" and a card turns over on the stage by itself; the screen it lands on is the one you leave from, and you can type over the what-if to make it yours.", scores: { clear: 7.3, want: 6.5, start: 5.3, mine: 5.0 } },
    8 => { tries: "Same two clicks, but the idea hatches: it is one scene old and yours to name and look after. The open question is what it keeps asking, not a task.", scores: { clear: 6.8, want: 6.3, start: 4.5, mine: 5.8 } },
    9 => { tries: "Less baby talk, same name box. The card ends on a ten-second first move that puts your own number in. What you type is kept. Four questions to a page.", scores: { clear: 6.8, want: 6.3, start: 6.8, mine: 5.0 } },
    10 => { tries: "The card is three things: a name, the what-if, and one line of π's code. Put your own number in that line and the sketch redraws: the first move, made here.", scores: { clear: 6.8, want: 7.0, start: 7.5, mine: 5.5 } },
    11 => { tries: "One ask, in the real onboarding's look. The card holds, tucks away, the sketch plays alone; then π asks for the one number on a slider, and that button is the way out.", scores: { clear: 6.8, want: 6.0, start: 4.5, mine: 4.5 } },
    12 => { tries: "Shorter wait. The two what-ifs π did not pick sit under the slider, one tap to swap. The name on the stage can be typed over. The ending is two lines: what you have, and what scene two is.", scores: { clear: 7.3, want: 6.8, start: 4.5, mine: 5.0 } },
    13 => { tries: "The way out is a bet: π asks what it could not settle and the two answers are the buttons. Scene two is finding out if you are right. No rename pill.", scores: { clear: 6.8, want: 7.0, start: 5.3, mine: 5.0 } },
    14 => { tries: "The bet again, with an ending that says what scene two actually is for your what-if, and the one place you can name the video: optional, and its button is the way out.", scores: { clear: 7.5, want: 6.8, start: 4.8, mine: 5.0 } },
    15 => { tries: "You choose the what-if: three cards turn over at once and you take one. The last screen is the slider and the bet together, so it is no more clicks than before.", scores: { clear: 7.3, want: 6.5, start: 4.3, mine: 4.8 } },
    16 => { tries: "The slider moves the thing your what-if is about (gravity on the Moon, how far out you shoot, how much crust you leave), and every sketch visibly answers it.", scores: { clear: 7.3, want: 6.8, start: 5.3, mine: 5.0 } },
    17 => { tries: "No what-if and no sketch. You pick one of the proof questions (config/demo_questions.yml); π plays its real manim scene, which sets the problem up and stops on the question; you drag its number, then open that scene in the editor.", scores: nil }
  }.freeze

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

  def ideas
    @gen = (params[:gen] || IDEA_GENS.keys.max).to_i
    return head(:not_found) unless IDEA_GENS.key?(@gen)
    @questions = proof_questions if @gen == 17
  end

  private
    # The proof questions with their problem scenes (config/demos/<slug>.yml), for the story's idea step and generation 17 of it.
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
