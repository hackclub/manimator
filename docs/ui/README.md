<!-- sources: app/views/pages/home.html.erb, app/controllers/onboarding_controller.rb, app/javascript/controllers/editor_controller.js, app/javascript/controllers/shell_controller.js -->
# The interface

This is the design-and-UX companion to the code: what every surface of Manimator looks like, how it behaves, and *why* it was built that way. Where the [decision log](/kb/decisions/README) records the choices, these guides walk the screens a 13–18-year-old actually touches — captioned with real screenshots.

Read it as a tree. Each area has an **Overview** (its `README`) and, where there's more to say, nested sub-guides. The left nav mirrors this structure; the breadcrumb at the top of every page shows where you are.

## The three surfaces

A new user meets Manimator in order, and the guides follow that arc:

### 1. [The homepage](homepage/README.md) — the promise
The public landing page at `/`. Before any sign-up, it has one job: make the pitch land — *make a 3Blue1Brown-style math video from a few lines of code, and we mail you a prize for free* — and make it feel playful enough to try. A particle wordmark you can play like a harp, π the mascot, a scroll-walked "how it works" path, and the prize wall.

### 2. [The onboarding story](onboarding/README.md) — the pledge
The narrative at `/start`: a guided, chapter-by-chapter story that drops the visitor into π's world, earns a commitment, collects the sign-up, and hands off into the editor. Covered as the whole arc plus deep-dives on the key beats.

- [The hook](onboarding/the-hook.md) — the drop, hello, and first examples
- [Your idea](onboarding/your-idea.md) — picking a question to animate
- [Commit and sign](onboarding/commit-and-sign.md) — the pledge, the prize, the signature

### 3. [The editor](editor/README.md) — the making surface
Everything at `/editor`: a code pane, a live preview, a timeline, and the full-screen panels around them. One Stimulus controller over a server-rendered shell; all the Python and video work runs in the browser. This is the deepest branch:

- [The shell](editor/shell.md) — the sliding filmstrip, node relocation across layouts, the bottom bar
- [Home tab](editor/home.md) — the resume card, other scenes, and 7-day streak panel
- [The timeline](editor/timeline/README.md) → [scrubbing](editor/timeline/scrubbing.md)
- [Objects](editor/objects/README.md) — the left column, the unified object/type selector
- [The inspector](editor/inspector/README.md) — selecting and editing an object in place
- [Style](editor/style/README.md) — fonts, colours, the scrubbable preview
- [Code & docs](editor/code-and-docs/README.md) → [the docs pane & public `/docs`](editor/code-and-docs/docs.md)
- [Export & ship](editor/export-and-ship/README.md) — the proof view, export MP4, and ship-for-review
- [Sound](editor/sound/README.md) — the layered audio and the soundtrack

### 4. Standalone & developer pages
- [Demos catalog & question pages](demos/README.md) — public `/demos` index and live `/demos/:slug` problem/tool scenes
- [Knowledge base viewer (`/kb`)](kb/README.md) — dev-only 3-column docs browser and comment inbox (dual-served at `/~spec/`)

## Across all three — [the reusable components](components/README.md)

Cutting across every surface above is a small set of custom UI primitives that make the [“transition everything” principle](../ui-ux-principles.md) real. The [components section](components/README.md) documents the ones complex or cross-coupled enough that a file-top comment can't carry the story:

- [Segmented switch & pill-thumb](components/segswitch-and-pill-thumb.md)
- [Filmstrip (`reel`)](components/filmstrip.md)
- [Drawer selector (`AxisReveal` + `TimelinePicker`)](components/drawer-selector.md)
- [Docked menu (`InspectorBand` + `OutsideDock`)](components/docked-menu.md)
- [Question picker / FLIP](components/question-picker.md)
- [Dialog (`dialog` — extract-pending)](components/dialog.md)
- [Motion helpers (`reduced_motion.js`, springs, scrub)](components/motion.md)

## How these guides stay honest

Every page, major tab, and complex component spec declares `<!-- sources: ... -->`, `## Purpose`, `## Expected User Interactions`, and `## Decision Log`. Start new guides from [`template.md`](template.md); full maintenance rules live in [MAINTAINING](MAINTAINING.md):

- **Every screenshot is reproducible.** [`screenshots.manifest.json`](screenshots.manifest.json) is the committed shot-list: for each figure, the exact URL, viewport, and setup steps to re-capture it. A screenshot not yet captured renders in the viewer as a labelled *"Screenshot pending"* placeholder (never a broken image) and resolves automatically the moment its PNG lands.
- **Every guide declares its sources.** Each page names the code files it describes (in a `sources:` comment up top); the viewer stamps a freshness footer under the page showing each source file's last commit and date. When the code moves ahead of the prose, the dates make it visible.

> These guides are design documentation, not API docs. They describe intent and behaviour so the *next* change keeps the feel. When you change a surface, update its guide and re-shoot its figures in the same commit.
