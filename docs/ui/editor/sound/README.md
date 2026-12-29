<!-- sources: app/javascript/audio.js, app/javascript/sfx.js, app/javascript/editor/sounds.js, app/javascript/controllers/sound_options_controller.js, app/javascript/controllers/chime_controller.js, app/helpers/soundtrack_helper.rb, config/soundtrack.yml, script/compress_soundtrack.rb -->
# Editor sound and the soundtrack

The editor makes sound, and it is careful about it. People sit in this screen for hours, so interaction sound is present but quiet, music is optional and remembered, and nothing plays until the browser says it may. Three pieces work together: one audio engine shared across the whole visit (`audio.js`), the editor's own set of quiet instruments (`editor/sounds.js`), and a Sound dialog that governs all of it (`sound_options_controller.js`).

![The Sound dialog open over the editor: an All-sound switch, Interface / Music / Your video rows each with a volume slider and a Mute button, and a Track picker](images/dialog.png)

## One engine for the whole visit

The audio engine is a module-level singleton (`audio` in `app/javascript/audio.js`), not a per-controller object. It survives Turbo swapping the page, so the piano bed that started on the homepage keeps playing straight into onboarding and into the editor instead of stopping and reloading. Everything routes through a `master` gain into three channel gains — `ui`, `music`, `video` — so each channel has its own volume and mute while a single master still governs the lot.

The editor's interaction sounds sit on the `ui` channel; background music is the `music` channel's `bed`; a rendered video's own audio is `video`. One-shots run dry through `audio.sfx` and wet through a soft convolution reverb (`audio.room`, an `impulse()` built in code) so clicks ring in a small room rather than landing flat.

## Gesture-gated: nothing before the first touch

