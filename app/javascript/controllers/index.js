// Import and register all your controllers from the importmap via controllers/**/*_controller
import { application } from "controllers/application"
import { eagerLoadControllersFrom } from "@hotwired/stimulus-loading"
eagerLoadControllersFrom("controllers", application)

// The idea-step gallery's controllers (ideas-genN) live outside the eager tree, each imported only when its own page
// (/start/ideas/N) is on. Not stimulus-loading's lazyLoadControllersFrom: that one tries every controller name on the
// page it doesn't know yet, so each page asked for a dozen "ideas_gen/…" modules that don't exist.
function loadIdeasGen() {
  for (const { dataset: { controller } } of document.querySelectorAll('[data-controller^="ideas-gen"]')) {
    if (application.router.modulesByIdentifier.has(controller)) continue
    import(`ideas_gen/${controller.replaceAll("-", "_")}_controller`).then(module => {
      // Asked again: turbo:load can come while the first import's on its way, and registering twice connects it twice
      if (!application.router.modulesByIdentifier.has(controller)) application.register(controller, module.default)
    })
  }
}
loadIdeasGen()
document.addEventListener("turbo:load", loadIdeasGen)
