// A tiny DOM-element helper shared across the editor: make an element, and optionally set its class and text.
export function el(tag, className, text) {
  const e = document.createElement(tag)
  if (className) e.className = className
  if (text != null) e.textContent = text
  return e
}
