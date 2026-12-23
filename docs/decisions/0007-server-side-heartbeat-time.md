# ADR-0007: Count editor working time server-side from heartbeats

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

Streaks, daily goals, and prize-eligible time depend on how long someone actually
worked in the editor. The browser could lie about this or lose beats, and the figure
gates rewards, so it must be tamper-resistant.

## Decision

The editor beats every 30s; the **server** computes elapsed time between beats
(`Activity.beat!`), clamped by `MAX_GAP` (60s, so a single dropped beat isn't lost)
and zeroed after `STOPPED_AFTER` (2 min idle). Time is **always counted on the
server, never taken from the client**. Days run 2am–2am in the user's timezone. Raw
beats are also stored (`Heartbeat`) shaped like a WakaTime heartbeat, so they can be
forwarded to Hackatime later.

## Alternatives considered

- **Trust client-reported durations** — rejected: trivially spoofable, and it gates prizes.
- **Use Hackatime directly** — rejected for now; the WakaTime shape keeps that
  integration open without depending on it.

## Consequences

Robust against lost beats and clock games. Adds per-beat write load and a row-locking
dance (`with_lock`) to avoid double-counting concurrent beats across the 2am day
boundary. Derived from `hackclub/wrong-tool`'s StreakActivity (see [ADR-0065](0065-port-from-sibling-repos.md)).

## Evidence

- `app/models/activity.rb` (`beat!`, `MAX_GAP`, `STOPPED_AFTER`, `date_for` and `day_start` on `DAY_BOUNDARY_HOUR`)
- `app/models/heartbeat.rb` (WakaTime shape, "sent on to Hackatime later")
- `db/schema.rb` activities (unique index on `user_id`+`activity_date`, `visitor_id`+`activity_date`)
