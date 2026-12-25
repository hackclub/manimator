# Maintaining these guides

These UI guides describe a moving target. Two things keep them honest as the app changes: a **reproducible screenshot manifest** and a **self-updating source footer**. Both are deliberately low-ceremony — the goal is that keeping a guide current is cheaper than letting it rot.

## The screenshot manifest

Every figure in these guides is listed in [`screenshots.manifest.json`](screenshots.manifest.json). Each entry records exactly how to reproduce the shot:

```json
{
  "surface": "export-and-ship",
  "img": "editor/export-and-ship/images/export-dialog.png",
  "caption": "The export dialog: a Size dropdown, a Frame rate dropdown, and a blue Export MP4 button",
  "url": "/editor?view=code&scene=27",
  "setup": "Wait for the first bake to finish, then click the small Export button under the preview. Capture the whole dialog.",
  "viewport": "desktop",
  "captured": true
}
```

- **`img`** is the path the markdown references (co-located in an `images/` folder beside the guide).
- **`url` / `viewport` / `setup`** are everything needed to re-take it — the same URL, the same window (`desktop` or `mobile`), the same clicks.
- **`captured`** reflects whether the PNG currently exists on disk. `captured_count` / `total_count` at the end of the file summarise coverage.

### Pending shots render cleanly

A manifest entry whose PNG isn't on disk yet is **not** a broken image. The viewer (`KbController#rewrite_refs`) detects the missing file and renders a labelled *"Screenshot pending"* placeholder in its place, keeping the caption. Drop the real PNG into the `images/` folder and the placeholder becomes the screenshot on next load — no markdown change needed.

This means you can write a guide *before* its screenshots exist: reference the images you intend to shoot, and the page reads as a clean set of captioned placeholders until you fill them in.

### Re-shooting

Capture is driven through the preview browser against the local dev server (see the per-shot `setup`). The scene used throughout is **`scene=27` (FeatureDemo)** — a deliberately dense demo scene that exercises most object types. The timeline, objects and inspector figures use a small one instead, `docs/ui/inspector-demo.py`: paste it into a scene of your own, since taking them presses things that change the code. A few practical notes, learned the hard way:

- **Full page loads re-trigger the first-bake shroud** (~15–30s). Switch views by clicking the rail tabs *in-app* rather than navigating `?view=` URLs, and you keep the baked state.
- **`home` and `style` paint immediately**; every other view waits behind the shroud.
- **Scroll-reveal sections** on the homepage (prizes, photos) animate in on first scroll — settle the scroll and wait before capturing, or you catch them mid-fade.
- Sign in first with `GET /dev/sign_in` (dev only).

After a batch, refresh the `captured` flags:

```ruby
# from docs/ui/
ruby -rjson -e 'm=JSON.parse(File.read("screenshots.manifest.json"));
  m["shots"].each{|s| s["captured"]=File.exist?(s["img"])};
  m["captured_count"]=m["shots"].count{|s| s["captured"]}; m["total_count"]=m["shots"].size;
  File.write("screenshots.manifest.json", JSON.pretty_generate(m)+"\n")'
```

## The source footer

Each guide names the code files it documents, in an HTML comment on the first line:

```
<!-- sources: app/views/pages/home.html.erb, app/javascript/controllers/particles_controller.js -->
```

The viewer reads that list and renders a **freshness footer** under the page: each source file with its last commit (short SHA) and date, pulled live from `git log`. Nothing to hand-maintain — when a source file changes, its date moves on its own, so a guide lagging behind its code is visible at a glance.

When you add or split a guide, add its `sources:` line. When you move or rename a source file, update the comment (the footer will show it as missing otherwise).

## The feedback loop

The viewer is commentable (dev only): select any text in a guide and leave a note. Comments append to `tmp/kb_comments.jsonl`, which the next working session reads directly — so "this screenshot is stale" or "this paragraph is wrong now" becomes a worklist item without leaving the page. See [ADR-0069](/kb/decisions/0069-kb-viewer-file-inbox).

## The rule

> When you change a surface, update its guide and re-shoot its figures **in the same commit** — the same discipline the [decision log](/kb/decisions/README) asks for an ADR. The mechanisms above make drift *visible*; they can't fix it for you.
