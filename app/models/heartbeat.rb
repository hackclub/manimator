# One beat from the editor, kept as it came: who, when, which video was open, and the seconds it added (Activity.beat!
# counts them, never the browser). A video's time is the sum of its beats. Shaped like a WakaTime heartbeat (a time
# and a project) so they can be sent on to Hackatime later.
class Heartbeat < ApplicationRecord
  belongs_to :user
  belongs_to :scene, optional: true

  validates :time, presence: true
  validates :seconds, numericality: { greater_than_or_equal_to: 0 }
end
