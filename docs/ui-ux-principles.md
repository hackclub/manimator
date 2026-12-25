# UI/UX principles & guidelines

How the interface should **look, move, and feel**. Where the
[engineering principles](engineering-principles.md) are read back out of decisions
the code has already made, a few of these are also **forward direction** — the feel
we are deliberately building toward, not only the one already shipped. Each links to
the ADRs and surfaces that evidence it where they exist.

The throughline: the product is a tool for making smooth, calm, delightful
animations, and **using it should feel like one of the animations it makes.**

---

## The principles

### 1. Look and feel like Manim
The north star. Manim's own animations are smooth, calm, and pleasing to watch —
shapes easing continuously from one state to the next, nothing ever cutting — and
the editor wrapped around them is meant to feel like the thing it makes. This is
deliberate mimicry: feedback is immediate but never jarring, the interface never
startles, and at rest the layout is still. When a choice is in doubt, ask which
option a 3Blue1Brown video would have chosen, and do that. Everything below is a way
of being more like Manim; this principle is why.
→ [0051](decisions/0051-frame-clock-easing-and-recorder.md),
[0049](decisions/0049-soundtrack-pipeline.md),
[0042](decisions/0042-sliding-filmstrip-shell.md),
[0084](decisions/0084-semantic-timeline-colors.md)

### 2. Transition everything
Nothing appears, moves, or changes without a transition. On screen, state changes
are **animated, never cut**. Views slide between side-by-side panes rather than
swapping in place; drawers grow in place from the element that opened them; menus
slide past each other instead of blinking away; the playhead glides to where you
pressed on a critically damped spring; styles cross-fade and a stand-in is never
allowed to pop to a finished frame mid-transition; even audio glides rather than
clicks. Position, size, opacity, and colour all ease, on the frame loop's own clock.
The result is a product that never jumps: feedback is immediate but calm, and layout
stays still when nothing asked it to move.

The one exception is deliberate and first-class — `prefers-reduced-motion` collapses
every reveal to an instant appearance, and a story fast-forward skips the entrance it
would otherwise play. **Honour the instant path as carefully as the eased one**: the
eased path is the default, the instant path is the accessible fallback, and both ship
together.
→ [0042](decisions/0042-sliding-filmstrip-shell.md),
[0051](decisions/0051-frame-clock-easing-and-recorder.md),
[0039](decisions/0039-pointer-capture-scrubbing.md),
[0041](decisions/0041-in-place-object-selector.md),
[0047](decisions/0047-shared-ui-primitives.md),
[0049](decisions/0049-soundtrack-pipeline.md)

### 3. Bias for physicality
The interface need not be *physically accurate*, but wherever there is a choice, it
should lean on a **material or physical metaphor** rather than an abstract one.
Things have position and extent; they come *from* somewhere and go *to* somewhere.

- Views and elements **slide on and off** the screen, or **under** other elements,
  instead of simply appearing or fading in. A thing that leaves has somewhere it went.
- Moving elements **collide** — when one element advances it *pushes* its neighbours
  out of the way rather than overlapping or teleporting past them.
- Parts of the interface can **move with the content** — e.g. travelling with the
  timeline instead of being pinned to a fixed spot on the glass — so the UI feels
  attached to the thing it describes, not floating above it.

The test: if an element changed state, could you point to where it came from and
where it went? If not, it probably popped, and it should instead have *moved*.
→ [0042](decisions/0042-sliding-filmstrip-shell.md),
[0041](decisions/0041-in-place-object-selector.md),
[0039](decisions/0039-pointer-capture-scrubbing.md),
[0070](decisions/0070-inspector-in-the-row.md),
[0079](decisions/0079-timeline-rows-scroll-with-ruler.md)

### 4. Be subtly delightful and juicy
Borrow from video games as much as from standard applications. Interacting with the
tool should feel *responsive and alive*, in small doses that reward attention without
demanding it.

- **Almost every affirmative interaction makes a sound**, however small — a tick, a
  plink, a soft confirm. Sound is gesture-gated and calm (never a wall of noise), but
  the default for "something happened because you did that" is that you also *hear* it.
- **Major UI events get a subtle flourish** — a slowly-moving glow, a scatter of
  particles, a small wiggle or bounce, an expressive (over/undershooting) animation
  curve. Enough to feel earned and joyful; never enough to distract or to slow the
  person down.
- **Juice is subtractive, not loud.** The flourish that reads as delightful at 60%
  usually reads as noise at 100%. Dial it until it's *almost* subliminal, then stop.

This is the counterpart to principle 1: "calm" is the ground state, "juicy" is the
seasoning on top of it — the two are in tension on purpose, and good UI holds both.
→ [0048](decisions/0048-layered-editor-sound.md),
[0049](decisions/0049-soundtrack-pipeline.md)

### 5. One continuous space
The app is a single coherent space the user *moves through* — not a stack of pages
that replace each other. Where a conventional app would unmount one screen and mount
the next, this one keeps the world standing and **travels** across it: the editor
shell is one sliding filmstrip of side-by-side panes, and the onboarding→editor
handoff is engineered so that *nothing moves* at the seam — the pledge dissolves into
the editor rather than cutting to it. Never tear the world down and rebuild it when
you could move within it. The practical payoff is continuity of state and attention:
because the space persists, so does what the user was looking at, what was baked, and
where they were.

