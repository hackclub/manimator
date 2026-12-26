# ADR-0069: A dev-only /kb viewer for the docs, with a file-inbox for comments

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

The architecture knowledge base is plain markdown under `docs/` — ADRs, `engineering-principles.md`, `ui-ux-principles.md`,
`refactoring-notes.md` ([0001](0001-record-architecture-decisions.md)). It is good to write but hard to
read: cross-links are raw `.md` paths, there is no browsable index, and there is no in-place way to
leave feedback that an AI agent can act on. We looked at adopting a docs/wiki framework and decided
against it — plain-markdown ADRs are the industry default, and a framework would add a server or a
Node build that fights the buildless stack ([0024](0024-buildless-importmap.md)).

## Decision

Serve `docs/` human-readably at a **dev-only** `/kb` route (`KbController`), rendering markdown
server-side with **kramdown** (pure Ruby, no native build; dev group only). A three-column layout —
nav / document / comments. Relative `.md` cross-links are rewritten to `/kb/…` with Nokogiri so
navigation stays inside the viewer. Commenting is **selection-based**: select text, a floating
"💬 Comment" button opens a composer, and the comment is appended as one JSON line to a gitignored
inbox (`tmp/kb_comments.jsonl`) that Claude reads directly — each tagged with the doc path, the
nearest heading anchor, the quoted text, a body, and a status. A Stimulus controller (`kb-comments`)
drives selection → composer → POST and re-highlights quoted spans on load.

## Alternatives considered

- **A dedicated wiki/ADR product** (Backstage, Log4brains, DeepWiki, microsoft/llmwiki) — rejected:
  adds a server and/or a Node build against the buildless ethos; plain markdown is already the standard.
- **Store comments in the database** — rejected: a file inbox is the most direct thing for an agent
  to read and act on — no migration, no model, trivially greppable, and intentionally un-versioned.
- **Client-side markdown rendering via importmap** — rejected: server-side kramdown keeps the page
  readable without JS and makes link/anchor rewriting straightforward.
- **Reuse `/docs`** — not available: `/docs` is the editor's Manim reference
  (`DocsController`, `config/docs.yml`). Hence `/kb`.

## Consequences

Dev-only; `kramdown` + `kramdown-parser-gfm` are dev dependencies. Comments live in a gitignored tmp
file — transient by design (feedback, not content), so they are not versioned or shared. Highlight
re-matching has to normalize whitespace because kramdown preserves markdown source line-wraps as `\n`
inside text nodes while the browser collapses them to spaces. Served over Tailscale during testing,
so it inherits the `*.ts.net` host allowance (`config.hosts` in `config/environments/development.rb`).

The **route** is dev-only, but `kb.css` isn't: the application layout links every stylesheet, in production too, so
everything in it has to stay under `.kb-body` or a `.kb` class.

## Evidence

- `app/controllers/kb_controller.rb` — `index`/`show`/`asset`/`comments_index`/`create_comment`/`resolve_comment`;
  `safe_path`, `render_doc`, `rewrite_refs`
- `app/views/kb/`, `app/views/layouts/kb.html.erb`, `app/assets/stylesheets/kb.css`
- `app/javascript/controllers/kb_comments_controller.js` — selection → composer → POST; `highlightQuote`
- `config/routes.rb` (dev block); `Gemfile` (kramdown, dev group)
