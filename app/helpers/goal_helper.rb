# Today's goal in the editor's bar and what meeting it gets you (editors/_goal.html.erb, goal_controller.js).
module GoalHelper
  # Your latest pledge (as PledgesController#update finds it). Nil if you never pledged.
  def latest_pledge
    current_user.pledges.order(:signed_at).last
  end

  # The local time they said they'd work ("19:00"), for ∞ to offer as their next sit-down.
  def usual_time(pledge)
    Pledge::SLOTS[pledge&.build_time]
  end
end
