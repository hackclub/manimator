import { Controller } from "@hotwired/stimulus"

// One scene built in steps (/docs/2, and the third layout of the editor's docs pane). Picking a step hands its code to the stage beside the list
// (docs_live_controller), which plays from the lines that step adds.
export default class extends Controller {
  static targets = ["rung", "live", "lines", "seconds"]

  pick({ currentTarget }) {
    this.rungTargets.forEach(r => r.setAttribute("aria-pressed", r === currentTarget))
    this.liveTarget.dataset.docsLiveCodeValue = currentTarget.dataset.code
  }

  // The stage finished baking: how long the scene is at this step
  baked({ detail: { seconds, lines } }) {
    if (!this.hasSecondsTarget) return
    this.secondsTarget.textContent = Math.round(seconds)
    this.linesTarget.textContent = lines
  }
}
