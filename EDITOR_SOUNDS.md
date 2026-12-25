# Editor sounds: what changed and why

The editor was nearly silent. The only sound was the play button's chime on a scene's first play, and that ignored the sound-off setting. This pass gives the editor's interactions sound, using the instruments in `app/javascript/sfx.js` (and a few short ones added there since: `flick`, `place`, `drop`, `grab`, `pop`): bells, plucks, air, sweeps, all tuned to C major pentatonic so they sit together.

The aim is a calm, cozy-game feel. Most things whisper, and a few consequential moments ring out.

## How it works

- **`app/javascript/editor/sounds.js` (new):** `play(level, s => s.someSound(...), { key, gap })` plays any `sfx.js` sound at one of four levels, without changing how it sounds on the landing page.
  - The levels are whisper (0.3), soft (0.55), notable (0.85) and big (1.1). They're relative to `sfx.js`'s own volumes, which were tuned for the landing page.
  - `key` and `gap` stop one sound machine-gunning when a key is held or a drag is fast.
  - It works by pointing `audio.sfx`/`audio.room` at a gain node for that level while the sound's nodes are built.
- **`detent(n)`:** the single shared "scrub" tick: a faint pluck whose note walks with the value. It's used for every value you can step through with the arrows, or with a click in the code. A drag is silent on the way: `grab()` as it's picked up, `release()` as it's let go.
- **Sound off means silent:** turning sound off (the landing page's toggle, stored in `manimator:sound`) silences everything here, including the play chime, which used to bypass it.
- **Unlocking:** nothing plays until the first press or key in the editor. Browsers only allow audio after a gesture.
- **Sounds go where the person acts:** each sound sits at the call site where the person acts, never inside shared functions like `setPlaying`, `openEditMenu`, `closeMakeMenu` or `clearPick`. Those also run on their own (after a bake, on a scroll, on scene open), and sounding them there would make the editor chatter by itself.

## The levels

| Level | Used for | Instruments |
|---|---|---|
| whisper | Frequent things: play/pause, picks, steps, toggles, Done, Escape, closing | `tick`, `flick`, `press`, `grab`, `release`, `footstep`, a two-bell `chime` |
| soft | Opening a dialog or a scene, an animation chosen, a thing added, a delete, a refusal, Undo, an error fixed, a failure | `plink`, `wake`, `reveal`, `place`, `arrive`, `drop`, `note(-5)` (a low "no"), falling two-bell `chime` |
| notable | Committing a change: a wait added, a clip moved to another play, a play's run_time broken, a rename, a group, an export or ship starting, the first play of a scene | `chime` runs, `arrive`, `meet`, `bell`, `pop`, `launch`, `write` |
| big | Finishing something big: an export downloaded, a video shipped, the day's goal closed | `burst`, `land` + `rise` |

## What has a sound now

The pitches here are the ones each sound started with. Where [Musical, like the onboarding](#musical-like-the-onboarding) gives a sound its lane's, its play's or its moment's note, it plays that instead.

### Playing and the timeline (`editor_controller.js`)

| Interaction | Sound (level) | Why |
|---|---|---|
| Play (button, Space, ⌘/Ctrl+Enter) | a soft upward flick, two quick dry plucks, `flick([0,2])` (whisper) | The most-used control, so it's the quietest. Go rises. (It was two bells, `chime([0,2])`, which rang too long and too loud for something pressed so often.) |
| Pause (same) | wooden tock, `press()` (whisper) | Stop is a soft knock, a clear pair with play. |
| Letting go of a loop (play while ↻ shows) | three plucks, `flick([2,4,5])` (whisper) | The play flick, run a little further: "carry on". |
| A scene's first play (the aura's burst) | four bells, `chime([0,2,3,5])` (notable) | Was already there. Now it goes through sounds.js, so sound-off silences it. |
| Pressing the ruler | tiny pluck, `tick(0)` (whisper) | Says where the playhead went. |
| ←/→ step a frame | `footstep` (whisper; throttled; quiet at the ends) | A barely-there jog-wheel detent. |
| Home / End | low / high `tick` (whisper; quiet if already there) | The start is low and the end is high. |
| Fold / show all rows | `tick(0)` / `tick(2)` (whisper) | A small toggle; its pitch says which way. |
| Clicking a clip, a play's block, a run_time handle, a gutter pip, Enter on a clip | `tick(1)` for a clip, `tick(2)` for a play (whisper) | A bar opening for you. Silent when the bar was already open, or when it opens by itself. |
| Lifting a clip to drag it | `press()` (whisper) | Picked up. |
| A dragged clip passing over somewhere it can go | `tick` at that play's note (whisper; throttled) | You feel each place it could land. |
| Dropping it into another play | `arrive()` (notable) | A real edit to the scene: a little pop. |
| Dropping it nowhere | low `footstep` (whisper) | It settles back. |
| Picking up a run_time handle (a play's or a clip's) to drag it | `grab()` (whisper) | The press's tock, an octave lower. Nothing more until it's let go. |
| Letting go of that drag (if it moved) | `release()` (whisper) | The pluck that ends a press, as everywhere. |
| Giving an animation its own length when its play has a run_time | `pop()` (notable) | The play's run_time gives way: it's taken out of the code. |
| Arrow keys on a play's run_time handle | `detent`; Home `tick(0)` (whisper) | Each step is felt, as a little scale. |

### Making and editing

| Interaction | Sound (level) | Why |
|---|---|---|
| A + pip opens the new-play bar | `plink(1)` (soft) | "Something new" sounds are glassy plinks. |
| The same pip again, closing it | `press()` (whisper) | Dismissal. |
| play / wait switch | `tick(0)`/`tick(2)` (whisper) | A toggle with pitch. |
| Picking what to animate in a new play | `tick` (whisper) | A choice; the next bar says the rest. |
| Adding a wait | one long low `bell(2)` (notable) | A breath held. |
| Clicking an empty lane cell | `tick` at its lane's note (whisper) | The faintest "something could go here". |
| Cancelling a pending add (press while previewing, Escape) | `press()` (whisper) | Dismissal. |
| Choosing an animation | `place([root, root+2])` (soft): two quick dry plucks stepping up from its lane's note | It's written into your code. (It was a three-bell chord at notable, which was too much for something done so often.) |
| Adding a thing (Circle, Text…) | `arrive()` (soft) | A new thing in the scene. (Was notable: too much for something done so often.) |
| Done / Enter on a bar | `chime([4,2])` (whisper) | Two bells settling: closed, kept. |
| Escape on an inspector or drawer | `press()` (whisper) | Dismissal (closes an open drawer first). |
| Opening a `menuDrawerButton` drawer (`Group`, `Change It`, `Add change`) | `arrive()` (soft) | A vertical choice slab rises from the pill. |
| Adding a chained `.animate` change (`+` → pick) | `plink(idx % 3)` (soft) | A new link added to the chain. |
| Swapping a chained `.animate` link | `arrive()` (soft) | Updated link settled in place. |
| Removing a chained `.animate` link | `drop([4,2])` (soft) | One link taken out of the chain. |
| Delete an animation, a play line, or a thing from `self.add()` | `drop([4,2])` (soft): two quick dry plucks falling | Taken out. (It was three ringing bells, `chime([4,2,0])` at notable, which was too much.) |
| Delete a whole thing | `drop([5,3,1])` (soft): three plucks falling | A bigger removal, still quiet. (It was four bells, `chime([7,4,2,0])`.) |
| A delete refused (used elsewhere, the only line in a block) | low pluck, `note(-5)` (soft; throttled) | A gentle "no", never a buzzer. |
| Undo on the "Took out…" note | `chime([0,2,4])` (soft) | Put back: bells rising. The code editor's own undo note is suppressed then. |
| Undo / redo (⌘Z, ⌘⇧Z) | `note(1)` left / `note(3)` right (whisper; throttled) | Back is low and to the left; forward is high and to the right. |
| Group into LaggedStart / AnimationGroup / Succession | `chime([0,2,4,7])` (notable) | Gathered into one. |
| Ungroup | `chime([7,4,9])` (notable) | Spread back out. |
| First press of a lane's name (row picked) | `tick(0)` (whisper) | A pick. |
| Pressing it again (becomes a rename field) | `tick(3)` (whisper) | A little higher: something more is coming. |
| Rename committed | `meet(79)` (notable) | The jingle for meeting a new friend: a new name. |
| Enter on a name that won't do | `note(-5)` (soft) | A gentle "no". |
| Escape in a rename | `press()` (whisper) | Dismissal. |

### Values (`editor/args.js`, `editor/code_editor.js`)

| Interaction | Sound (level) | Why |
|---|---|---|
| Each step of an arrowed number, angle or vector in a bar | `detent` (whisper; throttled) | One shared detent for every step. |
| Clicking a side of a number or colour in the code (one step) | `detent` (whisper) | Same. |
| Picking up a value to drag it, in a bar or the code | `grab()` (whisper) | Picked up; quiet on the way. |
| Letting go of a value drag | `release()` (whisper) | Ends the press. |
| Typing a value and pressing Enter (when it changed) | `tick(3)` (whisper) | Taken. |

### Code editor

| Interaction | Sound (level) | Why |
|---|---|---|
| Clicking a "Reveal N lines" strip (peek folds; automatic code-row folding is off per ADR-0082) | `reveal()`, longer for more lines (whisper) | A harp running up as the lines open. |
| An error your edit made appears | `chime([1,-1])` (whisper; at most once in 1.5 s) | Two bells stepping down, quietly. Not alarming, and never on opening a scene. |
| That error fixed | `chime([-1,1])` (soft) | The same bells stepping back up: a small reward. |
| The error bar's fix button (Use Circle, Add from manim import *) | `arrive()` (notable) | Fixed for you. |
| Add a scene (from "No scene to play") | `write(.7)` (notable) | Bells writing themselves on: a whole scene. |
| Stop on a stuck bake | `press()` (soft) | |
| Opening/closing the error bar, going to its line | `tick` (whisper) | |

### Scenes, export, ship, saving (`editor_controller.js`, `shell_controller.js`)

| Interaction | Sound (level) | Why |
|---|---|---|
| Switching view on the rail (home / code / docs / proof / style) | `tick` by view (whisper) | Each view has its own note. |
| Opening another scene | `wake()` (soft) | A low bell under air as the shroud comes down. |
| The shroud lifting on that scene | `reveal(.9)` (soft) | The landing page's own "field washing away" sound. Not on the page's first load. |
| New scene | `arrive()` (notable) | |
| Reset example, first click | `press()` (whisper) | Armed. |
| Reset example, done | `chime([5,4,2,0])` (notable) | Falling home. Skipped if the first-play chime just rang for it. |
| Opening the export dialog | `plink(0)` (soft) | |
| Closing it | `press()` (whisper) | |
| Changing its size | `tick` (whisper) | |
| Export starting | `launch()` (notable) | The landing page's "Start animating" sparkle. |
| Export finished | `burst(.6)` (big) | Your video exists. |
| Opening the ship dialog | `plink(1)` (soft) | |
| Ship with an empty note | `note(-5)` (whisper) | |
| Ship starting | `launch()` (notable) | |
| Shipped | `land()` + `rise(5)` (big) | The biggest moment: the pond's landing, then bells climbing. |
| Any of open / reset / export / ship / save failing | `chime([3,1])` (soft) | Two bells falling: something didn't go. Save fails only once, not on each retry. |
| Saving again after failing | `chime([1,3])` (whisper) | It's fine now. |
| Dev approve (development only) | `chime([0,2,4,5,7])` (notable) | |
| Dragging a pane divider and letting go; arrowing it | `footstep` (whisper) | Set down. |
| Resetting a divider (double-click/Enter), if it had moved | `tick(2)` (whisper) | |

### Today's goal (`goal_controller.js`)

| Interaction | Sound (level) | Why |
|---|---|---|
| The day's goal closes | `burst(1)` (big), then `rise(streak)` climbing a bell per streak day (up to 7) | The editor's biggest celebration. The streak is heard. |
| Day one's π sticker | `meet(84)` (soft) | Meeting π. |
| The hour's postcard | `chime([0,2,4,7])` (notable) | |
| The postcard inking in, then stamped | `reveal(.9)` then `thuds(1)` (soft) | Pencil turning to colour, then a stamp coming down. |
| Picking a next-session time | `tick` (whisper) | |
| It booked | `chime([2,4,7])` (soft) | A date, three bells. |
| Closing the card (×, Esc, the shade) | quiet `bell(0)` (whisper) | Keep going is a `.btn-sm`, which already sounds itself. |

### Style tab (`style_controller.js`)

| Interaction | Sound (level) | Why |
|---|---|---|
| Switching source ("Your video" \| "Feature demo") | `tick(0 \| 2)` (whisper) | Matches the editor's `play \| wait` switch. |
| Clicking a style card | `tick(2)` (whisper; 90ms gap) | Gentle confirmation on apply. |
| Opening the custom-style editor | `arrive()` (soft) | Drawer slides in. |
| Backing out of the editor | `press()` (whisper) | Dismissal. |
| Saving as new style / creating a new style | `chime([2,4,7])` (notable) | New style persisted. |

## Deliberately silent

- **Continuous or automatic things:** typing, hovering, scrolling and wheel, zoom, dragging the playhead, timeline redraws, clips growing in, bakes, autosaves, playback looping or reaching the end.
- **A click into the code:** it also picks the line's timeline item, and a sound on every click in the code would wear thin fast.
- **Bars opening by themselves:** after a bake, from a code click, or on a hand-off between bars.
- **Clicking outside a bar to close it:** that click lands on something with its own sound. (On the lanes' empty space, it's a `press()`.)
- **Programmatic clicks:** for example, Delete's key path calls `del.click()`, and only the button sounds.

## Changes to behaviour besides sound

- **Held Space:** it no longer flaps play and pause; only its first press counts.
- **Held Delete/Backspace with a bar open:** it deletes once, not again on every key repeat.

## Review fixes

A review of these changes found nine problems, all fixed:

- **Error-fixed chime on a scene switch:** opening, creating or resetting a scene after an error played the "error fixed" chime, though nothing was fixed. `replaceCode` now forgets the heard error.
- **Silent first press:** a first Play or pick could make no sound at all when the aura's chime didn't ring (reduced motion, aura not shown yet, the home view). The editor now records whether the chime really rang (`auraRang`), and the press stays quiet only then.
- **Silent reset:** resetting the open example was silent for the same reason. Same fix.
- **A pip click playing two sounds:** a pip press that started the first play rang the aura's chime and also the pick tick. It's now one or the other.
- **Buttons sounding twice:** a button `application.js` already sounds (New scene, a `.resume__open`) no longer adds its own pop or bell on top (`pressable()`).
- **Repeated "no":** holding Delete on something that can't be deleted repeated the "no". See the held-Delete change above.
- **Typed-in tick before Done or Delete:** clicking Done or Delete while typing a value played the typed-in tick and then the button's sound. The tick is now only for Enter.
- **Sounds piling up in a hidden tab:** sounds asked for while the tab was hidden (export done, save failed) waited and then all played at once on coming back. `play()` now skips them.
- **Streak bells after closing the card:** the streak bells and the sticker jingle could play after the goal card was closed. Their timers are now kept and cleared on close and disconnect.

## Musical, like the onboarding

The onboarding's sounds are musical: a sound's pitch says which thing it is or where it is, choices higher for later ones, and π's walk rings a rising bell at each place it reaches. All are in C major pentatonic, so any of them played together are in tune. The editor's sounds were mostly fixed pitches, so they now follow the same rules (helpers in `editor/sounds.js`; `laneStep`, `playStep`, `timeStep`, `voice` and `pipVoice` in `editor_controller.js`):

- **Each lane has its own note**, rising down the lanes (wrapping after 8). Picking a clip or a lane's name, a pip for it, or an empty spot in that lane plucks the lane's note. Choosing an animation steps up from it, and renaming plays the "meeting someone" jingle in its key.
- **Each play has its own note**, climbing in order. Picking a play's block or its pip, adding a new play there, and dragging a clip over it all use its note.
- **The video's timeline is a scale.** Play and pause chime from where the playhead is, low at the start and high at the end. Pressing the ruler plucks the note for that moment. Home and End are the bottom and top notes.
- **Stepping with the arrows** is footsteps that move from the left speaker to the right as the video goes on. Stepping into the next play rings a soft bell at that play's note, as π's walk does.
- **Undo and redo walk the scale:** each undo is a step down and each redo a step up, starting over from the middle after a pause.
- **Stereo:** the pickable sounds come from where they are on screen, a little left or right (no more than 0.6 either way). `sfx.tick`, `footstep` and `plink` gained an optional `pan` for this; the onboarding's calls are unchanged.

## Sound options, music, and quieter buttons

These follow your answers to the three questions.

- **Channels (`audio.js`):** sound now goes through three channels, each with its own volume (0–100%) and mute, kept per browser in `manimator:levels`:
  - **UI:** everything from `sfx.js` and its room.
  - **Music:** the piano bed.
  - **Video:** the video's own sounds.
  - The landing page's "sound on/off" still turns all of it on or off at once. A slider's value is squared into its gain, so the middle of the slider sounds like the middle.
- **The modal:** a speaker in the editor's bar opens a Sound dialog (`sound_options_controller.js`), styled like the export dialog.
  - An On/Off switch at the top controls all sound. Under it, one row per channel has a slider and a Mute button, then a Track picker for the music.
  - Moving a slider also unmutes that channel. The UI slider plays a tick at its new level once you stop, so you can hear how loud it is.
  - The speaker shows a cross instead of its waves when everything is silent.
- **The video channel has nothing to control yet.** Scenes can't play sounds: there's no `self.add_sound()` in the manim shim, nor any audio in the preview or the export. The channel and its row are ready for it.
- **Music in the editor:** the editor plays the soundtrack (`config/soundtrack.yml`), at 0.12 instead of the landing page's 0.35, before the music channel's own volume. It opens on a random track and rolls on to the next as one ends. (It was the landing page's piano bed at first, which still plays if there are no tracks.)
  - It crossfades from the landing page's music if that's playing, or starts on your first click or key.
  - Turning sound off stops it, and turning it back on brings it back.
- **Quieter buttons:** `application.js`'s press/release on `.btn`, `.btn-sm`, `.btn-md`, `.pill` and similar buttons plays at the editor's whisper level inside the editor (`.app`). Elsewhere it stays at full volume.

### Fixes after review of the Sound options

- The onboarding's music player now counts the music as playing only if it can be heard. When the music is muted in the editor, pressing play there unmutes it instead of turning all sound off.
- A volume change no longer overwrites another tab's changes to the other channels, and open tabs follow each other's changes.
- While a dialog is open, the timeline behind it ignores keys, so Backspace, the arrows, ⌘Z and Space can't act on it unseen.
- Dragging a slider past the dialog's edge no longer closes it. It closes only when the press both starts and ends on the backdrop.
- Escape plays the same closing sound as Done.
- The Mute button's accessible name now matches what it shows ("Unmute music" once muted).
- The player's play button brings muted music back in one press, even with all sound off.
- If the browser blocks storage, changing one channel no longer resets the others to full volume.

## A group answers when picked

Picking a group (its tab, or a clip inside it) makes each clip in it answer in turn, in the order they start: a soft pluck walking up the scale (`sfx.strum`, at whisper level, panned to where the clip sits) and a brief brightening with a ring easing out from its edge (`.clip--answer`). This works for every group type: LaggedStart, AnimationGroup, Succession and LaggedStartMap, nested ones too. The cascade follows the group's own stagger, compressed to about two-thirds of a second, with at least a short gap between neighbours. That way an AnimationGroup, whose members all start together, still comes as a quick run. Only the first 12 members sound. With reduced motion there's no glow, only the notes. Why: you hear and see what the group holds before you edit it, and how staggered it is.

## Questions (answered)

1. **A sound toggle in the editor?** Yes: a sound options modal with separate volume and mute for UI, music and the video.
2. **Should the global button clicks use the editor's whisper level there?** Yes.
3. **A quiet music bed while you work?** Yes, with its own volume and mute.
