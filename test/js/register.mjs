// Installs loader.mjs so `node --import ./test/js/register.mjs --test …` resolves the editor's
// importmap names (editor/…, controllers/…, etc.) during tests.
import { register } from "node:module"
register("./loader.mjs", import.meta.url)
