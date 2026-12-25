require "test_helper"

class IngestTest < ActionDispatch::IntegrationTest
  test "events go to PostHog's API host and its script to its assets host" do
    with_posthog_host("https://us.i.posthog.com") do
      assert_equal "https://us.i.posthog.com/e/?ip=1", IngestController.upstream("e/", "ip=1").to_s
      assert_equal "https://us-assets.i.posthog.com/static/array.js", IngestController.upstream("static/array.js").to_s
    end
  end

  test "a path that reads as a URL still goes to PostHog, never to the host it names" do
    with_posthog_host("https://us.i.posthog.com") do
      [ "//evil.example/x", "http://evil.example/x", "http://169.254.169.254/latest", "/\\evil.example", "@evil.example/", "static///evil.example/x", "static/../../x" ].each do |path|
        upstream = IngestController.upstream(path)
        next assert_equal("/\\evil.example", path) unless upstream # (not a path at all: nowhere to go)
        assert_includes %w[us.i.posthog.com us-assets.i.posthog.com], URI.parse(upstream.to_s).host, path
        assert_equal "https", upstream.scheme
      end
    end
  end

  test "an encoded URL in the path reaches the router decoded, and is forwarded to PostHog only" do
    asked = []
    run = Http.method(:run)
    Http.define_singleton_method(:run) { |uri, *, **| asked << uri; raise SocketError }
    with_posthog_host("https://us.i.posthog.com") do
      [ "/ingest/%2F%2Fevil.example%2Fx.html", "/ingest/http:%2F%2F169.254.169.254%2Flatest", "/ingest/e/" ].each do |path|
        get path
        assert_response :bad_gateway
      end
    end
    assert_equal [ "us.i.posthog.com" ], asked.map(&:host).uniq
    assert_equal 3, asked.size
  ensure
    Http.define_singleton_method(:run, run)
  end

  test "without PostHog configured there's nothing to forward to" do
    with_posthog_host(nil) do
      post "/ingest/e/", params: "{}", headers: { "Content-Type" => "application/json" }
      assert_response :not_found
    end
  end

  test "HEAD requests and EOF/protocol errors return cleanly instead of 500" do
    run = Http.method(:run)
    with_posthog_host("https://us.i.posthog.com") do
      fake_response = Data.define(:code, :body, :headers) do
        def [](key) = headers[key]
      end
      Http.define_singleton_method(:run) { |*, **| fake_response.new("200", "", {}) }
      head "/ingest/static/array.js"
      assert_response :ok

      [ Net::WriteTimeout, EOFError, Net::HTTPBadResponse ].each do |err|
        Http.define_singleton_method(:run) { |*, **| raise err }
        get "/ingest/e/"
        assert_response :bad_gateway
      end
    end
  ensure
    Http.define_singleton_method(:run, run)
  end

  private
    def with_posthog_host(host)
      was = Rails.configuration.x.posthog_host
      Rails.configuration.x.posthog_host = host
      yield
    ensure
      Rails.configuration.x.posthog_host = was
    end
end
