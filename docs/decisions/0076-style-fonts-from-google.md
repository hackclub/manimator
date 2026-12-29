# ADR-0076: Styles load their fonts from Google Fonts

- **Status:** accepted (an exception to [ADR-0027](0027-handwritten-css-propshaft.md)'s self-hosted fonts)
- **Date:** 2026-12-23
- **Deciders:** manimator maintainers

## Context

The site's own fonts are self-hosted ([ADR-0027](0027-handwritten-css-propshaft.md)). The Style tab offers eight more
for people's videos, and took them from Google Fonts without anyone writing down why.

## Decision

The fonts a **Style** can use come from **Google Fonts**, as one stylesheet for all of them, asked for when the Style tab
opens or a scene with such a style is drawn. Everything else stays self-hosted.

## Alternatives considered

- **Host them here** — the private option, since Google then sees nobody. Not chosen; it can be done later without
  changing a style, because a style keeps only the font's key.

## Consequences

- Google gets the address of anyone who opens the Style tab or a video with one of these fonts. They're teenagers, so
  this is worth looking at again.
- The font can be late or never come. Drawing waits 3 seconds and an export 10, then use the fallback, and a preview is
  drawn again if the font does arrive.

## Evidence

- `app/javascript/editor/style_fonts.js` (`FONTS`, `ensureFontLinks`, `loadStyleFont`); `test/js/style_fonts_test.mjs`
