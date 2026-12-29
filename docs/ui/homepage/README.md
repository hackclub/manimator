<!-- sources: app/views/pages/home.html.erb, app/javascript/controllers/particles_controller.js, app/javascript/controllers/pi_controller.js, app/javascript/controllers/sound_controller.js, app/helpers/pages_helper.rb, app/helpers/onboarding_helper.rb, app/assets/stylesheets/landing.css, app/assets/stylesheets/application.css -->
# The homepage

The public landing page at `/` (`PagesController#home`, `app/views/pages/home.html.erb`). It is the first thing a 13–18-year-old sees, before they sign up and before the narrative [onboarding story](../onboarding/README.md). Its whole job is to make one promise land — *make a 3Blue1Brown-style math video out of a few lines of code, and we mail you a prize for free* — and to make that promise feel playful enough to try. Every heading, prize, mascot and section is quietly a toy: the page teaches "this is a hands-on, musical, friendly place" by letting you touch it.

The controller is empty on purpose — the page is static HTML plus a swarm of small, decorative Stimulus controllers. There is no CSS build; the styles are hand-written in `app/assets/stylesheets/application.css` (base, hero, nav, sections, FAQ) and `landing.css` (the "how it works" toys, prizes, Hack Club table, footer). See [ADR-0027](/kb/decisions/0027-handwritten-css-propshaft).

![The hero on load: the Hack Club × 3Blue1Brown lockup, the dates line, the Manimator wordmark formed from drifting strokes, two CTAs, and π in the corner.](images/hero.png)

## The hero

The hero (`#hero.hero`, `data-controller="particles pi"`) is the pitch. Reading down `.hero__center`:

- A **lockup** (`.lockup`) — the Hack Club icon and wordmark, an italic `×`, then the 3Blue1Brown logo and name. This is the credibility badge: a known YouTube name standing behind the program.
- A **dates line** (`.hero__dates`): *"Starts Friday, November 6. For teenagers 13–18, anywhere in the world. It's free."* The three things a visitor needs to self-qualify, in one breath.
- The **title** (`h1.hero__title`, `data-particles-target="title"`) — the word *Manimator*, which the particle field forms (below).
- The **lede** (`.hero__lede`) — the promise in plain words, deliberately low-jargon: *"Make a short math video out of code… Work on it for a few hours, and we mail you a prize for free."*
- Two **CTAs** (`.hero__ctas`): a primary `Start animating →` and a ghost `See how it works`. Both the primary button here and the one in the footer/menu point at `start_path`, which is `onboarding_path` — there is no separate "sign up" page; every call to action drops you into the onboarding pledge (`PagesHelper#start_path`).

All of this sits above `canvas.hero__canvas`, which fills the section.

## The particle wordmark

The hero's signature effect lives in `particles_controller.js`. About 2,400 short ink strokes drift through a flow field and settle into the rasterised shape of the *Manimator* wordmark (`build()` draws the word to an offscreen canvas in Computer Modern italic and samples its filled pixels as particle homes). Trails fade toward the section's own background colour, so the strokes read as handwriting still wet on the page — a direct nod to manim's own aesthetic.

It is built to be poked:

- **Hover** stirs the field; before the first click the nearest letter stretches toward the pointer like a pulled string (`reach`, `setLean`), and clicking `snap`s it back with a note.
- **Click** anywhere else scatters every stroke outward (`scatter` → `burst`). The first click is also what unlocks audio in the browser.
- After that first click the title becomes a harp: the pointer crossing each letter rings it in its own manim colour and plays its note (`strum`, `RING_COLORS`).
- **Press and hold** charges — strokes spiral in under the pointer while a tone rises (`charge`, `sfx.hum`); release bursts them further the longer you held. Hold *past* full and it wails like a siren and `detonate`s: a white flash (`.hero__flash`), a shockwave, and the page shakes.

The intent is discovery, not instruction: nobody is told to hold the title down, but the ones who do get rewarded, and that single moment of "wait, I can *break* this?" is the emotional hook that a math site rarely earns.

## π, the mascot

In the corner of the hero (`.hero__foot`) stands π, the pi-creature mascot, with a speech `.bubble` (`pi_controller.js`, `data-pi-variant-value="hero"`). It is wired to the particle field through Stimulus events: the hero dispatches `particles:hover`, `particles:scatter`, `particles:alarm` and `particles:boom`, and π reacts — idling and waving on its own timer, looking *surprised* when you scatter the strokes, nervous (*"Uh. You can let go now. Please let go."*) while a charge becomes a siren, dazed after a detonation. Poke it (`click->pi#poke`) and it hops and cycles one-liners (`LINES`). π gives the page a face and a voice, and turns the abstract particle physics into a character responding to you.

