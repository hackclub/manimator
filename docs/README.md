# manimator docs

Project documentation for the *why* behind the code. Three pieces, meant to be
read together:

- **[decisions/](decisions/README.md)** — the Architecture Decision Record log:
  one file per consequential architectural or design choice, with context,
  alternatives, consequences, and evidence. Start at
  [decisions/0001](decisions/0001-record-architecture-decisions.md).

- **[design-principles.md](design-principles.md)** — the principles and
  contributor guidelines read *across* the decisions. The fastest way to
  understand how this codebase thinks, and the rules to follow when adding to it.

- **[refactoring-notes.md](refactoring-notes.md)** — verified duplication and
  architecture findings, ranked, including two latent production bugs. The to-do
  list the principles imply.

New to the project? Read `design-principles.md` first, then dip into the ADRs it
links for anything you're about to touch.

Adding a consequential decision? Copy [decisions/template.md](decisions/template.md),
write the ADR, and link it from [decisions/README.md](decisions/README.md) — in the
same PR as the change.
