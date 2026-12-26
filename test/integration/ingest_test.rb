require "test_helper"

class IngestTest < ActionDispatch::IntegrationTest
  test "events go to PostHog's API host and its script to its assets host" do
    with_posthog_host("https://us.i.posthog.com") do
      assert_equal "https://us.i.posthog.com/e/?ip=1", IngestController.upstream("e/", "ip=1").to_s
      assert_equal "https://us-assets.i.posthog.com/static/array.js", IngestController.upstream("static/array.js").to_s
      assert_equal "https://us.i.posthog.com/i/v0/e/", IngestController.upstream("i/v0/e/").to_s
      assert_equal "https://us.i.posthog.com/array/phc_abc123/config.js", IngestController.upstream("array/phc_abc123/config.js").to_s
      assert_equal "https://us.i.posthog.com/decide/?v=3&ip=1", IngestController.upstream("decide/", "v=3&ip=1").to_s
    end
  end

  test "a path that reads as a URL or traverses directories is rejected" do
    with_posthog_host("https://us.i.posthog.com") do
      [ "//evil.example/x", "http://evil.example/x", "http://169.254.169.254/latest", "/\\evil.example", "@evil.example/", "static///evil.example/x", "static/../../x", "a\nb", "a\0b", ".hidden" ].each do |path|
        assert_nil IngestController.upstream(path), path
      end
    end
  end

  test "an encoded URL in the path returns 404 without forwarding, while valid paths forward only to PostHog" do
    asked = []
    run = Http.method(:run)
    Http.define_singleton_method(:run) { |uri, req, **| asked << [ uri, req.path ]; raise SocketError }
    with_posthog_host("https://us.i.posthog.com") do
      [ "/ingest/%2F%2Fevil.example%2Fx.html", "/ingest/http:%2F%2F169.254.169.254%2Flatest" ].each do |path|
        get path
        assert_response :not_found
      end
      get "/ingest/decide/?v=3&ip=1"
      assert_response :bad_gateway
      get "/ingest/e/"
      assert_response :bad_gateway
    end
    assert_equal [ [ "us.i.posthog.com", "/decide?v=3&ip=1" ], [ "us.i.posthog.com", "/e" ] ], asked.map { |u, p| [ u.host, p ] }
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
