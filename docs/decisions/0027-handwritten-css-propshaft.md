# ADR-0027: Serve plain hand-written CSS through Propshaft — no Tailwind, no CSS build

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

Rails 8 defaults to Propshaft (digest-stamping, no transforms). The app needed a styling
approach for a bespoke, design-heavy UI with a strong custom visual identity (Computer
Modern / Phantom Sans fonts, a fixed dark palette), ported from detailed design comps.

## Decision

Use **Propshaft with plain `.css` files** in `app/assets/stylesheets`, one per surface
(application, app, story, docs, onboarding, landing, …). **No Tailwind, no Sass/PostCSS, no
`cssbundling-rails`.** Design tokens are hand-authored CSS custom properties on `:root`;
fonts are self-hosted `@font-face` served by Propshaft (except the ones a video's Style can use:
[ADR-0076](0076-style-fonts-from-google.md)). Every page in the application layout links every
stylesheet (`stylesheet_link_tag :app`; the dev-only `/kb` layout links only `kb.css`), and styles are namespaced by a root class (e.g. everything under `.app`) rather than relying
on a build to scope them.

## Alternatives considered

- **Tailwind via `tailwindcss-rails`** — rejected: re-introduces a CSS build and clashes with
  the buildless/no-Node stance ([ADR-0024](0024-buildless-importmap.md)).
- **Sprockets + Sass**, or **`cssbundling-rails`** — rejected (Rails 8 moved to Propshaft; no
  bundler).

## Consequences

Styling is fully manual — no utility classes, no dead-CSS elimination; consistency relies on
the shared custom-property tokens and the `.app` scoping convention, enforced by discipline
rather than tooling. A sheet that forgets its root class changes every page, in alphabetical order of file name
(`kb.css` did this to the shared font tokens). Each page's stylesheet is a hand-maintained monolith. Keeps the page
CDN-free and compatible with the strict editor COEP policy, with one exception since: the fonts a video's Style can use
come from Google Fonts (`editor/style_fonts.js`), as [ADR-0076](0076-style-fonts-from-google.md) records.

## Evidence

- `Gemfile` (propshaft; no tailwind/cssbundling/dartsass)
- `app/assets/stylesheets/` (9 hand-written `.css` files, no `.scss`); `application.css` (`@font-face` + `:root` tokens); `app.css` (header: `.app` scoping; `:root`: shared `--ed-*` chrome/timing tokens and `--tok-*` syntax tokens reused by `docs.css` and `code_editor.js`)
