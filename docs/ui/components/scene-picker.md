<!-- sources: app/javascript/controllers/story_controller.js, app/javascript/controllers/pi_controller.js -->
# Scene / puzzle picker & the FLIP core (extract-pending)

## What it is

The **"magnify selector"** you asked about — the interface the user drives at the start of the story to pick their puzzle — is not a zoom control. There is no magnification code. What makes one card appear to *grow to fill the stage* while the others fall away is a hand-rolled **FLIP** (First-Last-Invert-Play): measure the card's start rect, measure its end rect, apply the inverse transform instantly, then release it to animate to identity. It lives in `story_controller.js`:

| Symbol | Line | Role |
|---|---|---|
| `questionCards` | 1363 | the grid of selectable puzzle cards |
| `flip` | 1374 | the FLIP transition that promotes the chosen card to the stage |

## The plan (decided: extract FLIP only)

Per the decided answer (Q4 = *extract FLIP only*), we do **not** try to generalise a whole "magnify selector" component — the picker's content, copy, and selection semantics are story-specific and not reused. What *is* reusable is the motion. The extraction is narrow:

```
flip(el, { from, to, onDone }) → plays the measured FLIP, honouring still()
```

- Pull `flip` out of `story_controller.js` into `app/javascript/editor/flip.js`.
- It owns measure → invert → play and the reduced-motion guard ([motion](motion.md)'s `still()` / `revealOnce` family) — on reduced-motion the card simply appears promoted, no travel.
- `story_controller.js` keeps `questionCards` and all puzzle logic; it just calls the extracted `flip`.

This also makes FLIP available to any future "promote one item to a stage" moment without re-deriving the measure/invert dance.

> **Not the mascot.** `pi_controller.js` → the Mascot is a *separate* extraction candidate (the animated guide character), unrelated to FLIP; it's listed on the [index](/kb/ui/components/README) under its own row and is not folded in here.

Interface context: the [onboarding guide](/kb/ui/onboarding/README) (puzzle selection).
