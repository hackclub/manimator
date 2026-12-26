# ADR-0074: Leave a scene's style outside the save guard until the editor is its only writer

- **Status:** accepted (qualifies [ADR-0005](0005-scene-saves-json-optimistic-concurrency.md))
- **Date:** 2026-12-22
- **Deciders:** manimator maintainers

## Context

Three controllers write a scene: `editor_controller` saves its code, with the `edited_at` it started from;
`style_controller` saves its `style_id` in a request of its own, with none; and `goal_controller` saves the postcard's
picture (`frame`), also with none, which is harmless since it's only ever a picture of the code. The guard in
[ADR-0005](0005-scene-saves-json-optimistic-concurrency.md) looks only at the code. So with two tabs open the last style
picked wins, without a word.

Commit `3c2363b` widened the guard to styles by having a style change move `edited_at` too. Review found that worse than
what it fixed: the editor's own save, already on its way with the older `edited_at`, was then refused because of the
style the same person had just picked in the same tab, and "Load that version" threw away what they had typed.

## Decision

A `style_id` change **doesn't move `edited_at`** and isn't checked: last writer wins. If this is ever to be guarded, the
way is to make the editor the **only writer** of a scene's code and style, sending `style_id` through its own save with the `edited_at`
it already keeps. It isn't to have a second writer move the version under the first.

## Alternatives considered

- **Move `edited_at` on a style change** — tried in `3c2363b`, taken back in `d372b6f`, for the reason above.
- **A separate version for the style** — a second conflict to explain to a teenager, over one click that's easy to redo.

## Consequences

Two tabs can disagree about a scene's style until one reloads. What can be lost is one click, never code. Updates take a
row lock, so two saves can't both pass the check on the code, but that doesn't change who wins on style.

Because the Style tab writes on its own, it has to know which scene is open. It follows `editor:switched`; before it did,
a style picked after opening another scene was saved on the one the page had loaded with.

## Evidence

- `app/controllers/scenes_controller.rb` (`save_edit`: only `code_changed?` is checked, and only it moves `edited_at`)
- `app/javascript/controllers/style_controller.js` (`persistSceneStyle`, `sceneSwitched`)
- Commits `3c2363b`, `d372b6f`
