# ADR-0050: Mark scene sections with a plain comment convention that drives folding

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

A newcomer should first see a scene as a few named parts, not a wall of Python, and the same
structure should power timeline/section grouping and the onboarding story's code pane.

## Decision

Section headings are **ordinary comments** matching `/^\s*# ── (.+?)\s*$/` (`editor/parts.js` `PART`
regex). `partsOf()` turns a list of lines into `{name, heading, start, end, lines}` spans.
Because they're plain comments they read fine anywhere, but the story's code pane and the editor
**fold** on them; anyone can write their own.

## Alternatives considered

- **A separate structure file** or **a custom non-comment directive** — rejected: would not read
  as valid Python and would be lost on copy/paste.

## Consequences

Zero new syntax or metadata — structure lives in the code itself and survives copy/paste — at the
cost of relying on an exact comment format (the `──` box-drawing marker). Shared by onboarding and the
editor's folding.

## Evidence

- `app/javascript/editor/parts.js` (`PART` regex, `partsOf`; "They're plain comments, so they read fine anywhere, but the story's code pane and the editor fold on them")
