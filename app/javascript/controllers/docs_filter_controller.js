import { Controller } from "@hotwired/stimulus"

// The filter at the top of the docs pane: shows the recipes whose title or description has every word typed.
export default class extends Controller {
  static targets = ["input", "item", "group", "none"]

  filter() {
    const words = this.inputTarget.value.toLowerCase().split(/\s+/).filter(Boolean)
    let shown = 0
    for (const item of this.itemTargets) {
      item.hidden = !words.every(w => item.dataset.words.includes(w))
      if (!item.hidden) shown++
    }
    for (const group of this.groupTargets) group.hidden = !group.querySelector("[data-docs-filter-target=item]:not([hidden])")
    if (this.hasNoneTarget) this.noneTarget.hidden = shown > 0
  }
}
