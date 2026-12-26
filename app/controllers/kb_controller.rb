# The in-repo knowledge base (docs/: ADRs, engineering and UI/UX principles, interface guides, refactoring notes), served human-readably at /kb and
# commentable. Development only (routed only in development). Comments are appended to a JSONL inbox that Claude reads
# directly — that's the whole point: leave a note on a decision in the browser, and it's waiting on disk for the next
# session to act on. No route to it exists in production.
require "open3"

class KbController < ApplicationController
  before_action { head :not_found unless Rails.env.development? }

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

  # Images referenced by the docs (screenshots in docs/**/images/…), served inline. Dev-only, path-traversal-safe,
  # images only — the docs link to these via /kb/asset/<relative path under docs/>.
  IMAGE_TYPES = { ".png" => "image/png", ".jpg" => "image/jpeg", ".jpeg" => "image/jpeg",
                  ".gif" => "image/gif", ".svg" => "image/svg+xml", ".webp" => "image/webp" }.freeze
  def asset
    # Looked up among the images there are, so what's asked for never makes a path
    image = Dir.glob("**/*", base: ROOT).find { |path| path == params[:path] }
    type  = image && IMAGE_TYPES[File.extname(image).downcase]
    return head(:not_found) unless type
    send_file ROOT.join(image), type: type, disposition: "inline"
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
    top = %w[README.md engineering-principles.md ui-ux-principles.md refactoring-notes.md].select { |f| ROOT.join(f).file? }
    decisions = Dir.glob(ROOT.join("decisions", "*.md")).map { |p| "decisions/#{File.basename(p)}" }
                   .reject { |p| p.end_with?("template.md") }.sort
    ui = ROOT.join("ui").directory? ? build_tree(ROOT.join("ui"), "ui") : nil
    guides_index = ui && ROOT.join("ui/README.md").file? ? "ui/README.md" : nil
    { top: top, guides: ui&.fetch(:children, []) || [], guides_index: guides_index,
      decisions: decisions, open_counts: open_counts }
  end

  # Recursively turn a docs/ subdirectory into a nav tree. Each node is either a folder (with its README.md as the
  # folder's own page, and nested children) or a leaf .md file. Non-markdown files (images) are ignored here; they're
  # served by #asset. Folders sort before files, both alphabetically — so numeric prefixes (01-, 02-) order beats.
  def build_tree(dir, rel)
    dirs  = dir.children.select(&:directory?).sort_by { |p| p.basename.to_s }
    files = dir.children.select { |p| p.file? && p.extname == ".md" && p.basename.to_s != "README.md" }
               .sort_by { |p| p.basename.to_s }
    children = dirs.filter_map { |d| build_tree(d, "#{rel}/#{d.basename}") }
    children += files.map { |f| { kind: :file, name: f.basename(".md").to_s, path: "#{rel}/#{f.basename('.md')}" } }
    readme = dir.join("README.md").file? ? "#{rel}/README" : nil
    return nil if children.empty? && readme.nil?
    { kind: :dir, name: dir.basename.to_s, path: rel, index: readme, children: children }
  end

  # Crumbs for the current doc: [["ui", "/kb/ui"], ["editor", "/kb/ui/editor"], …], each pointing at that level's
  # README where one exists (otherwise the raw path, which 404s gracefully). Nil for top-level docs.
  def breadcrumbs(path)
    return [] unless path&.include?("/")
    parts = path.delete_suffix(".md").split("/")
    parts[0...-1].each_index.map do |i|
      seg  = parts[0..i]
      href = ROOT.join(*seg, "README.md").file? ? "/kb/#{seg.join('/')}/README" : "/kb/#{seg.join('/')}"
      [ seg.last, href ]
    end
  end
  helper_method :breadcrumbs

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
    raw  = ROOT.join(path).read
    html = Kramdown::Document.new(raw, input: "GFM", hard_wrap: false, auto_ids: true).to_html
    rewrite_refs(html, File.dirname(path)) + sources_footer(raw)
  rescue => e
    "<p class='kb-error'>Couldn't render #{ERB::Util.html_escape(path)}: #{ERB::Util.html_escape(e.message)}</p>"
  end

  # A guide can declare the code it documents with a `<!-- sources: a.rb, b.js -->` comment. We render a freshness
  # footer under the page: each source file with its last commit (short SHA) and date, read live from git — so a guide
  # lagging behind its code shows it. Self-updating: nothing to hand-maintain. See docs/ui/MAINTAINING.md.
  def sources_footer(raw)
    m = raw.match(/<!--\s*sources:\s*(.+?)\s*-->/m)
    return "" unless m
    files = m[1].split(",").map(&:strip).reject(&:empty?)
    rows = files.map do |f|
      # Repo-relative path only — no traversal, no shell metacharacters reach git.
      safe = f.start_with?("/") || f.include?("..") || f.match?(/[^\w.\-\/]/) ? nil : f
      stamp =
        if safe && Rails.root.join(safe).exist?
          out, ok = git_last_commit(safe)
          ok && out.present? ? out : "uncommitted"
        else
          "missing"
        end
      cls = %w[uncommitted missing].include?(stamp) ? " kb-src__stamp--warn" : ""
      "<li><code class=\"kb-src__file\">#{ERB::Util.html_escape(f)}</code>" \
        "<span class=\"kb-src__stamp#{cls}\">#{ERB::Util.html_escape(stamp)}</span></li>"
    end
    "<footer class=\"kb-src\"><div class=\"kb-src__head\">Sources — last changed</div>" \
      "<ul class=\"kb-src__list\">#{rows.join}</ul></footer>"
  end

  # `git log -1` for one repo-relative path → "abc1234 · 2026-12-21", or [nil,false] on failure. Array args, no shell.
  def git_last_commit(relpath)
    out, status = Open3.capture2("git", "-C", Rails.root.to_s, "log", "-1", "--format=%h · %cd",
                                 "--date=format:%Y-%m-%d", "--", relpath)
    [ out.strip, status.success? ]
  rescue
    [ nil, false ]
  end

  # Rewrite relative references so the knowledge base browses as one site:
  #   • .md links (ADRs cross-link each other; guides link up/down the tree) → absolute /kb/… routes
  #   • <img> src (screenshots co-located in images/ folders)               → /kb/asset/… routes
  # "dir" is the folder of the document being rendered, so relative paths resolve from the right place at any depth.
  def rewrite_refs(html, dir)
    doc = Nokogiri::HTML::DocumentFragment.parse(html)
    doc.css("a[href]").each do |a|
      href = a["href"]
      next if href.start_with?("#", "http://", "https://", "mailto:", "/")
      file, frag = href.split("#", 2)
      next unless file&.end_with?(".md")
      rel = File.expand_path(file, File.join("/", dir)).delete_prefix("/").delete_suffix(".md")
      a["href"] = frag ? "/kb/#{rel}##{frag}" : "/kb/#{rel}"
    end
    doc.css("img[src]").each do |img|
      src = img["src"]
      next if src.start_with?("http://", "https://", "data:", "/")
      rel = File.expand_path(src, File.join("/", dir)).delete_prefix("/")
      alt = img["alt"].to_s.strip
      parent = img.parent
      # The image stands alone in its own paragraph → promote it to a captioned <figure>.
      standalone = parent&.name == "p" && parent.children.reject { |n| n.text? && n.text.strip.empty? } == [ img ]

      if ROOT.join(rel).file?
        img["src"] = "/kb/asset/#{rel}"
        img["loading"] ||= "lazy"
        if standalone && alt.present?
          fig = "<figure class=\"kb-figure\">#{img.to_html}<figcaption>#{ERB::Util.html_escape(alt)}</figcaption></figure>"
          parent.replace(fig)
        end
      else
        # Screenshot not captured yet: render a labelled placeholder instead of a broken image, so the page
        # stays clean. It auto-resolves to the real screenshot the moment that PNG lands in docs/**/images/.
        caption = alt.presence || File.basename(rel, ".*").tr("-", " ")
        placeholder = <<~HTML.strip
          <figure class="kb-figure kb-figure--pending">
            <div class="kb-shot-pending">
              <span class="kb-shot-pending__tag">Screenshot pending</span>
              <span class="kb-shot-pending__name">#{ERB::Util.html_escape(File.basename(rel))}</span>
            </div>
            <figcaption>#{ERB::Util.html_escape(caption)}</figcaption>
          </figure>
        HTML
        (standalone ? parent : img).replace(placeholder)
      end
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
