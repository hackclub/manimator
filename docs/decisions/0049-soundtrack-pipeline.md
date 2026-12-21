# ADR-0049: Ship compressed soundtrack audio + a YAML manifest, stream the bed

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

The editor wants optional background music beyond onboarding's piano bed, from studio source
files too large and raw to ship in the repo, and decoding whole audio files in the browser is
heavy.

## Decision

A **build-time script** (`script/compress_soundtrack.rb`, ffmpeg) compresses raw `soundtrack/`
files to web mp3s in `app/assets/audio/tracks/` plus a `config/soundtrack.yml` manifest (name,
duration). The raw `soundtrack/` is **gitignored** and only compressed tracks are committed.
`SoundtrackHelper` renders a Track picker in the Sound dialog from the manifest. On load the
editor opens on a **random** track and **streams** it through a media element (no whole-file
decode), **auto-advancing with a crossfade** when one ends. The piano bed remains onboarding's
song.

## Alternatives considered

- **Ship raw studio files** (size), **decode full files via Web Audio buffers** (memory), or **a
  single fixed track** (monotony) — all rejected.

## Consequences

The repo stays small and playback avoids decoding whole files into memory. Adding tracks means
re-running the pipeline and committing the batch; raw masters live outside the repo and must be
kept somewhere durable. The manifest is the single source of truth the picker renders from.

## Evidence

- Commit `0213baa` ("soundtrack music picker with random start and auto-advance"); batch commits `7692733..d4bafbf`
- `app/helpers/soundtrack_helper.rb`; `app/views/editors/show.html.erb` (Track select from manifest, `data-stream`)
