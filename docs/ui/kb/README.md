<!-- sources: app/controllers/kb_controller.rb, app/views/kb/show.html.erb, app/views/kb/_node.html.erb, app/views/layouts/kb.html.erb, app/javascript/controllers/kb_comments_controller.js, app/assets/stylesheets/kb.css -->
# Knowledge base viewer (`/kb`)

- **Route / Surface:** `/kb`, `/kb/*path`, `/kb/asset/*path`, `/kb/comments.json`, `/kb/comments` (development only; dual-served at `/~spec/`)
- **Kind:** page

## Purpose

Development-only documentation viewer and file-backed review inbox rendering `docs/` directly inside Rails. Its calm three-column layout separates tree navigation, long-form reading with live source-freshness stamps, and anchored review comments so contributors can verify intent and leave actionable notes for agents without leaving the browser.

## Expected User Interactions

- **Left nav tree (`.kb__nav`):** lists top-level docs (`README`, `engineering-principles`, `ui-ux-principles`, `refactoring-notes`), the recursive `Interface guides` tree, and a collapsible `Decisions` `<details>` list (auto-open under `decisions/`). Open comment counts show as badges (`.kb__badge`).
- **Center reading pane (`.kb__main`):** shows breadcrumbs for nested guides, GFM markdown rendered with kramdown (auto-linking relative `.md` links to `/kb/*` and local images to `/kb/asset/*`), captioned `<figure>` screenshots or labelled *"Screenshot pending"* placeholders, and a live `Sources — last changed` footer computed via `git log -1` (`uncommitted` / `missing` flagged in warning style).
- **Inline comments (`.kb__comments`, `kb_comments_controller`):** selecting text inside the article (desktop `mouseup`/`keyup` or touch `selectionchange` debounced `220ms`) pops a floating `💬 Comment` button positioned within the viewport. Clicking opens the composer (`⌘/Ctrl+Enter` submits, `Escape` cancels), POSTs with CSRF token to `/kb/comments` (appending to `tmp/kb_comments.jsonl`), and reloads the rail. Clicking a comment card scrolls to and flashes its `<mark class="kb-hl">` highlight.
- **Security & environment states:** routes are mounted only in `Rails.env.development?` and guarded by `before_action { head :not_found unless Rails.env.development? }`; `safe_path` blocks traversal outside `docs/` and `#asset` serves only matching image extensions inside `docs/`.
- **Scope boundaries:** `/kb` never ships in production, never edits markdown files directly, and dual-serves alongside `spec` at `/~spec/` via `SpecDevMiddleware` in development.

## Decision Log

- **2026-12-26:** Keep `/kb` dev-only with comments stored as append-only JSONL in `tmp/kb_comments.jsonl` so agents read and resolve notes directly from disk with zero DB tables ([ADR-0069](/kb/decisions/0069-kb-viewer-file-inbox)).
- **2026-12-26:** Dual-serve the same `docs/` tree and comment inbox via `SpecDevMiddleware` at `/~spec/` alongside `/kb` instead of replacing `/kb` immediately ([ADR-0092](/kb/decisions/0092-adopt-spec-dev-dual-serving)).
- **2026-12-26:** Use `selectionchange` alongside `mouseup`/`keyup` so touch devices can leave KB review comments cleanly.
