require "net/http"

# π's bot, for messages we keep track of (like Nudge): a DM's Slack message (channel and ts), nil if this person can't
# be DMed, or Failed raised if it didn't go for any other reason. Posting to someone's Slack ID DMs them, without the
# bot needing im:write. With no token (config/initializers/slack.rb) nothing is sent. (hackclub/wrong-tool's SlackBot,
# over Net::HTTP rather than a Slack gem.)
module SlackBot
  Message = Data.define(:channel, :ts)

  # It didn't go, and not because of who it's to: Slack's having trouble or can't be reached, or our token or message is wrong. Raised
  # rather than swallowed, so it's reported, a job can try again, and nobody's messages are stopped for it.
  class Failed < StandardError; end
  # Slack wants us to slow down.
  class RateLimited < Failed; end

  # The errors that are about the person: there's no DMing them, now or later. (channel_not_found is also what Slack
  # answers when the bot isn't allowed to open a DM with them.)
  # https://docs.slack.dev/reference/methods/chat.postMessage, and conversations.open for the user_ ones.
  UNREACHABLE = %w[channel_not_found user_not_found user_disabled user_not_visible].freeze

  POST_MESSAGE = URI("https://slack.com/api/chat.postMessage")

  def self.dm(slack_id, text:, blocks:)
    unless Rails.configuration.x.slack_configured
      Rails.logger.info("Slack (not configured) to #{slack_id}: #{text}")
      return
    end

    response = post(channel: slack_id, text:, blocks:, unfurl_links: false)
    # Slack fetches a picture before it takes the message, and one it can't reach sinks the lot. The words matter
    # more than the picture, so they go without it.
    if response["error"] == "invalid_blocks" && blocks.any? { |block| block[:type] == "image" }
      response = post(channel: slack_id, text:, blocks: blocks.reject { |block| block[:type] == "image" }, unfurl_links: false)
    end
    return Message.new(channel: response["channel"], ts: response["ts"]) if response["ok"]

    error = response["error"].to_s
    raise RateLimited, error if %w[ratelimited rate_limited].include?(error)
    raise Failed, error unless UNREACHABLE.include?(error)
    Rails.logger.warn("Slack DM to #{slack_id} failed: #{error}")
    nil
  end

  # What Slack reads as plain words: its three special characters, so nothing someone typed (their idea) can turn
  # into a mention or a link.
  def self.escape(text)
    text.to_s.gsub("&", "&amp;").gsub("<", "&lt;").gsub(">", "&gt;")
  end

  # The one call to Slack, and what it answered. Tests replace this.
  def self.post(payload)
    request = Net::HTTP::Post.new(POST_MESSAGE, "Content-Type" => "application/json; charset=utf-8",
                                                "Authorization" => "Bearer #{Rails.configuration.x.slack_bot_token}")
    request.body = payload.to_json
    response = Http.run(POST_MESSAGE, request, open_timeout: 5, read_timeout: 10)
    return { "ok" => false, "error" => "ratelimited" } if response.code == "429"

    JSON.parse(response.body.to_s)
  rescue JSON::ParserError
    { "ok" => false, "error" => "http_#{response.code}" }
  rescue Timeout::Error, EOFError, Net::ProtocolError, Net::HTTPBadResponse, SocketError, SystemCallError, OpenSSL::SSL::SSLError => error
    raise Failed, error.class.name
  end
end
