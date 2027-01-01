// Core 4.1.0: the sections of Jarvis and of Forge sit on the top bar's own line (boards M35Ask, M41Backlog, M41Forge). Aster's
// top bar says on its ribbon outlet whether that line is free (components/SectionRibbon.tsx: data-open is false while Orbit
// is open or moving), so they fade out of Orbit's way. Read from the page; nothing of Aster's changes.
import { useEffect, useState } from "react";

export function useTopBarFree(): boolean {
  const [free, setFree] = useState(true);
  useEffect(() => {
    const outlet = document.querySelector<HTMLElement>(".section-ribbon-outlet");
    if (!outlet) return;
    const read = () => setFree(outlet.dataset.open !== "false");
    read();
    const watch = new MutationObserver(read);
    watch.observe(outlet, { attributes: true, attributeFilter: ["data-open"] });
    return () => watch.disconnect();
  }, []);
  return free;
}
