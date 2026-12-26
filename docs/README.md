# manimator docs

Project documentation for the *why* behind the code. Four pieces, meant to be
read together:

- **[decisions/](decisions/README.md)** — the Architecture Decision Record log:
  one file per consequential architectural or design choice, with context,
  alternatives, consequences, and evidence. Start at
  [decisions/0001](decisions/0001-record-architecture-decisions.md).

- **[engineering-principles.md](engineering-principles.md)** — the principles and
  contributor guidelines read *across* the decisions: how the system is built. The
  fastest way to understand how this codebase thinks, and the rules to follow when
  adding to it.

- **[ui-ux-principles.md](ui-ux-principles.md)** — the companion: how the interface
  should look, move, and feel (look and feel like Manim, transition everything, bias
  for physicality, be subtly delightful and juicy).

- **[refactoring-notes.md](refactoring-notes.md)** — verified duplication and
  architecture findings, ranked. The to-do list the principles imply.

- **[ui/](ui/README.md)** — visual & interactive guide to every user-facing
  surface and shared UI component, with `<!-- sources: -->` pointers and screenshots.

New to the project? Read `engineering-principles.md` first (and
`ui-ux-principles.md` if you're touching the interface), then dip into the ADRs they
link for anything you're about to touch.

Adding a consequential decision? Copy [decisions/template.md](decisions/template.md),
write the ADR, and link it from [decisions/README.md](decisions/README.md) — in the
same PR as the change.