This is the spatial counterpart to principle 3 — physicality says elements have a
*where*; this says the app itself is a *place*. (It is also why the "nothing moves"
handoff has the story and the editor size their chrome from the same `--ed-*` tokens,
an invariant the [engineering guidelines](engineering-principles.md) guard.)
→ [0042](decisions/0042-sliding-filmstrip-shell.md),
[0045](decisions/0045-style-tab-two-pane-auto-apply.md)

### 6. Direct manipulation — act on the thing, in its place
You edit the thing itself, where it lives, not a proxy of it in a dialog across the
screen. Selecting an object edits it **in place**; the object/type selector opens
**from the object** rather than from a detached menu; you scrub by dragging the
playhead on the timeline directly; a style change **auto-applies** with no separate
"use it" step. The gap between intent and effect is kept as small as the medium
allows — ideally you are touching the result, and it responds under your finger.

This is the on-screen face of the engineering truth that
[the code is the single source of truth](engineering-principles.md): every direct
manipulation rewrites the user's source and re-bakes, so manipulating the view and
editing the "real" thing are the same act. When adding an interaction, prefer the
in-place, on-the-object form over a remote control for it.
→ [0040](decisions/0040-direct-manipulation-rewrites-source.md),
[0041](decisions/0041-in-place-object-selector.md),
[0039](decisions/0039-pointer-capture-scrubbing.md),
[0045](decisions/0045-style-tab-two-pane-auto-apply.md),
[0070](decisions/0070-inspector-in-the-row.md),
[0083](decisions/0083-chained-animate-inspector.md)

### 7. Protect the newcomer; never intimidate
The audience is teenagers who may never have coded, so the interface optimises for
*not* intimidating or annoying them. Feedback is **immediate and legible** — a
WYSIWYG preview, auto-apply with no separate "use it" step — so the person always
sees the result of what they just did, and never has to wonder whether it worked.
Nothing demands attention it hasn't earned: the screen stays uncluttered, what's
advanced is shown only when it's reached for, interruptions are rare and calm, and
sound is gentle and gesture-gated. A newcomer should never feel the tool is judging
them, testing them, or asking too much — the default posture is *encouraging*. The
felt result is that it is safe to try things.

(The server-side machinery that keeps interruptions rare — fixed nudge rules, quiet
hours, caps — is [engineering principle 6](engineering-principles.md); this principle
is how the restraint *reads* on screen.)
→ [0045](decisions/0045-style-tab-two-pane-auto-apply.md),
[0048](decisions/0048-layered-editor-sound.md)

### 8. Never lose the user's work
Whatever the user has made is **always still there**. Work started before signing in
is kept and carried into their account; switching tabs, dropping connection, or
coming back days later finds the scene as they left it; nothing they began silently
disappears, and no concurrent save clobbers another. The point is felt, not
technical: because the tool will not punish them by dropping what they did, it is
always safe to experiment — which is the ground every other principle here stands on.

(The optimistic-concurrency and adopt-on-sign-in machinery that
delivers this promise is [engineering principle 8](engineering-principles.md).)
→ [0005](decisions/0005-scene-saves-json-optimistic-concurrency.md),
[0012](decisions/0012-visitor-id-adopt-on-sign-in.md)

---

## Guidelines for contributors

Concrete rules that follow from the principles above. (For the *mechanics* behind
them — the frame-clock, pointer-capture, and shared-primitive rules — see
[the editor guidelines](engineering-principles.md) in the engineering doc; a motion
bug is usually an engineering bug.)

### Motion & feel
- **Animate state changes; never cut them in.** A new or changed on-screen element
  eases in by position/size/opacity/colour rather than popping; a thing that leaves
  eases out. (Principles 2, 3.)
- **Every eased reveal ships with a `@media (prefers-reduced-motion: reduce)` instant
  path.** The eased path is the default, the instant path is the accessible fallback,
  and both are first-class — route the decision through one shared `still()` check,
  not a per-surface media query. (Principle 2; → [0047](decisions/0047-shared-ui-primitives.md).)
- **Prefer "slide/grow from its origin" over "fade in place."** If an element has a
  source — the control that opened it, the edge it enters from — animate *from* there.
  (Principle 3; → [0041](decisions/0041-in-place-object-selector.md),
  [0042](decisions/0042-sliding-filmstrip-shell.md).)

### Sound & delight
- **Wire a sound into affirmative interactions by default.** Pass the shared `sound`
  hook when you build a control; don't ship a new interactive primitive silent unless
  there's a reason. (Principle 4; → [0048](decisions/0048-layered-editor-sound.md).)
- **Keep flourishes subtractive.** Tune a glow/particle/bounce *down* until it's
  almost subliminal. If a reviewer notices the effect before they notice what it's
  marking, it's too loud. (Principle 4.)

### Consistency
- **Reach for a shared primitive before a bespoke one.** The feel stays coherent only
  because a small vocabulary of components (the segmented switch, the sliding
  filmstrip, the inspector band / `AxisReveal` drawer selector) is reused and varied by `--variant`, not reinvented per
  surface. See the [reusable components](ui/components/README.md) section.
  → [0047](decisions/0047-shared-ui-primitives.md)
