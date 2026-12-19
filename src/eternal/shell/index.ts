// Core's shell layer: marks, the living orb, Orbit and the Activities panel (1.2.0).
import { useStore } from "../../store";
import { watchRuntimeIcon } from "./icons";
import { coreMarksOn } from "./marks";
import { watchOrbit } from "./orbit";

/** Aster mode as a class on <html>: Core's look in theme.css and shell.css steps aside under it. */
function applyMarks() {
  document.documentElement.classList.toggle("core-aster-mode", !coreMarksOn());
}

export function watchShell() {
  applyMarks();
  useStore.subscribe(applyMarks);
  watchOrbit();
  watchRuntimeIcon();
}
