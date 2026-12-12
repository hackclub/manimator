// Configure your import map in config/importmap.rb. Read more: https://github.com/rails/importmap-rails
import "analytics"
import "@hotwired/turbo-rails"
import "controllers"

import { audio } from "audio"
import { sfx } from "sfx"
import { play } from "editor/sounds"

// Buttons click: a tock when pressed and a pluck when let go (the squash and bounce are in application.css). Buttons
// with a sound of their own, like Start animating's sparkle, keep just theirs. In the editor (.app), where you sit for
// hours, they whisper, as its own sounds do (editor/sounds.js).
const PRESSABLE = ".btn, .btn-sm, .btn-md, .btn-xs, .pill, .resume__open"
let held = null
addEventListener("pointerdown", e => {
  const button = e.target.closest?.(PRESSABLE)
  if (!button || button.disabled || button.dataset.action?.includes("sound#")) return
  held = button
  if (audio.unlock()) click(button, "press")
}, true)
addEventListener("pointerup", e => {
  if (held?.contains(e.target) && audio.unlock()) click(held, "release")
  held = null
}, true)

function click(button, kind) {
  if (button.closest(".app")) play("whisper", s => s[kind]())
  else sfx[kind]()
}
