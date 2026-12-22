require "net/http"

# One place that opens an outbound HTTP connection and runs a request, with SSL decided by the URL's scheme and
# timeouts always set. The three callers — Slack (SlackBot), the PostHog proxy (IngestController) and Hack Club Auth's
# build line (HackClubAuthBuild) — each build their own request, since headers and bodies differ, but the
# Net::HTTP.start(...) { http.request(...) } dance was copied verbatim at all three. A changed default (a timeout, an
# HTTP proxy, SSL verification) would otherwise have to be remembered in three places. Each caller keeps its own
# error handling around this call; run only opens the connection and returns Net::HTTP's response.
module Http
  # Run request (a Net::HTTPRequest) against uri (a URI), returning the Net::HTTPResponse. use_ssl follows uri.scheme.
  def self.run(uri, request, open_timeout:, read_timeout:)
    Net::HTTP.start(uri.host, uri.port, use_ssl: uri.scheme == "https", open_timeout:, read_timeout:) do |http|
      http.request(request)
    end
  end
end
