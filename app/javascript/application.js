// Configure your import map in config/importmap.rb. Read more: https://github.com/rails/importmap-rails
import "analytics"
import "@hotwired/turbo-rails"
import "controllers"

import { audio } from "audio"
import { sfx } from "sfx"

// Buttons click: a tock when pressed and a pluck when let go (the squash and bounce are in application.css). Buttons
// with a sound of their own, like Start animating's sparkle, keep just theirs.
const PRESSABLE = ".btn, .btn-sm, .btn-md, .btn-xs, .pill, .resume__open"
let held = null
addEventListener("pointerdown", e => {
  const button = e.target.closest?.(PRESSABLE)
  if (!button || button.disabled || button.dataset.action?.includes("sound#")) return
  held = button
  if (audio.unlock()) sfx.press()
}, true)
addEventListener("pointerup", e => {
  if (held?.contains(e.target) && audio.unlock()) sfx.release()
  held = null
}, true)