## Navigation and sound

`.hero__nav` carries the credit line, anchor links to *how it works / prizes / faq*, a `sign in` link (again → onboarding), and two pills. On narrow screens the `wide-only` links are hidden and a single `menu` pill opens a full-screen `.menu` panel (`menu_controller.js`); `narrow-only`/`wide-only` flip at the 720px breakpoint.

The `sound on` pill toggles a soft piano bed that plays under the whole page (`sound_controller.js`). Sound is **on by default** but gesture-gated: nothing plays until the visitor's first click, tap or keypress, because browsers only allow audio after a gesture, and the preference is remembered per browser. The music even carries across to the next page instead of restarting. This is the landing-page face of the same policy documented in [ADR-0048](/kb/decisions/0048-layered-editor-sound), drawing on the soundtrack pipeline in [ADR-0049](/kb/decisions/0049-soundtrack-pipeline). Almost every interactive element on the page makes its own small sound — this is a site you play by ear as much as by eye.

## How it works: a path π walks

![The 'How it works' section: four beats linked by a single inked line that π walks down as you scroll, starting with the fanned question cards.](images/how-it-works.png)

`#how-it-works` is the heart of the explanation — four **beats** (`.beat`, alternating `.beat--flip`) that answer "what will I actually do?". A single SVG line is drawn down through all four pictures, and π walks it as you scroll (`walk_controller.js`): the ink fills in only as far down as π has reached, with soft footsteps and a bell at each stop. The line is coloured with the manim blue→green→yellow→red gradient, tying the whole section to the brand palette.

Each beat's picture is itself a working toy, so the explanation is a demo:

1. **Pick a question** — a fan of three question cards (`.deck`, `deck_controller.js`); click one and the front card goes to the back. The copy promises `Proof.questions.size` questions to pick from (`config/demo_questions.yml`, [ADR-0009](/kb/decisions/0009-authored-content-in-files)).
2. **You write the code, and it plays as a video** — a miniature `scene.py` (`.code`, `scrub_controller.js`): drag the radius sideways or arrow-key it and the circle grows; tap the colour word and the dot changes, each change plucking a note. It is the real editor's pointer-capture scrubbing in miniature ([ADR-0039](/kb/decisions/0039-pointer-capture-scrubbing)), and it demonstrates the pitch's key reassurance — *you don't need to know how to code yet; change a number and press play*.
3. **Send it in. Your hours add up.** — an hours chart (`.hours`, `hours_controller.js`): slide along and the curve fills, prizes ticking off as you pass the hours they take. This introduces the core mechanic — the site tracks your time, a real person watches the finished video, and hours bank toward prizes.
4. **Get a prize, free** — a shelf (`.shelf`) of four sample prizes.

## The prizes

![The prizes grid rising into view, each tile a tilted card showing the item and the hours it takes, colour-coded green/yellow/red.](images/prizes.png)

`#prizes` lays out the real prize list as a grid of tilted cards (`.prizes`, each a `_prize.html.erb` partial). The first time it scrolls into view the whole grid rises in one tile at a time, a climbing note each (`rise_controller.js`, `.is-waiting`→`.is-risen`). Each `.prize` is a `chime`-wired button: press it and it hops and sounds a note — the Chunky Pi Plushie squeaks (`prize[:kind] == "plushie"`).

The prize list comes from `PagesHelper#landing_prizes`, a curated slice of the full onboarding `PRIZES` (`LANDING_PRIZE_IDS`). Each card shows the item and, crucially, **how many hours of work it takes**, colour-coded by `prize[:color]` — green (≤4 h), yellow (≤20 h), red (beyond). This is the framing that makes the offer feel fair rather than too-good-to-be-true: a postcard is one hour, an iPad is 75. The section closes by naming how many prizes there are in total (`OnboardingHelper::PRIZES.size`) and promising the rest after sign-up — the prize wall is also the conversion lever.

## Made by Hack Club

