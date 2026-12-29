# Any error from Slack, an outage of its own included, used to mark someone as impossible to DM, for good. Which error
# it was wasn't kept, so everyone gets another try: someone who really can't be DMed is marked again by the next one
# (SlackBot::UNREACHABLE). People who stopped π's messages themselves (slack_muted_at) stay stopped.
class ClearSlackDmFailures < ActiveRecord::Migration[8.1]
  def up
    execute "UPDATE users SET slack_dm_failed_at = NULL WHERE slack_dm_failed_at IS NOT NULL"
  end

  def down
  end
end
