import { Controller } from "@hotwired/stimulus"

// The /kb viewer's commenting (KbController). Select text in a document → a floating "comment" button → a composer;
// the note is posted to the inbox file Claude reads. Existing comments show in the right rail and highlight the text
// they quote. Dev-only, like the whole /kb route.
export default class extends Controller {
  static targets = ["content", "list"]
  static values = { path: String, listUrl: String, postUrl: String }

  connect() {
    this.onUp = () => this.onSelect()
    this.contentTarget.addEventListener("mouseup", this.onUp)
    this.contentTarget.addEventListener("keyup", this.onUp)
    // selectionchange is the only selection signal touch devices emit — there is no `mouseup` for a long-press
    // text selection on mobile, so the button must be driven from here too. Hide it the instant the selection
    // collapses; show it once the selection settles (debounced), which covers both desktop drag and touch handles.
    this.onChange = () => {
      if (!this.hasSelectionInside()) return this.hideButton()
      clearTimeout(this.selTimer)
      this.selTimer = setTimeout(() => this.onSelect(), 220)
    }
    document.addEventListener("selectionchange", this.onChange)
    this.load()
  }

  disconnect() {
    this.contentTarget.removeEventListener("mouseup", this.onUp)
    this.contentTarget.removeEventListener("keyup", this.onUp)
    document.removeEventListener("selectionchange", this.onChange)
    clearTimeout(this.selTimer)
    this.button?.remove()
    this.composer?.remove()
  }

  // ── Existing comments ───────────────────────────────────────────────────────────────────────────────────────
  async load() {
    try {
      const url = new URL(this.listUrlValue, location.origin)
      url.searchParams.set("path", this.pathValue)
      const comments = await (await fetch(url, { headers: { Accept: "application/json" } })).json()
      this.render(comments)
    } catch { /* leave the empty state */ }
  }

  render(comments) {
    this.contentTarget.querySelectorAll("mark.kb-hl").forEach(m => m.replaceWith(...m.childNodes))
    if (!comments.length) {
      this.listTarget.innerHTML = `<p class="kb__comments-empty">No comments on this page yet.</p>`
      return
    }
    this.listTarget.replaceChildren(...comments.map(c => this.card(c)))
    comments.forEach(c => c.quote && c.status === "open" && this.highlight(c))
  }

  card(c) {
    const el = document.createElement("div")
    el.className = `kb__comment kb__comment--${c.status}`
    el.dataset.id = c.id
    const when = c.created_at ? new Date(c.created_at).toLocaleString() : ""
    el.innerHTML = `
      ${c.quote ? `<blockquote class="kb__comment-quote"></blockquote>` : ""}
      <p class="kb__comment-body"></p>
      <div class="kb__comment-meta">
        <span>${c.status === "resolved" ? "✓ resolved" : (c.heading ? "§ " + esc(c.heading) : "")}</span>
        <span>${esc(when)}</span>
      </div>`
    if (c.quote) el.querySelector(".kb__comment-quote").textContent = c.quote
    el.querySelector(".kb__comment-body").textContent = c.body
    el.addEventListener("click", () => this.scrollToMark(c.id))
    return el
  }

  highlight(c) {
    highlightQuote(this.contentTarget, c.quote, c.id)
  }

  scrollToMark(id) {
    const mark = this.contentTarget.querySelector(`mark.kb-hl[data-id="${id}"]`)
    if (!mark) return
    mark.scrollIntoView({ behavior: "smooth", block: "center" })
    mark.classList.add("kb-hl--flash")
    setTimeout(() => mark.classList.remove("kb-hl--flash"), 1200)
  }

  // ── Selecting text → the comment button ─────────────────────────────────────────────────────────────────────
  hasSelectionInside() {
    const s = getSelection()
    if (!s || s.isCollapsed || !s.rangeCount) return false
    const r = s.getRangeAt(0)
    return this.contentTarget.contains(r.commonAncestorContainer) && s.toString().trim().length > 0
  }

  onSelect() {
    if (!this.hasSelectionInside()) return this.hideButton()
    const sel = getSelection(), range = sel.getRangeAt(0)
    const { anchor, heading } = nearestHeading(range.startContainer, this.contentTarget)
    // Snapshot everything the composer needs while the selection is still live: tapping the button (especially on
    // a touch screen) can collapse the selection before the composer gets to read it.
    this.selection = { quote: sel.toString().trim(), anchor, heading, rect: range.getBoundingClientRect() }
    this.showButton(this.selection.rect)
  }

