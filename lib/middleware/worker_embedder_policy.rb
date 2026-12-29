module Middleware
  # Puts Cross-Origin-Embedder-Policy on the Python worker's script. The editor's page is cross-origin isolated, and
  # Safari won't run a worker's script there unless the script's own response has the header (Chrome and Firefox take it
  # from the blob: that imports it), so without this Python never starts there: no timeline, no video (ADR-0078).
  # Goes in front of whatever serves the assets: Propshaft in development, public/ in production.
  class WorkerEmbedderPolicy
    PATH = %r{\A/assets/workers/[^/]+\.js\z}

    def initialize(app) = @app = app

    def call(env)
      @app.call(env).tap do |_status, headers, _body|
        headers["cross-origin-embedder-policy"] = "require-corp" if env["PATH_INFO"].match?(PATH)
      end
    end
  end
end
