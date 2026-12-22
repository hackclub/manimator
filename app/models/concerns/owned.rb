# "Owned by a signed-in user, or by a visitor until they sign in" (ADR-0012), in one place.
# Work made before sign-in is kept under visitor_id and handed over when the person signs in
# (User#adopt!). Every owned model includes this and so registers itself, so adding one can't
# forget the adopt step or re-spell the user_id/visitor_id invariant three slightly different
# ways, which is how it had drifted.
#
# The registry (Owned.models) is what User#adopt! iterates. It is complete once the owned models
# are loaded — always true in production (eager_load) and made true in dev/test by User#adopt!
# before it iterates. Orphaned-data-on-sign-in is the bug this prevents, and it bites in
# production, where the registry is complete.
module Owned
  extend ActiveSupport::Concern

  @models = []
  class << self
    # Every model that includes Owned, in include order.
    attr_reader :models
  end

  included do
    Owned.models << self unless Owned.models.include?(self)
    belongs_to :user, optional: true
    validate :has_owner
  end

  class_methods do
    # The rows that are one person's: by account once they've signed in, by visitor id until then.
    def of(user: nil, visitor_id: nil)
      user ? where(user_id: user.id) : where(user_id: nil, visitor_id: visitor_id.presence || raise(ArgumentError, "whose?"))
    end

    # Hand this model's pre-sign-in rows (a visitor's) to the user signing in. visitor_id is kept,
    # not cleared: pledges and visits require it, and `of` already keys adopted rows by user_id.
    # Overridden where adoption isn't a plain update_all — Activity merges a day already worked.
    def adopt_to!(user, visitor_id)
      where(user_id: nil, visitor_id:).update_all(user_id: user.id)
    end
  end

  private
    def has_owner
      errors.add(:base, "needs an owner") if user_id.blank? && visitor_id.blank?
    end
end
