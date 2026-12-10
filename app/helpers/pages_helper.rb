module PagesHelper
  PI_POSES = %w[plain happy hooray wave_1 wave_2 wave_3 speaking surprised tease awe thinking erm dance_1 dance_2 dance_3].freeze

  # Every "Start animating" / "sign in" link goes through onboarding (the pledge).
  def start_path
    onboarding_path
  end

  # The prizes the landing shows, from onboarding's list. Each makes a note when pressed; the plushie squeaks.
  LANDING_PRIZE_IDS = %w[postcard stickers fourier-socks pi-plushie hoodie calculator raspberry-pi drawing-tablet ipad].freeze

  def landing_prizes
    OnboardingHelper::PRIZES.index_by { |prize| prize[:id] }.values_at(*LANDING_PRIZE_IDS).compact.map do |prize|
      prize.merge(photo: prize[:image].end_with?(".jpg"), color: prize[:hours] <= 4 ? "green" : prize[:hours] <= 20 ? "yellow" : "red")
    end
  end

  def pi_pose_urls
    PI_POSES.to_h { |pose| [ pose, image_path("pi_creature/#{pose}.svg") ] }.to_json
  end
end
