# The in-repo knowledge base (docs/: ADRs, design principles, refactoring notes), served human-readably at /kb and
# commentable. Development only (routed only in development). Comments are appended to a JSONL inbox that Claude reads
# directly — that's the whole point: leave a note on a decision in the browser, and it's waiting on disk for the next
# session to act on. Nothing here ships to production.
class KbController < ApplicationController
  ROOT  = Rails.root.join("docs")
  INBOX = Rails.root.join("tmp/kb_comments.jsonl")

  layout "kb"

  # The landing page is the knowledge base's own README.
  def index
    @path = "README.md"
    @tree = doc_tree
    @doc  = render_doc(@path)
    render :show
  end

  def show
    @path = safe_path(params[:path])
    return render_missing unless @path
    @tree = doc_tree
    @doc  = render_doc(@path)
    render :show
  end

  # Every comment, or just one document's (?path=), newest first — for the panel and for Claude to curl.
  def comments_index
    list = comments
    list = list.select { |c| c["path"] == params[:path] } if params[:path].present?
    render json: list.reverse
  end

  # A new comment: which doc, the heading it's under, the text it quotes, and the note itself.
  def create_comment
    body = params[:body].to_s.strip
    return head(:bad_request) if body.empty?
    entry = {
      "id"         => SecureRandom.hex(4),
      "path"       => safe_path(params[:path]) || params[:path].to_s,
      "anchor"     => params[:anchor].to_s.presence,
      "heading"    => params[:heading].to_s.presence,
      "quote"      => params[:quote].to_s[0, 2000].presence,
      "body"       => body[0, 5000],
      "status"     => "open",
      "created_at" => Time.current.iso8601
    }
    INBOX.dirname.mkpath
    File.open(INBOX, "a") { |f| f.puts(entry.to_json) }
    render json: entry, status: :created
  end

  # Mark one resolved (from the panel, or after Claude acts on it).
  def resolve_comment
    found = false
    rewrite_comments { |c| (c["id"] == params[:id] && (found = true; c["status"] = "resolved")); c }
    head(found ? :no_content : :not_found)
  end

  private

  def doc_tree
    top = %w[README.md design-principles.md refactoring-notes.md].select { |f| ROOT.join(f).file? }
    decisions = Dir.glob(ROOT.join("decisions", "*.md")).map { |p| "decisions/#{File.basename(p)}" }
                   .reject { |p| p.end_with?("template.md") }.sort
    { top: top, decisions: decisions, open_counts: open_counts }
  end

  def open_counts
    comments.each_with_object(Hash.new(0)) { |c, h| h[c["path"]] += 1 if c["status"] == "open" }
  end

  # A path from the URL, resolved inside docs/ and nowhere else (no traversal), and only an existing .md file.
  def safe_path(raw)
    raw = raw.to_s
    raw += ".md" unless raw.end_with?(".md")
    full = File.expand_path(raw, ROOT)
    return nil unless full.start_with?("#{ROOT}/") && full.end_with?(".md") && File.file?(full)
    Pathname.new(full).relative_path_from(ROOT).to_s
  end

  # Markdown → HTML (kramdown GFM, auto heading ids), with links to other docs rewritten to /kb/ routes so the
  # knowledge base browses as one site.
  def render_doc(path)
    html = Kramdown::Document.new(ROOT.join(path).read, input: "GFM", hard_wrap: false, auto_ids: true).to_html
    rewrite_links(html, File.dirname(path))
  rescue => e
    "<p class='kb-error'>Couldn't render #{ERB::Util.html_escape(path)}: #{ERB::Util.html_escape(e.message)}</p>"
  end

  # Relative .md links (ADRs cross-link each other and ../design-principles.md) → absolute /kb/… paths.
  def rewrite_links(html, dir)
    doc = Nokogiri::HTML::DocumentFragment.parse(html)
    doc.css("a[href]").each do |a|
      href = a["href"]
      next if href.start_with?("#", "http://", "https://", "mailto:", "/")
      file, frag = href.split("#", 2)
      next unless file&.end_with?(".md")
      rel = File.expand_path(file, File.join("/", dir)).delete_prefix("/").delete_suffix(".md")
      a["href"] = frag ? "/kb/#{rel}##{frag}" : "/kb/#{rel}"
    end
    doc.to_html
  end

  def comments
    return [] unless INBOX.file?
    INBOX.each_line.filter_map { |l| JSON.parse(l) rescue nil }
  end

  def rewrite_comments
    return unless INBOX.file?
    lines = comments.map { |c| yield(c) }.map(&:to_json)
    File.write(INBOX, lines.join("\n") + (lines.empty? ? "" : "\n"))
  end

  def render_missing
    @path = nil
    @tree = doc_tree
    @doc  = "<p class='kb-error'>No such document.</p>"
    render :show, status: :not_found
  end
end
