# Owned rows must have an owner: a user, or a visitor until they sign in (ADR-0012, enforced in Ruby by
# Owned#has_owner). pledges and onboarding_visits already guarantee this at the database with `visitor_id null: false`;
# activities and scenes left both columns nullable, so the invariant lived only in Ruby there. Add the matching CHECK
# so a row with neither owner can't exist even if some path bypasses the model validation (update_all, raw SQL).
class AddOwnerPresentChecks < ActiveRecord::Migration[8.1]
  def change
    add_check_constraint :activities, "user_id IS NOT NULL OR visitor_id IS NOT NULL", name: "activities_owner_present"
    add_check_constraint :scenes, "user_id IS NOT NULL OR visitor_id IS NOT NULL", name: "scenes_owner_present"
  end
end
