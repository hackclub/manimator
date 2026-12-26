require "net/http"

# PostHog through our own domain (/ingest), so ad blockers, which block posthog.com and plenty of teenagers run, don't
# make people vanish from the onboarding funnel. /ingest/static/* is PostHog's script (from its assets host); the rest
# is events, flags and recordings (from its API host). See https://posthog.com/docs/advanced/proxy.
#
# Each request holds a Puma thread while PostHog answers. That's fine at manimator's size; past it, this belongs in a
# proxy in front of Rails.
class IngestController < ActionController::API
  FORWARDED_HEADERS = %w[Content-Type Content-Encoding User-Agent Origin].freeze
  RETURNED_HEADERS = %w[Content-Type Cache-Control Access-Control-Allow-Origin Access-Control-Allow-Credentials Access-Control-Allow-Headers Access-Control-Allow-Methods].freeze
  SAFE_SEGMENT = /\A[A-Za-z0-9_-][A-Za-z0-9._-]*\z/

  def forward
    clean_path = self.class.safe_path(params[:path])
    base = clean_path && self.class.upstream_base(clean_path)
    return head(:not_found) unless base

    request_target = "#{base.path.chomp("/")}/#{clean_path}"
    if request.query_string.present?
      safe_query = URI.encode_www_form(URI.decode_www_form(request.query_string))
      request_target = "#{request_target}?#{safe_query}"
    end

    response = Http.run(base, upstream_request(request_target), open_timeout: 5, read_timeout: 15)
    RETURNED_HEADERS.each { |name| headers[name] = response[name] if response[name] }
    render body: response.body, status: response.code.to_i
  rescue ArgumentError
    head :not_found
  rescue Net::OpenTimeout, Net::ReadTimeout, Net::WriteTimeout, EOFError, Net::ProtocolError, Net::HTTPBadResponse, SocketError, SystemCallError, OpenSSL::SSL::SSLError
    head :bad_gateway
  end

  # Validates a visitor-supplied path under /ingest into clean, encoded relative segments (or nil for anything
  # containing traversal, leading slashes, backslashes, control chars, or URL-like characters).
  def self.safe_path(path)
    raw = path.to_s
    return if raw.empty? || raw.start_with?("/") || raw.include?("\\") || raw.include?("\0") || raw.match?(/\r|\n/)

    trailing = raw.end_with?("/")
    body = trailing ? raw.delete_suffix("/") : raw
    segments = body.split("/", -1)
    return if segments.empty? || segments.any? { |seg| !SAFE_SEGMENT.match?(seg) }

    clean = segments.map { |seg| URI.encode_uri_component(seg) }.join("/")
    trailing ? "#{clean}/" : clean
  end

  # Untainted PostHog base URI (assets host for static/*, API host otherwise), or nil without PostHog configured.
  def self.upstream_base(clean_path)
    host = Rails.configuration.x.posthog_host.presence or return
    host = host.sub(".i.posthog.com", "-assets.i.posthog.com") if clean_path.start_with?("static/")
    URI.parse(host)
  rescue URI::Error
    nil
  end

  # Where a path under /ingest goes at PostHog, or nil for an invalid path or without PostHog configured.
  def self.upstream(path, query = nil)
    clean_path = safe_path(path) or return
    base = upstream_base(clean_path) or return
    base.dup.tap do |uri|
      uri.path = "#{uri.path.chomp("/")}/#{clean_path}"
      uri.query = query.presence && URI.encode_www_form(URI.decode_www_form(query))
    end
  rescue ArgumentError, URI::Error
    nil
  end

  private
    def upstream_request(target)
      klass = { "GET" => Net::HTTP::Get, "HEAD" => Net::HTTP::Head, "POST" => Net::HTTP::Post, "OPTIONS" => Net::HTTP::Options }.fetch(request.method)
      klass.new(target).tap do |upstream|
        FORWARDED_HEADERS.each { |name| upstream[name] = request.headers[name] if request.headers[name] }
        # So PostHog places people by where they are, not where this server is.
        upstream["X-Forwarded-For"] = request.remote_ip
        upstream["Accept-Encoding"] = "identity"
        upstream.body = request.raw_post if upstream.request_body_permitted?
      end
    end
end
