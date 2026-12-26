<!-- sources: app/views/editors/show.html.erb, app/views/editors/_goal.html.erb, app/javascript/controllers/editor_controller.js, app/javascript/controllers/shell_controller.js, app/javascript/controllers/heartbeat_controller.js, app/javascript/controllers/bottombar_controller.js, app/assets/stylesheets/app.css -->
# Home tab

- **Route / Surface:** `/editor?view=home` (default `/editor` tab)
- **Kind:** tab

## Purpose

The landing tab inside `/editor` so returning makers see their active scene, streak, and total banked hours immediately — without waiting behind the editor's first-bake shroud (`own_view` in `app/views/editors/show.html.erb`). Its layout puts one calm resume card first, followed by a compact grid of other scenes and a side streak panel, keeping visual weight off authoring chrome until you open a scene to edit.

## Expected User Interactions

- **Resume card (`.resume`):** shows an auto-playing canvas thumbnail (`thumb` target) with a scrubbable range input (`homeScrubStart` / `homeScrub` / `homeScrubEnd`), status badge (`in progress`, `in review`, or `approved`), CamelCase-wrapped scene title, metadata line, and `Open the editor →` button that slides the filmstrip to `?view=code`.
- **Example reset:** when the active scene is a resettable example copy, `Reset this Example` (`resume__reset`) appears below `Open the editor →` to restore the original code (touch-aware confirmation on narrow screens).
- **Scene creation & switching:** `New scene` (top right) and the `+ start a new scene` card create a blank scene and slide to `code`. Cards under `other scenes` switch the active scene.
- **Streak & progress panel (`.home__side`):** displays the live `day streak`, total time (`heartbeat_controller`), and 7-day activity row populated from server-side heartbeats.
- **Responsive chrome:** on narrow screens without a top bar, `bottombar_controller` relocates the sound button into `.home__sound`.
- **Scope boundaries:** code editing, timeline scrubbing, styling, proof steps, and MP4 export/ship live in the `code`, `docs`, `proof`, and `style` tabs and dialogs — not on `home`.

## Decision Log

- **2026-12-26:** Render `home` as an `own_view` outside the initial first-bake shroud so makers can switch scenes or start a new scene before Pyodide finishes loading — rejected blocking the entire app behind a loader ([ADR-0042](/kb/decisions/0042-sliding-filmstrip-shell)).
- **2026-12-26:** Drive streak and total-time readouts strictly from server-side heartbeat records rather than browser timers so ship-gate hours stay trustworthy ([ADR-0007](/kb/decisions/0007-server-side-heartbeat-time), [ADR-0052](/kb/decisions/0052-ship-gate-and-seal)).
- **2026-12-26:** Relocate the single sound button into `.home__sound` on narrow viewports instead of duplicating audio controls ([ADR-0044](/kb/decisions/0044-node-relocation-across-layouts)).
- **2026-12-26:** Keep the `home` spec as its own dedicated tab page under `docs/ui/editor/home.md` to satisfy the `spec` Standard Base Spec.
