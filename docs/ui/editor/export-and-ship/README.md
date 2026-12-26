<!-- sources: app/javascript/editor/exporter.js, app/javascript/controllers/editor_controller.js, app/views/editors/show.html.erb, app/views/editors/_proof.html.erb, app/models/scene.rb, app/controllers/ships_controller.rb, config/proofs.yml -->
# Export and ship

Two things happen to a finished video: you can **export** it to an MP4 on your disk, any time, as many times as you like; or you can **ship** it, which exports every scene, uploads the file for review, and seals the scene so it can never change again. Both run the same in-browser encoder. The difference is what happens after the file exists.

The controls live in the top bar and under the preview. The [Proof tab](#the-proof-view) sits beside them as the reference for *what* the video is meant to say. Everything here is in `app/views/editors/show.html.erb` and the `editor` Stimulus controller (`app/javascript/controllers/editor_controller.js`).

## Two buttons, two intents

`Export` is a small, quiet control in the transport row under the preview (`.tl__export`, `openExport`). It is always available and carries no consequences — it just makes a file.

`Ship` is a green button in the top bar (`.app__ship`, `openShip`). It is the one irreversible action in the editor, so it is styled as the loudest thing on screen and gated behind real work. It stays hidden until the scene has been saved to the server (`button.hidden = !id`) and disabled until the scene has earned enough time on it.

```
[ Export ]   small, grey, in the transport row  -> makes a file
[ Ship   ]   green, top bar                      -> seals the scene
```

## The export dialog

![The export dialog: a Size dropdown, a Frame rate dropdown, and a blue Export MP4 button](images/export-dialog.png)

`openExport` opens the `.export` `<dialog>` (`exportDialogTarget`). It offers two choices and nothing else:

- **Size** (`resolutionTarget`) — 720p, 1080p (default), 1440p, or 4K. Each height maps to a hardcoded H.264 level and bitrate in the encoder.
- **Frame rate** (`fpsTarget`) — 15, 30 (default), or 60 fps. Note the dialog's reminder that *"The preview plays at this frame rate too"*: `changeFps` re-runs the current code at the new rate, so what you export is what you were just watching.

Both choices are remembered in `localStorage` (`changeResolution`, `changeFps`) so the next export defaults to your last pick.

Pressing **Export MP4** calls `exportVideo`, which lazy-imports `editor/exporter` and renders **every `Scene` class in the file, one after another, into a single MP4**. The encode is a full re-bake in its own Pyodide worker — preview frames are not reused — and the result is muxed with WebCodecs + `mp4-muxer` into an H.264 blob that downloads immediately. See [ADR-0035](/kb/decisions/0035-webcodecs-mp4-export) for why the encode is client-side and why Safari gets a "try Chrome/Edge/Firefox" capability gate.

The dialog is non-blocking: `closeExport` lets you dismiss it while an export runs — *"one already going goes on"* — and the small `Export` button under the preview doubles as the progress readout (`say` writes the same text to both the dialog's `.ship__progress` line and the button). When it finishes the button briefly reads `Exported 12.3s` before snapping back to `Export`. The exported blob is cached as `this.exported` keyed by code + look (style) + scene id, so an immediately following ship can reuse it instead of re-encoding.

## The ship gate

Shipping requires three hours of real work on the scene. The `Ship` button's label is the gate's status line, driven by `showShip` / `setShip`:

| Scene state | Button reads | Enabled |
|---|---|---|
| under 3 h of heartbeat time | `Ship · 1h 12m to go` | no |
| 3 h reached, still editable | `Ship` | **yes** |
| shipped, awaiting review | `Shipped · in review` | no |
| reviewed and accepted | `Approved ✓` | no |

The `to go` figure is `minShipSeconds - seconds`, where `minShipSeconds` comes from the scene's `min_ship_seconds` (server-side `Scene::MIN_SHIP_SECONDS`, pinned to `Pledge::MIN_HOURS_TO_SHIP` = 3 h). Time accrues from server-side heartbeats ([ADR-0007](/kb/decisions/0007-server-side-heartbeat-time)), so you cannot fake it from the client. The intent: the pledge asks for genuine effort before a video is submitted for a human to review.

## The ship dialog

![The ship dialog: a rule explaining the lock, a one-line 'What's your video about?' field, and an Export and ship button](images/ship-dialog.png)

`openShip` opens the `.ship` `<dialog>` (`shipDialogTarget`). It states the stakes plainly — *"Shipping exports every scene in your file to one MP4 and sends it for review. After that the video is locked: start your next one for more hours."* — and asks for one line about the video (`shipNoteTarget`, required, 500 chars) that the reviewer will read.

`ship()` is deliberately careful:

1. It refuses to run if an export or ship is already in flight, and refuses an empty note (a small negative sound, focus back to the field).
2. It `save()`s the current code first, then reuses the cached `this.exported` blob **only if** its code, style and scene id still match; otherwise it re-encodes. If the save didn't take (offline, or the scene changed in another tab) it stops there and says so: a shipped scene is locked, so its saved code has to be the code in the video.
3. It POSTs the MP4, note, `base` (`edited_at`), and `style_id` as `FormData` to `/scenes/:id/ship` (`ShipsController#create`).
4. On success the scene's status becomes `in_review`, the dialog closes to a celebratory sound (*"the biggest moment there is"*), and a `shipped` event fires.

Server-side, `Scene#ship!` is the real gate. It validates the uploaded file's actual bytes with `Marcel::MimeType.for(video.tempfile) == "video/mp4"` (under 500 MB) and checks `made_from = Scene.version(params[:base], params[:style_id])` so a video encoded from stale code or a stale style is rejected if another tab changed the scene while exporting. After uploading the blob, it re-checks total seconds and `made_from` inside `with_lock`, raising `Scene::NotShippable` (mapped to HTTP 422) on failure and purging the unattached blob (`blob&.purge_later`; a daily `purge_unattached_videos` Solid Queue task in `config/recurring.yml` sweeps any orphans left by a crash after 2 days). On success it attaches the MP4, stamps `shipped_at`, and **freezes `shipped_seconds`** so the figure can never drift. A `stays_as_shipped` validation then makes the record permanently immutable — any later change to code, frame, style, note, or the shipped stamps is rejected. A shipped scene is a sealed record plus a fixed MP4; mistakes are fixed by starting a new scene, not by editing. The full rationale is [ADR-0052](/kb/decisions/0052-ship-gate-and-seal).

The seal reaches back into the editor UI: `showShip` calls `editor.setLocked` (`.app--locked`, `sceneShipped`) for any non-`making` status, rendering timeline/inspector/chain/style controls read-only (hiding mutation actions like `.tl__chain-add` and `.tl__drawer-btn`, disabling choosers/renames and showing `"Preview …"` labels on the Style tab) and disabling every docs *"Add to my scene"* button with the tooltip *"This video is shipped, so it can't change"* — so the lock is visible everywhere, not just on the `Ship` button. Home resume and scene cards render dynamic status badges (`in progress`, `in review`, `approved`).

## Stubbed approval

A shipped scene sits in `in_review` with its MP4 attached, as a de-facto review queue. The human review tool does not exist yet, so approval is a dev-only shortcut: `Scene#approve!` has **no production route at all**. Its only caller is `DevController#approve` at `POST /dev/approve/:id`, mounted only under `Rails.env.development?`, behind a hidden dashed `approve (dev)` button (`.app__ship--dev`, `devApproveTarget`) that `showShip` reveals only while status is `in_review`. In production nothing can move a scene from `in_review` to `approved`, so prize-counted time is blocked until the real queue ships. This is a known, deliberate TODO — see [ADR-0053](/kb/decisions/0053-stubbed-video-approval), whose status is *evolving*.

## The Proof view

![The Proof tab: a greeting from the proof friend, 'The question' in serif, and a numbered list of proof steps](images/proof-view.png)

The `Proof` tab (`app/views/editors/_proof.html.erb`, reachable at `?view=proof`) is not part of the export mechanics — it is the brief the video is judged against, kept one click away while you work. It answers *what to say*, so that ship submits something that actually makes its case.

With a pledged question, it reads top to bottom as:

- a short greeting from the proof friend (`friend_glyph "proof"`), reminding you the starter scene only sets the question up and stops;
- **The question** (`.proof__question`, set in serif to read as the thesis);
- **What your video shows** (`.proof__ask`), when present;
- **The proof, step by step** — a numbered `.proof__steps` list (`proof.steps`), each a card with an orange `.proof__n` counter — closed by the note *"Say it your own way. These are the steps to get across, not a script."*

The design intent is that these are *beats to hit, not a script*: the list is explicitly framed as guidance, not copy to recite. When the scene has no pledged question (your own idea, or no pledge yet) the view collapses to a single bubble offering to [pick a question](/demos) instead, rather than showing an empty outline. The content comes from `config/proofs.yml` via the `@proof` object.

## Related

- [The timeline](../timeline/README.md) — where a scene's `play()` blocks and total runtime come from, which is what the encoder walks when it exports.
- [ADR-0035](/kb/decisions/0035-webcodecs-mp4-export) · [ADR-0052](/kb/decisions/0052-ship-gate-and-seal) · [ADR-0053](/kb/decisions/0053-stubbed-video-approval)

## Purpose

Covers the three finishing surfaces in `/editor`: the **Proof** tab (`/editor?view=proof`) explaining what the video needs to prove, the **Export** modal for unlimited local MP4 downloads, and the **Ship** modal + 3-hour server gate for submitting a video for review and sealing it immutably. Visually it separates calm, reversible exporting (small grey button) from irreversible shipping (loud green bar button with clear gate readout).

## Expected User Interactions

- **Export dialog:** choose Size (`720p`–`4K`) and Frame rate (`15`/`30`/`60 fps`, persisted in `localStorage` and mirrored in the preview), then click **Export MP4**. Non-blocking dismissal keeps encoding in the background with live progress echoed on `.tl__export`.
- **Ship gate & dialog:** button remains hidden until saved, disabled with live countdown (`Ship · 1h 12m to go`) under 3 server-counted hours, enabled at 3 h, and disabled again once `in_review` or `approved`. Submitting requires a 1-line note (≤500 chars), saves code first, reuses `this.exported` only if code/style/scene match, validates MIME (`video/mp4`, <500 MB) and version server-side, and locks the entire editor UI (`app--locked`) on success.
- **Dev-only approval:** `approve (dev)` button appears solely in development when `in_review` (`POST /dev/approve/:id`).
- **Proof tab:** displays Δ's greeting, thesis question, optional show-prompt, and numbered proof beats (`config/proofs.yml`), or links to `/demos` when no dealt question is pledged.
- **Scope boundaries:** human review queue UI is not built yet; production scenes remain `in_review` after shipping.

## Decision Log

- **2026-12-26:** Encode MP4s client-side in WebCodecs + `mp4-muxer` with a full re-bake of every `Scene` class ([ADR-0035](/kb/decisions/0035-webcodecs-mp4-export)).
- **2026-12-26:** Enforce the 3-hour ship gate from server-side heartbeats, validate MP4 bytes + `made_from` version under lock, and seal shipped scenes immutably ([ADR-0007](/kb/decisions/0007-server-side-heartbeat-time), [ADR-0052](/kb/decisions/0052-ship-gate-and-seal)).
- **2026-12-26:** Keep video approval stubbed to a dev-only route until the review queue is built ([ADR-0053](/kb/decisions/0053-stubbed-video-approval)).
- **2026-12-26:** Added standardized `Purpose`, `Expected User Interactions`, and `Decision Log` sections per the `spec` Standard Base Spec.