`.hc` grounds the program in its community: a short paragraph about [Hack Club](https://hackclub.com/) beside a table of three real hackathon photos (`.print`, `prints_controller.js`) that drop onto the table the first time you scroll to them, with Hack Club stickers scattered over them. Click a photo to bring it to the front. The message is that signing up isn't just for a prize — it's a way into a worldwide group of teenagers who build things, with a Slack link to prove it.

## FAQ and the closing footer

`#faq` is a stack of native `<details>` (`.faq`, one open by default); each plays a chime as it opens (`chime_controller.js`). The questions pre-empt the real blockers a teenager hesitates on — *Who can join? Does it cost anything? I've never written code. What's Slack?*

The `footer` closes with a second, friendlier call: *"Your turn."*, another `Start animating →`, and a **choir** of four πs you can click to sing (`.choir__pi`, each a `chime` bell at a different pitch and hue). Behind it a live vector field drifts and swirls under the pointer (`field_controller.js`, including `click->field#poke` ripples) — the very same field π lands in at the start of the onboarding story, so the homepage ends by handing you visually into what comes next.

## Motion, sound and accessibility

The page leans hard on motion and sound. Sound never starts without a gesture and is remembered off per browser. Motion honors `prefers-reduced-motion: reduce` throughout via `@media (prefers-reduced-motion: reduce)` and `editor/reduced_motion.js`: the prize grid and dropped photos appear directly, `particles_controller.js` renders a static settled frame without running its RAF loop or detonation shake, `walk_controller.js` and `field_controller.js` skip continuous motion loops, and `pi_controller.js` skips its idle wave and hop. Section headings write themselves in like manim's `Write()` when scrolled into view (`write_controller.js`), and a thin `.progress` bar (`progress_controller.js`) tracks scroll depth along the top edge.

Responsive behaviour hinges on one 720px breakpoint: `wide-only`/`narrow-only` swap the inline nav for the `menu` pill, the beats stack vertically (`.beat` goes `flex-direction: column`), the decorative walk line and walking π are `wide-only` and drop out entirely, and the lockup clamps down to stay on one line. Gutters and type sizes are fluid `clamp()`s throughout, so the layout breathes between phone and wide desktop without extra breakpoints.

![The hero on a phone: the lockup stays on one line, the inline nav collapses to a single 'menu' pill, and the CTAs stack.](images/hero-mobile.png)

## Purpose

The public entry page at `/` exists to convert curious 13–18-year-olds into starting `/start` by letting them *feel* the product — code-driven 3Blue1Brown-style math animation, playful sound, and free Hack Club prizes — before asking for a sign-up. Its visual design pairs calm dark Manim typography with tactile interactive toys (particle wordmark, walking π, live radius/color scrub, prize wall) so craft communicates the promise without explanatory walls of prose.

## Expected User Interactions

- **Hero & wordmark:** hover stirs/stretches strokes; click unlocks Web Audio and scatters strokes (becoming a musical harp on hover); press-and-hold charges and detonates with a flash/shockwave; poke π for hops and cycling lines.
- **Navigation & sound:** inline anchor links (`how it works`, `prizes`, `faq`), `sign in`, and `sound on` pill on wide viewports; collapses to a `menu` dialog overlay below `720px`. Sound stays gesture-gated and remembers preference.
- **Interactive beats:** click `.deck` cards to cycle questions; drag/arrow-key the mini `scene.py` radius and tap its color word; scrub the `.hours` curve to preview prize milestones; click `.prize` tiles, `.print` photos, `<details>` FAQ rows, and the footer π choir.
- **Accessibility & states:** honors `prefers-reduced-motion: reduce` (static particles, no shake/idle loops, instant reveals) and avoids horizontal overflow on narrow phones.
- **Scope boundaries:** no authoring, account state, or scene saving occurs on `/`; every primary CTA routes into `/start`.

## Decision Log

- **2026-12-26:** Hand-write scoped CSS via Propshaft (`application.css` + `landing.css`) with no CSS build step ([ADR-0027](/kb/decisions/0027-handwritten-css-propshaft)).
- **2026-12-26:** Gesture-gate the persistent ambient soundtrack and UI chimes so audio feels playful without violating browser autoplay policies ([ADR-0048](/kb/decisions/0048-layered-editor-sound), [ADR-0049](/kb/decisions/0049-soundtrack-pipeline)).
- **2026-12-26:** Drive question count and prize tiers from repo-authored YAML/helpers rather than database tables ([ADR-0009](/kb/decisions/0009-authored-content-in-files)).
- **2026-12-26:** Added standardized `Purpose`, `Expected User Interactions`, and `Decision Log` sections per the `spec` Standard Base Spec.
