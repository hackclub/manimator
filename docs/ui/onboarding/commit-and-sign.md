<!-- sources: app/javascript/controllers/story_controller.js, app/controllers/onboarding_controller.rb, app/models/hack_club_auth_build.rb -->
# Commit and sign — buddy, prize, sign, signed, proof, editor

The closing phase turns an idea into a commitment: a pace you can keep, a prize to work toward, and a signed pledge — then it dissolves into the editor.

## buddy

∞ arrives to keep you company — "Nobody ships alone" — and asks three questions in a row, each its own beat so `◂ back` can step between them:

- `askWhen()` — when you usually have time, from `Pledge::SLOTS` (*after school*, *evening*, *late night*, *weekends*).
- `askDays()` — how many days a week (skipped for *weekends*, which is fixed at two).
- `askMinutes()` — how long each session.

From those, ∞ works out a ship date — a video takes `Pledge::HOURS_A_VIDEO`, and `shipBy()` turns your pace into a calendar date — and promises to check in at the local time of your slot. For a newcomer, ∞ first `explain()`s what "shipping" even means, once.

These three share the `buddy` chapter; the choices are plain `.story__choice` buttons with `back: true`, and `questions()` is the small state machine that lets `◂ back` walk you back up the chain (weekends correctly skips the days question on the way back).

## prize

Σ arrives — "I add up your hours" — and ∫ draws **the one prize you're working toward**. The stage shows a logarithmic axis of hours with each prize standing at the hours it takes; the area under an `e^x` curve is literally the hours, so the first hours spread out and the big prizes stay in sight. Hovering a prize fills the area up to it (`preview`); picking one replays it an hour at a time, and the curve stays full (representing hours carrying over toward the next prize) before hiding.

![The prize shelf: featured prizes plus a "more" card, over the hours curve](images/prize.png)

The choices come from `prizesValue`: featured prizes as image cards (`.story__choice--card` with `hours()` as the sub-label), plus a `MORE` card — "N more · shirts, a tie, a notebook…" with a peek of three — that expands the whole shelf (`.story__choices--shelf` scrolls sideways). The opening focus is the first prize past `Pledge::MIN_HOURS_TO_SHIP` — close, and more than the minimum. A newcomer gets Hack Club's deal explained here: "you ship, we ship."

## sign

`askSign()` restates the whole pledge in one line — "So: '<your idea>'. <hours> on it gets you the <prize>, and at your pace that's <date>." — then springs the gesture. `trap()` drops a cage over each of the friends (drawn on the `.story__front` canvas by `drawCage`), and the only way out is to **hold a button**.

Holding is `holdToSign()`: a `.story__hold` button whose `.story__hold-fill` fills over `HOLD_MS`, bowing the cage bars apart as if someone inside is pushing, shaking as it's about to give, and flying off when it does (`breakFree`). A hold — not a click — is the deliberate, physical act of signing.

![The cast is caged; holding the button opens the portal to Hack Club](images/sign-hold.png)

What the hold does depends on whether you're already signed in:

- **Signed in** — holding just frees everyone, and `sign()` POSTs the `Pledge` and your scene right here.
- **Not signed in** — the way out is a **portal to Hack Club** (`throughPortal`). Before sending you off, π shows what Hack Club is (real photos and `#treasure-cove` prize polaroids) and renders a preview of Hack Club Auth's sign-in page (`drawAuthSide`, fed by `HackClubAuthBuild.current` on `OnboardingController`), because most newcomers sent to Hack Club Auth never come back, and nobody should land there wondering if any of this is real. Outside `Rails.configuration.x.dev_auth`, `whoami()` checks `data-story-whoami-url-value` to skip re-asking email when already signed in to Hack Club Auth. The hold (`.story__hold--hc`, in Hack Club red) opens the portal; `dive()` grows it over the screen, `signIn()` submits the sign-in form (with `login_hint`), and your answers wait in the tab for `resume()` to finish on your return.

