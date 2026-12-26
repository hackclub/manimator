<!-- sources: app/controllers/demos_controller.rb, app/views/demos/index.html.erb, app/views/demos/show.html.erb, app/helpers/docs_helper.rb, app/javascript/controllers/docs_live_controller.js, app/assets/stylesheets/app.css, config/demo_questions.yml -->
# Demos catalog and question pages

- **Route / Surface:** `/demos` and `/demos/:slug`
- **Kind:** page

## Purpose

Public, sign-in-free catalog and interactive preview pages for the authored math-question scenes π deals during onboarding. Each `/demos/:slug` page frames the open problem scene as a hero live canvas followed by its accompanying Manim tool scenes, using the same dark docs layout (`.docs--page`) so visitors can play with the exact math primitives before entering `/editor`.

## Expected User Interactions

- **`/demos` index:** groups `config/demo_questions.yml` questions by math area with counts. Built questions link to `/demos/:slug` (`demo__card`); unbuilt entries render as non-clickable planned cards (`demo__card--plan`). Any extra demo YAML files appear below the grouped list with their tool count.
- **`/demos/:slug` detail:** renders the question title, **The problem** section with a hero live scene (`docs_live_controller`) whose yellow number knob is draggable to re-bake in the browser via Pyodide, and **Your tools** showing side-by-side live recipe scenes with descriptions.
- **Navigation:** top header links `Manimator` back to `/` and `/ demos` back to `/demos`.
- **States & errors:** unknown slugs return a Rails routing `404` (`ActionController::RoutingError`). Each live scene runs inside the browser worker without requiring an account.
- **Scope boundaries:** `/demos` is read-only exploration; it does not save user scenes, track heartbeats, or replace the editor's `docs` recipe drawer or `/start` question picker.

## Decision Log

- **2026-12-26:** Keep question prompts and demo scenes authored in repository YAML files (`config/demo_questions.yml`, `config/demos/*.yml`) rather than database-backed idea cards ([ADR-0009](/kb/decisions/0009-authored-content-in-files), [ADR-0077](/kb/decisions/0077-questions-from-files-not-idea-cards)).
- **2026-12-26:** Reuse the browser Pyodide worker (`docs_live_controller`) on `/demos/:slug` so visitors manipulate real Manim output with zero server rendering ([ADR-0029](/kb/decisions/0029-pyodide-in-browser-python)).
- **2026-12-26:** Added a dedicated `docs/ui/demos/README.md` page spec to satisfy the `spec` Standard Base Spec.
