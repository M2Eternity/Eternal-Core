// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
import { useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { useEveryControl, type Control } from "../components/QuickSettingsControls";
import { openSenseControls, useOpenSense } from "../opensense";
import { provide, withdraw } from "./settings";

/** The quick settings as the pages show them, with nothing on screen: the same controls, so nothing is written twice. */
function Bridge({ changed }: { changed: () => void }) {
  const { controls, keep } = useEveryControl(), page = useRef<HTMLElement>(null);
  // What asks for a second press before doing it is not for a voice that may have heard wrong.
  const laptop = openSenseControls(useOpenSense(page)).flatMap((control): Control[] => control.confirm || control.kind === "action" ? []
    : control.kind === "toggle" ? [{ ...control, icon: "activity", run: () => control.set(!control.checked) }] : [{ ...control, icon: "activity" }]);
  useEffect(() => { if (provide([...controls, ...laptop], keep)) changed(); });
  return null;
}

/** From the call to the end of the talk: at rest nothing of this is read. A display change not confirmed yet is undone when it closes. */
export function openSettings(changed: () => void) {
  const root = createRoot(document.createElement("div"));
  root.render(<Bridge changed={changed} />);
  return () => { root.unmount(); withdraw(); };
}