Signing in *is* signing the pledge. The pledge requires real effort before you can ship — three heartbeat hours, enforced server-side ([ADR-0052](/kb/decisions/0052-ship-gate-and-seal)) — so this gesture is the start of a real commitment, which is also why there is no ship-skipping shortcut in production.

## signed, proof

Back and signed, `finish()` runs: everyone cheers, confetti bursts, the top bar reveals, and "We're free, and it's official!" One last friend, **Δ**, walks on in `meetProof()`. Δ keeps your *proof* — your question and how your video gets from it to the answer, step by step — and its rail Proof tab lights with the play button's aura (`PROOF_AURA_KEY`), which the editor's Proof tab keeps until you first open it. If you brought your own idea instead of a dealt question, Δ says it has no proof for it yet.

## editor — the handoff

`handOff()` is the dissolve. The dialogue closes, the timeline opens to its full `data-final` height, the music fades, and every friend **hops home** into their rail slot (`goHome()` animates each actor to its slot's rect and drops it in with a blip). Then `savePoster()` snapshots the framed stage to `sessionStorage`, and `location.assign` navigates to `/editor` — a full page load, because Python needs a fresh page.

The hand-over is meant to change nothing on screen ([ADR-0042](/kb/decisions/0042-sliding-filmstrip-shell)). The bar, rail, code pane and timeline are the same sizes on both sides, through the `--ed-*` tokens, but for now the stage shifts and grows a little, and the rail goes from 8 slots to 5 ([refactoring notes](/kb/refactoring-notes), I2). The editor shows your poster frame until Pyodide bakes the first real one, and you're already in the editor with your scene open, your pledge signed, and your friends in the rail.

## Purpose

The closing beats (`buddy`, `prize`, `sign`, `signed`, `proof`, `editor`) convert an idea into an explicit commitment — pace, prize goal, and Hack Club Auth sign-in — before handing off seamlessly into `/editor` with zero sense of starting over.

## Expected User Interactions

- **`buddy` pace chain:** step through slot (`when`), `days` (skipped for *weekends*), and `minutes` via choice buttons; `◂ back` walks cleanly backward through prior answers.
- **`prize` shelf:** hover to fill the logarithmic hours curve up to each prize; click a featured card or expand `MORE` to scroll the full shelf (focus defaults to the first prize past `Pledge::MIN_HOURS_TO_SHIP`).
- **`sign` hold gesture:** press and hold `.story__hold` for `HOLD_MS` to bow and break the cast's cage; signed-in visitors POST the pledge directly, while signed-out visitors see the Hack Club Auth preview and dive through the portal (preserving answers in `sessionStorage`).
- **`signed`, `proof`, `editor`:** celebratory reveal introduces Δ (lighting the Proof tab aura when a dealt question was chosen), snapshots the last canvas frame as a poster, and performs a full page navigation to `/editor`.
- **Scope boundaries:** actual shipping, video export, and the 3-hour heartbeat gate enforcement happen inside `/editor`.

## Decision Log

- **2026-12-26:** Use a physical hold-to-sign gesture rather than a single click so committing to the pledge feels deliberate and memorable ([ADR-0042](/kb/decisions/0042-sliding-filmstrip-shell)).
- **2026-12-26:** Authenticate through Hack Club Auth with an inline sign-in preview and `whoami` check (bypassed only by `dev_auth` in development) so newcomers trust the redirect ([ADR-0011](/kb/decisions/0011-hack-club-auth-oidc), [ADR-0015](/kb/decisions/0015-dev-only-sign-in)).
- **2026-12-26:** Bind the pledge to a real 3-hour ship gate with no production bypass ([ADR-0052](/kb/decisions/0052-ship-gate-and-seal)).
- **2026-12-26:** Added standardized `Purpose`, `Expected User Interactions`, and `Decision Log` sections per the `spec` Standard Base Spec.
