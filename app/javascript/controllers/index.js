// Import and register all your controllers from the importmap via controllers/**/*_controller
import { application } from "controllers/application"
import { eagerLoadControllersFrom, lazyLoadControllersFrom } from "@hotwired/stimulus-loading"
eagerLoadControllersFrom("controllers", application)
// The idea-step gallery controllers (ideas-genN) live outside the eager tree and load only when their page renders
// one (importmap: pin_all_from "app/javascript/ideas_gen", under: "ideas_gen"). The lazy loader turns a DOM name like
// "ideas-gen17" into the specifier "ideas_gen/ideas_gen17_controller" (hyphens→underscores), matching the pin.
// Already-eager controllers are skipped by the lazy loader.
lazyLoadControllersFrom("ideas_gen", application)
