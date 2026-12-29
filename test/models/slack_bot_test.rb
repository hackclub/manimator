require "test_helper"
require "support/nudge_test_helper"

class SlackBotTest < ActiveSupport::TestCase
  include NudgeTestHelper

  IMAGE = { type: "image", image_url: "http://localhost:3000/frames/x", alt_text: "frame" }.freeze
  WORDS = { type: "section", text: { type: "mrkdwn", text: "hi" } }.freeze

  test "a DM that went is its channel and ts" do
    message = SlackBot.dm("U0ADA", text: "hi", blocks: [ WORDS ])

    assert_equal [ "D0ADA", "1.0" ], [ message.channel, message.ts ]
    assert_equal({ channel: "U0ADA", text: "hi", blocks: [ WORDS ], unfurl_links: false }, @posts.sole)
  end

  test "a picture Slack can't fetch is left out rather than losing the message" do
    @slack_answer = ->(payload) { payload[:blocks].include?(IMAGE) ? { "ok" => false, "error" => "invalid_blocks" } : { "ok" => true, "channel" => "D0ADA", "ts" => "1.0" } }

    assert SlackBot.dm("U0ADA", text: "hi", blocks: [ IMAGE, WORDS ])
    assert_equal [ [ IMAGE, WORDS ], [ WORDS ] ], @posts.pluck(:blocks)
  end

  test "one to someone who can't be DMed is nil" do
    SlackBot::UNREACHABLE.each do |error|
      @slack_answer = { "ok" => false, "error" => error }
      assert_nil SlackBot.dm("U0ADA", text: "hi", blocks: [ WORDS ])
    end
  end

  test "one that didn't go for any other reason is raised, since it says nothing about the person" do
    %w[internal_error service_unavailable http_503 token_revoked msg_blocks_too_long].each do |error|
      @slack_answer = { "ok" => false, "error" => error }
      assert_equal error, assert_raises(SlackBot::Failed) { SlackBot.dm("U0ADA", text: "hi", blocks: [ WORDS ]) }.message
    end
  end

  test "Slack being out of reach is raised the same way, so a job can try again" do
    run = Http.method(:run)
    [ Net::OpenTimeout, Net::ReadTimeout, EOFError, Net::HTTPBadResponse, SocketError, Errno::ECONNREFUSED, OpenSSL::SSL::SSLError ].each do |error|
      Http.define_singleton_method(:run) { |*, **| raise error }
      assert_equal error.name, assert_raises(SlackBot::Failed) { @post.call({}) }.message
    end
  ensure
    Http.define_singleton_method(:run, run)
  end

  test "an empty nil response body is reported as an HTTP error rather than TypeError" do
    run = Http.method(:run)
    Http.define_singleton_method(:run) { |*, **| Struct.new(:code, :body).new("502", nil) }
    assert_equal({ "ok" => false, "error" => "http_502" }, @post.call({}))
  ensure
    Http.define_singleton_method(:run, run)
  end

  test "being told to slow down is raised, so a job can try again" do
    @slack_answer = { "ok" => false, "error" => "ratelimited" }
    assert_raises(SlackBot::RateLimited) { SlackBot.dm("U0ADA", text: "hi", blocks: [ WORDS ]) }
  end

  test "without a token nothing is asked of Slack" do
    Rails.configuration.x.slack_configured = false

    assert_nil SlackBot.dm("U0ADA", text: "hi", blocks: [ WORDS ])
    assert_empty @posts
  end
end
