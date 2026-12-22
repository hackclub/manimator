import { Controller } from "@hotwired/stimulus"

// Generation 17 of the idea step (/start/ideas/17, onboarding/ideas.html.erb). No sketches and no what-ifs: the
// questions are the proof questions (config/demo_questions.yml), and what plays when you pick one is its real manim
// scene (config/demos/<slug>.yml), live like a docs example, so its yellow number drags. Each card plays its scene
// too, small and sped up, baked one after another in the page's Python worker and kept, so a card you come back to
// plays at once. The scene sets the problem up
// and stops on the question; your video is the answer. The way out opens that scene in the editor, which needs you
// signed in. Nothing else is saved.
import { Renderer } from "editor/renderer"
import { bake, forget } from "docs/engine"
import { parse, source } from "docs/code"

const FAST = 3 // a card plays its scene this many times faster, so you see the whole problem in about ten seconds
const HOLD = 1.5 // seconds a card holds its last frame before it plays again
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" })[c])

export default class extends Controller {
  static targets = ["stage", "question", "questions", "portrait", "text", "choices"]
  static values = { poses: Object }

  connect() {
    this.all = JSON.parse(this.questionsTarget.textContent)
    this.live = this.stageTarget.querySelector("[data-controller=docs-live]")
    this.order = this.deal()
    this.offset = 0
    this.stores = new Map() // slug → the baked scene, kept for the cards
    this.cards = [] // the cards on screen: { q, renderer, t0 }
    this.tick = this.tick.bind(this)
    this.raf = requestAnimationFrame(this.tick)
    this.choose()
  }

  disconnect() {
    cancelAnimationFrame(this.raf)
    this.clearCards()
  }

  clearCards() {
    this.cards.forEach(card => forget(card))
    this.cards = []
  }

  // A card's scene: baked now unless it already was.
  play(q, canvas, wait) {
    const card = { q, renderer: new Renderer(canvas), t0: null, wait }
    const w = Math.max(1, Math.floor(canvas.clientWidth))
    card.renderer.resize(w, Math.floor(w * 9 / 16))
    this.cards.push(card)
    if (this.stores.has(q.slug)) { wait.hidden = true; return }
    bake(card, source(q.name, parse(q.code)), {
      done: store => { this.stores.set(q.slug, store); wait.hidden = true },
      error: () => { wait.textContent = "This one would not draw." },
    })
  }

  // Every card's frame for now: its scene from the start, FAST times as fast, held at the end, then again.
  tick(now) {
    this.raf = requestAnimationFrame(this.tick)
    for (const card of this.cards) {
      const store = this.stores.get(card.q.slug)
      if (!store?.length) continue
      card.t0 ??= now
      const seconds = store.length / store.fps
      const t = ((now - card.t0) / 1000 * FAST) % (seconds + HOLD * FAST)
      const frame = Math.min(store.length - 1, Math.floor(t * store.fps))
      if (frame === card.frame) continue
      card.frame = frame
      card.renderer.draw(store.frames[frame], store.strings, store.background, { hoverLine: null, cursorLine: null })
    }
  }

  // Every question once, in an order where the four on a page come from different areas when they can.
  deal() {
    const piles = new Map()
    for (const q of [...this.all].sort(() => Math.random() - .5)) piles.set(q.area, [...(piles.get(q.area) ?? []), q])
    const order = []
    while (piles.size) {
      const areas = [...piles.keys()].sort((a, b) => piles.get(b).length - piles.get(a).length).slice(0, 4)
      for (const area of areas) {
        order.push(piles.get(area).pop())
        if (!piles.get(area).length) piles.delete(area)
      }
    }
    return order
  }

  say(words, pose = "speaking") {
    this.portraitTarget.innerHTML = `<img src="${this.posesValue[pose]}" alt="">`
    this.textTarget.textContent = words
  }

  // Four questions to choose from.
  choose(again = false) {
    this.stageTarget.hidden = true
    const shown = [0, 1, 2, 3].map(i => this.order[(this.offset + i) % this.order.length])
    this.say(again ? "Which one, then?" : "Pick a question you would like to know the answer to. Each card plays its problem.", again ? "speaking" : "happy")
    const el = this.choicesTarget
    el.className = "pick__choices pick__choices--four"
    el.innerHTML = shown.map((q, i) => `<button type="button" class="pick__card pick__card--scene" style="--i:${i}">
      <span class="pick__card-screen"><canvas></canvas><span class="pick__card-wait">Drawing…</span></span>
      <span class="pick__card-title">${esc(q.question)}</span></button>`).join("") +
      `<div class="pick__row"><button type="button" class="story__choice" data-more>Show me four more</button>
       <span class="pick__note">${this.all.length} questions</span></div>`
    this.clearCards()
    el.querySelectorAll(".pick__card").forEach((button, i) => {
      this.play(shown[i], button.querySelector("canvas"), button.querySelector(".pick__card-wait"))
      button.addEventListener("click", () => this.show(shown[i]))
    })
    el.querySelector("[data-more]").addEventListener("click", () => { this.offset = (this.offset + 4) % this.order.length; this.choose(true) })
  }

  // The question's scene, playing.
  show(q) {
    this.picked = q
    this.clearCards()
    this.questionTarget.textContent = q.question
    this.live.dataset.docsLiveNameValue = q.name
    this.live.dataset.docsLiveRecipeValue = q.slug
    this.live.dataset.docsLiveCodeValue = q.code
    this.stageTarget.hidden = false
    this.element.scrollTo({ top: 0 })
    this.say("Here is the problem. Drag the yellow number to change it. Your video is the answer.")
    const el = this.choicesTarget
    el.className = "pick__choices"
    el.innerHTML = `<div class="pick__row"><button type="button" class="story__choice pick__go" data-go>I'll answer this one</button>
      <button type="button" class="story__choice" data-back>Pick another</button></div>`
    el.querySelector("[data-go]").addEventListener("click", () => this.take())
    el.querySelector("[data-back]").addEventListener("click", () => this.choose(true))
  }

  // Yours: the scene opens in the editor as it is now, with your number in it.
  take() {
    this.say("That is your video. It opens with this scene, and the rest is you working out the answer and showing it.", "happy")
    const el = this.choicesTarget
    el.innerHTML = `<div class="pick__row"><button type="button" class="story__choice pick__go" data-open>Open it in the editor</button>
      <button type="button" class="story__choice" data-back>Pick another</button></div>`
    el.querySelector("[data-open]").addEventListener("click", () => this.live.querySelector(".live__open").click())
    el.querySelector("[data-back]").addEventListener("click", () => this.choose(true))
  }
}