Browsers only allow audio after a user gesture, so the engine builds no `AudioContext` until `unlock()` runs inside a real pointerdown or keydown. The editor controller wires `wakeSound` (which is `editor/sounds.js`'s `wake`) on both `pointerdown` and `keydown` in the capture phase; the first one makes the audio. `sound_options_controller#connect` adds the same listeners for the music, and removes them again once fired (`unwake`). If the music was already playing when you arrived — it came with you from the last page — or you arrived by a click (`navigator.userActivation.hasBeenActive`), the music comes in with the page and no further gesture is needed.

This is the rule across the app: nothing plays when sound is off (`audio.on`, remembered per browser) and nothing plays before the first gesture. See [ADR-0048](/kb/decisions/0048-layered-editor-sound).

## Layered interaction sound: four levels

`editor/sounds.js` plays the *same* instruments as the homepage (`sfx.js`, all in C-major pentatonic) so the editor sounds like the rest of the product — only quieter, and ranked by importance. `play(level, fn)` runs a sound at one of four levels defined in `LEVEL`:

- `whisper` (.3) — a pick or a toggle, the faintest pluck.
- `soft` (.55) — opening and closing things.
- `notable` (.85) — committing a change.
- `big` (1.1) — finishing something: a render, an export, the day's goal.

Each level is a dry+wet gain pair placed *in front of* `sfx.js`'s own bus: for the moment `fn(sfx)` runs, `audio.sfx` and `audio.room` are swapped to this level's gains, then restored. Because the pitch carries meaning — a note's position says where a thing is or what it is, and actions in sequence walk up the scale (`phrase`, `historyStep`, `detent`) — any two sounds that overlap stay in tune. A per-key `last`-played map throttles held or repeated sounds (`key`/`gap`) so a drag or an auto-repeat can't machine-gun. Drags deliberately sound only on pick-up and release, never on the way.

## The Sound dialog

The speaker button (`.app__sound`) sits at the top-right of the editor bar. Its icon crossfades between a sound-wave and an ✕ (`.app__sound-wave` / `.app__sound-x`): `render()` adds `.app__sound--off` whenever sound is off or every channel is muted or at zero, so the button alone tells you whether anything is audible.

![The editor top bar with the speaker control at the right; its icon shows the crossed-out state when sound is off](images/button-off.png)

`sound_options_controller#open` shows a native `<dialog>` (`.ship.sound`) modally. Inside, a `sound__head` holds the title and an **All sound** switch (`.sound__all`, `role="switch"`), then one `.sound__row` per channel — **Interface**, **Music**, **Your video** — each a `<label>`, a `<input type="range">` volume slider, and a **Mute** button. The dialog closes on **Done**, Escape, or a backdrop click; the backdrop close requires the press *and* the release to land outside the box (`pressed` / `closeOutside`), so a slider dragged past the edge doesn't dismiss it.

The controls act immediately. `volume` sets a channel's level the moment the slider moves; `mute` flips `audio.levels[channel].muted`. The All switch (`toggleAll`) is the same on/off as the homepage's "sound on" pill — it calls `audio.setOn`, and turning it back on brings the music in with a small chime. Every change is a short glide, not a cut, and `applyLevels` reschedules each channel gain so there's no click.

## It all persists, and syncs across tabs

The on/off flag and the per-channel levels are kept in `localStorage` (`manimator:sound`, `manimator:levels`) and read back defensively — a missing or garbled channel reads as full volume, not muted. Volume maps to gain *squared* (`gainOf`) so the slider's middle sounds like the middle. A `storage` event listener means changing levels in one tab follows in another, including an open Sound dialog. The dialog's `render()` mirrors engine state back into the UI — slider positions, `aria-valuetext`, disabled states, and `.sound__row--off` dimming — rather than holding its own copy, so the dialog is always a view of the live engine.

## The soundtrack: compressed tracks, streamed bed

Beyond onboarding's piano bed, the editor offers real background music. Studio masters are too large and raw to ship, and decoding whole audio files in the browser is heavy, so a build-time script (`script/compress_soundtrack.rb`, ffmpeg) compresses raw `soundtrack/` masters to web mp3s under `app/assets/audio/tracks/` and writes a `config/soundtrack.yml` manifest (`slug`, `name`, `file`, `seconds`). The raw folder is gitignored; only the compressed tracks and the manifest are committed. See [ADR-0049](/kb/decisions/0049-soundtrack-pipeline).

`SoundtrackHelper#soundtrack_tracks` reads that manifest — the single source of truth — and the view renders a **Track** picker (`.sound__row--track`, a `<select>`) only when it is non-empty, so the editor still loads before the pipeline has run. Each `<option>` carries `data-src` and `data-stream="true"`, with the track's name and `m:ss` length as its label.

![The Track picker in the Sound dialog, listing soundtrack tracks by name and length](images/track-picker.png)

## Random start, crossfade, auto-advance

On load `sound_options_controller#start` picks a track at random (`randomTrack`) so the editor opens on something different each visit, and `play` hands it to `audio.changeBed` — *change*, not *start*, so if onboarding's piano bed came along it crossfades into the chosen track rather than cutting. Streamed tracks play through a media element (`new Audio`, `createMediaElementSource`) instead of decoding whole files, because these tracks are minutes long and would cost hundreds of MB of RAM decoded in full.

The engine fires an `onEnd` hook `XFADE` seconds before a streamed track ends; the controller's `advance` crossfades into the next track in the list, wrapping to the top after the last, so the music rolls on continuously. Choosing a different track in the picker (`track`) crossfades to it and confirms with a soft note. When no tracks have been compressed yet, `start` falls back to the piano bed (`bedValue`).

## Self-sounding objects

A small, separate controller, `chime_controller.js`, lets individual elements make their own sound on press — a prize plushie squeaks, a footer π rings a bell, a details element plays a note — and the element hops (`.pop`) as it plays. It reuses `sfx.js` directly rather than the editor's leveled buses, since these are decorative one-shots rather than interaction feedback.

## Purpose

Manages Manimator's persistent, gesture-gated Web Audio engine, quiet four-level editor sound cues, compressed ambient soundtrack playback, and the Sound settings `<dialog>` so audio enriches hours-long sessions without startling users, clipping, or breaking browser autoplay rules.

## Expected User Interactions

- **Speaker button (`.app__sound`):** crossfades between wave and `✕` icons when sound is globally off or all channels are muted/zero; opens the native Sound modal.
- **Sound dialog:** toggle **All sound** (`role="switch"`), drag **Interface / Music / Your video** sliders (squared gain curve) or click **Mute** for immediate smooth gain ramps, choose a soundtrack track (`<select>` shown when `config/soundtrack.yml` is non-empty) to crossfade live, and close via **Done**, `Escape`, or backdrop click-and-release outside.
- **Persistence & cross-tab sync:** on/off and per-channel levels save in `localStorage` and mirror across open tabs via `storage` events.
- **Unlock & playback:** builds no `AudioContext` until the first pointer/key gesture; streamed tracks randomly pick a starting track and crossfade seamlessly to the next.
- **Scope boundaries:** decorative landing-page hops/chimes use `chime_controller` directly; `editor/` UI primitives accept injected `sound` hooks rather than importing `audio.js`.

## Decision Log

- **2026-12-26:** Share one gesture-gated singleton `AudioContext` with `master` → `ui`/`music`/`video` channels and four leveled pentatonic feedback tiers ([ADR-0048](/kb/decisions/0048-layered-editor-sound)).
- **2026-12-26:** Compress soundtrack masters at build time into streamed MP3s indexed by `config/soundtrack.yml` instead of decoding raw masters in memory ([ADR-0049](/kb/decisions/0049-soundtrack-pipeline)).
- **2026-12-26:** Keep shared UI primitives free of direct `audio`/`sounds` imports by passing optional `sound` callbacks ([ADR-0047](/kb/decisions/0047-shared-ui-primitives)).
- **2026-12-26:** Added standardized `Purpose`, `Expected User Interactions`, and `Decision Log` sections per the `spec` Standard Base Spec.