  showButton(rect) {
    if (!this.button) {
      this.button = document.createElement("button")
      this.button.type = "button"
      this.button.className = "kb__add"
      this.button.textContent = "💬 Comment"
      this.button.addEventListener("mousedown", e => e.preventDefault()) // keep the selection on desktop
      this.button.addEventListener("click", () => this.openComposer())
      document.body.append(this.button)
    }
    // The button is centred on its left edge (CSS translateX(-50%)); keep that centre on screen, and drop it
    // below the selection when there's no room above (a selection near the top of a phone viewport).
    const cx = Math.min(Math.max(rect.left + rect.width / 2, 52), innerWidth - 52)
    const top = rect.top > 44 ? rect.top - 40 : rect.bottom + 8
    this.button.style.top = `${scrollY + top}px`
    this.button.style.left = `${scrollX + cx}px`
    this.button.hidden = false
  }

  hideButton() { if (this.button) this.button.hidden = true }

  // ── The composer ────────────────────────────────────────────────────────────────────────────────────────────
  openComposer() {
    const snap = this.selection
    if (!snap || !snap.quote) return
    const { quote, anchor, heading, rect } = snap
    this.hideButton()
    this.composer?.remove()

    const box = this.composer = document.createElement("form")
    box.className = "kb__composer"
    box.innerHTML = `
      <blockquote class="kb__composer-quote"></blockquote>
      <textarea class="kb__composer-text" rows="3" placeholder="Leave a note for Claude…"></textarea>
      <div class="kb__composer-row">
        <span class="kb__composer-ctx">${heading ? "§ " + esc(heading) : ""}</span>
        <span>
          <button type="button" class="kb__btn kb__btn--ghost" data-cancel>Cancel</button>
          <button type="submit" class="kb__btn">Comment</button>
        </span>
      </div>`
    box.querySelector(".kb__composer-quote").textContent = quote.length > 220 ? quote.slice(0, 220) + "…" : quote
    box.style.top = `${scrollY + rect.bottom + 8}px`
    box.style.left = `${scrollX + Math.max(12, Math.min(rect.left, innerWidth - 332))}px`
    document.body.append(box)
    const text = box.querySelector("textarea")
    text.focus()
    box.querySelector("[data-cancel]").addEventListener("click", () => this.closeComposer())
    box.addEventListener("submit", e => { e.preventDefault(); this.submit({ quote, anchor, heading, body: text.value }) })
    box.addEventListener("keydown", e => {
      if (e.key === "Escape") this.closeComposer()
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); box.requestSubmit() }
    })
  }

  closeComposer() { this.composer?.remove(); this.composer = null; this.selection = null; getSelection()?.removeAllRanges() }

  async submit({ quote, anchor, heading, body }) {
    body = (body || "").trim()
    if (!body) return
    const token = document.querySelector('meta[name="csrf-token"]')?.content
    const res = await fetch(this.postUrlValue, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": token, Accept: "application/json" },
      body: JSON.stringify({ path: this.pathValue, quote, anchor, heading, body })
    })
    if (!res.ok) { alert("Couldn't save that comment."); return }
    this.closeComposer()
    this.load()
  }
}

const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]))

// The heading (h1–h4 with an id) a node sits under, walking the rendered article in document order.
function nearestHeading(node, root) {
  const heads = [...root.querySelectorAll("h1[id], h2[id], h3[id], h4[id]")]
  let best = null
  for (const h of heads) {
    if (h.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING || h === node || h.contains(node)) best = h
    else break
  }
  return best ? { anchor: best.id, heading: best.textContent.trim() } : { anchor: null, heading: null }
}

function textNodesIn(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const nodes = []
  let n
  while ((n = walker.nextNode())) nodes.push(n)
  return nodes
}

// Wrap the first occurrence of `quote` in <mark> — even when it spans inline markup (<em>, <code>, links) and even
// when markdown's source line-wraps left newlines in the text that the browser collapsed to spaces at selection time.
// Match on whitespace-normalized text, keep a map back to original offsets, then wrap each text node's slice (a
// single-text-node surroundContents is always valid).
function highlightQuote(root, quote, id) {
  const needle = (quote || "").replace(/\s+/g, " ").trim()
  if (!needle) return false
  const nodes = textNodesIn(root)
  let orig = ""
  const spans = nodes.map(node => { const start = orig.length; orig += node.nodeValue; return { node, start, end: orig.length } })
  // normalized text + a map from each normalized char index to its original index
  let norm = "", prevWs = false
  const map = []
  for (let i = 0; i < orig.length; i++) {
    if (/\s/.test(orig[i])) { if (prevWs) continue; norm += " "; map.push(i); prevWs = true }
    else { norm += orig[i]; map.push(i); prevWs = false }
  }
  const k = norm.indexOf(needle)
  if (k < 0) return false
  const from = map[k], to = map[k + needle.length - 1] + 1
  for (const s of spans) {
    const a = Math.max(from, s.start), b = Math.min(to, s.end)
    if (b <= a) continue
    const r = document.createRange()
    r.setStart(s.node, a - s.start)
    r.setEnd(s.node, b - s.start)
    const mark = document.createElement("mark")
    mark.className = "kb-hl"
    mark.dataset.id = id
    try { r.surroundContents(mark) } catch { /* node already re-wrapped: skip */ }
  }
  return true
}
